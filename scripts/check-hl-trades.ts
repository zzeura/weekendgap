// 검증(수동, 맥에서): Hyperliquid 메인 종목의 체결(trades) 데이터를 실제로 받아 보고, 대표가를 Mark → 마지막 체결가로 바꿀 수 있는지 판단할 숫자를 낸다.
//   npm run check:hl-trades [--min=10]      → docs/hl-trades-check.md(종목별 표) + .cache/hl-trades/last.json(원자료 요약)
// 대상: data/universe.json에서 메인(head)이 Hyperliquid인 종목 전부.
// 확인:
//  a) 웹소켓 trades 구독: 체결마다 오는 필드(가격·수량·방향·시각(ms)·고유 id)가 빠짐없는지, 구독 직후 과거 체결을 주는지(첫 메시지의 체결 시각이 구독보다 이른지)
//  b) REST info {type:'recentTrades'}: 종목당 1회만(300ms 간격, 응답은 .cache/hl-trades/rest-*.json에 저장해 다시 돌릴 때 재사용). 개수·필드
//  c) 방향 값의 뜻: 체결 직전 최우선 호가(bbo)와 대조. 체결가 ≥ 매도 1호가 = 사는 쪽이 일으킨 체결, ≤ 매수 1호가 = 파는 쪽
//  d) 종목별 표본(기본 10분): 체결 건수, 체결 간격(서로 다른 시각 사이) 중앙값·최댓값(표본 시작·끝까지의 공백 포함), 1초마다 마지막 체결가와 Mark의 차이(%) 중앙값·최댓값
// 연결: 웹소켓 1개(trades·bbo·activeAssetCtx 종목당 3구독). 화면·DB에는 아무것도 쓰지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { requireReach, HOSTS } from './lib/reach.mjs';

await requireReach([HOSTS.hl], 'Hyperliquid 체결 검증');

const MIN = +(process.argv.find((a) => a.startsWith('--min='))?.slice(6) ?? 10);
const CACHE = '.cache/hl-trades';
const INFO = 'https://api.hyperliquid.xyz/info';
const WS = 'wss://api.hyperliquid.xyz/ws';
const WEIGHT_INFO = 20; // 공식 문서(Rate limits and user limits): info 요청 기본 weight 20(l2Book·allMids 등 일부 2)

interface Venue { ex: string; sym: string; dex?: string }
interface Stock { t: string; head?: string; kind: string; venues: Venue[] }
const uni: { stocks: Stock[] } = JSON.parse(fs.readFileSync('data/universe.json', 'utf8'));
const targets = uni.stocks.filter((s) => s.head && s.venues.some((v) => v.ex === 'hl' && v.sym === s.head)).map((s) => ({ t: s.t, coin: s.head!, kind: s.kind }));
console.log(`대상 ${targets.length}종목: ${targets.map((x) => `${x.t}(${x.coin})`).join(' ')}`);

interface Tr { coin: string; side: string; px: string; sz: string; time: number; hash?: string; tid?: number; users?: string[] }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const med = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const max = (a: number[]) => (a.length ? Math.max(...a) : null);
const REQ = ['px', 'sz', 'side', 'time', 'tid'] as const;

// ── 시계: 거래소 서버 시각과 이 맥의 차이(HL 웹소켓 pong에는 시각이 없어 REST 응답 Date 헤더(초 단위)로 대략만) ──
// ── b) REST recentTrades ─────────────────────────────────────────
async function rest(coin: string): Promise<{ trades: Tr[] | null; status: number; at: number; cached: boolean }> {
  const f = path.join(CACHE, `rest-${coin.replace(/[^A-Za-z0-9]+/g, '_')}.json`);
  if (fs.existsSync(f)) return { ...JSON.parse(fs.readFileSync(f, 'utf8')), cached: true };
  await sleep(300);
  const at = Date.now();
  const r = await fetch(INFO, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'recentTrades', coin }) });
  if (r.status === 429) throw new Error('429: 중단');
  const trades = r.ok ? ((await r.json()) as Tr[]) : null;
  const out = { trades, status: r.status, at };
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(f, JSON.stringify(out));
  return { ...out, cached: false };
}

// ── a), c), d) 웹소켓 ────────────────────────────────────────────
interface Acc {
  subAt: number; first: { at: number; n: number; oldestAgeMs: number } | null;
  trades: Tr[]; missing: Record<string, number>; badTime: number;
  bbo: { t: number; bid: number; ask: number } | null;
  dir: { B_buy: number; B_sell: number; A_buy: number; A_sell: number; mid: number; noBbo: number };
  mark: number | null; last: number | null; diffs: number[]; lags: number[];
}
const acc = new Map<string, Acc>(targets.map((x) => [x.coin, { subAt: 0, first: null, trades: [], missing: {}, badTime: 0, bbo: null, dir: { B_buy: 0, B_sell: 0, A_buy: 0, A_sell: 0, mid: 0, noBbo: 0 }, mark: null, last: null, diffs: [], lags: [] }]));

async function sample(): Promise<{ start: number; end: number }> {
  const ws = new WebSocket(WS);
  await new Promise<void>((ok, bad) => { ws.onopen = () => ok(); ws.onerror = () => bad(new Error('ws 연결 실패')); });
  ws.onmessage = (ev) => {
    const now = Date.now();
    const m = JSON.parse(String(ev.data));
    if (m.channel === 'trades') {
      const arr = m.data as Tr[];
      const a = arr.length ? acc.get(arr[0].coin) : null;
      if (!a) return;
      if (!a.first) a.first = { at: now, n: arr.length, oldestAgeMs: a.subAt - Math.min(...arr.map((x) => x.time)) };
      for (const x of arr) {
        for (const k of REQ) if (x[k] === undefined || x[k] === null || x[k] === '') a.missing[k] = (a.missing[k] ?? 0) + 1;
        if (!Number.isInteger(x.time) || x.time < 1e12) a.badTime++;
        if (x.time >= a.subAt) a.lags.push(now - x.time);
        a.trades.push(x);
        // c) 방향: 체결 직전 bbo와 대조(같은 블록 안의 bbo는 체결 뒤 값일 수 있어 체결 시각보다 이른 것만)
        const px = +x.px;
        if (!a.bbo || a.bbo.t > x.time) a.dir.noBbo++;
        else {
          const buy = px >= a.bbo.ask, sell = px <= a.bbo.bid;
          if (!buy && !sell) a.dir.mid++;
          else if (x.side === 'B') buy ? a.dir.B_buy++ : a.dir.B_sell++;
          else if (x.side === 'A') buy ? a.dir.A_buy++ : a.dir.A_sell++;
        }
      }
      const lastT = arr.reduce((p, x) => (x.time >= p.time ? x : p), arr[0]);
      a.last = +lastT.px;
    } else if (m.channel === 'bbo') {
      const a = acc.get(m.data.coin); const [b, k] = m.data.bbo ?? [];
      if (a && b && k) a.bbo = { t: m.data.time, bid: +b.px, ask: +k.px };
    } else if (m.channel === 'activeAssetCtx') {
      const a = acc.get(m.data.coin);
      if (a && m.data.ctx?.markPx) a.mark = +m.data.ctx.markPx;
    }
  };
  // bbo·Mark를 먼저 받고 trades를 구독(첫 체결 메시지의 방향 대조·과거 체결 판정용)
  for (const x of targets) {
    ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'bbo', coin: x.coin } }));
    ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'activeAssetCtx', coin: x.coin } }));
  }
  await sleep(2000);
  for (const x of targets) { acc.get(x.coin)!.subAt = Date.now(); ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'trades', coin: x.coin } })); await sleep(50); }
  const start = Date.now(), end = start + MIN * 60_000;
  const ping = setInterval(() => ws.send(JSON.stringify({ method: 'ping' })), 30_000);
  let lastLog = 0;
  while (Date.now() < end) {
    await sleep(1000);
    for (const a of acc.values()) if (a.last && a.mark) a.diffs.push(Math.abs(a.last / a.mark - 1) * 100);
    if (Date.now() - lastLog > 60_000) { lastLog = Date.now(); console.log(`  ${Math.round((Date.now() - start) / 60000)}/${MIN}분 · 체결 ${[...acc.values()].reduce((s, a) => s + a.trades.length, 0)}건`); }
  }
  clearInterval(ping);
  ws.close();
  return { start, end };
}

const { start, end } = await sample();

const rows: Record<string, unknown>[] = [];
for (const x of targets) {
  const a = acc.get(x.coin)!;
  const r = await rest(x.coin);
  const live = a.trades.filter((t) => t.time >= start);
  const times = [...new Set(live.map((t) => t.time))].sort((p, q) => p - q);
  const gaps = times.slice(1).map((t, i) => (t - times[i]) / 1000);
  const edge = times.length ? [(times[0] - start) / 1000, (end - times[times.length - 1]) / 1000] : [(end - start) / 1000];
  const rt = r.trades ?? [];
  rows.push({
    t: x.t, coin: x.coin, kind: x.kind,
    n: live.length, nTimes: times.length,
    gapMed: med(gaps), gapMax: max([...gaps, ...edge]),
    diffMed: med(a.diffs), diffMax: max(a.diffs),
    firstN: a.first?.n ?? 0, firstOldestAgeS: a.first ? a.first.oldestAgeMs / 1000 : null,
    missing: a.missing, badTime: a.badTime, dir: a.dir, lagMed: med(a.lags),
    rest: { status: r.status, n: rt.length, fields: rt[0] ? Object.keys(rt[0]).sort().join(',') : '', spanS: rt.length ? (Math.max(...rt.map((t) => t.time)) - Math.min(...rt.map((t) => t.time))) / 1000 : null, cached: r.cached },
  });
}

const fmt = (v: unknown, d = 1) => (v === null || v === undefined ? '–' : typeof v === 'number' ? v.toFixed(d) : String(v));
const fieldsWs = (() => { for (const a of acc.values()) if (a.trades[0]) return Object.keys(a.trades[0]).sort().join(','); return ''; })();
const allComplete = rows.every((r) => Object.keys(r.missing as object).length === 0 && r.badTime === 0);
const fast = rows.filter((r) => r.gapMed !== null && (r.gapMed as number) <= 60 && (r.nTimes as number) >= 2);
const pass = allComplete && fast.length * 2 >= rows.length;
const D: Record<string, number> = {};
for (const r of rows) { const d = r.dir as Acc['dir']; for (const k of Object.keys(d) as (keyof Acc['dir'])[]) D[k] = (D[k] ?? 0) + d[k]; }
const snap = rows.filter((r) => (r.firstOldestAgeS as number) > 1).length;

const md = [
  '# Hyperliquid 체결(trades) 실측',
  '',
  `- 실행: ${new Date(start).toISOString()} ~ ${new Date(end).toISOString()} (${MIN}분, \`npm run check:hl-trades\`)`,
  `- 대상: 메인 거래소가 Hyperliquid인 ${rows.length}종목(data/universe.json)`,
  `- 웹소켓 체결 필드: \`${fieldsWs}\` · 필수(가격·수량·방향·시각(ms)·tid) 빠짐 ${allComplete ? '없음' : '있음(표 참고)'}`,
  `- 구독 직후 과거 체결: ${snap}/${rows.length}종목에서 첫 메시지에 구독 전 체결이 들어옴(첫 메시지 건수·가장 오래된 체결이 구독보다 몇 초 앞인지는 표)`,
  `- REST recentTrades: 종목당 1회(weight ${WEIGHT_INFO}, 공식 문서 info 기본값). 응답 건수·필드는 표`,
  `- 방향(c): 체결 직전 bbo 대조 — side B인데 매도 1호가 이상 ${D.B_buy ?? 0}·매수 1호가 이하 ${D.B_sell ?? 0}, side A인데 매도 1호가 이상 ${D.A_buy ?? 0}·매수 1호가 이하 ${D.A_sell ?? 0}, 호가 사이 ${D.mid ?? 0}, 직전 bbo 없음 ${D.noBbo ?? 0}`,
  `  → ${(D.B_buy ?? 0) + (D.A_sell ?? 0) > ((D.B_sell ?? 0) + (D.A_buy ?? 0)) * 10 ? 'B = 사는 쪽(매수 주문이 매도 호가를 체결), A = 파는 쪽' : '판정 보류(일치율 낮음)'}`,
  `- 통과 기준: 필드 빠짐 없음(${allComplete ? '충족' : '미충족'}) + 체결 간격 중앙값 60초 이하 종목이 절반 이상(${fast.length}/${rows.length}, ${fast.length * 2 >= rows.length ? '충족' : '미충족'}) → **${pass ? '통과' : '미통과'}**`,
  '',
  '| 종목 | 코인 | 체결 | 시각 수 | 간격 중앙값(초) | 간격 최대(초) | 체결가–Mark 중앙값(%) | 최대(%) | 첫 메시지 건수 | 첫 메시지 가장 오래된 체결(구독 몇 초 전) | 수신 지연 중앙값(ms) | REST 건수 | REST 범위(초) |',
  '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...rows.map((r) => `| ${r.t} | ${r.coin} | ${r.n} | ${r.nTimes} | ${fmt(r.gapMed)} | ${fmt(r.gapMax, 0)} | ${fmt(r.diffMed, 3)} | ${fmt(r.diffMax, 3)} | ${r.firstN} | ${fmt(r.firstOldestAgeS, 0)} | ${fmt(r.lagMed, 0)} | ${(r.rest as { status: number; n: number }).status === 200 ? (r.rest as { n: number }).n : `HTTP ${(r.rest as { status: number }).status}`} | ${fmt((r.rest as { spanS: number | null }).spanS, 0)} |`),
  '',
  `REST 응답 필드: \`${(rows.find((r) => (r.rest as { fields: string }).fields)?.rest as { fields: string } | undefined)?.fields ?? '–'}\``,
  '',
  '수신 지연 = 이 맥이 메시지를 받은 시각 − 체결 시각(맥 시계 오차 포함, 참고용).',
  '',
];
fs.writeFileSync('docs/hl-trades-check.md', md.join('\n'));
fs.mkdirSync(CACHE, { recursive: true });
fs.writeFileSync(path.join(CACHE, 'last.json'), JSON.stringify({ start, end, rows }, null, 1));
console.log(md.join('\n'));
