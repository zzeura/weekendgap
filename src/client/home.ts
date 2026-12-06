// 홈: 시장 상태 바(개장 여부 + 다음 개장/폐장까지 남은 시간)
import { currentSession, nextSession, type Market } from '../lib/market';
import { until } from '../lib/format';
import { lang as getLang } from './state';

const lang = getLang();
const L = lang === 'ko'
  ? { open: '정규장 중', closed: '휴장', toOpen: '개장까지', toClose: '폐장까지' }
  : { open: 'Open', closed: 'Closed', toOpen: 'opens in', toClose: 'closes in' };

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
