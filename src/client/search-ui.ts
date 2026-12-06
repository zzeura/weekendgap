// 상단 검색창: 지원 종목 인덱스는 즉시, 전체 종목은 첫 입력 때 지연 로드. 서버 호출 없음(정적 JSON만).
import { prepare, search, type Prepared, type SearchItem } from '../lib/search';
import { pctArrow, dir } from '../lib/format';
import { iconColor, iconLetter } from '../lib/icon-color';
import { get, set } from './prefs';
import { liveChg, lang as getLang } from './state';

const MAX_RECENT = 5;
let supported: Prepared[] = [];
/** 지원 종목 인덱스(즉시 로드). 알림 배너도 이 결과를 쓴다 */
export const supportedIndex: Promise<SearchItem[]> = fetch('/search-index.json')
  .then((r) => (r.ok ? (r.json() as Promise<SearchItem[]>) : []))
  .catch(() => [] as SearchItem[]);
let all: Prepared[] | null = null;
let allLoading: Promise<void> | null = null;


function loadAll() {
  // 전체 목록은 [티커, 한글명, 영문명, 시장] 배열 형식(용량 절약)
  allLoading ??= fetch('/all-symbols.json')
    .then((r) => (r.ok ? (r.json() as Promise<[string, string, string, 'US' | 'KR'][]>) : []))
    .catch(() => [] as [string, string, string, 'US' | 'KR'][])
    .then((rows) => { all = rows.map(([t, ko, en, m]) => prepare({ t, ko: ko || undefined, en: en || undefined, m })); });
  return allLoading;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export function initSearch() {
  const box = document.querySelector<HTMLElement>('.sr');
  const input = document.getElementById('q') as HTMLInputElement | null;
  const dd = document.getElementById('dd');
  if (!box || !input || !dd) return;
  const lang = getLang();
  const L = lang === 'ko'
    ? { un: '주말 시세 없음', none: '주말 시세가 있는 종목이 아니에요', allLink: '지원 종목 전체 보기', recent: '최근 검색', low: '거래 적음' }
    : { un: 'No weekend price', none: 'No weekend price for this ticker', allLink: 'All supported tickers', recent: 'Recent', low: 'Thin trading' };

  supportedIndex.then((xs) => {
    supported = xs.map(prepare);
    if (document.activeElement === input && input.value) render();
  });

  let items: Prepared[] = [];
  let sel = -1;

  const hrefOf = (p: SearchItem) =>
    p.s ? `/${lang}/stock/${p.t}` : `/${lang}/unsupported?s=${encodeURIComponent(p.t)}&m=${p.m}`;

  function go(p: SearchItem) {
    const recent = get<SearchItem[]>('wg:recent', []).filter((x) => x && x.t !== p.t);
    const { t, ko, en, m, s } = p;
    set('wg:recent', [{ t, ko, en, m, s }, ...recent].slice(0, MAX_RECENT));
    location.href = hrefOf(p);
  }

  function open(v: boolean) {
    dd!.hidden = !v;
    input!.setAttribute('aria-expanded', String(v));
  }

  function row(p: SearchItem, i: number) {
    const c = p.s ? liveChg.get(p.t) : undefined;
    const name = (lang === 'ko' ? p.ko : p.en) || p.en || p.ko || p.t;
    return `<div class="dd-i${p.s ? '' : ' un'}" role="option" id="ddo${i}" data-i="${i}"${p.s ? ` data-t="${esc(p.t)}"` : ''} aria-selected="${i === sel}">`
      // 아이콘은 지원 종목에만(미지원 전체 목록 9,776개에는 쓰지 않는다)
      + (p.s ? (p.i ? `<span class="ic ic20" aria-hidden="true"><img src="/icons/${esc(p.t)}.webp" width="20" height="20" alt="" loading="lazy" decoding="async"></span>`
        : `<span class="ic ic20 icf" style="background:${iconColor(p.t)}" aria-hidden="true">${esc(iconLetter(p.t))}</span>`) : '')
      + `<span class="dd-n">${esc(name)}</span><span class="dd-t">${esc(p.t)}</span><span class="dd-r">`
      + (p.l ? `<span class="lq" title="${L.low}">⚠︎</span>` : '')
      // 지원 종목: 이번 방문에서 받은 마지막 값(메모리). 홈에서는 보이는 동안 실시간 구독(live-list)
      + (p.s ? `<span class="chg num ${c !== undefined ? dir(c) : 'flat'}">${c !== undefined ? pctArrow(c) : ''}</span>` : '')
      + (p.s ? '' : `<span class="dd-u">${L.un}</span>`)
      + '</span></div>';
  }

  function render() {
    const q = input!.value.trim();
    if (!q) {
      items = get<Prepared[]>('wg:recent', []).filter((x) => x && x.t);
      sel = -1;
      dd!.innerHTML = items.length ? `<div class="dd-h">${L.recent}</div>${items.map(row).join('')}` : '';
      open(items.length > 0);
      return;
    }
    items = search(all ? [...supported, ...all] : supported, q);
    sel = items.length ? 0 : -1;
    dd!.innerHTML = items.length
      ? items.map(row).join('')
      : `<div class="dd-e">${L.none}<br><a href="/${lang}#h-kr">${L.allLink} →</a></div>`;
    input!.setAttribute('aria-activedescendant', sel >= 0 ? `ddo${sel}` : '');
    open(true);
  }

  function move(d: number) {
    if (!items.length) return;
    sel = (sel + d + items.length) % items.length;
    dd!.querySelectorAll('.dd-i').forEach((el, i) => el.setAttribute('aria-selected', String(i === sel)));
    dd!.querySelector(`#ddo${sel}`)?.scrollIntoView({ block: 'nearest' });
    input!.setAttribute('aria-activedescendant', `ddo${sel}`);
  }

  input.addEventListener('input', () => {
    if (!all) loadAll().then(() => { if (input.value.trim()) render(); });
    render();
  });
  input.addEventListener('focus', render);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const p = items[sel >= 0 ? sel : 0];
      if (p) go(p);
    } else if (e.key === 'Escape') { open(false); input.blur(); }
  });
  // pointerdown: blur보다 먼저 처리되고, 모바일에서 탭 즉시 이동한다
  dd.addEventListener('pointerdown', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('.dd-i');
    if (el) { e.preventDefault(); go(items[Number(el.dataset.i)]); }
  });
  input.addEventListener('blur', () => setTimeout(() => open(false), 120));

  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
    const a = document.activeElement as HTMLElement | null;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable)) return;
    e.preventDefault();
    input.focus();
  });
}
