// 로고가 없는 종목의 대체 아이콘: 티커 첫 글자 + 티커로 정해지는 고정 색(빌드·브라우저 공용)
// 흰 글자 대비 4.5:1 이상(WCAG AA)인 색만
const PALETTE = ['#1D4ED8', '#6D28D9', '#BE185D', '#B91C1C', '#C2410C', '#8A5A00', '#15803D', '#0F766E', '#0E7490', '#4338CA'];

export function iconColor(t: string): string {
  let h = 0;
  for (const ch of t) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
export const iconLetter = (t: string) => (t.match(/[A-Z]/)?.[0] ?? t[0] ?? '?');

/** 아이콘 HTML(서버 Icon.astro·검색 드롭다운·관심종목이 같은 마크업을 쓴다). 로고 파일이 없을 때만 글자 */
export function iconHtml(t: string, logo: boolean, size: 20 | 36 | 40, eager = false): string {
  const e = t.replace(/[^A-Z0-9.]/gi, '');
  return logo
    ? `<span class="ic ic${size}" aria-hidden="true"><img src="/icons/${e}.webp" width="${size}" height="${size}" alt="" loading="${eager ? 'eager' : 'lazy'}" decoding="async"></span>`
    : `<span class="ic ic${size} icf" style="background:${iconColor(e)}" aria-hidden="true">${iconLetter(e)}</span>`;
}
