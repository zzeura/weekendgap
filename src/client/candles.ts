// 차트(부가 정보) 캔들: 헤드라인 거래소 한 곳의 캔들 종가(거래소를 섞지 않음). 종목당 1회 요청.
//  - Binance: klines(체결가, 화면 대표가 = 최근 체결가와 같은 종류), limit ≤ 99(weight 1). 기간이 길면 봉 간격을 늘려 99개 안에 맞춘다
//  - Hyperliquid: candleSnapshot(기준가 시점부터 지금까지 필요한 구간만)
//  - localStorage 15분 캐시. 같은 탭의 동시 요청은 하나로 합치고, 다른 탭이 요청 중이면 BroadcastChannel로 결과를 받는다
//  - 이후 움직임은 같은 거래소 WebSocket 틱으로 이어 그린다(spark.push)
// 실패(차단·HTTP 오류·빈 응답·네트워크)는 예외로 던진다.
import type { SparkData } from './spark';
import { exFetch } from '../lib/exrest';

const STEPS: [string, number][] = [['5m', 5], ['15m', 15], ['30m', 30], ['1h', 60], ['2h', 120], ['4h', 240], ['8h', 480]];
const TTL = 15 * 60_000;
const LOCK_MS = 6000;
export type Candles = SparkData & { src: string };

const ls = (): Storage | null => { try { return localStorage; } catch { return null; } };
const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('wg-candles') : null;
const waiting = new Map<string, (d: Candles) => void>();
bc?.addEventListener('message', (e) => {
  const { key, data } = (e.data ?? {}) as { key?: string; data?: Candles };
  if (key && data) waiting.get(key)?.(data);
});
const inflight = new Map<string, Promise<Candles>>();

/** 캐시에 있는 캔들(요청 없음). 없거나 15분 지났으면 null */
export function cachedCandles(sym: string, baseTs: number): Candles | null {
  try {
    const c = JSON.parse(ls()?.getItem(`wg:c2:${sym}:${baseTs}`) ?? 'null') as { at: number; data: Candles } | null;
    return c && Date.now() - c.at < TTL ? c.data : null;
  } catch { return null; }
}

export function getCandles(v: { ex: 'hl' | 'bn'; sym: string }, baseTs: number, base: number | null): Promise<Candles> {
  const key = `wg:c2:${v.sym}:${baseTs}`;
  try {
    const c = JSON.parse(ls()?.getItem(key) ?? 'null') as { at: number; data: Candles } | null;
    if (c && Date.now() - c.at < TTL) return Promise.resolve(c.data);
  } catch { /* 캐시 무시 */ }
  let p = inflight.get(key);
  if (p) return p;
  p = (async () => {
    // 다른 탭이 방금 같은 요청을 시작했으면 그 결과를 기다린다(최대 6초)
    const lock = Number(ls()?.getItem(`${key}:lock`) ?? 0);
    if (bc && Date.now() - lock < LOCK_MS) {
      const d = await new Promise<Candles | null>((res) => {
        const t = setTimeout(() => { waiting.delete(key); res(null); }, LOCK_MS);
        waiting.set(key, (x) => { clearTimeout(t); waiting.delete(key); res(x); });
      });
      if (d) return d;
    }
    ls()?.setItem(`${key}:lock`, String(Date.now()));
    try {
      const d = await fetchCandles(v, baseTs, base);
      try {
        // 15분 지난 캔들 캐시만 정리 후 저장(관심종목 여러 개가 서로 지우지 않게)
        const s = ls();
        if (s) for (let i = s.length - 1; i >= 0; i--) {
          const k = s.key(i);
          if (k?.startsWith('wg:c:') || k?.startsWith('wg:r:')) { s.removeItem(k); continue; } // 옛 마크가 캔들 캐시
          if (!k?.startsWith('wg:c2:') || k.endsWith(':lock')) continue;
          try { if (Date.now() - (JSON.parse(s.getItem(k) ?? '{}').at ?? 0) >= TTL) s.removeItem(k); } catch { s.removeItem(k); }
        }
        s?.setItem(key, JSON.stringify({ at: Date.now(), data: d }));
      } catch { /* 저장 공간 부족 등은 무시 */ }
      bc?.postMessage({ key, data: d });
      return d;
    } finally {
      ls()?.removeItem(`${key}:lock`);
    }
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

async function fetchCandles(v: { ex: 'hl' | 'bn'; sym: string }, baseTs: number, base: number | null): Promise<Candles> {
  const now = Date.now();
  const span = (now - baseTs) / 60_000;
  // Binance: 99개 이하(weight 1), 15분봉부터. HL: 300개 이하, 5분봉부터
  const max = v.ex === 'bn' ? 98 : 300;
  const steps = v.ex === 'bn' ? STEPS.slice(1) : STEPS;
  const [iv, min] = steps.find(([, m]) => span / m <= max) ?? steps[steps.length - 1];
  const step = min * 60_000;
  const t0 = Math.floor(baseTs / step) * step;
  const n = Math.floor((now - t0) / step) + 1;
  let raw: [number, number][];
  let src: string;
  if (v.ex === 'hl') {
    const r = await exFetch('hl', 'https://api.hyperliquid.xyz/info', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'candleSnapshot', req: { coin: v.sym, interval: iv, startTime: t0, endTime: now } }),
    });
    raw = ((await r.json()) as { t: number; c: string }[]).map((c) => [c.t, Number(c.c)]);
    src = `Hyperliquid ${v.sym} ${iv}`;
  } else {
    const r = await exFetch('bn', `https://fapi.binance.com/fapi/v1/klines?symbol=${v.sym}&interval=${iv}&startTime=${t0}&endTime=${now}&limit=${Math.min(99, n + 1)}`);
    raw = ((await r.json()) as [number, string, string, string, string][]).map((k) => [k[0], Number(k[4])]);
    src = `Binance ${v.sym} ${iv}`;
  }
  if (!Array.isArray(raw) || !raw.length) throw new Error('empty');
  // 거래가 없던 구간은 직전 값으로 채워 시간축을 균일하게 만든다
  const px: number[] = new Array(n);
  let j = 0, last = base ?? raw[0][1];
  for (let i = 0; i < n; i++) {
    const t = t0 + i * step;
    while (j < raw.length && raw[j][0] <= t) last = raw[j++][1];
    px[i] = last;
  }
  if (base) px[0] = base; // 출발점 = 기준가
  if (px.length < 2) throw new Error('too few points');
  return { t0, step, px, src };
}

// ── 종목 페이지 차트 탭(1일/1주/1개월): 헤드라인 거래소 캔들 한 곳만.
//    Binance klines(체결가) 1일=5m×288, 1주=1h×168, 1개월=4h×180(limit ≤ 500, weight 2). Hyperliquid candleSnapshot 같은 간격.
//    탭별 localStorage 15분 캐시, 같은 탭 동시 요청 공유, 418/429 차단 기록은 exFetch가 지킨다(차단 중이면 예외 → "차트 준비 중")
export type Tab = '1d' | '1w' | '1m';
const TABS: Record<Tab, [string, number, number]> = { '1d': ['5m', 5, 288], '1w': ['1h', 60, 168], '1m': ['4h', 240, 180] };
const tabInflight = new Map<string, Promise<Candles>>();
export function cachedRange(sym: string, tab: Tab): Candles | null {
  try {
    const c = JSON.parse(ls()?.getItem(`wg:r2:${sym}:${tab}`) ?? 'null') as { at: number; data: Candles } | null;
    return c && Date.now() - c.at < TTL ? c.data : null;
  } catch { return null; }
}
export function getRange(v: { ex: 'hl' | 'bn'; sym: string }, tab: Tab): Promise<Candles> {
  const c = cachedRange(v.sym, tab);
  if (c) return Promise.resolve(c);
  const key = `${v.sym}:${tab}`;
  let p = tabInflight.get(key);
  if (p) return p;
  p = (async () => {
    const [iv, min, n] = TABS[tab];
    const step = min * 60_000;
    const now = Date.now();
    const t0 = Math.floor(now / step) * step - (n - 1) * step;
    let raw: [number, number][];
    let src: string;
    if (v.ex === 'hl') {
      const r = await exFetch('hl', 'https://api.hyperliquid.xyz/info', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'candleSnapshot', req: { coin: v.sym, interval: iv, startTime: t0, endTime: now } }),
      });
      raw = ((await r.json()) as { t: number; c: string }[]).map((k) => [k.t, Number(k.c)]);
      src = iv;
    } else {
      const r = await exFetch('bn', `https://fapi.binance.com/fapi/v1/klines?symbol=${v.sym}&interval=${iv}&limit=${n}`);
      raw = ((await r.json()) as [number, string, string, string, string][]).map((k) => [k[0], Number(k[4])]);
      src = iv;
    }
    if (!Array.isArray(raw) || raw.length < 2) throw new Error('empty');
    // 거래가 없던 구간은 직전 값으로 채워 시간축을 균일하게
    const start = raw[0][0];
    const cnt = Math.floor((raw[raw.length - 1][0] - start) / step) + 1;
    const px: number[] = new Array(cnt);
    let j = 0, lastPx = raw[0][1];
    for (let i = 0; i < cnt; i++) {
      const t = start + i * step;
      while (j < raw.length && raw[j][0] <= t) lastPx = raw[j++][1];
      px[i] = lastPx;
    }
    const d: Candles = { t0: start, step, px, src };
    try { ls()?.setItem(`wg:r2:${v.sym}:${tab}`, JSON.stringify({ at: Date.now(), data: d })); } catch { /* 저장 공간 */ }
    return d;
  })().finally(() => tabInflight.delete(key));
  tabInflight.set(key, p);
  return p;
}
