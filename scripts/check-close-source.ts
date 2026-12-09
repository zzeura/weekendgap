// 검증 전용(일회성): 기준 종가를 "선물 체결가" 대신 "바이낸스 index price(기초 주식 시세)"로 바꾸면 공식 종가에 더 가까운지.
// 운영 코드에서 import 금지. 실시간 대표 가격 로직과 무관.
//   node scripts/check-close-source.ts            → docs/close-source-check.md
// 수집(거래일마다, 마감 시각 전후 3분 1분봉. 마감 = market.ts lastClose: 미국 16:00 ET(서머타임 자동), 한국 15:30 KST):
//   a) 체결가 캔들 /fapi/v1/klines(weight 1)  b) 지수 가격 캔들 /fapi/v1/indexPriceKlines?pair=(weight 1)
//   c) 지금 우리 기준가: 원격 D1 closes(서버 기록·크라우드 확정, wrangler d1 execute 읽기 전용)
//   d) 참고: 하이퍼리퀴드 xyz 1분봉(체결가, 기준가 방식 'hl' 종목의 소스). HL 오라클은 과거 기록 API가 없어 "없음"
// 바이낸스 호출은 300ms 이상 간격, 418/429면 즉시 중단.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { lastClose, localParts, marketTz, type Market } from '../src/lib/market.ts';

const ITEMS: { t: string; m: Market; bn: string; hl?: string; note?: string }[] = [
  { t: 'IONQ', m: 'US', bn: 'IONQUSDT' },
  { t: 'NVDA', m: 'US', bn: 'NVDAUSDT', hl: 'xyz:NVDA' },
  { t: 'TSLA', m: 'US', bn: 'TSLAUSDT', hl: 'xyz:TSLA' },
  { t: 'AAPL', m: 'US', bn: 'AAPLUSDT', hl: 'xyz:AAPL' },
  { t: 'MSFT', m: 'US', bn: 'MSFTUSDT', hl: 'xyz:MSFT' },
  { t: 'SPY', m: 'US', bn: 'SPYUSDT', note: 'S&P500 계열(바이낸스에 S&P500 지수 계약 없음)' },
  { t: 'SMSN', m: 'KR', bn: 'SAMSUNGUSDT', hl: 'xyz:SMSN' },
  { t: 'SKHX', m: 'KR', bn: 'SKHYNIXUSDT', hl: 'xyz:SKHX' },
  { t: 'HYUNDAI', m: 'KR', bn: 'HYUNDAIUSDT', hl: 'xyz:HYUNDAI' },
  { t: 'NAVER', m: 'KR', bn: 'NAVERUSDT' },
  { t: 'KODEX200', m: 'KR', bn: 'KODEX200USDT', note: '코스피200 계열(KR200 지수는 하이퍼리퀴드에만 있음)' },
];
const DAYS = 5, MIN = 60_000, GAP = 320;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let last = 0;
async function bn(path: string): Promise<[number, string, string, string, string][]> {
  const w = GAP - (Date.now() - last);
  if (w > 0) await sleep(w);
  last = Date.now();
  const r = await fetch(`https://fapi.binance.com${path}`);
  if (r.status === 418 || r.status === 429) throw new Error(`Binance ${r.status} — 중단`);
  return r.ok ? r.json() : [];
}
async function hl(coin: string, start: number, end: number): Promise<{ t: number; o: string; c: string }[]> {
  const r = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'candleSnapshot', req: { coin, interval: '1m', startTime: start, endTime: end } }) });
  return r.ok ? r.json() : [];
}
/** 마감 직전 캔들(종가), 마감 직후 캔들(시가·종가) */
function around<T>(rows: T[], open: (x: T) => number, close: number, o: (x: T) => number, c: (x: T) => number) {
  const pre = rows.find((x) => open(x) === close - MIN), post = rows.find((x) => open(x) === close);
  return { preC: pre ? c(pre) : null, postO: post ? o(post) : null, postC: post ? c(post) : null };
}
function d1Closes(): Map<string, { px: number; src: string; kind: string }> {
  const tick = ITEMS.map((x) => `'${x.t}'`).join(',');
  try {
    const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'weekendgap', '--remote', '-c', 'workers/cron/wrangler.toml', '--json',
      '--command', `SELECT t, date, px, src, kind FROM closes WHERE t IN (${tick}) AND date >= date('now','-12 days')`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const rows = (JSON.parse(out)[0]?.results ?? []) as { t: string; date: string; px: number; src: string; kind: string }[];
    return new Map(rows.map((r) => [`${r.t}|${r.date}`, { px: r.px, src: r.src, kind: r.kind }]));
  } catch { return new Map(); }
}

const n = (v: number | null, d = 2) => (v === null ? '—' : v.toFixed(d));
const pct = (a: number | null, b: number | null) => (a === null || b === null ? '—' : `${((a / b - 1) * 100).toFixed(3)}%`);
const known: Record<string, number> = { 'IONQ|2026-12-08': 31.05 }; // 사용자가 알려 준 공식 종가

const now = Date.now();
const closes = d1Closes();
const lines: string[] = [];
const stats: Record<'pre' | 'postO' | 'postC', number[]> = { pre: [], postO: [], postC: [] }; // |a-b|% (b 기준 안정성 비교용)
const bStab: number[] = []; // |b직후시가 - b직전종가| %
for (const it of ITEMS) {
  let ref = now;
  for (let i = 0; i < DAYS; i++) {
    const s = lastClose(it.m, ref);
    ref = s.close - 1;
    const st = s.close - 3 * MIN, en = s.close + 3 * MIN - 1;
    const a = await bn(`/fapi/v1/klines?symbol=${it.bn}&interval=1m&startTime=${st}&endTime=${en}&limit=6`);
    const b = await bn(`/fapi/v1/indexPriceKlines?pair=${it.bn}&interval=1m&startTime=${st}&endTime=${en}&limit=6`);
    const A = around(a, (x) => x[0], s.close, (x) => +x[1], (x) => +x[4]);
    const B = around(b, (x) => x[0], s.close, (x) => +x[1], (x) => +x[4]);
    let H = { preC: null as number | null, postO: null as number | null, postC: null as number | null };
    if (it.hl) H = around(await hl(it.hl, st, en), (x) => x.t, s.close, (x) => +x.o, (x) => +x.c);
    const c = closes.get(`${it.t}|${s.date}`);
    for (const [k, av, bv] of [['pre', A.preC, B.preC], ['postO', A.postO, B.postO], ['postC', A.postC, B.postC]] as const) if (av !== null && bv !== null) stats[k].push(Math.abs(av / bv - 1) * 100);
    if (B.preC !== null && B.postO !== null) bStab.push(Math.abs(B.postO / B.preC - 1) * 100);
    const p = localParts(marketTz(it.m), s.close);
    lines.push(`| ${it.t} | ${s.date} ${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')} | ${n(A.preC)} / ${n(A.postO)} / ${n(A.postC)} | ${n(B.preC)} / ${n(B.postO)} / ${n(B.postC)} | ${pct(A.preC, B.preC)} | ${c ? `${n(c.px)} (${c.src.split(':').slice(0, 2).join(':')})` : '—'} | ${it.hl ? `${n(H.preC)} / ${n(H.postO)}` : '—'} | ${known[`${it.t}|${s.date}`] ?? ''} |`);
  }
}
const avg = (xs: number[]) => (xs.length ? (xs.reduce((a, z) => a + z, 0) / xs.length).toFixed(3) : '—');
const md = `# 기준 종가 소스 검증 (${new Date(now).toISOString().slice(0, 10)})

\`scripts/check-close-source.ts\`가 만든 표. 코드는 아직 바꾸지 않았다. **공식 종가** 칸은 직접 채운다.

- a = 바이낸스 체결가 1분봉 \`/fapi/v1/klines\`, b = 바이낸스 지수 가격 1분봉 \`/fapi/v1/indexPriceKlines\`(기초 주식 시세), 각 칸 = 마감 직전 캔들 종가 / 마감 직후 캔들 시가 / 마감 직후 캔들 종가
- c = 지금 우리 기준가(원격 D1 closes, 출처), d = 하이퍼리퀴드 xyz 1분봉 체결가(직전 종가 / 직후 시가). **HL 오라클 가격은 과거 기록 API가 없어 없음**
- 마감 시각: 미국 16:00 ET(서머타임 자동), 한국 15:30 KST(market.ts)
${ITEMS.filter((x) => x.note).map((x) => `- ${x.t}: ${x.note}`).join('\n')}

| 종목 | 거래일 마감(현지) | a 체결가 직전C / 직후O / 직후C | b 지수가 직전C / 직후O / 직후C | a−b(직전C) | c 우리 기준가 | d HL xyz 직전C / 직후O | 공식 종가 |
|---|---|---|---|---|---|---|---|
${lines.join('\n')}

## 요약(자동 계산)
- |a−b| 평균: 마감 직전 종가 ${avg(stats.pre)}% · 직후 시가 ${avg(stats.postO)}% · 직후 종가 ${avg(stats.postC)}%
- b(지수가) 마감 직전 종가 ↔ 직후 시가 차이 평균 ${avg(bStab)}%
`;
fs.mkdirSync('docs', { recursive: true });
fs.writeFileSync('docs/close-source-check.md', md);
console.log(md);
