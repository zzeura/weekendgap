// 모든 페이지 공통(한 번만 실행, 사이트 내 이동에도 유지): 테마, 관심 별, 통화 토글, 검색, 뒤로/검색 버튼,
// 종목 링크 미리 구독(pointerdown·hover, REST 없음)·누를 때 진입 REST, 용어 ⓘ, PWA(서비스워커·홈 화면 추가 안내).
import { get, set, syncStars, toggleWatch } from './prefs';
import { watch, warm, HIDDEN_CLOSE_MS, type Ex } from './store';
import { applyInternalParam } from '../lib/internal';
import { watchInternalMark } from './internal-mark';
// 첫 가격과 무관한 기능은 필요할 때 불러온다(동적 import): 검색(포커스·첫 입력·'/' 키), 용어 ⓘ, PWA 안내
const initSearch = () => {
  const q = document.getElementById('q') as HTMLInputElement | null;
  if (!q || q.dataset.lazy) return;
  q.dataset.lazy = '1';
  const load = () => import('./search-ui').then((m) => { m.initSearch(); if (document.activeElement === q) q.dispatchEvent(new Event('focus')); if (q.value) q.dispatchEvent(new Event('input')); });
  q.addEventListener('focus', load, { once: true });
  q.addEventListener('pointerdown', () => { import('./search-ui'); }, { once: true });
};

// 내부 접속 표시(?wg_internal=1/0): 쿠키·localStorage 저장 후 주소에서 쿼리 제거(src/lib/internal.ts)
watchInternalMark(); // 푸터 "· 내부 접속": pageshow·탭 복귀·이동마다 다시 확인
// 첫 진입은 <head> 인라인 스크립트가 이미 처리했다. 여기서는 사이트 내 이동으로 쿼리가 붙은 주소에 온 경우만
document.addEventListener('astro:page-load', () => {
  if (!location.search.includes('wg_internal=')) return;
  let ls: Storage | null = null;
  try { ls = localStorage; } catch { /* 저장소 불가 */ }
  const next = applyInternalParam(location.href, { setCookie: (c) => { document.cookie = c; }, ls });
  if (next !== null) { history.replaceState(history.state, '', next); w.__wgP?.(); }
});

const root = document.documentElement;
const w = window as any;

// 사이트 내 이동 뒤: 새 문서의 루트 속성(data-theme 등)이 기본값으로 바뀌므로 저장된 설정을 다시 적용
document.addEventListener('astro:after-swap', () => w.__wgP?.());
// 첫 페이지는 바로(라우터는 지연 로딩이라 첫 astro:page-load를 기다리지 않는다), 이후는 사이트 내 이동마다
const onLoad = () => { syncStars(); syncCur(); initSearch(); };
document.addEventListener('astro:page-load', onLoad);
onLoad();

document.addEventListener('click', (e) => {
  const t = e.target as Element;
  const btn = t.closest<HTMLButtonElement>('button');
  if (!btn) return;
  if (btn.id === 'theme') {
    const next = root.dataset.theme === 'light' ? 'dark' : 'light';
    set('wg:theme', next);
    w.__wgP?.();
  } else if (btn.id === 'wgi') {
    const h = document.getElementById('wgih');
    if (h) { h.hidden = !h.hidden; btn.setAttribute('aria-expanded', String(!h.hidden)); }
  } else if (btn.id === 'back') {
    if (history.length > 1 && document.referrer.startsWith(location.origin)) history.back();
    else location.href = `/${root.lang === 'en' ? 'en' : 'ko'}`;
  } else if (btn.id === 'sbtn') {
    w.__wgSY = scrollY; // 폰 폭 검색 화면이 닫을 때 돌아갈 위치(WebKit은 검색창 포커스 뒤 검색 화면 코드가 오기 전에 페이지를 움직이기도 함)
    btn.closest('.hd')?.classList.add('sopen');
    document.getElementById('q')?.focus({ preventScroll: true }); // 방금 보이게 한 검색창에 포커스하며 페이지가 맨 위로 튀지 않게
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
//    거래소 REST: 마우스 올림은 같은 링크 위에 80ms 이상 머물 때만 진입 REST(warm: 스치듯 지나가면 없음), 마우스 누르기 시작은 없음(pre).
//    터치 누르기 시작은 지금처럼 값이 없을 때만(detail → store refresh): 손을 떼기(click)까지 기다리면 첫 가격이 늦어지므로.
//    실제로 누르면(click) 진입 REST를 바로(warm). 같은 종목은 5초(aggTrades)·60초(ticker/24hr) 규칙으로 하나
const pre = new Set<string>();
let hovH: string | undefined, hovT = 0;
function prefetch(e: Event) {
  const a = (e.target as Element).closest?.<HTMLElement>('[data-h]');
  const h = a?.dataset.h;
  if (e.type === 'mouseover' && h !== hovH) {
    clearTimeout(hovT); hovH = h;
    if (h?.[0] === 'b') hovT = window.setTimeout(() => warm(h.slice(3)), 80);
  }
  const touch = e.type === 'pointerdown' && (e as PointerEvent).pointerType !== 'mouse';
  const id = `${touch ? 'd' : 'p'}${h}`;
  if (!h || pre.has(id)) return;
  const i = h.indexOf(':');
  const ex = h.slice(0, i) as Ex, sym = h.slice(i + 1);
  if (ex !== 'hl' && ex !== 'bn') return;
  pre.add(id);
  const release = watch({ ex, sym }, touch ? 'detail' : 'pre');
  setTimeout(() => { release(); pre.delete(id); }, 100);
}
document.addEventListener('pointerdown', prefetch, { passive: true });
document.addEventListener('mouseover', prefetch, { passive: true });
// 실제로 누름(이동 확정): 진입 REST를 바로(store.ts warm). 사이트 내 이동일 때만 = 라우터(document 클릭)가 가로챈 클릭(defaultPrevented).
// 새 탭(수정 키)·라우터를 불러오기 전(전체 새로 고침: 도착 페이지 <head>가 부른다)·링크 안 버튼(별 등)은 건너뛴다. window라 라우터 다음에 실행
addEventListener('click', (e) => {
  const t = e.target as Element, h = t.closest?.<HTMLElement>('a[data-h]')?.dataset.h;
  if (e.defaultPrevented && h?.[0] === 'b' && !t.closest('button')) warm(h.slice(3));
});

// ── 용어 ⓘ 팝오버(문서 위에 겹쳐 띄움, 레이아웃 이동 없음) — 처음 누를 때 불러온다
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('button[data-tip]');
  if (b) { e.preventDefault(); e.stopPropagation(); import('./tip').then((m) => m.openTip(b)); }
}, true);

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

// ── PWA: 최소 서비스워커(정적 자산만 캐시) + 두 번째 방문부터 1회만 "홈 화면에 추가" 안내(안내 코드는 나중에 불러온다)
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
const visits = get<number>('wg:visits', 0) + 1;
set('wg:visits', visits);
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); w.__wgInstall = e; if (visits >= 2) import('./pwa').then((m) => m.showInstall()); });
if (visits >= 2 && !get<number>('wg:pwa', 0)) setTimeout(() => import('./pwa').then((m) => m.showInstall()), 4000);

// ── 오래 열어 둔 탭이 새 배포를 알아챔(옛 HTML·CSS·JS가 오류 없이 계속 도는 경우: 2026-12-12 아이폰 사파리 재현).
// 기준 = 지금 돌고 있는 코드의 빌드 값(<head> 인라인 window.__wgB, src/layouts/Base.astro). 새로고침 규칙은 window.__wgReload 하나(같은 빌드 값 1회·60초).
//  1) 사이트 안 이동: 라우터가 받은 새 HTML의 meta wg-build가 다르면 화면 교체 대신 그 주소로 전체 이동(라우터가 location.href, 추가 요청 없음)
//  2) 5분 넘게(store.ts HIDDEN_CLOSE_MS) 숨겼다 복귀: /version.txt(정적·no-cache·Functions 안 거침) 1회 → 다르면 새로고침. 짧은 숨김은 확인 안 함, 실패는 조용히
//  검색 입력 중(검색창 포커스·검색 화면 열림)이면 끝날 때까지 미룬다. 로컬 빌드('dev')·관리 화면은 끔. 가격·구독 흐름은 건드리지 않는다
function staleWatch() {
  const B = w.__wgB as string | undefined, rl = w.__wgReload as ((k?: string, nav?: boolean) => boolean) | undefined;
  if (!B || B === 'dev' || !rl || location.pathname.startsWith('/admin')) return;
  document.addEventListener('astro:before-preparation', (e) => {
    const ev = e as Event & { loader: () => Promise<void>; newDocument: Document };
    const load = ev.loader;
    ev.loader = async () => {
      await load();
      const nb = ev.newDocument?.querySelector<HTMLMetaElement>('meta[name="wg-build"]')?.content;
      if (!ev.defaultPrevented && nb && nb !== B && rl(nb, true)) ev.preventDefault();
    };
  });
  const typing = () => document.activeElement?.id === 'q' || !!document.querySelector('.hd.sx,.hd.sopen');
  const reload = (v: string) => { if (typing()) setTimeout(reload, 1000, v); else rl(v); };
  let hidAt = 0, busy = false;
  const back = () => {
    const long = hidAt > 0 && Date.now() - hidAt > HIDDEN_CLOSE_MS;
    hidAt = 0;
    if (!long || busy) return;
    busy = true;
    fetch('/version.txt', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((v) => {
      v = v.trim();
      if (/^[\w-]{1,40}$/.test(v) && v !== 'dev' && v !== B) reload(v);
    }).catch(() => {}).finally(() => { busy = false; });
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) hidAt ||= Date.now(); else back(); });
  addEventListener('pagehide', () => { hidAt ||= Date.now(); });
  addEventListener('pageshow', (e) => { if (e.persisted) back(); });
}
staleWatch();

syncStars();
syncCur();
initSearch();

// ── 접속 세기(관리 화면용, 개인정보 없음): 첫 실시간 가격이 화면에 나간 뒤 유휴 시간에 불러온다.
//    가격이 없는 페이지(가격 안내 등)는 8초 뒤. 관리 화면 자신은 세지 않는다
if (!location.pathname.startsWith('/admin')) {
  let go = false;
  const start = () => {
    if (go) return;
    go = true;
    const idle = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 5000 }) : setTimeout(f, 1500));
    idle(() => import('./presence').then((m) => m.startPresence()).catch(() => {}));
  };
  document.addEventListener('wg:first-price', start, { once: true });
  setTimeout(start, 8000);
}
