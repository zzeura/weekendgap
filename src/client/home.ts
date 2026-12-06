// 홈: 시장 상태 바 + 전 종목 실시간 갱신 + 관심종목 표(정렬·드래그·보기 전환)
import { currentSession, nextSession, type Market } from '../lib/market';
import { until } from '../lib/format';
import { set, watchlist, setWatchlist } from './prefs';
import { lang as getLang } from './state';
import { startLiveList } from './live-list';

const lang = getLang();
const root = document.documentElement;
const L = lang === 'ko'
  ? { open: '정규장 중', closed: '휴장', toOpen: '개장까지', toClose: '폐장까지' }
  : { open: 'Open', closed: 'Closed', toOpen: 'opens in', toClose: 'closes in' };

// ── 시장 상태 바
function bar() {
  const now = Date.now();
  for (const m of ['US', 'KR'] as Market[]) {
    const box = document.getElementById(`mb-${m}`);
    if (!box) continue;
    const cur = currentSession(m, now);
    box.classList.toggle('on', !!cur);
    box.querySelector('.mb-s')!.textContent = cur
      ? `${L.open} · ${L.toClose} ${until(cur.close - now, lang)}`
      : `${L.closed} · ${L.toOpen} ${until(nextSession(m, now).open - now, lang)}`;
  }
}
bar();
setInterval(bar, 30_000);

const { clock } = startLiveList(watchlist);

// ── 관심종목: 정렬·보기 전환·드래그
const render = () => (window as any).__wgRenderWL?.();
document.addEventListener('wg:watch', () => { render(); clock(); });
document.getElementById('wl-sort')?.addEventListener('change', (e) => {
  set('wg:wls', (e.target as HTMLSelectElement).value);
  render();
  clock();
});
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('button[data-wlv]');
  if (!b) return;
  root.dataset.wlv = b.dataset.wlv!;
  set('wg:wlv', b.dataset.wlv!);
  document.querySelectorAll('button[data-wlv]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
});

// 사용자 지정 순서: 손잡이(⠿)를 누른 채 위아래로 끌기. 마우스·터치 공통(pointer events)
const body = document.getElementById('wltb');
body?.addEventListener('pointerdown', (e) => {
  const h = (e.target as Element).closest('.h');
  const row = h?.closest<HTMLElement>('.tr');
  if (!row) return; // 손잡이는 '사용자 지정' 정렬일 때만 그려진다
  e.preventDefault();
  h!.setPointerCapture(e.pointerId);
  row.classList.add('drag');
  const move = (ev: PointerEvent) => {
    const rows = [...body.querySelectorAll<HTMLElement>('.tr')];
    const over = rows.find((r) => r !== row && ev.clientY > r.getBoundingClientRect().top && ev.clientY < r.getBoundingClientRect().bottom);
    if (!over) return;
    const after = ev.clientY > over.getBoundingClientRect().top + over.offsetHeight / 2;
    body.insertBefore(row, after ? over.nextSibling : over);
  };
  const up = () => {
    row.classList.remove('drag');
    h!.removeEventListener('pointermove', move as EventListener);
    h!.removeEventListener('pointerup', up);
    const order = [...body.querySelectorAll<HTMLElement>('.tr')].map((r) => r.dataset.t!);
    setWatchlist(order);
    render();
    clock();
  };
  h!.addEventListener('pointermove', move as EventListener);
  h!.addEventListener('pointerup', up);
});

clock();
