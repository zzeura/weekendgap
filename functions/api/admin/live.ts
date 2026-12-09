// GET /api/admin/live: 관리 화면(/admin/live) 데이터. _middleware.ts가 Cloudflare Access를 검증한 뒤에만 여기 온다(여기서도 한 번 더 확인).
//  - 지금: 서비스 바인딩 CRON → cron Worker fetch /stats → Durable Object Presence(idFromName 'global') /stats
//    → { now, top, peak, refs, day }
//  - 최근 24시간: D1 presence_5m(5분 단위, cron이 5분마다 DO /tick으로 기록)
//  실패는 숨기지 않는다: { ready: false, reason: 'binding' | 'http' | 'do', status? } → 화면에 "불러오지 못했어요 (원인)".
//  원인에는 상태 코드·구분만 담는다(비밀값·이메일·IP 없음).
import { accessOk, type AccessEnv } from '../../_access';

interface Env extends AccessEnv { DB: D1Database; CRON?: Fetcher }
interface Snap { now: number; top: [string, number][]; peak: { n: number; ts: number }; refs: Record<string, number> }
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });

async function stats(env: Env): Promise<{ live: Snap } | { reason: string; status?: number }> {
  if (!env.CRON) return { reason: 'binding' };
  let r: Response;
  try { r = await env.CRON.fetch('https://cron/stats'); } catch { return { reason: 'do' }; }
  if (!r.ok) return { reason: 'http', status: r.status };
  try {
    const x = (await r.json()) as Snap;
    if (typeof x?.now !== 'number') return { reason: 'do' };
    return { live: x };
  } catch { return { reason: 'do' }; }
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (!(await accessOk(request, env))) return new Response('Not found', { status: 404 });
  const s = await stats(env);
  let hist: [number, number][] = [];
  try {
    const { results } = await env.DB.prepare('SELECT ts, n FROM presence_5m WHERE ts >= ? ORDER BY ts').bind(Date.now() - 86_400_000).all<{ ts: number; n: number }>();
    hist = results.map((x) => [x.ts, x.n]);
  } catch { /* 마이그레이션 전: 그래프만 비운다 */ }
  return json('live' in s ? { ready: true, ...s.live, hist } : { ready: false, ...s, hist });
};
