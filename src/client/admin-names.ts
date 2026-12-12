// 관리 화면 전용: 티커 → 종목명. 선물 있는 종목 = /search-index.json, 선물 없는 종목(종목코드 등) = /all-symbols.json 이름 + "(선물 없음)".
// 두 파일 모두 이미 공개된 정적 파일이고 관리 화면에서만 받는다(공개 페이지 JS·HTML 크기 그대로)
let fut = new Map<string, string>(), all = new Map<string, string>();
export const namesReady = Promise.all([
  fetch('/search-index.json').then((r) => r.json()).then((xs: { t: string; ko?: string; en?: string }[]) => { fut = new Map(xs.map((x) => [x.t, x.ko || x.en || x.t])); }).catch(() => {}),
  fetch('/all-symbols.json').then((r) => r.json()).then((xs: string[][]) => { all = new Map(xs.map((x) => [x[0], x[1] || x[2] || x[0]])); }).catch(() => {}),
]);
/** 종목명(모르면 티커 그대로) */
export function tickName(t: string): string {
  const k = t.toUpperCase();
  const f = fut.get(k);
  if (f) return f;
  const a = all.get(k);
  return a ? `${a}(선물 없음)` : t;
}
