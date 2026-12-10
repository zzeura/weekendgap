// GET /admin/api/visits: 관리 화면 방문 합계(최근 31일, D1 visit_daily — Presence DO가 5분마다 그날 합계를 덮어씀). 오늘 값은 /admin/api/live의 visits(실시간)
// Access 검증 뒤에만(_middleware.ts + 여기서 한 번 더). 숫자 합계만(개인을 구분하는 값 없음)
import { accessOk, type AccessEnv } from '../../_access';

interface Env extends AccessEnv { DB: D1Database }
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (!(await accessOk(request, env))) return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
  const from = new Date(Date.now() + 9 * 3_600_000 - 31 * 86_400_000).toISOString().slice(0, 10);
  try {
    const { results } = await env.DB.prepare('SELECT date, data FROM visit_daily WHERE date >= ? ORDER BY date').bind(from).all<{ date: string; data: string }>();
    return json({ days: results.map((r) => { try { return JSON.parse(r.data); } catch { return null; } }).filter(Boolean) });
  } catch {
    return json({ days: [], error: 'no_table' }); // 마이그레이션 전
  }
};
