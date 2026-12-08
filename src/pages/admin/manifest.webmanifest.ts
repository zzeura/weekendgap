// 관리 화면 전용 매니페스트(홈 화면 이름 "위켄드갭 관리", 시작 주소 /admin/live). /admin/*은 Cloudflare Access 뒤라 이 파일도 잠긴다
import { ADMIN_COPY } from '../../lib/copy';

export function GET() {
  const m = {
    id: '/admin/live', name: ADMIN_COPY.appName, short_name: ADMIN_COPY.appName, lang: 'ko', start_url: '/admin/live', scope: '/admin/',
    display: 'standalone', background_color: '#141311', theme_color: '#141311',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
  return new Response(JSON.stringify(m), { headers: { 'content-type': 'application/manifest+json' } });
}
