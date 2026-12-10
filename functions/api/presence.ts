// GET /api/presence (WebSocket): 실시간 접속 세기. cron Worker의 Durable Object로 그대로 넘긴다(서비스 바인딩 CRON).
// 브라우저는 지금 경로와 탭의 첫 유입 도메인만 보낸다(src/client/presence.ts). IP는 넘기지도 저장하지도 않는다.
// 로봇: User-Agent를 여기서만 보고(저장·전달하지 않음) 알려진 검색·미리보기 로봇이면 ?b=1만 넘긴다(functions/_bot.ts) → 방문·접속에서 빼고 제외 수로만.
// 이 경로는 /presence로만 넘긴다(관리 화면 소급 제외 /retract 등 다른 경로로는 절대 가지 않음).
// Worker에 Presence가 아직 배포되지 않았으면 404 → 브라우저는 조용히 몇 번만 재시도하고 만다.
import { presenceUrl } from '../_presence-url';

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
    return await env.CRON.fetch(presenceUrl(request), { headers: h });
  } catch {
    return new Response('Not found', { status: 404 });
  }
};

