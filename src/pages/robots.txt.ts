import { SITE } from '../config';

// /api/(브라우저용 데이터)·/admin/(관리 화면, Cloudflare Access 뒤)은 색인하지 않는다
export function GET() {
  return new Response(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin/\n\nSitemap: ${SITE}/sitemap.xml\n`, { headers: { 'content-type': 'text/plain' } });
}
