// 페이지 주기 작업 스케줄러: 타이머 하나로 모든 주기 작업(카운트다운·상태 문구·기준가 재확인·재시도·aria-label)을 돌린다.
//  - 탭이 숨겨지면(document.hidden) 멈추고, 다시 보이면 모든 작업을 즉시 1회 실행한 뒤 재개
//  - every(ms): 고정 간격, minute(): 분 경계(카운트다운이 정확히 분이 바뀔 때 갱신), after(ms): 1회(숨김 중이면 보일 때)
type Task = { fn: () => void; ms: number; due: number; minute: boolean; once: boolean };
const tasks = new Set<Task>();
let timer = 0;

function nextMinute(now: number) { return Math.floor(now / 60_000) * 60_000 + 60_000 + 50; }

function schedule() {
  clearTimeout(timer);
  timer = 0;
  if (document.hidden || !tasks.size) return;
  let due = Infinity;
  for (const t of tasks) due = Math.min(due, t.due);
  timer = window.setTimeout(run, Math.max(0, due - Date.now()));
}
function run(all = false) {
  const now = Date.now();
  for (const t of [...tasks]) {
    if (t.due > now && (!all || t.once)) continue; // 다시 보일 때: 주기 작업만 즉시 1회(1회성 작업은 제 시각에)
    if (t.once) tasks.delete(t);
    else t.due = t.minute ? nextMinute(now) : now + t.ms;
    try { t.fn(); } catch { /* 다른 작업은 계속 */ }
  }
  schedule();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(timer); timer = 0; } else run(true); });

function add(t: Task) { tasks.add(t); schedule(); return () => { tasks.delete(t); schedule(); }; }
/** ms마다(숨김 중엔 멈춤). 해제 함수를 돌려준다 */
export const every = (ms: number, fn: () => void) => add({ fn, ms, due: Date.now() + ms, minute: false, once: false });
/** 분 경계마다 */
export const minute = (fn: () => void) => add({ fn, ms: 60_000, due: nextMinute(Date.now()), minute: true, once: false });
/** ms 뒤 1회(숨김 중이면 보일 때 실행) */
export const after = (ms: number, fn: () => void) => add({ fn, ms, due: Date.now() + ms, minute: false, once: true });
