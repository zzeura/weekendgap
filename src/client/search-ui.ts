// 상단 검색창. 인덱스(지원 종목 + 전 종목)는 검색창 포커스 또는 첫 입력 때만 받는다(홈 초기 로드에 포함하지 않음). 서버 호출 없음(정적 JSON).
// 선물 있는 종목(+지수)은 위, 선물 없는 종목은 회색 "선물 없음". 거래대금이 적은 종목(24h $50만 미만)은 "거래 적음". 영문명·티커·한글 별명·초성 모두 매칭.
// 아이콘: 검색 결과·최근 검색 모두 같은 아이콘 마크업(iconHtml). 최근 검색은 저장된 값이 아니라 티커로 지원 인덱스를 다시 찾아 그린다.
import { prepare, search, type Prepared, type SearchItem } from '../lib/search';
import { iconHtml, iconSrc } from '../lib/icon-color';
import { get, set } from './prefs';
import { lang as getLang } from './state';
import { SEARCH_COPY } from '../lib/copy';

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
  let items: Prepared[] = [];
  let sel = -1;
  let missT = 0;

  const hrefOf = (p: SearchItem) => `/${lang}/stock/${encodeURIComponent(p.t)}`;
  function go(p: SearchItem) {
    const recent = get<{ t: string }[]>('wg:recent', []).filter((x) => x && x.t && x.t !== p.t);
    // i(로고 있음)도 저장: 인덱스가 오기 전 첫 그리기에서도 로고 칸으로(대체 글자 → 로고 깜빡임 없음)
    set('wg:recent', [{ t: p.t, ko: p.ko, en: p.en, m: p.m, s: p.s, i: p.i }, ...recent].slice(0, MAX_RECENT));
    open(false);
    input!.blur();
    const a = document.createElement('a');
    a.href = hrefOf(p);
    if (p.h) a.dataset.h = p.h;
    document.body.appendChild(a);
    a.click(); // ClientRouter가 가로채 사이트 내 이동(소켓 유지)
    a.remove();
  }
  function open(v: boolean) { dd!.hidden = !v; input!.setAttribute('aria-expanded', String(v)); }
  function row(p: SearchItem, i: number) {
    // 지원 종목이면 지원 인덱스의 값(아이콘 유무·헤드라인)으로 다시 그린다(최근 검색에 저장된 값을 믿지 않음)
    const x = (p.s && bySym.get(p.t)) || p;
    const name = (ko ? x.ko : x.en) || x.en || x.ko || x.t;
    return `<div class="dd-i${x.s ? '' : ' un'}" role="option" id="ddo${i}" data-i="${i}"${x.h ? ` data-h="${esc(x.h)}"` : ''} aria-selected="${i === sel}">`
      + iconHtml(x.t, !!x.i, 20)
      + `<span class="dd-n">${esc(name)}</span><span class="dd-t">${esc(x.t)}</span><span class="dd-r">`
      + (x.l ? `<span class="dd-u">${L.low}</span>` : '')
      + (x.s ? '' : `<span class="dd-u">${L.un}</span>`)
      + '</span></div>';
  }
  function render() {
    const q = input!.value.trim();
    if (!q) {
      items = get<Prepared[]>('wg:recent', []).filter((x) => x && x.t).map((x) => (x.s && bySym.get(x.t)) || x);
      sel = -1;
      // 최근 검색이 없으면 그 자리에 초성 검색 안내 한 줄(최근 검색이 있으면 표시 안 함)
      dd!.innerHTML = items.length ? `<div class="dd-h">${L.recent}</div>${items.map(row).join('')}` : `<div class="dd-tip">${L.hint}</div>`;
      open(true);
      return;
    }
    items = search(all ? [...supported, ...all] : supported, q);
    sel = items.length ? 0 : -1;
    dd!.innerHTML = items.length ? items.map(row).join('') : `<div class="dd-e">${L.none}</div>`;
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
  const ensure = () => loadIndex().then(() => { if (document.activeElement === input) render(); });
  // 최근 검색 종목 로고 미리 받기: 포커스보다 먼저(손가락·마우스가 닿을 때) 한 번. 화면의 <img>와 같은 URL(?v= 포함)이라 캐시가 그대로 쓰인다.
  // 로고 없음이 확실한 항목(지원 종목인데 i 없음)은 받지 않는다(404 방지). 예전 저장값(i 정보 없음, s 없음)은 건너뛴다
  let warmed = false;
  const warm = () => {
    if (warmed) return;
    warmed = true;
    for (const x of get<{ t: string; s?: unknown; i?: 1 }[]>('wg:recent', [])) if (x?.t && x.i && /^[A-Z0-9.]+$/.test(x.t)) new Image().src = iconSrc(x.t);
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
    else if (e.key === 'Escape') { open(false); input.blur(); }
  });
  dd.addEventListener('pointerdown', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('.dd-i');
    if (el) { e.preventDefault(); go(items[Number(el.dataset.i)]); }
  });
  // 닫힌 뒤(Esc·선택 후 등) 포커스가 남아 있는 검색창을 다시 누르면 focus 이벤트가 없으므로 여기서 바로 다시 연다
  input.addEventListener('pointerdown', () => { if (dd.hidden && document.activeElement === input) { ensure(); render(); } });
  input.addEventListener('click', () => { if (dd.hidden) { ensure(); render(); } });
  // 입력 중(검색어가 있을 때)에는 스크롤 등으로 포커스가 빠져도 목록을 유지하고, 검색창 바깥을 누를 때 닫는다
  const close = () => { open(false); box.closest('.hd')?.classList.remove('sopen'); };
  input.addEventListener('blur', () => setTimeout(() => { if (!input.value.trim()) close(); }, 150));
  document.addEventListener('click', (e) => { if (box.isConnected && !dd.hidden && !box.contains(e.target as Node)) close(); });
}
