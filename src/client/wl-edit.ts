// 관심종목 편집 모드(동적 import, 외부 라이브러리 없음). 저장 형식은 기존 그대로(localStorage 'wg:watch' = 티커 배열).
//  - 모바일: 행을 길게(350ms) 누르면 끌기 시작, 데스크톱: 마우스로 바로 끌기
//  - − 버튼: 삭제
import { watchlist, setWatchlist } from './prefs';

let ul: HTMLElement | null = null;
let off: (() => void) | null = null;

function save() {
  if (!ul) return;
  setWatchlist([...ul.querySelectorAll<HTMLElement>('li.wr[data-t]')].map((li) => li.dataset.t!));
}

export function startEdit(list: HTMLElement) {
  stopEdit();
  ul = list;
  list.classList.add('edit');
  let drag: HTMLElement | null = null, timer = 0, startY = 0, pid = -1;
  const block = (e: Event) => { if (list.classList.contains('edit')) { const a = (e.target as Element).closest('a'); if (a) e.preventDefault(); } };
  const down = (e: PointerEvent) => {
    const del = (e.target as Element).closest<HTMLElement>('[data-del]');
    if (del) {
      e.preventDefault();
      const t = del.dataset.del!;
      setWatchlist(watchlist().filter((x) => x !== t));
      del.closest('li')?.remove();
      document.dispatchEvent(new CustomEvent('wg:watch'));
      return;
    }
    const li = (e.target as Element).closest<HTMLElement>('li.wr[data-t]');
    if (!li) return;
    startY = e.clientY; pid = e.pointerId;
    const begin = () => { drag = li; li.classList.add('drag'); try { li.setPointerCapture(pid); } catch { /* 무시 */ } navigator.vibrate?.(10); };
    if (e.pointerType === 'mouse') { e.preventDefault(); begin(); } else timer = window.setTimeout(begin, 350);
  };
  const move = (e: PointerEvent) => {
    if (!drag) { if (Math.abs(e.clientY - startY) > 8) clearTimeout(timer); return; } // 길게 누르기 전 움직이면 스크롤
    e.preventDefault();
    const over = [...list.querySelectorAll<HTMLElement>('li.wr[data-t]')].find((r) => r !== drag && e.clientY > r.getBoundingClientRect().top && e.clientY < r.getBoundingClientRect().bottom);
    if (!over) return;
    const after = e.clientY > over.getBoundingClientRect().top + over.offsetHeight / 2;
    list.insertBefore(drag, after ? over.nextSibling : over);
  };
  const up = () => { clearTimeout(timer); if (drag) { drag.classList.remove('drag'); drag = null; save(); } };
  // 끄는 동안 페이지 스크롤을 막는다
  const touchmove = (e: TouchEvent) => { if (drag) e.preventDefault(); };
  list.addEventListener('pointerdown', down);
  list.addEventListener('pointermove', move);
  list.addEventListener('pointerup', up);
  list.addEventListener('pointercancel', up);
  list.addEventListener('click', block, true);
  list.addEventListener('touchmove', touchmove, { passive: false });
  list.addEventListener('contextmenu', block);
  off = () => {
    list.removeEventListener('pointerdown', down);
    list.removeEventListener('pointermove', move);
    list.removeEventListener('pointerup', up);
    list.removeEventListener('pointercancel', up);
    list.removeEventListener('click', block, true);
    list.removeEventListener('touchmove', touchmove);
    list.removeEventListener('contextmenu', block);
    list.classList.remove('edit');
  };
}

export function stopEdit() { off?.(); off = null; ul = null; }
