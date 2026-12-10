// 서버(Pages Functions) 전용: POST /admin/api/retract 본체(테스트용으로 분리, Cloudflare 타입 없음). functions/admin/api/retract.ts 설명 참고
import { accessOk, type AccessEnv } from './_access';

export interface RetractEnv extends AccessEnv { CRON?: { fetch(url: string, init?: RequestInit): Promise<Response> } }
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
const MAX = 64_000;

export async function handleRetract(request: Request, env: RetractEnv): Promise<Response> {
  if (!(await accessOk(request, env))) return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
  const o = request.headers.get('origin');
  if (!o || new URL(o).hostname !== new URL(request.url).hostname) return json({ ok: false, error: 'origin' }, 403);
  if (!env.CRON) return json({ ok: false, error: 'binding_missing' }, 502);
  const body = await request.text();
  if (body.length > MAX) return json({ ok: false, error: 'bad' }, 400);
  try {
    const r = await env.CRON.fetch('https://cron/retract', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    return json(await r.json().catch(() => ({ ok: false, error: 'do_error' })), r.status);
  } catch {
    return json({ ok: false, error: 'do_error' }, 502);
  }
}
