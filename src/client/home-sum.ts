// 홈 지수 타일 아래 "레버리지 제외 N개 · 상승 n · 하락 n"(동적 import). 새 요청 없이 첫 값 REST(store seedBn, 이미 받는 전 종목 최근 체결가)와
// 행 기준가로 진입 시점 값을 센다(src/lib/updown.ts). 첫 값 전에는 빈 틀, 가격을 못 받으면(차단·실패·6초) 종목 수만
import { seedBn } from './store';
import { upDown } from '../lib/updown';
import type { Hv } from './rows';
import type { Dir } from '../lib/format';

interface Rows { ready: Promise<void>; dirAt(t: string, px: number): Dir | null }

export function startSum(sm: HTMLElement, hv: Hv, rows: Rows): () => void {
  const st = sm.firstElementChild!;
  let alive = true;
  const show = (x: string) => {
    if (!alive || !st.classList.contains('sk')) return;
    st.textContent = x; st.classList.remove('sk'); sm.removeAttribute('aria-busy');
  };
  const to = window.setTimeout(() => show(sm.dataset.n!), 6000);
  Promise.all([rows.ready, seedBn()]).then(([, s]) => {
    clearTimeout(to);
    const [n, u, d] = s ? upDown(hv.q, (x) => s.get(x)?.[0], (t, p) => rows.dirAt(t, p)) : [0, 0, 0];
    show(n ? sm.dataset.f!.replace('{n}', `${n}`).replace('{u}', `${u}`).replace('{d}', `${d}`) : sm.dataset.n!);
  });
  return () => { alive = false; clearTimeout(to); };
}
