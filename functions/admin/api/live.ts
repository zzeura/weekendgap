// GET /admin/api/live: 관리 화면(/admin/live) 데이터. Cloudflare Access 앱이 보호하는 경로가 /admin/*뿐이라
// API도 /admin/ 아래에 둔다(/api/admin/*에는 Access가 Cf-Access-Jwt-Assertion을 붙이지 않아 늘 404였다).
// _middleware.ts가 Access를 검증한 뒤에만 여기 온다(여기서도 한 번 더 확인). 인증 실패 = 본문 없는 404.
//  - 지금: 서비스 바인딩 CRON → fetch https://cron/stats → cron Worker가 pathname '/stats'를
//    Durable Object Presence(idFromName 'global')의 https://presence/stats로 넘김 → { now(실제 접속자, 내부 제외), internal(나·테스트), top, peak, refs, day }
//  - 최근 24시간: D1 presence_5m(5분 단위, cron이 5분마다 DO /tick으로 기록)
//  인증 통과 뒤 실패: 502 + { error: 'binding_missing' | 'upstream_<상태>' | 'do_error', status, hist }(비밀값·이메일·IP 없음)
import { accessOk, type AccessEnv } from '../../_access';

interface Env extends AccessEnv { DB: D1Database; CRON?: Fetcher }
interface Snap { now: number; internal?: number; top: [string, number][]; peak: { n: number; ts: number }; refs: Record<string, number> }
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });

async function stats(env: Env): Promise<{ live: Snap } | { error: string; status: number }> {
  if (!env.CRON) return { error: 'binding_missing', status: 0 };
  let r: Response;
  try { r = await env.CRON.fetch('https://cron/stats'); } catch { return { error: 'do_error', status: 0 }; }
  if (!r.ok) return { error: `upstream_${r.status}`, status: r.status };
  try {
    const x = (await r.json()) as Snap;
    if (typeof x?.now !== 'number') return { error: 'do_error', status: r.status };
    return { live: x };
  } catch { return { error: 'do_error', status: r.status }; }
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (!(await accessOk(request, env))) return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
  const s = await stats(env);
  let hist: [number, number][] = [];
  try {
    const { results } = await env.DB.prepare('SELECT ts, n FROM presence_5m WHERE ts >= ? ORDER BY ts').bind(Date.now() - 86_400_000).all<{ ts: number; n: number }>();
    hist = results.map((x) => [x.ts, x.n]);
  } catch { /* 마이그레이션 전: 그래프만 비운다 */ }
  return 'live' in s ? json({ ready: true, ...s.live, hist }) : json({ ready: false, ...s, hist }, 502);
};
