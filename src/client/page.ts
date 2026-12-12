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
    on(t: EventTarget, ev: string, f: EventListener) { t.addEventListener(ev, f); fs.push(() => t.removeEventListener(ev, f)); },
    dispose() { while (fs.length) try { fs.pop()!(); } catch { /* 계속 */ } },
  };
}

/**
 * 지연 로드 영역의 시작 보장(홈 많이 움직인 종목·요약 줄·스파크라인, 종목 상세 관련 종목): 청크 불러오기·시작이 실패하거나(배포 직후 옛 HTML이
 * 사라진 해시 청크를 부름 — 2026-12-12 재현) ms 안에 시작하지 못하면 fallback(같은 자리 안에서 안내·빈 틀 멈춤, 세로 이동 없음).
 * 화면으로 돌아올 때(visibilitychange) 아직 시작 못 했으면 한 번 더 시도. 요청·구독은 start 안의 기존 코드 그대로
 */
export function lazyStart(bg: ReturnType<typeof bag>, start: () => Promise<unknown>, fallback: () => void, ms = 5000) {
  let ok = false, busy = false, fb = false;
  const fail = () => { if (!ok && !fb) { fb = true; fallback(); } };
  const t = window.setTimeout(fail, ms);
  const go = () => {
    if (ok || busy) return;
    busy = true;
    start().then(() => { ok = true; clearTimeout(t); }, () => { clearTimeout(t); fail(); }).finally(() => { busy = false; });
  };
  go();
  bg.on(document, 'visibilitychange', () => { if (!document.hidden) go(); });
  bg.add(() => clearTimeout(t));
}
