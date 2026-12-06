// GET /api/base → { fx, base: { 티커: { px, ts } }, updated }
// Worker(cron)가 KV 'base'에 미리 만들어 둔 JSON을 그대로 돌려준다(D1 조회 없음).
// 엣지 캐시 60초: 방문자 수가 늘어도 KV 읽기는 데이터센터당 분당 1회 수준(무료 한도 하루 10만 회)
interface Env { KV: KVNamespace }

export const onRequestGet: PagesFunction<Env> = async (ctx) => {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(new URL('/api/base', ctx.request.url).toString());
  const hit = await cache.match(key);
  if (hit) return hit;
  const { env } = ctx;
  const body = (await env.KV.get('base')) ?? JSON.stringify({ fx: await env.KV.get('fx', 'json'), base: {}, updated: null });
  const res = new Response(body, {
    headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=60, stale-while-revalidate=300' },
  });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
};
