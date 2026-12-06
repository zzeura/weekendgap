// 스파크라인 데이터: 기준가 시점부터 지금까지의 캔들 종가. 브라우저가 거래소 REST를 직접 호출한다(CORS 허용, 실측).
//  - 거래대금이 가장 큰 HL 코인의 candleSnapshot(weight 20, 페이지당 1회)
//  - HL이 없으면 Binance markPriceKlines
import type { SparkData } from './spark';

const STEPS: [string, number][] = [['5m', 5], ['15m', 15], ['30m', 30], ['1h', 60], ['2h', 120], ['4h', 240]];
const MAX_POINTS = 300;

export interface CandleVenue { ex: 'hl' | 'bn'; sym: string; vol: number }

export async function loadCandles(venues: CandleVenue[], baseTs: number, base: number | null): Promise<(SparkData & { src: string }) | null> {
  const now = Date.now();
  const span = (now - baseTs) / 60_000;
  const [iv, min] = STEPS.find(([, m]) => span / m <= MAX_POINTS) ?? STEPS[STEPS.length - 1];
  const step = min * 60_000;
  const t0 = Math.floor(baseTs / step) * step;
  const hl = venues.filter((v) => v.ex === 'hl').sort((a, b) => b.vol - a.vol)[0];
  const bn = venues.find((v) => v.ex === 'bn');
  let raw: [number, number][] = [];
  let src = '';
  try {
    if (hl) {
      const r = await fetch('https://api.hyperliquid.xyz/info', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'candleSnapshot', req: { coin: hl.sym, interval: iv, startTime: t0, endTime: now } }),
      });
      raw = ((await r.json()) as { t: number; c: string }[]).map((c) => [c.t, Number(c.c)]);
      src = `Hyperliquid ${hl.sym} ${iv}`;
    } else if (bn) {
      const r = await fetch(`https://fapi.binance.com/fapi/v1/markPriceKlines?symbol=${bn.sym}&interval=${iv}&startTime=${t0}&endTime=${now}&limit=1500`);
      raw = ((await r.json()) as [number, string, string, string, string][]).map((k) => [k[0], Number(k[4])]);
      src = `Binance ${bn.sym} mark ${iv}`;
    }
  } catch {
    return null;
  }
  if (!raw.length) return null;
  // 거래가 없던 구간은 직전 값으로 채워 시간축을 균일하게 만든다
  const n = Math.floor((now - t0) / step) + 1;
  const px: number[] = new Array(n);
  let j = 0, last = base ?? raw[0][1];
  for (let i = 0; i < n; i++) {
    const t = t0 + i * step;
    while (j < raw.length && raw[j][0] <= t) last = raw[j++][1];
    px[i] = last;
  }
  if (base) px[0] = base; // 출발점 = 기준가
  return { t0, step, px, src };
}

/**
 * 기준가 최후 대체: D1 기록도, 빌드 시점 값도 없을 때 방문자 브라우저가 폐장 직전 1분 캔들 종가를 직접 조회한다.
 * (서버가 미국 IP라 Binance에 막힌 경우 대비. 브라우저 → 거래소 직접 호출이라 중계가 아니다)
 */
export async function fallbackBase(venues: { ex: 'hl' | 'bn'; sym: string }[], closeTs: number): Promise<number | null> {
  const bn = venues.find((v) => v.ex === 'bn');
  const hl = venues.find((v) => v.ex === 'hl');
  try {
    if (bn) {
      const r = await fetch(`https://fapi.binance.com/fapi/v1/klines?symbol=${bn.sym}&interval=1m&endTime=${closeTs - 1}&limit=1`);
      const k = (await r.json()) as [number, string, string, string, string][];
      if (k[0] && closeTs - k[0][0] <= 10 * 60_000) return Number(k[0][4]);
    }
    if (hl) {
      const r = await fetch('https://api.hyperliquid.xyz/info', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'candleSnapshot', req: { coin: hl.sym, interval: '1m', startTime: closeTs - 10 * 60_000, endTime: closeTs } }),
      });
      const k = ((await r.json()) as { t: number; c: string }[]).filter((c) => c.t < closeTs);
      if (k.length) return Number(k[k.length - 1].c);
    }
  } catch { /* 표시만 '—' */ }
  return null;
}
