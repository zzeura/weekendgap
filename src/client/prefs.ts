// localStorage 래퍼. 사파리 사생활 보호 모드·저장소 차단에서도 예외 없이 동작해야 한다.
export function get<T>(k: string, fallback: T): T {
  try {
    const v = localStorage.getItem(k);
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}
export function set(k: string, v: unknown): void {
  try {
    localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  } catch { /* 저장 불가: 이번 방문에만 반영 */ }
}
export function getRaw(k: string): string | null {
  try { return localStorage.getItem(k); } catch { return null; }
}

const TK = /^[A-Z0-9.]{1,12}$/;
export const watchlist = (): string[] => get<string[]>('wg:watch', []).filter((x) => TK.test(x));

/** <head> 인라인 스크립트와 같은 규칙으로 관심종목 별 표시 스타일을 다시 만든다 */
function applyWatchStyle(list: string[]) {
  let st = document.getElementById('wls') as HTMLStyleElement | null;
  if (!st) {
    st = document.createElement('style');
    st.id = 'wls';
    document.head.appendChild(st);
  }
  const stars = list.map((x) => `.star[data-t="${x}"]`);
  st.textContent = list.length ? `${stars.join(',')}{color:var(--star)}${stars.map((x) => `${x}::before`).join(',')}{content:"★"}` : '';
  if (list.length) document.documentElement.dataset.wl = '1';
  else delete document.documentElement.dataset.wl;
}

export function syncStars() {
  const list = new Set(watchlist());
  document.querySelectorAll<HTMLButtonElement>('.star[data-t]').forEach((b) => {
    b.setAttribute('aria-pressed', String(list.has(b.dataset.t!)));
  });
}

export function toggleWatch(t: string): boolean {
  const list = watchlist();
  const i = list.indexOf(t);
  if (i >= 0) list.splice(i, 1);
  else list.unshift(t);
  set('wg:watch', list);
  applyWatchStyle(list);
  syncStars();
  document.dispatchEvent(new CustomEvent('wg:watch'));
  return i < 0;
}

export function setWatchlist(list: string[]) {
  set('wg:watch', list);
  applyWatchStyle(list);
}
