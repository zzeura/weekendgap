// 검증 전용(수동, 주 1회 정도): 기준 종가 산출 방식별로 공식 종가와 얼마나 다른지.
//   npm run check:close            → docs/close-source-check.md 끝의 자동 구역(<!-- check:close 아래) + data/close-check.json(ⓘ 실측 오차)
//   npm run check:close -- --days 10
// 운영 코드에서 import 금지. 자동 실행 없음. 화면에는 data/close-check.json의 평균 오차만(종가 값은 없음).
//
// 비교 방식(마감 = market.ts 세션 close: 미국 16:00 ET·조기 폐장 13:00·서머타임 자동, 한국 15:30 KST)
//   cur   지금 방식: 종목의 bm(hl = HL xyz 체결 1분봉, bn = 바이낸스 체결 1분봉)의 마감 직전 캔들 종가
//   bnT   바이낸스 체결가 1분봉(/fapi/v1/klines) 마감 직전 캔들 종가
//   iPre  바이낸스 지수 가격 1분봉(/fapi/v1/indexPriceKlines) 마감 직전 캔들 종가
//   iPoO  지수 가격 마감 직후 캔들 시가,  iPoC  지수 가격 마감 직후 캔들 종가
// 공식 종가(검증 출력 전용, 화면·DB에 넣지 않음): 미국 = Nasdaq 공개 일봉(README 실험과 같은 출처), 한국 = 네이버 차트 일봉.
//   rec   실제 기록 기준가: 원격 D1 closes(읽기 전용, 서버 기록·크라우드 확정). 기록이 있는 날만
// HL 1분봉은 최근 약 5000개(≈3.5일)만 받을 수 있어 bm=hl 종목의 "지금 방식"은 최근 며칠만 있다 → "같은 표본 비교" 표로 맞댄다.
// 한국 종목 원화 환산 환율: ecbP = 전 영업일 ECB 기준환율(운영 환율과 같음: HL xyz:KRW 상장폐지 → ECB 대체, 마감 시각엔 전날 값. D1 기록 fx로 확인),
//   mar = 당일 매매기준율(한국은행 ECOS 731Y001 — 수출입은행 환율 API deal_bas_r와 같은 서울외국환중개 고시값 계열, 그날 아침 고시·전 영업일 거래 기준),
//   c1530 = 원/달러 종가 15:30(ECOS 731Y003 0000003, 한국 마감과 같은 시각. 장 마감 뒤 공표),
//   ecb = 당일 ECB(한국 마감 뒤 발표), upbit = 업비트 KRW-USDT 마감 직전 1분봉(김프 포함), imp = 그날 한국 주식들의 "공식 종가 ÷ 달러 값" 중앙값(환율 영향 제거용).
// 호출 규칙: 바이낸스 350ms·HL 300ms·기타 500ms 간격, 418/429면 즉시 중단. 응답은 .cache/close-check/에 저장해 다시 돌릴 때 재사용(같은 요청 반복 없음).
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { lastClose, localParts, marketTz, sessionOn, specialLabel, type Market, type Session } from '../src/lib/market.ts';
import { krxRound } from '../src/lib/format.ts';
import { requireReach, HOSTS } from './lib/reach.mjs';

await requireReach([HOSTS.bn, HOSTS.hl], '기준가 출처 점검');

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const DAYS = Number(arg('days') ?? 10);
const MIN = 60_000;
const CACHE = '.cache/close-check';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';

interface Venue { ex: 'hl' | 'bn'; dex?: string; sym: string }
interface Stock { t: string; mkt: Market; lst?: Market; kind: string; code?: string; bm?: 'hl' | 'bn' | 'hlx'; venues: Venue[] }
const universe = (JSON.parse(fs.readFileSync('data/universe.json', 'utf8')) as { stocks: Stock[] }).stocks;
const byT = new Map(universe.map((s) => [s.t, s]));

// 미국 20종목: 거래 많은 것(대형주·지수 ETF)·적은 것(소형주·소형 ETF) 섞음, bm hl/bn 섞음
const US = ['NVDA', 'TSLA', 'AAPL', 'MSFT', 'AMZN', 'PLTR', 'MSTR', 'SMH', 'SPY', 'QQQ', 'IWM', 'SOXX', 'EIDO', 'TBT', 'IONQ', 'OKLO', 'HD', 'KO', 'GPRO', 'WEN'];
// 한국 상장 종목 전부(lst 없음 = KRX). KR200은 지수(공식 = 코스피200 지수)
const KR = universe.filter((s) => s.mkt === 'KR' && !s.lst).map((s) => s.t);

// ── 호출(간격 + 파일 캐시) ──────────────────────────────────────────
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lastAt: Record<string, number> = {};
const GAP: Record<string, number> = { bn: 350, hl: 300, other: 500 };
let calls = 0, hits = 0;
async function cached<T>(key: string, host: 'bn' | 'hl' | 'other', get: () => Promise<Response>, parse: (r: Response) => Promise<T> = (r) => r.json() as Promise<T>): Promise<T | null> {
  const f = path.join(CACHE, `${key.replace(/[^A-Za-z0-9._-]+/g, '_')}.json`);
  if (fs.existsSync(f)) { hits++; return JSON.parse(fs.readFileSync(f, 'utf8')) as T; }
  const w = GAP[host] - (Date.now() - (lastAt[host] ?? 0));
  if (w > 0) await sleep(w);
  lastAt[host] = Date.now();
  calls++;
  const r = await get();
  if (r.status === 418 || r.status === 429) throw new Error(`${host} ${r.status} — 한도 초과, 중단(캐시된 것은 남음)`);
  if (!r.ok) { console.warn(`· ${key}: HTTP ${r.status}`); return null; }
  const v = await parse(r);
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(f, JSON.stringify(v));
  return v;
}
type K = [number, string, string, string, string];
const bnK = (kind: 'klines' | 'indexPriceKlines', sym: string, s: Session) => cached<K[]>(`bn-${kind}-${sym}-${s.close}`, 'bn', () =>
  fetch(`https://fapi.binance.com/fapi/v1/${kind}?${kind === 'klines' ? 'symbol' : 'pair'}=${sym}&interval=1m&startTime=${s.close - 2 * MIN}&endTime=${s.close + 2 * MIN - 1}&limit=4`));
const hlC = (coin: string, s: Session) => cached<{ t: number; o: string; c: string }[]>(`hl-${coin}-${s.close}`, 'hl', () =>
  fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'candleSnapshot', req: { coin, interval: '1m', startTime: s.close - 10 * MIN, endTime: s.close + 2 * MIN - 1 } }) }));
const today = new Date().toISOString().slice(0, 10);

/** 미국 공식 종가: Nasdaq 공개 일봉 {date: close} */
async function nasdaq(t: string, from: string): Promise<Record<string, number>> {
  const ac = byT.get(t)!.kind === 'etf' ? 'etf' : 'stocks';
  const j = await cached<{ data?: { tradesTable?: { rows?: { date: string; close: string }[] } } }>(`nasdaq-${t}-${from}-${today}`, 'other', () =>
    fetch(`https://api.nasdaq.com/api/quote/${t.replace('.', '-')}/historical?assetclass=${ac}&fromdate=${from}&todate=${today}&limit=40`, { headers: { 'user-agent': UA, accept: 'application/json' } }));
  const out: Record<string, number> = {};
  for (const r of j?.data?.tradesTable?.rows ?? []) {
    const [m, d, y] = r.date.split('/');
    out[`${y}-${m}-${d}`] = Number(r.close.replace(/[$,]/g, ''));
  }
  return out;
}
/** 한국 공식 종가: 네이버 차트 일봉(검증 전용) {date: close} */
async function naver(code: string): Promise<Record<string, number>> {
  const xml = await cached<string>(`naver-${code}-${today}`, 'other', () => fetch(`https://fchart.stock.naver.com/sise.nhn?symbol=${code}&timeframe=day&count=${DAYS + 15}&requestType=0`),
    async (r) => new TextDecoder('euc-kr').decode(await r.arrayBuffer()));
  const out: Record<string, number> = {};
  for (const m of (xml ?? '').matchAll(/data="(\d{4})(\d{2})(\d{2})\|[^|]*\|[^|]*\|[^|]*\|([\d.]+)\|/g)) out[`${m[1]}-${m[2]}-${m[3]}`] = Number(m[4]);
  return out;
}

// ── 세션·특수일 ────────────────────────────────────────────────────
function sessions(mkt: Market, n: number): Session[] {
  const out: Session[] = [];
  let ref = Date.now();
  for (let i = 0; i < n; i++) { const s = lastClose(mkt, ref); out.push(s); ref = s.close - 1; }
  return out;
}
const tzOff = (mkt: Market, ts: number) => { const p = localParts(marketTz(mkt), ts); return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - Math.floor(ts / MIN) * MIN; };
/** 서머타임 전환·조기 폐장·휴장 전후(평일 휴장이 바로 앞이나 뒤) 표시 */
function flags(mkt: Market, s: Session): string[] {
  const f: string[] = [];
  const sp = specialLabel(mkt, s.date);
  const [y, m, d] = s.date.split('-').map(Number);
  const def = mkt === 'US' ? 16 * 60 : 15 * 60 + 30;
  const p = localParts(marketTz(mkt), s.close);
  if (p.h * 60 + p.mi !== def) f.push(`마감 ${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}${sp ? `(${sp})` : ''}`);
  const prev = lastClose(mkt, s.open);
  if (tzOff(mkt, prev.close) !== tzOff(mkt, s.close)) f.push('서머타임 전환 직후');
  for (const dir of [-1, 1]) {
    const dt = new Date(Date.UTC(y, m - 1, d + dir));
    const wd = dt.getUTCDay();
    if (wd !== 0 && wd !== 6 && !sessionOn(mkt, dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())) f.push(dir < 0 ? '휴장 다음 날' : '휴장 전날');
  }
  return f;
}

// ── 수집 ──────────────────────────────────────────────────────────
const METHODS = ['cur', 'rec', 'bnT', 'iPre', 'iPoO', 'iPoC'] as const;
type Method = (typeof METHODS)[number];
const LABEL: Record<Method, string> = { cur: '지금 방식', rec: '실제 기록값', bnT: '체결가 직전', iPre: '지수가 직전 종가', iPoO: '지수가 직후 시가', iPoC: '지수가 직후 종가' };
interface Row { t: string; mkt: Market; date: string; close: number; flags: string[]; off: number | null; v: Partial<Record<Method, number>>; curSrc: string }

/** 원격 D1 closes(읽기 전용). 실패하면 빈 값 */
async function d1Rows(from: string): Promise<Map<string, number>> {
  const tick = [...US, ...KR].map((t) => `'${t}'`).join(',');
  const rows = await cached<{ t: string; date: string; px: number }[]>(`d1-${from}-${today}`, 'other', async () => {
    try {
      const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'weekendgap', '--remote', '-c', 'workers/cron/wrangler.toml', '--json',
        '--command', `SELECT t, date, px FROM closes WHERE t IN (${tick}) AND date >= '${from}'`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      return new Response(JSON.stringify(JSON.parse(out)[0]?.results ?? []));
    } catch { return new Response('[]', { status: 503 }); }
  });
  return new Map((rows ?? []).map((r) => [`${r.t}|${r.date}`, r.px]));
}
let D1: Map<string, number>;

async function collect(mkt: Market, list: string[]): Promise<{ rows: Row[]; ss: Session[] }> {
  const ss = sessions(mkt, DAYS);
  const from = ss.at(-1)!.date;
  const rows: Row[] = [];
  for (const t of list) {
    const st = byT.get(t)!;
    const bn = st.venues.find((v) => v.ex === 'bn')?.sym;
    const xyz = st.venues.find((v) => v.ex === 'hl' && v.dex === 'xyz')?.sym;
    const off = mkt === 'US' ? await nasdaq(t, from) : await naver(st.kind === 'index' ? 'KPI200' : st.code!);
    for (const s of ss) {
      const v: Row['v'] = {};
      if (bn) {
        const a = (await bnK('klines', bn, s)) ?? [];
        const b = (await bnK('indexPriceKlines', bn, s)) ?? [];
        const pre = (k: K[]) => k.find((x) => x[0] === s.close - MIN), post = (k: K[]) => k.find((x) => x[0] === s.close);
        if (pre(a)) v.bnT = +pre(a)![4];
        if (pre(b)) v.iPre = +pre(b)![4];
        if (post(b)) { v.iPoO = +post(b)![1]; v.iPoC = +post(b)![4]; }
      }
      let curSrc = 'bn';
      if (st.bm === 'bn') v.cur = v.bnT;
      else if (xyz) { const k = ((await hlC(xyz, s)) ?? []).filter((c) => c.t < s.close).at(-1); if (k) v.cur = +k.c; curSrc = 'hl'; }
      const rec = D1.get(`${t}|${s.date}`);
      if (rec) v.rec = rec;
      rows.push({ t, mkt, date: s.date, close: s.close, flags: flags(mkt, s), off: off[s.date] ?? null, v, curSrc });
    }
  }
  return { rows, ss };
}

// ── 환율(한국 마감 시각) ──────────────────────────────────────────
type FxSrc = 'ecbP' | 'mar' | 'c1530' | 'ecb' | 'upbit' | 'imp';
const FXS: FxSrc[] = ['ecbP', 'mar', 'c1530', 'ecb', 'upbit', 'imp'];
const FXL: Record<FxSrc, string> = { ecbP: '전 영업일 ECB(운영과 같음)', mar: '당일 매매기준율(ECOS·수출입은행 계열)', c1530: '원/달러 종가 15:30(ECOS)', ecb: '당일 ECB', upbit: '업비트 USDT 1분봉', imp: '공식÷달러 값 중앙값(환율 영향 제거)' };
async function fxFor(ss: Session[]): Promise<Record<string, Partial<Record<FxSrc, number>>>> {
  const out: Record<string, Partial<Record<FxSrc, number>>> = {};
  const from = new Date(Date.parse(ss.at(-1)!.date) - 7 * 86_400_000).toISOString().slice(0, 10);
  const ecb = await cached<{ rates: Record<string, { KRW: number }> }>(`ecb-${from}-${today}`, 'other', () => fetch(`https://api.frankfurter.dev/v1/${from}..${today}?base=USD&symbols=KRW`));
  const ecbDays = Object.keys(ecb?.rates ?? {}).sort();
  // ECOS: 키가 없으면 공개 sample 키(한 번에 10행까지) → 10행씩 나눠 받는다
  const ecosKey = process.env.ECOS_API_KEY || 'sample';
  const d0 = ss.at(-1)!.date.replaceAll('-', ''), d1 = ss[0].date.replaceAll('-', '');
  const ecos = async (stat: string, item: string) => {
    const out: Record<string, number> = {};
    for (let a = 1; a <= ss.length + 5; a += 10) {
      const j = await cached<{ StatisticSearch?: { row: { TIME: string; DATA_VALUE: string }[] } }>(`ecos-${stat}-${item}-${d0}-${d1}-${a}`, 'other', () =>
        fetch(`https://ecos.bok.or.kr/api/StatisticSearch/${ecosKey}/json/kr/${a}/${a + 9}/${stat}/D/${d0}/${d1}/${item}`));
      const rows = j?.StatisticSearch?.row ?? [];
      for (const r of rows) out[`${r.TIME.slice(0, 4)}-${r.TIME.slice(4, 6)}-${r.TIME.slice(6)}`] = Number(r.DATA_VALUE);
      if (rows.length < 10) break;
    }
    return out;
  };
  const mar = await ecos('731Y001', '0000001'), c1530 = await ecos('731Y003', '0000003');
  for (const s of ss) {
    const o: Partial<Record<FxSrc, number>> = {};
    const pd = ecbDays.filter((d) => d < s.date).at(-1);
    if (pd) o.ecbP = ecb!.rates[pd].KRW;
    if (mar[s.date]) o.mar = mar[s.date];
    if (c1530[s.date]) o.c1530 = c1530[s.date];
    const u = await cached<{ candle_date_time_utc: string; trade_price: number }[]>(`upbit-usdt-${s.close}`, 'other', () =>
      fetch(`https://api.upbit.com/v1/candles/minutes/1?market=KRW-USDT&to=${new Date(s.close).toISOString().slice(0, 19)}Z&count=2`));
    const uc = u?.find((x) => Date.parse(`${x.candle_date_time_utc}Z`) === s.close - MIN);
    if (uc) o.upbit = uc.trade_price;
    if (ecb?.rates?.[s.date]) o.ecb = ecb.rates[s.date].KRW;
    out[s.date] = o;
  }
  return out;
}

// ── 통계 ─────────────────────────────────────────────────────────
interface Stat { n: number; mean: number; max: number; exact: number }
function stat(xs: { err: number; exact: boolean }[]): Stat | null {
  if (!xs.length) return null;
  const a = xs.map((x) => Math.abs(x.err));
  return { n: xs.length, mean: a.reduce((p, z) => p + z, 0) / a.length, max: Math.max(...a), exact: xs.filter((x) => x.exact).length / xs.length };
}
const fmt = (s: Stat | null) => (s ? `${s.mean.toFixed(3)} / ${s.max.toFixed(3)} / ${Math.round(s.exact * 100)}%` : '—');
const median = (xs: number[]) => { const a = [...xs].sort((p, q) => p - q); return a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : NaN; };

const usErr = (r: Row, m: Method) => (r.off && r.v[m] ? { err: (r.v[m]! / r.off - 1) * 100, exact: Math.round(r.v[m]! * 100) === Math.round(r.off * 100) } : null);
/** 한국: 달러 값 × 환율 → KRX 호가 단위(지수는 소수 2자리) */
function krErr(r: Row, m: Method, fx: number | undefined) {
  if (!r.off || !r.v[m] || !fx) return null;
  const isIdx = byT.get(r.t)!.kind === 'index';
  // HL xyz:KR200은 코스피200 지수를 달러로 나눈 값이 아니라 포인트 그대로일 수 있다 → 크기로 판별
  const raw = isIdx && r.v[m]! > r.off / 10 ? r.v[m]! : r.v[m]! * fx;
  const w = isIdx ? Math.round(raw * 100) / 100 : krxRound(raw);
  return { err: (w / r.off - 1) * 100, exact: w === r.off };
}

// ── 실행 ─────────────────────────────────────────────────────────
D1 = await d1Rows(sessions('US', DAYS).at(-1)!.date);
const us = await collect('US', US);
const kr = await collect('KR', KR);
const fx = await fxFor(kr.ss);
// imp: 그날·방식별로 한국 주식(지수 제외)의 공식 종가 ÷ 달러 값 중앙값
const impBy: Record<string, Partial<Record<Method, number>>> = {};
for (const s of kr.ss) {
  impBy[s.date] = {};
  for (const m of METHODS) {
    const xs = kr.rows.filter((r) => r.date === s.date && r.off && r.v[m] && byT.get(r.t)!.kind !== 'index').map((r) => r.off! / r.v[m]!);
    if (xs.length >= 3) impBy[s.date][m] = median(xs);
  }
}
const fxOf = (r: Row, src: FxSrc, m: Method) => (src === 'imp' ? impBy[r.date][m] : fx[r.date]?.[src]);

const usStat = (rows: Row[], m: Method) => stat(rows.map((r) => usErr(r, m)).filter((x): x is NonNullable<typeof x> => !!x));
const krStat = (rows: Row[], m: Method, src: FxSrc) => stat(rows.map((r) => krErr(r, m, fxOf(r, src, m))).filter((x): x is NonNullable<typeof x> => !!x));

const L: string[] = [];
const d0 = us.ss.at(-1)!.date, d1 = us.ss[0].date;
L.push(`<!-- check:close 자동 구역: scripts/check-close-source.ts가 이 줄 아래를 다시 쓴다 -->`, '', `## 방식별 오차 실측 (${today}, 최근 ${DAYS}거래일)`, '');
L.push(`\`npm run check:close\` 결과. 칸 = **평균 |오차|% / 최대 |오차|% / 정확히 일치한 비율**. 공식 종가는 검증 출력에만 쓰고 화면·DB에 넣지 않는다.`, '');
L.push(`- ${METHODS.map((m) => `**${LABEL[m]}**`).join(' · ')}: 위 스크립트 머리말 정의. "지금 방식"은 종목의 bm(hl = HL xyz 체결 1분봉, bn = 바이낸스 체결 1분봉) 그대로`);
L.push(`- 미국 ${US.length}종목 ${d0} ~ ${d1}(공식 = Nasdaq 공개 일봉), 한국 ${KR.length}종목 ${kr.ss.at(-1)!.date} ~ ${kr.ss[0].date}(공식 = 네이버 차트 일봉, 검증 전용)`);
L.push(`- 일치: 미국 = 센트 단위 같음, 한국 = 원화 환산 후 KRX 호가 단위 반올림 값이 같음(지수는 소수 2자리)`);
L.push(`- 이번 실행의 외부 호출 ${calls}회(캐시 재사용 ${hits}회, 캐시 .cache/close-check/)`, '');

L.push('### 미국 — 전체', '', `| 방식 | 표본 | 평균 / 최대 / 일치 |`, '|---|---|---|');
for (const m of METHODS) { const s = usStat(us.rows, m); L.push(`| ${LABEL[m]} | ${s?.n ?? 0} | ${fmt(s)} |`); }
const usPlain = us.rows.filter((r) => !r.flags.length);
L.push('', `특수일 제외(${usPlain.length}표본): ${METHODS.map((m) => `${LABEL[m]} ${fmt(usStat(usPlain, m))}`).join(' · ')}`, '');
L.push('### 미국 — 종목별', '', `| 종목 | 종류·bm | ${METHODS.map((m) => LABEL[m]).join(' | ')} |`, `|---|---|${METHODS.map(() => '---|').join('')}`);
for (const t of US) { const rs = us.rows.filter((r) => r.t === t); L.push(`| ${t} | ${byT.get(t)!.kind}·${byT.get(t)!.bm} | ${METHODS.map((m) => fmt(usStat(rs, m))).join(' | ')} |`); }

// 같은 표본 비교: 지금 방식·지수가 세 값이 모두 있는 행만(HL 1분봉 보관 기간 때문에 bm=hl은 최근 며칠)
const PAIR: Method[] = ['cur', 'iPre', 'iPoO', 'iPoC'];
const full = (r: Row) => PAIR.every((m) => r.v[m] !== undefined) && r.off;
const recFull = (r: Row) => full(r) && r.v.rec !== undefined;
L.push('', '### 같은 표본 비교(지금 방식과 지수가가 모두 있는 행만)', '', `| 묶음 | 표본 | ${PAIR.map((m) => LABEL[m]).join(' | ')} |`, `|---|---|${PAIR.map(() => '---|').join('')}`);
const groups: [string, Row[], (r: Row[], m: Method) => Stat | null][] = [
  ['미국 bm=hl(HL xyz 체결)', us.rows.filter((r) => r.curSrc === 'hl' && full(r)), usStat],
  ['미국 bm=bn(바이낸스 체결)', us.rows.filter((r) => r.curSrc === 'bn' && full(r)), usStat],
  ['한국 bm=hl · 전 영업일 ECB', kr.rows.filter((r) => r.curSrc === 'hl' && full(r)), (r, m) => krStat(r, m, 'ecbP')],
  ['한국 bm=bn · 전 영업일 ECB', kr.rows.filter((r) => r.curSrc === 'bn' && full(r)), (r, m) => krStat(r, m, 'ecbP')],
  ['한국 bm=hl · 환율 영향 제거', kr.rows.filter((r) => r.curSrc === 'hl' && full(r)), (r, m) => krStat(r, m, 'imp')],
  ['한국 bm=bn · 환율 영향 제거', kr.rows.filter((r) => r.curSrc === 'bn' && full(r)), (r, m) => krStat(r, m, 'imp')],
];
for (const [name, rs, f] of groups) L.push(`| ${name} | ${rs.length} | ${PAIR.map((m) => fmt(f(rs, m))).join(' | ')} |`);
const usRec = us.rows.filter(recFull);
L.push('', `실제 기록값(D1)이 있는 미국 표본 ${usRec.length}개: ${(['rec', ...PAIR] as Method[]).map((m) => `${LABEL[m]} ${fmt(usStat(usRec, m))}`).join(' · ')}`);
L.push('', '### 한국 — 환율 출처별 전체(원화 환산)', '', `| 환율 \\ 방식 | ${METHODS.map((m) => LABEL[m]).join(' | ')} |`, `|---|${METHODS.map(() => '---|').join('')}`);
for (const src of FXS) L.push(`| ${FXL[src]} | ${METHODS.map((m) => fmt(krStat(kr.rows, m, src))).join(' | ')} |`);
L.push('', '### 한국 — 종목별(환율 = 전 영업일 ECB(운영과 같음) / 괄호 = 환율 영향 제거)', '', `| 종목 | 종류·bm | ${METHODS.map((m) => LABEL[m]).join(' | ')} |`, `|---|---|${METHODS.map(() => '---|').join('')}`);
for (const t of KR) { const rs = kr.rows.filter((r) => r.t === t); L.push(`| ${t} | ${byT.get(t)!.kind}·${byT.get(t)!.bm} | ${METHODS.map((m) => `${fmt(krStat(rs, m, 'ecbP'))} (${fmt(krStat(rs, m, 'imp'))})`).join(' | ')} |`); }
L.push('', '### 한국 — 날짜별 환율(원/달러, 마감 직전 1분)', '', `| 날짜 | 전 영업일 ECB | 매매기준율 | 종가 15:30 | 업비트 USDT | 당일 ECB | 공식÷지수가 직후 종가(중앙값) |`, '|---|---|---|---|---|---|---|');
for (const s of kr.ss) { const f = fx[s.date] ?? {}; L.push(`| ${s.date} | ${f.ecbP?.toFixed(2) ?? '—'} | ${f.mar?.toFixed(2) ?? '—'} | ${f.c1530?.toFixed(2) ?? '—'} | ${f.upbit?.toFixed(2) ?? '—'} | ${f.ecb?.toFixed(2) ?? '—'} | ${impBy[s.date].iPoC?.toFixed(2) ?? '—'} |`); }

L.push('', '### 특수일 표본', '');
const flagged = [...us.rows, ...kr.rows].filter((r) => r.flags.length);
const fd = [...new Map(flagged.map((r) => [`${r.mkt}|${r.date}`, r])).values()];
if (!fd.length) L.push('- 표본 기간에 서머타임 전환·조기 폐장·휴장 전후 없음');
for (const x of fd) {
  const rs = flagged.filter((r) => r.mkt === x.mkt && r.date === x.date);
  const st = (m: Method) => (x.mkt === 'US' ? usStat(rs, m) : krStat(rs, m, 'ecbP'));
  L.push(`- ${x.mkt} ${x.date} (${x.flags.join(', ')}): ${METHODS.map((m) => `${LABEL[m]} ${fmt(st(m))}`).join(' · ')}`);
}
if (!fd.some((x) => x.flags.some((f) => f.includes('서머타임')))) L.push('- 서머타임 전환일은 표본 기간 밖(다음 전환: 2027-03-14)');

L.push('', '### 하이퍼리퀴드 오라클(oraclePx)', '');
L.push('- 과거 기록 API가 없다(candleSnapshot은 체결가만). 마감 순간 oraclePx는 그 시각에 metaAndAssetCtxs를 받아 둔 기록이 있어야 비교할 수 있는데, D1 closes에 `hl:oracle` 기록이 없어 **이번 검증에서는 비교 불가**.');
L.push(`- HL이 메인인 종목(bm=hl)의 지금 방식(HL xyz 체결 1분봉)은 위 "지금 방식" 칸에 포함(미국 ${US.filter((t) => byT.get(t)!.bm === 'hl').length}종목·한국 ${KR.filter((t) => byT.get(t)!.bm === 'hl').length}종목).`);

L.push('', '### 표본 원자료', '', '<details><summary>종목·날짜별 값(달러, 공식 종가는 현지 통화)</summary>', '', `| 종목 | 날짜 | 공식 | ${METHODS.map((m) => LABEL[m]).join(' | ')} | 표시 |`, `|---|---|---|${METHODS.map(() => '---|').join('')}---|`);
for (const r of [...us.rows, ...kr.rows]) L.push(`| ${r.t} | ${r.date} | ${r.off ?? '—'} | ${METHODS.map((m) => r.v[m] ?? '—').join(' | ')} | ${r.flags.join(', ')} |`);
L.push('', '</details>', '');

// ⓘ "실측 오차" 데이터(src/lib/base-err.ts가 빌드 때 읽음): 지금 방식(cur)의 공식 종가 대비 평균 |오차|.
// 한국은 운영 환율(전 영업일 ECB)로 원화 환산 후. 공식 종가 값 자체는 저장하지 않는다
{
  const errs = [
    ...us.rows.map((r) => ({ r, e: usErr(r, 'cur') })),
    ...kr.rows.map((r) => ({ r, e: krErr(r, 'cur', fxOf(r, 'ecbP', 'cur')) })),
  ].filter((x): x is { r: Row; e: { err: number; exact: boolean } } => !!x.e);
  const groupOf = (r: Row) => (r.mkt === 'KR' ? 'KR' : `US:${byT.get(r.t)!.bm}`);
  const agg = (xs: typeof errs) => ({ n: xs.length, days: new Set(xs.map((x) => x.r.date)).size, mean: +(xs.reduce((p, x) => p + Math.abs(x.e.err), 0) / xs.length).toFixed(4) });
  const groups: Record<string, ReturnType<typeof agg>> = {};
  for (const g of [...new Set(errs.map((x) => groupOf(x.r)))].sort()) groups[g] = agg(errs.filter((x) => groupOf(x.r) === g));
  const tickers: Record<string, ReturnType<typeof agg>> = {};
  for (const t of [...US, ...KR]) { const xs = errs.filter((x) => x.r.t === t); if (xs.length) tickers[t] = agg(xs); }
  fs.writeFileSync('data/close-check.json', `${JSON.stringify({
    _note: 'npm run check:close가 만든 기준가 실측 오차(지금 방식, 공식 종가 대비 평균 |오차|%, 한국은 운영 환율 환산). 공식 종가 값은 저장하지 않는다',
    date: today, groups, tickers,
  }, null, 1)}\n`);
}

const DOC = 'docs/close-source-check.md';
const prev = fs.existsSync(DOC) ? fs.readFileSync(DOC, 'utf8') : '';
const cut = prev.indexOf('<!-- check:close');
fs.writeFileSync(DOC, `${(cut >= 0 ? prev.slice(0, cut) : `${prev.trimEnd()}\n\n`)}${L.join('\n')}`);
console.log(L.slice(0, L.indexOf('### 표본 원자료')).join('\n'));
console.log(`\n호출 ${calls}회, 캐시 ${hits}회 → ${DOC}, data/close-check.json`);
