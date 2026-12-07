// 모든 페이지 공통(한 번만 실행, 사이트 내 이동에도 유지): 테마, 관심 별, 통화 토글, 검색, 뒤로/검색 버튼,
// 종목 링크 미리 구독(pointerdown·hover), 용어 ⓘ, PWA(서비스워커·홈 화면 추가 안내).
import { get, set, syncStars, toggleWatch } from './prefs';
import { initSearch } from './search-ui';
import { TERMS, type TermKey } from '../lib/terms';
import { watch, type Ex } from './store';

const root = document.documentElement;
const w = window as any;

// 사이트 내 이동 뒤: 새 문서의 루트 속성(data-theme 등)이 기본값으로 바뀌므로 저장된 설정을 다시 적용
document.addEventListener('astro:after-swap', () => w.__wgP?.());
document.addEventListener('astro:page-load', () => { syncStars(); syncCur(); initSearch(); });

document.addEventListener('click', (e) => {
  const t = e.target as Element;
  const btn = t.closest<HTMLButtonElement>('button');
  if (!btn) return;
  if (btn.id === 'theme') {
    const next = root.dataset.theme === 'light' ? 'dark' : 'light';
    set('wg:theme', next);
    w.__wgP?.();
  } else if (btn.id === 'back') {
    if (history.length > 1 && document.referrer.startsWith(location.origin)) history.back();
    else location.href = `/${root.lang === 'en' ? 'en' : 'ko'}`;
  } else if (btn.id === 'sbtn') {
    btn.closest('.hd')?.classList.add('sopen');
    document.getElementById('q')?.focus();
  } else if (btn.classList.contains('star') && btn.dataset.t) {
    e.preventDefault();
    toggleWatch(btn.dataset.t);
  } else if (btn.dataset.curset) {
    // $|원: 한국 종목은 data-kr, 미국 종목은 data-us
    const m = btn.dataset.curm === 'kr' ? 'kr' : 'us';
    root.dataset[m] = btn.dataset.curset;
    set(`wg:${m}`, btn.dataset.curset);
    syncCur();
    document.dispatchEvent(new CustomEvent('wg:cur'));
  }
});
function syncCur() {
  document.querySelectorAll<HTMLButtonElement>('button[data-curset]').forEach((b) =>
    b.setAttribute('aria-pressed', String(root.dataset[b.dataset.curm === 'kr' ? 'kr' : 'us'] === b.dataset.curset)));
}

document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
  const a = document.activeElement as HTMLElement | null;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable)) return;
  e.preventDefault();
  document.getElementById('q')?.focus();
});

// ── 종목 링크 미리 구독: 누르기 시작(모바일)·마우스 올림(데스크톱) 순간 헤드라인 거래소를 구독해 두면
//    도착한 페이지가 같은 소켓에서 받은 실시간 값을 바로 보여 준다. 쓰지 않으면 10초 뒤 해제.
const pre = new Set<string>();
function prefetch(e: Event) {
  const a = (e.target as Element).closest?.<HTMLElement>('[data-h]');
  const h = a?.dataset.h;
  if (!h || pre.has(h)) return;
  const i = h.indexOf(':');
  const ex = h.slice(0, i) as Ex, sym = h.slice(i + 1);
  if (ex !== 'hl' && ex !== 'bn') return;
  pre.add(h);
  const release = watch({ ex, sym }, 'detail');
  setTimeout(() => { release(); pre.delete(h); }, 100);
}
document.addEventListener('pointerdown', prefetch, { passive: true });
document.addEventListener('mouseover', prefetch, { passive: true });

// ── 용어 ⓘ 팝오버(문서 위에 겹쳐 띄움, 레이아웃 이동 없음)
let tipBox: HTMLDivElement | null = null;
const closeTip = () => { tipBox?.remove(); tipBox = null; };
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('button[data-tip]');
  if (!b) { if (tipBox && !tipBox.contains(e.target as Node)) closeTip(); return; }
  e.preventDefault();
  e.stopPropagation();
  const same = tipBox?.dataset.k === b.dataset.tip;
  closeTip();
  if (same) return;
  const ts = b.dataset.tip!.split(',').map((k) => TERMS[root.lang === 'en' ? 'en' : 'ko'][k as TermKey]).filter(Boolean);
  if (!ts.length) return;
  tipBox = document.createElement('div');
  tipBox.className = 'tipbox';
  tipBox.dataset.k = b.dataset.tip!;
  tipBox.setAttribute('role', 'dialog');
  tipBox.innerHTML = ts.map((t) => `<div><b>${t.label}</b> <span>${t.orig}</span><p>${t.desc}</p></div>`).join('');
  document.body.appendChild(tipBox);
  const r = b.getBoundingClientRect();
  const wd = Math.min(300, window.innerWidth - 32);
  tipBox.style.width = `${wd}px`;
  tipBox.style.left = `${Math.max(16, Math.min(window.innerWidth - wd - 16, r.left + r.width / 2 - wd / 2)) + window.scrollX}px`;
  tipBox.style.top = `${r.bottom + window.scrollY + 6}px`;
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTip(); });
document.addEventListener('astro:before-swap', closeTip);

/** 하단 토스트(레이아웃 이동 없음) */
export function toast(text: string, ms = 2500) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.innerHTML = '<span></span>';
  t.firstElementChild!.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}
w.__wgToast = toast;

// ── PWA: 최소 서비스워커(정적 자산만 캐시) + 두 번째 방문부터 1회만 "홈 화면에 추가" 안내
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
const visits = get<number>('wg:visits', 0) + 1;
set('wg:visits', visits);
let installEvt: any = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; showInstall(); });
function showInstall() {
  if (visits < 2 || get<number>('wg:pwa', 0) || matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone) return;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && /safari/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);
  if (!installEvt && !ios) return;
  if (document.querySelector('.toast.pwa')) return;
  const ko = root.lang !== 'en';
  const bar = document.createElement('div');
  bar.className = 'toast pwa';
  bar.setAttribute('role', 'dialog');
  bar.innerHTML = installEvt
    ? `<span>${ko ? '홈 화면에 WeekendGap 추가' : 'Add WeekendGap to home screen'}</span><button type="button" data-a="i" style="width:auto;padding:0 12px">${ko ? '설치' : 'Install'}</button><button type="button" data-a="x" aria-label="${ko ? '닫기' : 'Close'}">✕</button>`
    : `<span>${ko ? '공유 → 홈 화면에 추가로 앱처럼 쓸 수 있어요' : 'Share → Add to Home Screen'}</span><button type="button" data-a="x" aria-label="${ko ? '닫기' : 'Close'}">✕</button>`;
  bar.addEventListener('click', async (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (!a) return;
    set('wg:pwa', 1); // 한 번 닫으면(또는 설치하면) 다시 띄우지 않는다
    bar.remove();
    if (a === 'i' && installEvt) { installEvt.prompt(); installEvt = null; }
  });
  document.body.appendChild(bar);
}
setTimeout(showInstall, 4000);

syncStars();
syncCur();
initSearch();
