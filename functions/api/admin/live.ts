// GET /api/admin/live: 관리 화면(/admin/live) 데이터. _middleware.ts가 Cloudflare Access를 검증한 뒤에만 여기 온다(여기서도 한 번 더 확인).
//  - 지금: cron Worker Durable Object /stats(서비스 바인딩 CRON) → 지금 접속 수·보고 있는 경로 상위 10·오늘 최고·오늘 유입
//  - 최근 24시간: D1 presence_5m(5분 단위)
//  DO가 아직 없거나(배포 전) 응답하지 않으면 { ready: false } → 화면에 "준비 중"
import { accessOk, type AccessEnv } from '../../_access';

interface Env extends AccessEnv { DB: D1Database; CRON?: Fetcher }
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (!(await accessOk(request, env))) return new Response('Not found', { status: 404 });
  let live: { now: number; top: [string, number][]; peak: { n: number; ts: number }; refs: Record<string, number> } | null = null;
  try {
    const r = env.CRON ? await env.CRON.fetch('https://cron/stats') : null;
    if (r?.ok) live = await r.json();
  } catch { /* 준비 중 */ }
  let hist: [number, number][] = [];
  try {
    const { results } = await env.DB.prepare('SELECT ts, n FROM presence_5m WHERE ts >= ? ORDER BY ts').bind(Date.now() - 86_400_000).all<{ ts: number; n: number }>();
    hist = results.map((x) => [x.ts, x.n]);
  } catch { /* 마이그레이션 전 */ }
  return json(live ? { ready: true, ...live, hist } : { ready: false, hist });
};
