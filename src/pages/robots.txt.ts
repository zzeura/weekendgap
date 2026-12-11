import { SITE, DAUM_WEBMASTER_TOKEN } from '../config';

// /api/(브라우저용 데이터)·/admin/(관리 화면, Cloudflare Access 뒤)은 색인하지 않는다.
// 다음 웹마스터도구 소유 확인 줄은 DAUM_WEBMASTER_TOKEN 값이 있을 때만(src/config.ts)
export function robotsTxt(): string {
  const daum = DAUM_WEBMASTER_TOKEN ? `\n#DaumWebMasterTool:${DAUM_WEBMASTER_TOKEN}\n` : '';
  return `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin/\n\nSitemap: ${SITE}/sitemap.xml\n${daum}`;
}

export function GET() {
  return new Response(robotsTxt(), { headers: { 'content-type': 'text/plain' } });
}
