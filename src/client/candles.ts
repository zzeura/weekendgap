// 스파크라인 데이터: 기준가 시점부터 지금까지 한 거래소의 캔들 종가. 브라우저가 거래소 REST를 직접 호출한다.
//  - Binance: markPriceKlines(마크가 캔들, Binance는 서버에서 막혀 브라우저에서만). bnFetch가 418/429 차단을 처리한다
//  - Hyperliquid: candleSnapshot
// 실패(HTTP 오류·빈 응답·네트워크)는 예외로 던진다 → 호출하는 쪽이 재시도·대체 거래소·오류 표시를 정한다.
import type { SparkData } from './spark';
import { bnFetch } from '../lib/bnrest';

const STEPS: [string, number][] = [['5m', 5], ['15m', 15], ['30m', 30], ['1h', 60], ['2h', 120], ['4h', 240]];
const MAX_POINTS = 300;

export async function loadCandles(v: { ex: 'hl' | 'bn'; sym: string }, baseTs: number, base: number | null): Promise<SparkData & { src: string }> {
  const now = Date.now();
  const span = (now - baseTs) / 60_000;
  // Binance는 15분봉을 우선, 기간이 길면 점 수 상한에 맞춰 늘린다
  const steps = v.ex === 'bn' ? STEPS.slice(1) : STEPS;
  const [iv, min] = steps.find(([, m]) => span / m <= MAX_POINTS) ?? steps[steps.length - 1];
  const step = min * 60_000;
  const t0 = Math.floor(baseTs / step) * step;
  const n = Math.floor((now - t0) / step) + 1;
  let raw: [number, number][];
  let src: string;
  if (v.ex === 'hl') {
    const r = await fetch('https://api.hyperliquid.xyz/info', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'candleSnapshot', req: { coin: v.sym, interval: iv, startTime: t0, endTime: now } }),
    });
    if (!r.ok) throw new Error(`hl ${r.status}`);
    raw = ((await r.json()) as { t: number; c: string }[]).map((c) => [c.t, Number(c.c)]);
    src = `Hyperliquid ${v.sym} ${iv}`;
  } else {
    // limit은 필요한 점 수만(가중치: 100~499개 2, 1000개 초과 10)
    const r = await bnFetch(`https://fapi.binance.com/fapi/v1/markPriceKlines?symbol=${v.sym}&interval=${iv}&startTime=${t0}&endTime=${now}&limit=${Math.min(1500, n + 2)}`);
    if (!r.ok) throw new Error(`bn ${r.status}`);
    raw = ((await r.json()) as [number, string, string, string, string][]).map((k) => [k[0], Number(k[4])]);
    src = `Binance ${v.sym} mark ${iv}`;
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
