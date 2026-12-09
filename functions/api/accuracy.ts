// GET /api/accuracy        → 최근 12주 전체 기록 + 종목별 요약
// GET /api/accuracy?t=IONQ → 해당 종목 요약(최근 8회) + 기록
//  오차 = 주말 예상가 / 실제 시초가 − 1, 방향 적중 = sign(예상가 − 기준가) === sign(시초가 − 기준가)
interface Env { DB: D1Database }
interface Row { t: string; mkt: string; date: string; base: number | null; est: number; open: number; basis?: string; kind?: string | null }
// 지수 구분: 새 기록은 kind 열, 그 전 기록은 지수 티커 목록(data/universe.json의 kind='index')
const INDEX = new Set(['SPX', 'NDX', 'KR200']);
const groupOf = (r: Row) => (r.kind === 'index' || INDEX.has(r.t) ? 'index' : r.mkt === 'KR' ? 'KR' : 'US');
/** 최근 4주(28일) 평균 오차: 한국·미국·지수별 */
function recent4w(rows: Row[]) {
  const from = new Date(Date.now() - 28 * 86_400_000).toISOString().slice(0, 10);
  const xs = rows.filter((r) => r.date >= from && r.basis !== 'day');
  return Object.fromEntries((['KR', 'US', 'index'] as const).map((g) => [g, summarize(xs.filter((r) => groupOf(r) === g))]));
}
// 현재 비교 기준: 미국·한국 모두 정규장 개장 5분 후('regular'). 2026-12-07에 잠시 쓴 주간거래 기준('day') 기록은 rows에 basis로 남기고 평균에서 뺀다
const CUR = "basis = 'regular'";

function summarize(rows: Row[]) {
  const ok = rows.filter((r) => r.est > 0 && r.open > 0);
  if (!ok.length) return { n: 0, mae: 0, hit: 0 };
  const mae = ok.reduce((a, r) => a + Math.abs(r.est / r.open - 1), 0) / ok.length;
  const dirRows = ok.filter((r) => r.base && r.base > 0);
  const hit = dirRows.filter((r) => Math.sign(r.est - r.base!) === Math.sign(r.open - r.base!)).length;
  return { n: ok.length, mae, hit, nDir: dirRows.length };
}

export const onRequestGet: PagesFunction<Env> = async (ctx) => {
  try {
    // 엣지 캐시 5분(기록은 주 1회 늘어난다): 방문자가 늘어도 D1 읽기는 데이터센터·URL당 5분에 1회
    const cache = (caches as unknown as { default: Cache }).default;
    const key = new Request(ctx.request.url);
    const hit = await cache.match(key);
    if (hit) return hit;
    const res = await handle(ctx);
    if (res.ok) ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  } catch (e) {
    // 테이블 미생성 등: 화면은 '기록 수집 중'으로 남도록 빈 결과
    console.error(e);
    const z = { n: 0, mae: 0, hit: 0 };
    return new Response(JSON.stringify({ summary: z, overall: z, recent4w: { KR: z, US: z, index: z }, tickers: {}, rows: [] }), {
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }
};

const handle: PagesFunction<Env> = async ({ env, request }) => {
  const t = new URL(request.url).searchParams.get('t');
  const headers = { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' };
  if (t) {
    if (!/^[A-Z0-9.]{1,12}$/.test(t)) return new Response('{"error":"bad ticker"}', { status: 400, headers });
    const { results } = await env.DB.prepare(
      `SELECT t, mkt, date, base, est, open, basis FROM predictions WHERE t = ? AND est IS NOT NULL AND open IS NOT NULL AND ${CUR} ORDER BY date DESC LIMIT 8`,
    ).bind(t).all<Row>();
    // 종목 기록이 없으면 화면이 전체 평균을 쓰도록 overall도 함께
    const all = await env.DB.prepare(`SELECT t, mkt, date, base, est, open FROM predictions WHERE est IS NOT NULL AND open IS NOT NULL AND ${CUR} AND date >= date('now', '-84 days')`).all<Row>();
    return new Response(JSON.stringify({ summary: summarize(results), overall: summarize(all.results), rows: results }), { headers });
  }
  const { results } = await env.DB.prepare(
    "SELECT t, mkt, date, base, est, open, basis, kind FROM predictions WHERE est IS NOT NULL AND open IS NOT NULL AND date >= date('now', '-84 days') ORDER BY date DESC, t",
  ).all<Row>();
  const cur = results.filter((r) => r.basis !== 'day');
  const byT = new Map<string, Row[]>();
  for (const r of cur) byT.set(r.t, [...(byT.get(r.t) ?? []), r]);
  const tickers = Object.fromEntries([...byT].map(([k, v]) => [k, summarize(v)]));
  return new Response(JSON.stringify({ overall: summarize(cur), recent4w: recent4w(results), trial: summarize(results.filter((r) => r.basis === 'day')), tickers, rows: results }), { headers });
};
