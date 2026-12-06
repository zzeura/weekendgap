// 숫자 갱신: 값이 실제로 바뀐 경우에만, 바뀐 자릿수만 글자색 플래시(200ms, 배경 없음). 같은 값이면 아무것도 하지 않는다.
const esc = (c: string) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c);

export function setDigits(el: Element | null | undefined, text: string, flash: boolean, up: boolean) {
  if (!el) return;
  const old = el.textContent ?? '';
  if (old === text) return;
  if (!flash) { el.textContent = text; return; }
  const cls = up ? 'fdu' : 'fdd';
  // 길이가 같으면 자리별 비교, 다르면(자릿수 변화) 첫 차이부터 끝까지
  let first = 0;
  while (first < Math.min(old.length, text.length) && old[first] === text[first]) first++;
  let html = '';
  for (let i = 0; i < text.length; i++) {
    const changed = old.length === text.length ? old[i] !== text[i] : i >= first;
    html += changed && /[0-9]/.test(text[i]) ? `<span class="${cls}">${esc(text[i])}</span>` : esc(text[i]);
  }
  el.innerHTML = html;
}
