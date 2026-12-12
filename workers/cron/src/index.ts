// WeekendGap cron Worker — main push 시 Workers Builds가 배포(npm run cron:ci: D1 마이그레이션 → 배포)
// (5분마다, 2026-12: 1분이 꼭 필요한 작업이 없어 되돌림. 모든 시각 창이 5분 경계에 맞는다)
// KV 쓰기는 값이 바뀔 때만(무료 한도 1,000회/일): fx·base·hl:coins·hl:new. venues 캐시는 6시간 TTL
//  (2026-12: 서버가 HTML 가격을 바꾸던 D1 live 기록은 없앴다. 가격은 브라우저가 WebSocket으로만 받는다)
//  1) 기준가 추정: 실험(data/base-experiment.json)으로 채택한 HL 1분봉(미국 16:00, 한국 15:35) → D1 closes(provisional).
//     Binance 체결가 방식 종목은 서버가 Binance에 막혀(403/451) 기록하지 않고 방문자 브라우저가 계산한다
//  2) 정확도: 휴장 후 첫 거래일 개장 전 추정값(est) = HL 체결가 1분봉 종가(미국 개장 5분 전, 한국 08:59 — 화면 원화가·등락률 스냅샷도),
//     비교값(open) = 미국 개장 5분 후 oraclePx, 한국 개장 직후 체결가 1분봉(09:00~09:01) 종가(공식 시초가는 쓸 수 있는 데이터가 없음) → D1 predictions(basis='regular')
//     미국·한국 모두 정규장 개장 기준(미국 09:35 ET = 23:35 KST·서머타임 22:35). 2026-12-07에 잠시 쓴 '주간거래 시작 5분 후'(basis='day')는
//     HIP-3 오라클의 야간 반영 여부를 종목별로 확인하기 전까지 중단(기록이 있으면 별도 표시·평균 제외). 비교 값은 공식 체결가가 아니다
//  3) 환율: 10분마다 → KV 'fx'(값이 바뀔 때만 쓰기, 로그는 매번 한 줄: 출처·값)
//  1b) 공식 종가: 폐장 30분 뒤(미국 16:30 ET)부터 다음 개장 전까지 매 실행마다 EOD 공급자에서 아직 못 받은 종목을 받아
//      'official'로 덮어쓴다(실패하면 다음 실행에서 재시도). 끝까지 못 받으면 1)의 임시 값이 '임시 기준가'로 남는다.
//  4) 신규 상장(5분마다): HL xyz·io·para meta를 KV의 이전 집합과 비교(바뀔 때만 KV 쓰기). 새 주식 코인은 KV 'hl:new'에 기록 →
//     동적 라우트가 즉시 실시간 페이지로, Deploy Hook으로 다음 빌드 때 정적 페이지로 승격(종목당 하루 1회).
//     Binance는 Workers에서 막혀(403) 브라우저 크라우드 보고(/api/listing/report)로 감지한다
// 기록이 바뀌면 KV 'base'(Pages Function /api/base가 그대로 돌려주는 JSON)를 다시 만든다.
// 거래 시간은 사이트와 같은 src/lib/market.ts로 판단한다(서머타임·휴장일·지연 개장 포함).
import { isFirstDayAfterBreak, lastClose, localParts, marketTz, nextSession, sessionOn, type Market, type Session } from '../../../src/lib/market';
import classify from '../../../data/classify.json';
import { officialClose, type EodProvider } from '../../../src/lib/eod';
import { fetchBaseApprox, baseAt, type BaseMethod } from '../../../src/lib/base';
import bundledUniverse from '../../../data/universe.json';
import { fetchKrw } from '../../../src/lib/fx-fetch';
import { popularRank, kstDate } from '../../../src/lib/popular';
import { DEFAULT_WATCH } from '../../../src/lib/watchlist';
import type { FxInfo } from '../../../src/lib/fx';
import { moveOf, krxRound, rateFor } from '../../../src/lib/format';
export { Presence } from './presence';

interface Env {
  DB: D1Database;
  KV: KVNamespace;
  SITE_ORIGIN: string;
  PAGES_DEPLOY_HOOK?: string;
  EOD_PROVIDER?: string; // 'tiingo'
  EOD_API_KEY?: string; // secret: wrangler secret put EOD_API_KEY
  DEV_RUN?: string; // 로컬 점검용: wrangler dev --var DEV_RUN:1 일 때만 /__run 허용
  PRESENCE: DurableObjectNamespace; // 실시간 접속 세기(src/presence.ts)
}
interface Venue { ex: 'hl' | 'bn'; dex?: string; sym: string }
interface Stock { t: string; mkt: Market; lst?: Market; kind?: string; head?: string; bm?: BaseMethod; lev?: 0 | 1; venues: Venue[] }

const MIN = 60_000;
const HL = 'https://api.hyperliquid.xyz/info';

async function hl<T>(body: object): Promise<T> {
  const r = await fetch(HL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`HL ${r.status}`);
  return r.json() as Promise<T>;
}

/** 종목·거래소 목록: 사이트의 /venues.json(매 배포 최신) → 실패 시 Worker 번들에 든 universe */
async function stocks(env: Env): Promise<Stock[]> {
  const cached = await env.KV.get<Stock[]>('venues', 'json');
  if (cached) return cached;
  try {
    const r = await fetch(`${env.SITE_ORIGIN}/venues.json`);
    if (r.ok) {
      const xs = (await r.json()) as Stock[];
      await env.KV.put('venues', JSON.stringify(xs), { expirationTtl: 21_600 }); // 6시간(쓰기 하루 4회)
      return xs;
    }
  } catch { /* 번들 사용 */ }
  return (bundledUniverse as unknown as { stocks: Stock[] }).stocks;
}

interface Ctx { mark: number; oracle: number; vol: number }
/** HL: 필요한 dex의 마크·오라클·거래대금 */
async function hlCtx(dexes: string[]): Promise<Map<string, Ctx>> {
  const out = new Map<string, Ctx>();
  for (const dex of dexes) {
    const [meta, ctxs] = await hl<[{ universe: { name: string; isDelisted?: boolean }[] }, { markPx: string; oraclePx: string; dayNtlVlm: string }[]]>({ type: 'metaAndAssetCtxs', dex });
    meta.universe.forEach((a: { name: string; isDelisted?: boolean }, i: number) => {
      if (!a.isDelisted && ctxs[i]) out.set(a.name, { mark: Number(ctxs[i].markPx), oracle: Number(ctxs[i].oraclePx), vol: Number(ctxs[i].dayNtlVlm) });
    });
  }
  return out;
}

/** Binance: Cloudflare Workers 외부 요청은 실행 위치와 무관하게 403으로 막힌다(2026-12-06 실측) → 빈 맵 */
async function bnCtx(): Promise<Map<string, Ctx>> {
  const out = new Map<string, Ctx>();
  try {
    const [p, t] = await Promise.all([
      fetch('https://fapi.binance.com/fapi/v1/premiumIndex').then((r) => (r.ok ? r.json() : [])),
      fetch('https://fapi.binance.com/fapi/v1/ticker/24hr').then((r) => (r.ok ? r.json() : [])),
    ]) as [{ symbol: string; markPrice: string; indexPrice: string }[], { symbol: string; quoteVolume: string }[]];
    const vol = new Map(t.map((x) => [x.symbol, Number(x.quoteVolume)]));
    for (const x of p) out.set(x.symbol, { mark: Number(x.markPrice), oracle: Number(x.indexPrice), vol: vol.get(x.symbol) ?? 0 });
  } catch { /* 무시 */ }
  return out;
}

async function contexts(list: Stock[]) {
  const dexes = [...new Set(list.flatMap((s) => s.venues.filter((v) => v.ex === 'hl').map((v) => v.dex!)))];
  const needBn = list.some((s) => s.venues.some((v) => v.ex === 'bn'));
  const [h, b] = await Promise.all([hlCtx(dexes), needBn ? bnCtx() : Promise.resolve(new Map<string, Ctx>())]);
  return (v: Venue) => (v.ex === 'hl' ? h.get(v.sym) : b.get(v.sym));
}

/** "공식에 가장 가까운" 가격: 거래대금이 가장 큰 HL 코인의 oraclePx → 없으면 Binance indexPrice */
function oracleOf(s: Stock, ctx: (v: Venue) => Ctx | undefined): { px: number; src: string } | null {
  const hlv = s.venues.filter((v) => v.ex === 'hl').map((v) => ({ v, c: ctx(v) })).filter((x) => x.c && x.c.oracle > 0)
    .sort((a, b) => b.c!.vol - a.c!.vol)[0];
  if (hlv) return { px: hlv.c!.oracle, src: `hl:oracle:${hlv.v.sym}` };
  const bnv = s.venues.filter((v) => v.ex === 'bn').map((v) => ({ v, c: ctx(v) })).find((x) => x.c && x.c.oracle > 0);
  return bnv ? { px: bnv.c!.oracle, src: `bn:index:${bnv.v.sym}` } : null;
}

const todaySession = (mkt: Market, now: number): Session | null => {
  const l = localParts(marketTz(mkt), now);
  return sessionOn(mkt, l.y, l.m, l.d);
};

/** 대체 기준가에 쓰는 하이퍼리퀴드 dex(우선순위 순) */
const FB_DEXES = ['xyz', 'io', 'para'];

/** 기준가 추정(HL 1분봉 방식 종목 + 바이낸스 방식 종목의 HL 대체값). 이미 공식 종가가 있으면 건드리지 않는다(INSERT OR IGNORE) */
async function recordCloses(env: Env, mkt: Market, s: Session, list: Stock[]) {
  // fx: 기록 시점(마감 직후) 환율을 기준가와 함께 고정(한국 상장 종목 원화 = px × fx)
  const stmt = env.DB.prepare("INSERT OR IGNORE INTO closes (t, mkt, date, ts, px, src, kind, fetched_ts, fx) VALUES (?, ?, ?, ?, ?, ?, 'provisional', ?, ?)");
  const fbStmt = env.DB.prepare("INSERT OR IGNORE INTO closes (t, mkt, date, ts, px, src, kind, fetched_ts, fx) VALUES (?, ?, ?, ?, ?, ?, 'fallback', ?, ?)");
  const fxr = (await env.KV.get<FxInfo>('fx', 'json'))?.rate ?? null;
  const done = new Set((await env.DB.prepare('SELECT t FROM closes WHERE date = ? AND mkt = ?').bind(s.date, mkt).all<{ t: string }>()).results.map((r) => r.t));
  const now = Date.now();
  const batch: D1PreparedStatement[] = [];
  // 하위 요청 한도(무료 50) 안에서: 실행당 최대 40종목, 남은 종목은 다음 실행에서.
  // 지수(S&P500·나스닥100·코스피200)를 먼저: 2026-12-08 S&P500(목록 81번째)이 3번째 실행 몫이었다가 실패 재시도에 밀려 15분 창 안에 기록되지 않았다
  const todo = list.filter((x) => x.bm !== 'bn' && !done.has(x.t)).sort((a, b) => Number(b.kind === 'index') - Number(a.kind === 'index'));
  // 대체 기준가(kind='fallback'): 바이낸스 방식 종목은 크라우드 확정(IP 2곳) 전까지 서버 값이 없다.
  //  하이퍼리퀴드(xyz·io·para)에도 같은 종목이 있으면 마감 시각 HL 1분봉으로 임시 기준가를 둔다("추정"으로 표시).
  //  크라우드 확정값은 이 행을 덮어쓰고(functions/api/base/submit.ts), 공식 종가는 모든 행을 덮어쓴다.
  //  HL 방식(지수 먼저)을 다 처리한 뒤 남은 하위 요청 몫(실행당 40)으로만 시도한다
  const fb = mkt !== 'US' ? [] : list.filter((x) => x.bm === 'bn' && !done.has(x.t) && x.venues.some((v) => v.ex === 'hl' && FB_DEXES.includes(v.dex ?? '')));
  const plan = [...todo.map((x) => ({ x, fb: false })), ...fb.map((x) => ({ x, fb: true }))].slice(0, 40);
  for (const { x, fb: isFb } of plan) {
    try {
      // 대체: xyz → io → para 순으로 한 곳(hlx = 거래대금 순 선택이라 vol에 우선순위를 넣는다)
      const r = isFb
        ? await fetchBaseApprox(mkt, 'hlx', x.venues.filter((v) => v.ex === 'hl' && FB_DEXES.includes(v.dex ?? '')).map((v) => ({ ...v, vol: FB_DEXES.length - FB_DEXES.indexOf(v.dex!) })), s.close, (body) => hl(body))
        : await fetchBaseApprox(mkt, x.bm ?? 'hl', x.venues, s.close, (body) => hl(body));
      if (r) batch.push((isFb ? fbStmt : stmt).bind(x.t, mkt, s.date, s.close, r.px, r.src, now, fxr));
    } catch (e) { console.error(`base ${x.t}: ${(e as Error).message}`); }
  }
  if (batch.length) await env.DB.batch(batch);
  return batch.length;
}

/**
 * 공식 종가 수집(재시도 포함). Worker 무료 플랜의 하위 요청 한도(50)를 넘지 않도록 실행당 최대 40종목.
 * 지수(나스닥100·S&P500)는 주식 EOD 공급자가 다루지 않으므로 임시 값으로 남는다.
 */
const OFFICIAL_PER_RUN = 40;
async function recordOfficialCloses(env: Env, mkt: Market, s: Session, list: Stock[]) {
  const provider = env.EOD_PROVIDER as EodProvider | undefined;
  if (!provider || !env.EOD_API_KEY || mkt !== 'US') return 0; // 현재 공급자는 미국 상장 종목만
  const done = await env.DB.prepare("SELECT t FROM closes WHERE date = ? AND mkt = ? AND kind = 'official'").bind(s.date, mkt).all<{ t: string }>();
  const have = new Set(done.results.map((r) => r.t));
  const todo = list.filter((x) => x.kind !== 'index' && !have.has(x.t)).slice(0, OFFICIAL_PER_RUN);
  const stmt = env.DB.prepare(
    "INSERT INTO closes (t, mkt, date, ts, px, src, kind, fetched_ts) VALUES (?, ?, ?, ?, ?, ?, 'official', ?) "
    + "ON CONFLICT (t, date) DO UPDATE SET px = excluded.px, src = excluded.src, kind = 'official', fetched_ts = excluded.fetched_ts",
  );
  const now = Date.now();
  const batch: D1PreparedStatement[] = [];
  for (const x of todo) {
    try {
      const r = await officialClose(provider, env.EOD_API_KEY, x.t, s.date);
      if (r) batch.push(stmt.bind(x.t, mkt, s.date, s.close, r.px, `eod:${provider}`, now));
    } catch (e) {
      console.error(`official close ${x.t}: ${(e as Error).message}`); // 다음 실행에서 재시도
    }
  }
  if (batch.length) await env.DB.batch(batch);
  // 이 거래일의 공식 종가가 다 모이면 한 번 재배포해 정적 HTML 기준가도 공식 값으로 바꾼다
  const need = list.filter((x) => x.kind !== 'index').length;
  if (batch.length && have.size + batch.length >= need && env.PAGES_DEPLOY_HOOK && !(await env.KV.get(`hook:official:${mkt}:${s.date}`))) {
    await env.KV.put(`hook:official:${mkt}:${s.date}`, '1', { expirationTtl: 7 * 86_400 });
    await fetch(env.PAGES_DEPLOY_HOOK, { method: 'POST' });
  }
  return batch.length;
}

/** 개장 전 추정값 시각: 미국 개장 5분 전, 한국 08:59(개장 1분 전 화면 표시값) */
const estAtOf = (mkt: Market, open: number) => open - (mkt === 'KR' ? 1 : 5) * MIN;
const EST_PER_RUN = 25; // 하위 요청 한도(무료 50) 안에서(같은 실행의 신규 상장·환율·오라클 조회 몫을 남긴다)

/**
 * 주말 예상가 = 개장 전 추정 시각(estAtOf)의 헤드라인 체결가 1분봉 종가(그 시각 전 마지막 봉). 헤드라인이 Binance면 서버가 볼 수 없어
 * HL(xyz 우선, 거래대금 순) 체결가로 기록하고 est_src에 남긴다(Binance REST 호출 없음).
 * 한국 상장: 08:59 화면 표시값 스냅샷(원화 = 기준가 고정 환율 × 체결가 → KRX 호가 단위, 등락률 = move() 결과)과
 *   비교값 = 개장 직후 체결가 1분봉(09:00~09:01) 종가(공식 시초가는 쓸 수 있는 데이터가 없어 대체, 정확도 기록 페이지에 한계 명시)
 */
async function recordEstimates(env: Env, mkt: Market, s: Session, list: Stock[], basis: string) {
  const done = new Set((await env.DB.prepare('SELECT t FROM predictions WHERE date = ? AND mkt = ? AND est IS NOT NULL').bind(s.date, mkt).all<{ t: string }>()).results.map((r) => r.t));
  const todo = list.filter((x) => !done.has(x.t)).slice(0, EST_PER_RUN);
  if (!todo.length) return;
  const ctx = await contexts(todo);
  // 직전 정규장 종가 = 개장 전 가장 최근 closes(+ 기준 시점 고정 환율)
  const bases = await env.DB.prepare('SELECT t, px, fx FROM closes c WHERE mkt = ? AND ts = (SELECT MAX(ts) FROM closes WHERE t = c.t AND ts < ?)')
    .bind(mkt, lastClose(mkt, s.open).close + 1).all<{ t: string; px: number; fx: number | null }>();
  const base = new Map(bases.results.map((r) => [r.t, r]));
  const curFx = (await env.KV.get<FxInfo>('fx', 'json'))?.rate ?? 0;
  const estAt = estAtOf(mkt, s.open), openAt = s.open + MIN;
  const stmt = env.DB.prepare(
    'INSERT INTO predictions (t, mkt, date, base, est, est_ts, est_src, basis, est_krw, est_pct, kind, open, open_ts, open_src) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) '
    + 'ON CONFLICT (t, date) DO UPDATE SET base = excluded.base, est = excluded.est, est_ts = excluded.est_ts, est_src = excluded.est_src, est_krw = excluded.est_krw, est_pct = excluded.est_pct, kind = excluded.kind, '
    + 'open = COALESCE(predictions.open, excluded.open), open_ts = COALESCE(predictions.open_ts, excluded.open_ts), open_src = COALESCE(predictions.open_src, excluded.open_src) WHERE predictions.est IS NULL',
  );
  const batch: D1PreparedStatement[] = [];
  for (const x of todo) {
    const head = x.venues.find((v) => v.sym === x.head && v.ex === 'hl');
    const alt = x.venues.filter((v) => v.ex === 'hl').sort((a, b) => (a.dex === 'xyz' ? -1 : b.dex === 'xyz' ? 1 : (ctx(b)?.vol ?? 0) - (ctx(a)?.vol ?? 0)))[0];
    const v = head ?? alt;
    if (!v) continue;
    try {
      const end = mkt === 'KR' ? openAt : estAt;
      const k = await hl<{ t: number; c: string }[]>({ type: 'candleSnapshot', req: { coin: v.sym, interval: '1m', startTime: estAt - 10 * MIN, endTime: end - 1 } });
      const ec = k.filter((c) => c.t < estAt).at(-1);
      if (!ec) continue;
      const est = Number(ec.c);
      const b = base.get(x.t);
      const lst = x.lst ?? x.mkt;
      let krwv: number | null = null, pct: number | null = null;
      if (b?.px) {
        const r = rateFor(lst, curFx, b.fx);
        pct = moveOf(x.kind ?? 'stock', lst, est, b.px, r).r; // 화면과 같은 계산(표시값 기준)
        if (lst === 'KR' && x.kind !== 'index' && r > 0) krwv = krxRound(est * r);
      }
      let open: number | null = null, openSrc: string | null = null;
      if (mkt === 'KR') {
        const oc = k.find((c) => c.t >= s.open && c.t < openAt);
        if (oc) { open = Number(oc.c); openSrc = `hl:trade1m:${v.sym}`; }
      }
      batch.push(stmt.bind(x.t, mkt, s.date, b?.px ?? null, est, estAt, `hl:trade1m:${v.sym}${head ? '' : ':alt'}`, basis, krwv, pct, x.kind ?? null, open, open ? openAt : null, openSrc));
    } catch (e) { console.error(`est ${x.t}: ${(e as Error).message}`); }
  }
  if (batch.length) await env.DB.batch(batch);
}

/** 미국 비교값: 개장 5분 후 oraclePx(공식 체결가 아님). 추정값 행보다 먼저 와도 기록되게 upsert */
async function recordOpens(env: Env, mkt: Market, s: Session, list: Stock[], basis: string) {
  const ctx = await contexts(list);
  const now = Date.now();
  const stmt = env.DB.prepare('INSERT INTO predictions (t, mkt, date, open, open_ts, open_src, basis, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?) '
    + 'ON CONFLICT (t, date) DO UPDATE SET open = excluded.open, open_ts = excluded.open_ts, open_src = excluded.open_src WHERE predictions.open IS NULL');
  const batch = list.flatMap((x) => {
    const o = oracleOf(x, ctx);
    return o ? [stmt.bind(x.t, mkt, s.date, o.px, now, o.src, basis, x.kind ?? null)] : [];
  });
  if (batch.length) await env.DB.batch(batch);
}

/** 환율(src/lib/fx.ts 참고): 하이퍼리퀴드 xyz:KRW 오라클(상장 시) → ECB(Frankfurter) → Upbit KRW-USDT(김프 포함, 라벨 구분) */
async function refreshFx(env: Env) {
  const fx = await fetchKrw((u) => fetch(u).then((r) => r.json()), (body) => hl(body));
  // 값(환율·출처)이 바뀔 때만 쓴다(KV 무료 쓰기 한도). 갱신 시각만 바뀐 경우는 쓰지 않는다. 로그는 매번 한 줄
  const cur = await env.KV.get<FxInfo>('fx', 'json');
  const same = !!cur && cur.rate === fx.rate && cur.src === fx.src;
  console.log(`fx ${fx.src} ${fx.rate}${same ? ' (같음, KV 쓰기 없음)' : cur ? ` (이전 ${cur.src} ${cur.rate})` : ''}`);
  if (same) return false;
  await env.KV.put('fx', JSON.stringify(fx));
  return true;
}

/** /api/base 응답을 미리 만들어 KV에 둔다: 종목별 가장 최근 종가 + 환율 */
async function rebuildBase(env: Env) {
  const rows = await env.DB.prepare('SELECT t, px, ts, kind, src, fx FROM closes c WHERE ts = (SELECT MAX(ts) FROM closes WHERE t = c.t)')
    .all<{ t: string; px: number; ts: number; kind: string; src: string; fx: number | null }>();
  const fx = await env.KV.get('fx', 'json');
  // fx: 기준 시점 고정 환율(한국 상장 종목 FX 중립, 없으면 생략 → 화면은 지금 환율)
  const base = Object.fromEntries(rows.results.map((r) => [r.t, { px: r.px, ts: r.ts, kind: r.kind, src: r.src, ...(r.fx ? { fx: r.fx } : {}) }]));
  // 내용(fx·base)이 바뀔 때만 쓴다
  const cur = await env.KV.get<{ fx: unknown; base: unknown }>('base', 'json');
  if (cur && JSON.stringify({ fx: cur.fx, base: cur.base }) === JSON.stringify({ fx, base })) return;
  await env.KV.put('base', JSON.stringify({ fx, base, updated: Date.now() }));
}

/** 신규 상장 감지(5분마다): HL xyz·io·para의 상장 코인 집합이 바뀌었을 때만 KV를 쓴다(무료 쓰기 한도 보호) */
const LISTING_DEXES = ['xyz', 'io', 'para'];
async function checkListings(env: Env, all: Stock[]) {
  const now: string[] = [];
  for (const dex of LISTING_DEXES) {
    const [meta] = await hl<[{ universe: { name: string; isDelisted?: boolean }[] }]>({ type: 'metaAndAssetCtxs', dex });
    meta.universe.filter((a) => !a.isDelisted).forEach((a) => now.push(a.name));
  }
  now.sort();
  const prev = (await env.KV.get<string[]>('hl:coins', 'json')) ?? [];
  if (prev.join(',') === now.join(',')) return [];
  await env.KV.put('hl:coins', JSON.stringify(now));
  if (!prev.length) return []; // 첫 실행은 기준선만
  const known = new Set(all.flatMap((x) => x.venues.map((v) => v.sym)));
  const excl = new Set<string>((classify as any).exclude.list);
  const cand = now.filter((c) => !prev.includes(c) && !known.has(c) && !excl.has(c.split(':')[1]));
  if (!cand.length) return [];
  // 주식 확인: SEC 상장 목록(사이트 /all-symbols.json)에 있는 미국 티커만. 후보가 있을 때만 받는다
  let us = new Set<string>();
  try {
    const r = await fetch(`${env.SITE_ORIGIN}/all-symbols.json`);
    us = new Set(((await r.json()) as [string, string, string, string][]).filter((x) => x[3] === 'US').map((x) => x[0]));
  } catch { return []; }
  const hn = (await env.KV.get<Record<string, { dex: string; sym: string }[]>>('hl:new', 'json')) ?? {};
  const fresh: string[] = [];
  for (const c of cand) {
    const [dex, t] = c.split(':');
    if (!us.has(t)) continue;
    (hn[t] ??= []).some((x) => x.sym === c) || hn[t].push({ dex, sym: c });
    fresh.push(c);
  }
  // 정적 페이지가 생긴(universe에 들어간) 종목은 지운다
  for (const t of Object.keys(hn)) if (all.some((x) => x.t === t)) delete hn[t];
  await env.KV.put('hl:new', JSON.stringify(hn));
  if (fresh.length && env.PAGES_DEPLOY_HOOK && !(await env.KV.get(`hook:new:${new Date().toISOString().slice(0, 10)}:${fresh.join(',')}`))) {
    await env.KV.put(`hook:new:${new Date().toISOString().slice(0, 10)}:${fresh.join(',')}`, '1', { expirationTtl: 86_400 });
    await fetch(env.PAGES_DEPLOY_HOOK, { method: 'POST' });
  }
  return fresh;
}

/** WebSocket 연결 실패율(오늘, UTC): 5%를 넘으면 경고 로그 → README "중계 서버 전환 검토" 참고 */
async function checkWsHealth(env: Env, now: number) {
  // ws_daily: 방문 10% 표본의 합계(하루 1행). 표본 시도 10회 이상일 때만 판단
  const date = new Date(now).toISOString().slice(0, 10);
  const r = await env.DB.prepare('SELECT * FROM ws_daily WHERE date = ?').bind(date).first<Record<string, number>>().catch(() => null);
  if (!r) return;
  for (const ex of ['hl', 'bn']) {
    const a = r[`${ex}_attempt`] ?? 0, f = r[`${ex}_fail`] ?? 0;
    if (a >= 10 && f / a > 0.05) console.warn(`⚠ WS 연결 실패율 ${ex} ${(f / a * 100).toFixed(1)}% (${f}/${a}, 10% 표본, ${date}) > 5% → README "중계 서버 전환 검토" 참고`);
  }
}

/** 홈 "인기" 순위(1시간마다): 최근 3일(KST) 방문자 수로 계산, 바뀌었을 때만 KV 'popular'에 쓴다 */
async function refreshPopular(env: Env, all: Stock[], now: number) {
  const ds = [0, 1, 2].map((i) => kstDate(now, i));
  const rs = await env.DB.prepare('SELECT date, t, n FROM pop_daily WHERE date IN (?, ?, ?)').bind(...ds).all<{ date: string; t: string; n: number }>();
  const days = ds.map((d) => Object.fromEntries(rs.results.filter((r) => r.date === d).map((r) => [r.t, r.n])));
  const top = popularRank(days, all.map((s) => ({ t: s.t, mkt: s.mkt, kind: s.kind, lev: s.lev })), DEFAULT_WATCH);
  const next = JSON.stringify(top);
  if ((await env.KV.get('popular')) === next) return;
  await env.KV.put('popular', next);
}

/** 오래된 크라우드 기준가 제출 삭제(14일) */
async function pruneSubmissions(env: Env, now: number) {
  await env.DB.prepare('DELETE FROM base_submissions WHERE ts < ?').bind(now - 14 * 86_400_000).run();
  // IP 해시가 든 기록은 14일 뒤 삭제, 집계 테이블은 180일 보관
  await env.DB.prepare('DELETE FROM listing_reports WHERE ts < ?').bind(now - 14 * 86_400_000).run().catch(() => {});
  // 인기 순위 방문 기록(IP 해시 포함)·일별 집계: 14일 뒤 삭제
  // 접속 세기 5분 기록: 14일 뒤 삭제
  await env.DB.prepare('DELETE FROM presence_5m WHERE ts < ?').bind(now - 14 * 86_400_000).run().catch(() => {});
  // 방문 합계(날짜별 숫자만): 90일 보관
  await env.DB.prepare('DELETE FROM visit_daily WHERE date < ?').bind(kstDate(now, 90)).run().catch(() => {});
  for (const tb of ['pop_seen', 'pop_daily']) await env.DB.prepare(`DELETE FROM ${tb} WHERE date < ?`).bind(kstDate(now, 14)).run().catch(() => {});
  const old = new Date(now - 180 * 86_400_000).toISOString().slice(0, 10);
  for (const tb of ['search_miss', 'nofut_visits', 'fp_daily', 'ws_daily', 'telemetry_daily']) await env.DB.prepare(`DELETE FROM ${tb} WHERE date < ?`).bind(old).run().catch(() => {});
}

/**
 * 기준가 확보율 기록(운영 확인용): 마감 30분·2시간 뒤 실행 한 번씩 D1 base_cover에 1행(INSERT OR IGNORE, 하루 시장당 2행).
 * 목록의 "—"는 서버 값도 브라우저 계산값도 없을 때라, 여기 값(서버 기준)은 "—" 비율의 상한이다
 */
async function recordCover(env: Env, mkt: Market, s: Session, list: Stock[], afterMin: number, now: number) {
  const r = await env.DB.prepare("SELECT COUNT(*) have, SUM(kind = 'fallback') fb, SUM(src LIKE 'crowd:%') crowd FROM closes WHERE date = ? AND mkt = ?")
    .bind(s.date, mkt).first<{ have: number; fb: number | null; crowd: number | null }>();
  await env.DB.prepare('INSERT OR IGNORE INTO base_cover (date, mkt, after_min, n, have, fb, crowd, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(s.date, mkt, afterMin, list.length, r?.have ?? 0, r?.fb ?? 0, r?.crowd ?? 0, now).run();
}

const presenceDO = (env: Env) => env.PRESENCE.get(env.PRESENCE.idFromName('global'));

async function run(env: Env, now: number) {
  const minute = new Date(now).getUTCMinutes();
  const jobs: Promise<unknown>[] = [];
  let dirty = false;
  const all = await stocks(env);

  for (const mkt of ['US', 'KR'] as Market[]) {
    const list = all.filter((x) => x.mkt === mkt);
    // 공식 종가: 마지막 정규장 폐장 30분 뒤 ~ 다음 개장 전(주말 포함)
    const lc = lastClose(mkt, now);
    if (now >= lc.close + 30 * MIN && now < nextSession(mkt, lc.close).open) {
      jobs.push(recordOfficialCloses(env, mkt, lc, list).then((n) => { if (n) dirty = true; }));
    }
    // 기준가 추정: 근사 시각(미국 16:00, 한국 15:30)의 1분봉이 확정된 뒤 45분 동안(5분마다 9회) 시도(남은 종목만, 다 차면 즉시 끝)
    const at = baseAt(mkt, 'hl', lc.close);
    if (now >= at + 2 * MIN && now < at + 47 * MIN) jobs.push(recordCloses(env, mkt, lc, list).then((n) => { if (n) dirty = true; }));
    // 기준가 확보율: 마감 30분·2시간 뒤 첫 실행(5분 창). 마이그레이션 0008 전이면 조용히 실패
    for (const m of [30, 120]) if (now >= lc.close + m * MIN && now < lc.close + (m + 5) * MIN) jobs.push(recordCover(env, mkt, lc, list, m, now).catch(() => {}));
    const cands = [todaySession(mkt, now)].filter((x): x is Session => !!x);
    for (const s of cands) {
    if (isFirstDayAfterBreak(mkt, s)) {
      // 정규장 개장 기준(미국·한국). 주간거래 기준('day')은 오라클 검증 전까지 쓰지 않는다
      const basis = 'regular';
      // 추정값: 체결가 1분봉은 지난 값이라 개장 2분 뒤부터 40분 동안(5분마다, 실행당 최대 30종목) 남은 종목을 채운다
      if (now >= s.open + 2 * MIN && now < s.open + 42 * MIN) jobs.push(recordEstimates(env, mkt, s, list, basis));
      // 미국 비교값: 개장 5분 후 oraclePx(5분 창). 한국은 recordEstimates가 개장 직후 체결가 1분봉으로 함께 기록
      const open = s.open + 5 * MIN;
      if (mkt === 'US' && now >= open && now < open + 5 * MIN) jobs.push(recordOpens(env, mkt, s, list, basis));
    }
    }
  }
  if (minute % 10 === 0) jobs.push(refreshFx(env).then((changed) => { if (changed) dirty = true; }));
  if (minute % 5 === 0) jobs.push(checkListings(env, all));
  if (minute === 5) jobs.push(checkWsHealth(env, now));
  if (minute === 20) jobs.push(refreshPopular(env, all, now));
  if (minute === 10 && new Date(now).getUTCHours() === 0) jobs.push(pruneSubmissions(env, now));
  // 접속 세기: 5분마다 D1 presence_5m에 1행(하루 288행 이하). DO가 없으면(배포 전) 조용히 건너뛴다
  if (env.PRESENCE) jobs.push(presenceDO(env).fetch('https://presence/tick').catch(() => {}));

  const res = await Promise.allSettled(jobs);
  res.forEach((r) => r.status === 'rejected' && console.error(r.reason));
  if (dirty) await rebuildBase(env);
}

export default {
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(run(env, event.scheduledTime));
  },
  // 사용자 요청은 받지 않는다. 로컬 점검: GET /__run?at=2026-12-07T14:25:00Z (DEV_RUN=1일 때만)
  async fetch(req: Request, env: Env) {
    const url = new URL(req.url);
    // 접속 세기: Pages Functions가 서비스 바인딩(CRON)으로만 부른다(이 Worker는 공개 주소 없음: wrangler.toml workers_dev = false).
    //  /presence = 브라우저 WebSocket(/api/presence가 넘김), /stats = 관리 화면(/admin/api/live, Access 검증 뒤)
    //  /retract = 관리 화면 소급 제외(/admin/api/retract, Access 검증 뒤 POST만). 이 Worker는 공개 주소가 없어 서비스 바인딩으로만 닿는다
    if (url.pathname === '/retract' && req.method === 'POST' && env.PRESENCE) return presenceDO(env).fetch(new Request('https://presence/retract', req));
    //  /usage = 이용 패턴 숫자(/api/usage가 검증 뒤 POST만)
    if (url.pathname === '/usage' && req.method === 'POST' && env.PRESENCE) return presenceDO(env).fetch(new Request('https://presence/usage', req));
    if ((url.pathname === '/presence' || url.pathname === '/stats') && env.PRESENCE) return presenceDO(env).fetch(new Request(`https://presence${url.pathname}${url.search}`, req));
    if (env.DEV_RUN !== '1' || url.pathname !== '/__run') return new Response('Not found', { status: 404 });
    const at = Date.parse(url.searchParams.get('at') ?? '') || Date.now();
    await run(env, at);
    const [closes, preds, base] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) n FROM closes').first<{ n: number }>(),
      env.DB.prepare('SELECT COUNT(*) n, SUM(open IS NOT NULL) o FROM predictions').first<{ n: number; o: number }>(),
      env.KV.get('base'),
    ]);
    return Response.json({ at: new Date(at).toISOString(), closes: closes?.n, predictions: preds, baseBytes: base?.length ?? 0 });
  },
};
