// 모든 페이지 공통: 테마 토글, 등락 색 규칙, 관심종목 별, 검색창
import { set, syncStars, toggleWatch } from './prefs';
import { initSearch } from './search-ui';

const root = document.documentElement;

document.getElementById('theme')?.addEventListener('click', () => {
  const next = root.dataset.theme === 'light' ? 'dark' : 'light';
  root.dataset.theme = next;
  set('wg:theme', next);
  const m = document.querySelector<HTMLMetaElement>('meta[name=theme-color]');
  if (m) m.content = next === 'light' ? '#F5F6F8' : '#0B0D10';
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
syncStars();
initSearch();
