// 모든 페이지 공통: 테마 토글, 등락 색 규칙, 관심종목 별, 검색창
import { get, set, syncStars, toggleWatch } from './prefs';
import { initSearch, supportedIndex } from './search-ui';
import { TERMS, type TermKey } from '../lib/terms';

const root = document.documentElement;

document.getElementById('theme')?.addEventListener('click', () => {
  const next = root.dataset.theme === 'light' ? 'dark' : 'light';
  root.dataset.theme = next;
  set('wg:theme', next);
  const m = document.querySelector<HTMLMetaElement>('meta[name=theme-color]');
  if (m) m.content = next === 'light' ? '#F5F6F8' : '#0B0D10';
});

// 통화 설정(푸터): 미국 종목 data-us, 한국 종목 data-kr. <head> 스크립트가 첫 페인트 전에 적용한다
function syncCur() {
  document.querySelectorAll<HTMLButtonElement>('button[data-curm]').forEach((b) =>
    b.setAttribute('aria-pressed', String(root.dataset[b.dataset.curm!] === b.dataset.cur)));
}
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('button[data-curm]');
  if (!b) return;
  root.dataset[b.dataset.curm!] = b.dataset.cur!;
  set(`wg:${b.dataset.curm}`, b.dataset.cur!);
  syncCur();
  document.dispatchEvent(new CustomEvent('wg:cur'));
});

function syncUd() {
  document.querySelectorAll<HTMLButtonElement>('button[data-ud]').forEach((b) =>
    b.setAttribute('aria-pressed', String(b.dataset.ud === root.dataset.ud)));
}
document.addEventListener('click', (e) => {
  const el = (e.target as Element).closest<HTMLButtonElement>('button[data-ud], .star[data-t]');
  if (!el) return;
  if (el.dataset.ud) {
    root.dataset.ud = el.dataset.ud;
    set('wg:ud', el.dataset.ud);
    syncUd();
  } else if (el.dataset.t) {
    e.preventDefault();
    toggleWatch(el.dataset.t);
  }
});

syncUd();
syncCur();
syncStars();
initSearch();

// "선물 상장 시 알림": 저장해 둔 종목이 이제 지원 목록에 있으면 하단 고정 배너(레이아웃 이동 없음)
const pending = get<{ t: string }[]>('wg:notify', []);
if (pending.length) {
  supportedIndex.then((idx) => {
    // 미국은 티커, 한국은 종목코드(005930 → SMSN)로 맞춘다
    const to = new Map<string, string>();
    for (const x of idx) { to.set(x.t, x.t); if (x.c) to.set(x.c, x.t); }
    const hit = pending.filter((x) => to.has(x.t));
    if (!hit.length) return;
    const have = to;
    const ko = root.lang !== 'en';
    const t = to.get(hit[0].t)!;
    const bar = document.createElement('div');
    bar.className = 'toast';
    bar.setAttribute('role', 'status');
    bar.innerHTML = `<a href="/${ko ? 'ko' : 'en'}/stock/${t}">${ko ? `🔔 ${t} 주말 시세가 생겼어요 →` : `🔔 ${t} now has a weekend price →`}</a><button type="button" aria-label="${ko ? '닫기' : 'Close'}">✕</button>`;
    bar.querySelector('button')!.addEventListener('click', () => bar.remove());
    document.body.appendChild(bar);
    set('wg:notify', pending.filter((x) => !have.has(x.t))); // 한 번 알린 종목은 목록에서 뺀다
  });
}

// 용어 ⓘ: 원어와 한두 문장 설명을 문서 위에 겹쳐 띄운다(레이아웃 이동 없음)
let tipBox: HTMLDivElement | null = null;
function closeTip() { tipBox?.remove(); tipBox = null; }
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('button[data-tip]');
  if (!b) { if (tipBox && !tipBox.contains(e.target as Node)) closeTip(); return; }
  e.preventDefault();
  e.stopPropagation();
  const same = tipBox?.dataset.k === b.dataset.tip;
  closeTip();
  if (same) return;
  // data-tip="spread,funding,gap"처럼 여러 용어를 한 팝오버에
  const ts = b.dataset.tip!.split(',').map((k) => TERMS[root.lang === 'en' ? 'en' : 'ko'][k as TermKey]).filter(Boolean);
  if (!ts.length) return;
  tipBox = document.createElement('div');
  tipBox.className = 'tipbox';
  tipBox.dataset.k = b.dataset.tip!;
  tipBox.setAttribute('role', 'dialog');
  tipBox.innerHTML = ts.map((t) => `<div><b>${t.label}</b> <span>${t.orig}</span><p>${t.desc}</p></div>`).join('');
  document.body.appendChild(tipBox);
  const r = b.getBoundingClientRect();
  const w = Math.min(300, window.innerWidth - 24);
  tipBox.style.width = `${w}px`;
  tipBox.style.left = `${Math.max(12, Math.min(window.innerWidth - w - 12, r.left + r.width / 2 - w / 2)) + window.scrollX}px`;
  tipBox.style.top = `${r.bottom + window.scrollY + 6}px`;
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTip(); });
