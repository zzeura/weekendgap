// "홈 화면에 추가" 안내(두 번째 방문부터 1회, 닫으면 다시 안 띄움). 동적 import
import { get, set } from './prefs';
export function showInstall() {
  const w = window as any;
  const ev = w.__wgInstall;
  if (get<number>('wg:pwa', 0) || matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone) return;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && /safari/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);
  if ((!ev && !ios) || document.querySelector('.toast.pwa')) return;
  const ko = document.documentElement.lang !== 'en';
  const bar = document.createElement('div');
  bar.className = 'toast pwa';
  bar.setAttribute('role', 'dialog');
  const x = `<button type="button" data-a="x" aria-label="${ko ? '닫기' : 'Close'}">✕</button>`;
  bar.innerHTML = ev
    ? `<span>${ko ? '홈 화면에 WeekendGap 추가' : 'Add WeekendGap to home screen'}</span><button type="button" data-a="i" style="width:auto;padding:0 12px">${ko ? '설치' : 'Install'}</button>${x}`
    : `<span>${ko ? '공유 → 홈 화면에 추가로 앱처럼 쓸 수 있어요' : 'Share → Add to Home Screen'}</span>${x}`;
  bar.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (!a) return;
    set('wg:pwa', 1);
    bar.remove();
    document.body.style.paddingBottom = '';
    if (a === 'i' && ev) { ev.prompt(); w.__wgInstall = null; }
  });
  document.body.appendChild(bar);
  // 띠가 맨 아래 내용을 가리지 않게 그 높이만큼 아래 여백
  document.body.style.paddingBottom = `${bar.offsetHeight + 24}px`;
}
