// 사이트 내 이동(Astro ClientRouter) 대응: 번들 스크립트는 한 번만 실행되므로, 페이지 초기화는 astro:page-load마다
// 루트 요소가 새로 생겼을 때 한 번 하고, 정리 함수는 다음 이동(astro:before-swap) 때 부른다.
let navigated = false;
let navStart = 0;
document.addEventListener('astro:before-preparation', () => { navStart = performance.now(); });
document.addEventListener('astro:after-swap', () => { navigated = true; });

/** 이번 페이지가 첫 진입인지 사이트 내 이동인지(텔레메트리) */
export const entryMode = (): 'entry' | 'nav' => (navigated ? 'nav' : 'entry');
/** 첫 가격까지 시간의 기준 시각: 첫 진입은 navigation 시작(0), 사이트 내 이동은 클릭 시각 */
export const pageStart = () => (navigated ? navStart : 0);

export function onPage(id: string, init: (root: HTMLElement) => (() => void) | void) {
  const run = () => {
    const r = document.getElementById(id);
    if (!r || r.dataset.init) return;
    r.dataset.init = '1';
    const dispose = init(r);
    if (!dispose) return;
    const off = () => { document.removeEventListener('astro:before-swap', off); dispose(); };
    document.addEventListener('astro:before-swap', off);
  };
  run();
  document.addEventListener('astro:page-load', run);
}

/** 정리 묶음: 타이머·옵저버·구독 해제를 한 번에 */
export function bag() {
  const fs: (() => void)[] = [];
  return {
    add<T extends () => void>(f: T) { fs.push(f); return f; },
    interval(f: () => void, ms: number) { const t = window.setInterval(f, ms); fs.push(() => clearInterval(t)); return t; },
    on(t: EventTarget, ev: string, f: EventListener) { t.addEventListener(ev, f); fs.push(() => t.removeEventListener(ev, f)); },
    dispose() { while (fs.length) try { fs.pop()!(); } catch { /* 계속 */ } },
  };
}
