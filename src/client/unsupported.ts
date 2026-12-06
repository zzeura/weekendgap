// 미지원 종목 페이지: 대체 지표 실시간 + "선물 상장 시 알림"(localStorage)
import { startLiveList } from './live-list';
import { get, set } from './prefs';

startLiveList(() => []);

const p = new URLSearchParams(location.search);
const t = (p.get('s') ?? '').toUpperCase().replace(/[^A-Z0-9.]/g, '').slice(0, 12);
const m = p.get('m') === 'KR' ? 'KR' : 'US';
const btn = document.getElementById('us-notify') as HTMLButtonElement | null;
const list = () => get<{ t: string; m: string; at: number }[]>('wg:notify', []);
if (btn) {
  if (!t) btn.hidden = true;
  if (list().some((x) => x.t === t)) {
    btn.setAttribute('aria-pressed', 'true');
    document.getElementById('us-done')!.hidden = false;
  }
  btn.addEventListener('click', () => {
    if (!t) return;
    const xs = list().filter((x) => x.t !== t);
    set('wg:notify', [{ t, m, at: Date.now() }, ...xs].slice(0, 20));
    btn.setAttribute('aria-pressed', 'true');
    document.getElementById('us-done')!.hidden = false;
  });
}
