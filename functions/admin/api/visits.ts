// GET /admin/api/visits: 관리 화면 방문 합계(최근 31일, D1 visit_daily — Presence DO가 5분마다 그날 합계를 덮어씀, 이용 패턴 u 포함). 오늘 값은 /admin/api/live의 visits(실시간)
// + 이용 패턴 카드의 많이 본 종목(pop_daily)·못 찾은 검색어(search_miss) 오늘·최근 7일 상위 10
// Access 검증 뒤에만(_middleware.ts + 여기서 한 번 더). 숫자 합계만(개인을 구분하는 값 없음)
import { accessOk, type AccessEnv } from '../../_access';

interface Env extends AccessEnv { DB: D1Database }
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (!(await accessOk(request, env))) return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
  const from = new Date(Date.now() + 9 * 3_600_000 - 31 * 86_400_000).toISOString().slice(0, 10);
  // 이용 패턴 카드용(오늘·최근 7일 상위 10): 많이 본 종목 = 기존 인기 집계 pop_daily(종목 페이지를 연 사람 수, 같은 사람·종목 하루 1번, KST 날짜),
  // 못 찾은 검색어 = search_miss(검색 결과 0건 검색어, 이 표는 UTC 날짜로 저장돼 오전 9시(KST)에 날짜가 바뀐다). 새로 세지 않는다
  const kst = (d: number) => new Date(Date.now() + 9 * 3_600_000 - d * 86_400_000).toISOString().slice(0, 10);
  const utc = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10);
  const top = async (sql: string, a: string, b: string) => {
    try { return (await env.DB.prepare(sql).bind(a, b).all<{ k: string; n: number }>()).results.map((r) => [r.k, r.n] as [string, number]); } catch { return []; }
  };
  const POP = 'SELECT t AS k, SUM(n) AS n FROM pop_daily WHERE date >= ? AND date <= ? GROUP BY t ORDER BY n DESC, t LIMIT 10';
  const MISS = 'SELECT q AS k, SUM(n) AS n FROM search_miss WHERE date >= ? AND date <= ? GROUP BY q ORDER BY n DESC, q LIMIT 10';
  const [p1, p7, m1, m7] = await Promise.all([top(POP, kst(0), kst(0)), top(POP, kst(6), kst(0)), top(MISS, utc(0), utc(0)), top(MISS, utc(6), utc(0))]);
  const extra = { pop: { d1: p1, d7: p7 }, miss: { d1: m1, d7: m7 } };
  try {
    const { results } = await env.DB.prepare('SELECT date, data FROM visit_daily WHERE date >= ? ORDER BY date').bind(from).all<{ date: string; data: string }>();
    return json({ days: results.map((r) => { try { return JSON.parse(r.data); } catch { return null; } }).filter(Boolean), ...extra });
  } catch {
    return json({ days: [], error: 'no_table', ...extra }); // 마이그레이션 전
  }
};
