/** 최대 ms에 한 번 실행(첫 호출은 바로, 그 사이 호출은 끝난 뒤 한 번으로 합침). 차트 다시 그리기 제한용 */
export function throttle(f: () => void, ms: number) {
  let last = -Infinity, t: ReturnType<typeof setTimeout> | 0 = 0;
  const run = () => { t = 0; last = Date.now(); f(); };
  const call = () => {
    if (t) return;
    const w = ms - (Date.now() - last);
    if (w <= 0) run(); else t = setTimeout(run, w);
  };
  call.cancel = () => { if (t) clearTimeout(t); t = 0; };
  return call;
}
