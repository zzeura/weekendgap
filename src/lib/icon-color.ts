// 로고가 없는 종목의 대체 아이콘: 티커 첫 글자 + 티커로 정해지는 고정 색(빌드·브라우저 공용)
const PALETTE = ['#2563EB', '#7C3AED', '#DB2777', '#DC2626', '#EA580C', '#CA8A04', '#16A34A', '#0D9488', '#0891B2', '#4F46E5'];

export function iconColor(t: string): string {
  let h = 0;
  for (const ch of t) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
export const iconLetter = (t: string) => (t.match(/[A-Z]/)?.[0] ?? t[0] ?? '?');
