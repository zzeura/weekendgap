// GET /api/presence (WebSocket): 실시간 접속 세기. cron Worker의 Durable Object로 그대로 넘긴다(서비스 바인딩 CRON).
// 브라우저는 지금 경로와 탭의 첫 유입 도메인만 보낸다(src/client/presence.ts). IP는 넘기지도 저장하지도 않는다.
// Worker에 Presence가 아직 배포되지 않았으면 404 → 브라우저는 조용히 몇 번만 재시도하고 만다.
interface Env { CRON?: Fetcher }

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket' || !env.CRON) return new Response('Not found', { status: 404 });
  // 다른 사이트에서 여는 연결은 받지 않는다
  const o = request.headers.get('origin');
  if (!o || new URL(o).hostname !== new URL(request.url).hostname) return new Response('Forbidden', { status: 403 });
  // 헤더는 업그레이드에 필요한 것만 넘긴다(IP·쿠키 등은 넘기지 않음)
  const h = new Headers();
  for (const k of ['upgrade', 'connection', 'sec-websocket-key', 'sec-websocket-version', 'sec-websocket-protocol', 'sec-websocket-extensions']) {
    const v = request.headers.get(k);
    if (v) h.set(k, v);
  }
  try {
    // 내부 접속(나·테스트 브라우저) 이중 확인: 쿠키 wg_internal=1이면 ?c=1만 넘긴다(쿠키 자체는 넘기지 않음)
    const c = /(?:^|;\s*)wg_internal=1(?:;|$)/.test(request.headers.get('cookie') ?? '') ? '?c=1' : '';
    return await env.CRON.fetch(`https://cron/presence${c}`, { headers: h });
  } catch {
    return new Response('Not found', { status: 404 });
  }
};
