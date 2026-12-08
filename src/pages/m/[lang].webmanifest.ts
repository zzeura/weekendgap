import type { APIRoute } from 'astro';
import { manifest } from '../../lib/manifest';
import type { Lang } from '../../lib/format';

export const getStaticPaths = () => [{ params: { lang: 'ko' } }, { params: { lang: 'en' } }];
export const GET: APIRoute = ({ params }) => {
  const lang = params.lang as Lang;
  // 홈 매니페스트 id는 예전 /manifest.webmanifest(start_url /ko)와 같게: 이미 설치한 앱이 그대로 이어진다
  return new Response(JSON.stringify(manifest(lang, `/${lang}`, lang === 'ko' ? '/ko' : '/en')), { headers: { 'content-type': 'application/manifest+json' } });
};
