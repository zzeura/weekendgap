// 종목 아이콘 마크업(빌드·브라우저 공용). 로고가 없는 종목은 티커 첫 글자 + 티커로 정해지는 고정 색.
// 흰 글자 대비 4.5:1 이상(WCAG AA)인 색만
const PALETTE = ['#1D4ED8', '#6D28D9', '#BE185D', '#B91C1C', '#C2410C', '#8A5A00', '#15803D', '#0F766E', '#0E7490', '#4338CA'];

export function iconColor(t: string): string {
  let h = 0;
  for (const ch of t) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
export const iconLetter = (t: string) => (t.match(/[A-Z]/)?.[0] ?? t[0] ?? '?');

declare const __ICON_V__: string | undefined;
/** 로고 버전(astro.config.mjs가 아이콘 파일 해시로 넣는다). /icons/*는 1년 immutable 캐시라 파일이 바뀌면 이 값으로 새 URL */
export const ICON_V: string = typeof __ICON_V__ === 'string' ? __ICON_V__ : '';
export const iconSrc = (t: string) => `/icons/${t}.webp${ICON_V ? `?v=${ICON_V}` : ''}`;

// 로딩 중에는 빈 둥근 칸(테마 card 색, CSS .ic). 로드되면 흰 배경(.ld), 실패하면 그때만 대체 글자.
// 홈 인라인 스크립트(HomePage.astro ic())도 같은 속성을 쓴다
export const IC_LOAD = "this.parentNode.classList.add('ld')";
export const IC_ERR = "var p=this.parentNode;p.classList.add('icf');p.style.background=p.dataset.c;p.textContent=p.dataset.l";

/** 아이콘 HTML(서버 Icon.astro·검색 드롭다운·관심종목·움직인 종목이 같은 마크업). 대체 글자는 로고 파일이 없거나 불러오기 실패일 때만 */
export function iconHtml(t: string, logo: boolean, size: 20 | 36 | 40, eager = false): string {
  const e = t.replace(/[^A-Z0-9.]/gi, '');
  return logo
    ? `<span class="ic ic${size}" data-c="${iconColor(e)}" data-l="${iconLetter(e)}" aria-hidden="true"><img src="${iconSrc(e)}" width="${size}" height="${size}" alt="" loading="${eager ? 'eager' : 'lazy'}" decoding="async" onload="${IC_LOAD}" onerror="${IC_ERR}"></span>`
    : `<span class="ic ic${size} icf" style="background:${iconColor(e)}" aria-hidden="true">${iconLetter(e)}</span>`;
}
