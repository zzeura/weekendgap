// 상단 검색창. 인덱스(지원 종목 + 전 종목)는 검색창 포커스 또는 첫 입력 때만 받는다(홈 초기 로드에 포함하지 않음, 정적 JSON).
// 빈 검색창 = 최근 검색 → 인기 종목 6개(홈은 화면의 인기 탭 목록, 다른 페이지는 자체 서버 /api/popular 세션 1회) → 초성 안내. 거래소 호출·구독 없음.
// 선물 있는 종목(+지수)은 위, 선물 없는 종목은 회색 "선물 없음". 거래대금이 적은 종목(24h $50만 미만)은 "거래 적음". 영문명·티커·한글 별명·초성 모두 매칭.
// 아이콘: 검색 결과·최근 검색 모두 같은 아이콘 마크업(iconHtml). 최근 검색은 저장된 값이 아니라 티커로 지원 인덱스를 다시 찾아 그린다.
import { prepare, search, type Prepared, type SearchItem } from '../lib/search';
import { iconHtml, iconSrc } from '../lib/icon-color';
import { get, set } from './prefs';
import { lang as getLang } from './state';
import { SEARCH_COPY } from '../lib/copy-search';
import { pickPopular, curTicker, type PopData } from '../lib/search-pop';

const MAX_RECENT = 5;
let supported: Prepared[] = [];
let bySym = new Map<string, Prepared>();
let all: Prepared[] | null = null;
let loading: Promise<void> | null = null;

/** 두 인덱스를 함께 받는다(포커스·첫 입력 때 1회) */
export function loadIndex(): Promise<void> {
  return (loading ??= Promise.all([
    fetch('/search-index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []) as Promise<SearchItem[]>,
    fetch('/all-symbols.json').then((r) => (r.ok ? r.json() : [])).catch(() => []) as Promise<[string, string, string, 'US' | 'KR', string?][]>,
  ]).then(([s, rows]) => {
    supported = s.map(prepare);
    bySym = new Map(supported.map((p) => [p.t, p]));
    all = rows.map(([t, ko, en, m, a]) => prepare({ t, ko: ko || undefined, en: en || undefined, m, ...(a ? { a: a.split('|') } : {}) }));
  }));
}
export const supportedItem = (t: string) => bySym.get(t);

// 인기 종목(빈 검색창, src/lib/search-pop.ts): 홈이면 화면의 인기 탭 목록(ul#pop, 서버가 넣은 순위·순서 그대로)을 쓰고,
// 다른 페이지는 자체 서버 /api/popular를 세션 동안 한 번만 받는다(sessionStorage). 거래소 호출 없음
let pop: PopData | null = null;
let popLoading: Promise<PopData | null> | null = null;
function homePop(): PopData | null {
  const ul = document.getElementById('pop');
  if (!ul) return null;
  const items: SearchItem[] = [...ul.querySelectorAll<HTMLElement>('li[data-t]')].map((li) => {
    const a = li.querySelector<HTMLElement>('a'), name = li.querySelector('.wr-n b')?.textContent ?? li.dataset.t!;
    return { t: li.dataset.t!, ko: name, en: name, m: li.classList.contains('m-KR') ? 'KR' : 'US', s: 1, ...(li.querySelector('.ic img') ? { i: 1 as const } : {}), ...(a?.dataset.h ? { h: a.dataset.h } : {}) };
  });
  return items.length ? { v: ul.dataset.v === '1' ? 1 : 0, items } : null;
}
export function loadPop(): Promise<PopData | null> {
  if (pop) return Promise.resolve(pop);
  return (popLoading ??= (async () => {
    try { const c = JSON.parse(sessionStorage.getItem('wg:pop') || 'null'); if (c?.items?.length) return (pop = c); } catch { /* 저장소 불가 */ }
    try {
      const r = await fetch('/api/popular');
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json() as PopData;
      if (!d?.items?.length) throw new Error('empty');
      try { sessionStorage.setItem('wg:pop', JSON.stringify(d)); } catch { /* 저장소 불가 */ }
      return (pop = d);
    } catch { popLoading = null; return null; } // 못 받으면 인기 영역 없이(다음 열기 때 다시)
  })());
}
/** 지금 쓸 인기 데이터: 홈 화면 목록이 6개를 채우면 그것, 아니면 받아 둔 서버 값 */
function popNow(exclude: string[]): PopData | null {
  const h = homePop();
  if (h && pickPopular(h.items, exclude).length >= 6) return h;
  return pop;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const missSent = new Set<string>();

export function initSearch() {
  const box = document.querySelector<HTMLElement>('.sr');
  const input = document.getElementById('q') as HTMLInputElement | null;
  const dd = document.getElementById('dd');
  if (!box || !input || !dd || input.dataset.init) return;
  input.dataset.init = '1';
  const lang = getLang();
  const ko = lang === 'ko';
  const L = SEARCH_COPY[lang];
  let items: SearchItem[] = [];
  let sel = -1;
  let missT = 0;

  const hrefOf = (p: SearchItem) => `/${lang}/stock/${encodeURIComponent(p.t)}`;
  const hd = box.closest<HTMLElement>('.hd');
  const cancel = document.getElementById('srx'), shade = document.getElementById('srbd');
  const root = document.documentElement;
  // ── 열기·닫기. 폰 폭(640px 미만)은 검색 화면: 헤더 = 검색창 + "취소"(.hd.sx), 뒤 화면 덮개·스크롤 잠금·inert, 기록 한 단계(#search)로 뒤로 가기 = 닫기.
  //    넓은 화면은 지금처럼 검색창 아래 목록(바깥 클릭·Esc·빈 검색어로 포커스가 빠지면 닫힘)
  let isOpen = false, mob = false, y0 = 0, inerted: HTMLElement[] = [];
  const vv = window.visualViewport;
  // 목록 높이: 헤더 아래 ~ 보이는 화면 아래 끝(키보드가 있으면 키보드 바로 위). visualViewport가 없으면 CSS(100dvh 기준)
  const fit = () => { if (!mob || !vv) return; const top = parseFloat(getComputedStyle(dd!).top) || 0; dd!.style.maxHeight = `${Math.max(120, Math.floor(vv.offsetTop + vv.height - top - 6))}px`; };
  function show() {
    dd!.hidden = false;
    input!.setAttribute('aria-expanded', 'true');
    if (isOpen) return;
    isOpen = true;
    cur = api;
    mob = MQ.matches;
    if (!mob) return;
    y0 = scrollY;
    hd?.classList.add('sx');
    root.classList.add('sx-lock');
    // 스크린리더가 뒤 페이지로 빠지지 않게(헤더 밖 본문·푸터)
    inerted = [...document.body.children].filter((el): el is HTMLElement => el instanceof HTMLElement && !el.contains(box) && !el.inert);
    for (const el of inerted) el.inert = true;
    fit();
    vv?.addEventListener('resize', fit);
    vv?.addEventListener('scroll', fit);
    pushStep();
  }
  /** 화면만 닫는다(기록은 건드리지 않음) */
  function hide(clear = false) {
    dd!.hidden = true;
    input!.setAttribute('aria-expanded', 'false');
    if (clear) input!.value = '';
    if (!isOpen) return;
    isOpen = false;
    hd?.classList.remove('sopen');
    if (!mob) return;
    mob = false;
    hd?.classList.remove('sx');
    root.classList.remove('sx-lock');
    for (const el of inerted) el.inert = false;
    inerted = [];
    vv?.removeEventListener('resize', fit);
    vv?.removeEventListener('scroll', fit);
    dd!.style.maxHeight = '';
    if (scrollY !== y0) scrollTo(0, y0); // 뒤 페이지 스크롤 위치는 열기 전 그대로
  }
  // 기록 한 단계: 라우터(ClientRouter)가 있으면 라우터의 navigate로 #search(같은 페이지 해시 이동 = 다시 받지 않음, 뒤로 가기도 해시 이동),
  // 아직 없으면(첫 가격 전) 해시만 바꾼다(라우터 없음 → 브라우저 기본). 같은 주소에 상태만 넣으면 라우터가 뒤로 가기를 페이지 이동으로 처리해 다시 그린다
  async function pushStep() {
    if (location.hash === STEP) return;
    try { sessionStorage.setItem('wg:sx', location.pathname); } catch { /* 저장소 불가 */ } // 열린 채 새로고침하면 router.ts가 단계를 되돌린다
    const nav = (window as { __wgNav?: (href: string) => Promise<void> }).__wgNav; // router.ts가 불러와졌으면
    if (nav && typeof history.state?.index === 'number') {
      try { await nav(location.pathname + location.search + STEP); return; } catch { /* 아래 해시 */ }
    }
    if (isOpen && mob && location.hash !== STEP) location.hash = STEP.slice(1);
  }
  let backDone: (() => void) | null = null;
  /** 사용자가 닫음(취소·덮개·Esc·종목 선택): 폰 폭이면 기록 단계도 되돌린다(뒤로 가기 한 번이 그대로 이전 페이지로) */
  function close(clear = false): Promise<void> {
    const wasMob = mob;
    hide(clear);
    if (document.activeElement === input) input!.blur();
    if (!wasMob || location.hash !== STEP) return Promise.resolve();
    return new Promise((res) => { backDone = res; history.back(); setTimeout(() => { if (backDone === res) { backDone = null; res(); } }, 800); });
  }
  // 뒤로 가기(기록 단계를 떠남) = 닫기. 앞으로 가기로 단계에 다시 오면 열지 않고 되돌린다. bfcache 복귀도 열린 채로 두지 않는다
  const api = {
    pop() {
      if (location.hash === STEP) { if (!isOpen) history.back(); return; }
      try { sessionStorage.removeItem('wg:sx'); } catch { /* 저장소 불가 */ }
      if (isOpen && mob) { hide(); refocus(); }
      const r = backDone; backDone = null; r?.();
    },
    show(persisted: boolean) { if (persisted && (isOpen || location.hash === STEP)) { if (isOpen) close(); else history.back(); } },
  };
  cur = api;
  // 닫은 뒤 포커스: 종목 페이지(좁은 폭)는 🔍 버튼으로. 홈은 검색창에 다시 두면 키보드가 올라오므로 두지 않는다
  const refocus = () => { const b = document.getElementById('sbtn'); if (b && b.offsetParent) b.focus({ preventScroll: true }); };
  MQ.addEventListener?.('change', () => { if (isOpen && mob && !MQ.matches) close(); });

  function go(p: SearchItem) {
    const recent = get<{ t: string }[]>('wg:recent', []).filter((x) => x && x.t && x.t !== p.t);
    // i(로고 있음)도 저장: 인덱스가 오기 전 첫 그리기에서도 로고 칸으로(대체 글자 → 로고 깜빡임 없음)
    set('wg:recent', [{ t: p.t, ko: p.ko, en: p.en, m: p.m, s: p.s, i: p.i }, ...recent].slice(0, MAX_RECENT));
    // 기록 단계를 먼저 되돌린 뒤 이동(되돌리기가 새 페이지 기록을 지우지 않게)
    close().then(() => {
      const a = document.createElement('a');
      a.href = hrefOf(p);
      if (p.h) a.dataset.h = p.h;
      document.body.appendChild(a);
      a.click(); // ClientRouter가 가로채 사이트 내 이동(소켓 유지). 진입 REST 미리 받기도 이 클릭에서(common.ts)
      a.remove();
    });
  }
  function open(v: boolean) { if (v) show(); else hide(); }
  // 인기 한 칸: 순위 숫자 · 로고 · 종목명(가격 없음). 순위는 이 목록 안의 순서(1~6)
  function popRow(p: SearchItem, i: number, k: number, n: number) {
    const x = bySym.get(p.t) || p;
    const name = (ko ? x.ko : x.en) || x.en || x.ko || x.t;
    return `<div class="dd-i dd-p" role="option" id="ddo${i}" data-i="${i}"${x.h ? ` data-h="${esc(x.h)}"` : ''} aria-selected="${i === sel}" aria-setsize="${n}" aria-posinset="${k + 1}">`
      + `<span class="dd-k num" aria-hidden="true">${k + 1}</span>` + iconHtml(x.t, !!x.i, 20) + `<span class="dd-n">${esc(name)}</span></div>`;
  }
  function row(p: SearchItem, i: number, k?: number, n?: number) {
    // 지원 종목이면 지원 인덱스의 값(아이콘 유무·헤드라인)으로 다시 그린다(최근 검색에 저장된 값을 믿지 않음)
    const x = (p.s && bySym.get(p.t)) || p;
    const name = (ko ? x.ko : x.en) || x.en || x.ko || x.t;
    return `<div class="dd-i${x.s ? '' : ' un'}" role="option" id="ddo${i}" data-i="${i}"${x.h ? ` data-h="${esc(x.h)}"` : ''} aria-selected="${i === sel}"${n ? ` aria-setsize="${n}" aria-posinset="${k! + 1}"` : ''}>`
      + iconHtml(x.t, !!x.i, 20)
      + `<span class="dd-n">${esc(name)}</span><span class="dd-t">${esc(x.t)}</span><span class="dd-r">`
      + (x.l ? `<span class="dd-u">${L.low}</span>` : '')
      + (x.s ? '' : `<span class="dd-u">${L.un}</span>`)
      + '</span></div>';
  }
  function render() {
    const q = input!.value.trim();
    if (!q) {
      const recent = get<Prepared[]>('wg:recent', []).filter((x) => x && x.t).map((x) => (x.s && bySym.get(x.t)) || x);
      const cur = curTicker(location.pathname);
      const ex = [...recent.map((x) => x.t), ...(cur ? [cur] : [])];
      const pd = popNow(ex);
      const pl = pd ? pickPopular(pd.items, ex) : [];
      items = [...recent, ...pl];
      sel = -1;
      // 최근 검색(있으면) → 인기 종목 6개(2열 3줄, 받은 뒤에만: 빈 틀 없음, 최근 검색 아래에만 붙어 최근 검색 줄은 밀리지 않음) → 초성 안내(작게, 맨 아래)
      const grp = (id: string, title: string, xs: SearchItem[], at: number, cls: string, f: (p: SearchItem, i: number, k: number, n: number) => string, extra = '') =>
        `<div role="group" aria-labelledby="${id}"><div class="dd-h${extra ? ' dd-hr' : ''}"><span id="${id}">${title}</span>${extra}</div><div class="${cls}">${xs.map((p, k) => f(p, at + k, k, xs.length)).join('')}</div></div>`;
      dd!.innerHTML = (recent.length ? grp('ddh-r', L.recent, recent, 0, 'dd-l', (p, i, k, n) => row(p, i, k, n), `<button type="button" class="dd-clr" aria-label="${L.clearLabel}">${L.clear}</button>`) : '')
        + (pl.length ? grp('ddh-p', pd!.v ? L.popV : L.popD, pl, recent.length, 'dd-g', popRow) : '')
        + `<div class="dd-tip">${L.hint}</div>`;
      input!.setAttribute('aria-activedescendant', '');
      open(true);
      if (!pd) loadPop().then((d) => { if (d && isOpen && !input!.value.trim()) render(); });
      return;
    }
    items = search(all ? [...supported, ...all] : supported, q);
    sel = items.length ? 0 : -1;
    dd!.innerHTML = items.length ? items.map((p, i) => row(p, i)).join('') : `<div class="dd-e">${L.none}</div>`;
    input!.setAttribute('aria-activedescendant', sel >= 0 ? `ddo${sel}` : '');
    open(true);
    // 결과 0건 검색어: 1.5초 멈추면 1회 기록(일별 집계, 개인정보 없음). 인덱스가 다 받아진 뒤에만
    clearTimeout(missT);
    if (!items.length && all) missT = window.setTimeout(() => reportMiss(q), 1500);
  }
  function reportMiss(q: string) {
    const k = q.toLowerCase().slice(0, 30);
    if (k.length < 2 || missSent.has(k) || input!.value.trim() !== q) return;
    missSent.add(k);
    navigator.sendBeacon?.('/api/search-miss', JSON.stringify({ q: k }));
  }
  function move(d: number) {
    if (!items.length) return;
    sel = (sel + d + items.length) % items.length;
    dd!.querySelectorAll('.dd-i').forEach((el, i) => el.setAttribute('aria-selected', String(i === sel)));
    dd!.querySelector(`#ddo${sel}`)?.scrollIntoView({ block: 'nearest' });
    input!.setAttribute('aria-activedescendant', `ddo${sel}`);
  }
  const ensure = () => loadIndex().then(() => { if (isOpen) render(); });
  // 최근 검색 종목 로고 미리 받기: 포커스보다 먼저(손가락·마우스가 닿을 때) 한 번. 화면의 <img>와 같은 URL(?v= 포함)이라 캐시가 그대로 쓰인다.
  // 로고 없음이 확실한 항목(지원 종목인데 i 없음)은 받지 않는다(404 방지). 예전 저장값(i 정보 없음, s 없음)은 건너뛴다
  let warmed = false;
  const warm = () => {
    if (warmed) return;
    warmed = true;
    const recent = get<{ t: string; s?: unknown; i?: 1 }[]>('wg:recent', []);
    const img = (x: { t: string; i?: 1 }) => { if (x?.t && x.i && /^[A-Z0-9.]+$/.test(x.t)) new Image().src = iconSrc(x.t); };
    recent.forEach(img);
    // 인기 6개도(최근 검색·지금 종목을 뺀 실제로 보일 것만). 홈이면 화면 목록, 아니면 /api/popular(세션 1회)
    const cur = curTicker(location.pathname), ex = [...recent.map((x) => x?.t), ...(cur ? [cur] : [])];
    const h = homePop();
    if (h && pickPopular(h.items, ex).length >= 6) pickPopular(h.items, ex).forEach(img);
    else loadPop().then((d) => d && pickPopular(d.items, ex).forEach(img));
  };
  input.addEventListener('pointerdown', warm, { passive: true });
  input.addEventListener('mouseenter', warm, { passive: true });
  input.addEventListener('focus', () => {
    warm();
    ensure();
    render();
  });
  input.addEventListener('input', () => { ensure(); render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); const p = items[sel >= 0 ? sel : 0]; if (p) go(p); }
    else if (e.key === 'Escape') close();
  });
  // ── 고르기는 click(누르고 뗌)으로만. 손가락이 닿는 순간에는 이동하지 않고, 10px 넘게 움직였거나 목록이 스크롤됐으면 고른 것으로 치지 않는다.
  //    마우스는 누를 때 기본 동작을 막아 검색창 포커스를 유지(넓은 화면의 빈 검색어 blur 닫힘 방지). 미리 받기(진입 REST)는 이동하는 click에서만
  let press: { x: number; y: number; top: number; moved: boolean } | null = null;
  // 목록을 밀기 시작하면 키보드를 내린다(검색 화면·글자는 그대로, 검색창을 다시 누르면 키보드가 올라옴)
  const dropKb = () => { if (mob && document.activeElement === input) input.blur(); };
  dd.addEventListener('pointerdown', (e) => {
    press = { x: e.clientX, y: e.clientY, top: dd.scrollTop, moved: false };
    if (e.pointerType === 'mouse') e.preventDefault();
    // 손가락이 닿는 순간의 종목 미리 구독·진입 REST(common.ts prefetch, [data-h])는 목록 안에서는 하지 않는다: 스크롤하다 스친 항목 때문에 요청이 나가지 않게.
    // 고르면(click) 이동 링크의 click에서 진입 REST(common.ts). 마우스 올림(80ms 머묾) 규칙은 그대로
    else e.stopPropagation();
  });
  dd.addEventListener('pointermove', (e) => { if (press && !press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) { press.moved = true; dropKb(); } }, { passive: true });
  dd.addEventListener('pointercancel', () => { if (press) press.moved = true; dropKb(); }); // 브라우저가 스크롤로 가져감
  dd.addEventListener('touchmove', dropKb, { passive: true });
  dd.addEventListener('scroll', () => { if (press) press.moved = true; dropKb(); }, { passive: true });
  dd.addEventListener('click', (e) => {
    const t = e.target as Element, pr = press;
    press = null;
    if (t.closest('.dd-clr')) { set('wg:recent', []); render(); return; } // 최근 검색 지우기(확인 없이)
    const el = t.closest<HTMLElement>('.dd-i');
    if (!el || (pr && (pr.moved || Math.abs(dd.scrollTop - pr.top) > 2))) return;
    const p = items[Number(el.dataset.i)];
    if (p) go(p);
  });
  // 닫힌 뒤(Esc·선택 후 등) 포커스가 남아 있는 검색창을 다시 누르면 focus 이벤트가 없으므로 여기서 바로 다시 연다
  input.addEventListener('pointerdown', () => { if (dd.hidden && document.activeElement === input) { ensure(); render(); } });
  input.addEventListener('click', () => { if (dd.hidden) { ensure(); render(); } });
  // 넓은 화면: 빈 검색어로 포커스가 빠지면 닫힘(지금 동작). 폰 폭 검색 화면은 포커스가 빠져도(키보드가 내려가도) 열린 채로
  input.addEventListener('blur', () => setTimeout(() => { if (isOpen && !mob && !input.value.trim()) hide(); }, 150));
  cancel?.addEventListener('click', () => { close(true).then(refocus); });
  shade?.addEventListener('click', () => { close().then(refocus); });
  // 덮개·헤더에서 손가락으로 밀어도 뒤 페이지가 움직이지 않게
  for (const el of [shade, hd]) el?.addEventListener('touchmove', (e) => { if (mob && isOpen && !dd.contains(e.target as Node)) e.preventDefault(); }, { passive: false });
  // 넓은 화면: 바깥 클릭으로 닫힘. 헤더 🔍 버튼(#sbtn)은 바깥이 아니다(같은 클릭에서 common.ts가 연 목록을 바로 닫으면 두 번째부터 안 열림)
  document.addEventListener('click', (e) => { if (box.isConnected && isOpen && !mob && !box.contains(e.target as Node) && !(e.target as Element).closest?.('#sbtn')) hide(); });
}

// 뒤로 가기·bfcache: 지금 페이지의 검색창 하나에만(사이트 내 이동으로 헤더가 바뀌면 새 검색창이 cur)
const STEP = '#search';
const MQ = matchMedia('(max-width:639.98px)');
let cur: { pop(): void; show(persisted: boolean): void } | null = null;
addEventListener('popstate', () => cur?.pop());
addEventListener('pageshow', (e) => cur?.show(e.persisted));
