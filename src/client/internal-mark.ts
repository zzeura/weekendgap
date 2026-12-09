// 푸터 "· 내부 접속" 표시(루트 data-wgi → CSS로 보임, src/components/Footer.astro). 쿠키나 localStorage 중 하나라도 있으면 표시
// (Safari가 localStorage를 지우고 쿠키만 남긴 경우도). 첫 페인트는 <head> 인라인 __wgP가, 이후는 여기서
// pageshow(bfcache 복원 포함)·탭 복귀(visible)·사이트 내 이동(astro:page-load)마다 다시 확인한다.
import { INTERNAL_LS, isInternal } from '../lib/internal';

export function syncInternalMark() {
  let ls: string | null = null;
  try { ls = localStorage.getItem(INTERNAL_LS); } catch { /* 저장소 불가 */ }
  const d = document.documentElement;
  if (isInternal(document.cookie, ls)) d.dataset.wgi = '1';
  else delete d.dataset.wgi;
}

export function watchInternalMark() {
  addEventListener('pageshow', syncInternalMark);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncInternalMark(); });
  document.addEventListener('astro:page-load', syncInternalMark);
  syncInternalMark();
}
