// GET /api/accuracy        → 최근 12주 전체 기록 + 종목별 요약
// GET /api/accuracy?t=IONQ → 해당 종목 요약(최근 8회) + 기록
//  오차 = 주말 예상가 / 실제 시초가 − 1, 방향 적중 = sign(예상가 − 기준가) === sign(시초가 − 기준가)
interface Env { DB: D1Database }
interface Row { t: string; mkt: string; date: string; base: number | null; est: number; open: number; basis?: string }
// 현재 비교 기준: 미국 = 주간거래 시작 5분 후('day', 2026-12 이후), 한국 = 정규장 개장 5분 후('regular'). 옛 미국 기록('regular')은 rows에 basis로 구분해 돌려준다
const CUR = "((mkt = 'US' AND basis = 'day') OR (mkt = 'KR' AND basis = 'regular'))";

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
    return new Response(JSON.stringify({ summary: { n: 0, mae: 0, hit: 0 }, overall: { n: 0, mae: 0, hit: 0 }, tickers: {}, rows: [] }), {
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
    "SELECT t, mkt, date, base, est, open, basis FROM predictions WHERE est IS NOT NULL AND open IS NOT NULL AND date >= date('now', '-84 days') ORDER BY date DESC, t",
  ).all<Row>();
  const cur = results.filter((r) => (r.mkt === 'US' ? r.basis === 'day' : r.basis !== 'day'));
  const byT = new Map<string, Row[]>();
  for (const r of cur) byT.set(r.t, [...(byT.get(r.t) ?? []), r]);
  const tickers = Object.fromEntries([...byT].map(([k, v]) => [k, summarize(v)]));
  return new Response(JSON.stringify({ overall: summarize(cur), legacy: summarize(results.filter((r) => !cur.includes(r))), tickers, rows: results }), { headers });
};
