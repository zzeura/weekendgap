// GET /api/base → { fx, base: { 티커: { px, ts } }, updated }
// Worker(cron)가 KV 'base'에 미리 만들어 둔 JSON을 그대로 돌려준다(D1 조회 없음).
interface Env { KV: KVNamespace }

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  const body = (await env.KV.get('base')) ?? JSON.stringify({ fx: await env.KV.get('fx', 'json'), base: {}, updated: null });
  return new Response(body, {
    headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=60' },
  });
};
