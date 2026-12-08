// 숫자 갱신: 값이 실제로 바뀐 경우에만 글자를 바꾼다. 같은 값이면 아무것도 하지 않는다.
// (2026-12: 바뀐 자릿수만 색이 바뀌던 깜빡임 효과는 껐다. flash·up 인자는 호출부 호환용으로만 남김)
export function setDigits(el: Element | null | undefined, text: string, _flash?: boolean, _up?: boolean) {
  if (!el) return;
  if (el.textContent !== text) el.textContent = text;
}
