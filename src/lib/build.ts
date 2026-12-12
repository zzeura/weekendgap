// 빌드 값: 배포마다 다르다(scripts/pages-build.mjs가 Cloudflare Pages 빌드에서 WG_BUILD로 넘김, Functions의 x-wg-build와 같은 값).
// HTML <meta name="wg-build">·window.__wgB(src/layouts/Base.astro)와 정적 파일 /version.txt(src/pages/version.txt.ts)에 같은 값이 들어간다.
// 로컬 빌드는 'dev'(새 배포 알아채기 꺼짐). 빌드 때만 쓰는 값(클라이언트 번들에 넣지 않음)
export const BUILD = (process.env.WG_BUILD || 'dev').replace(/[^\w-]/g, '').slice(0, 40) || 'dev';
