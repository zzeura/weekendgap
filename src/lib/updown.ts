// 홈 지수 타일 아래 "레버리지 제외 N개 · 상승 n · 하락 n"(src/client/home.ts). 새 요청 없이 페이지 첫 값 REST(전 종목 최근 체결가,
// store.ts seedBn)와 행 기준가로 진입 시점 값을 센다.
//  - 지수 선물·레버리지/인버스 ETF는 빼고(다른 종목과 방향이 겹침), 메인 거래소가 Binance인 종목만(대표 가격 = 메인 거래소 체결가, 거래소 혼합 금지)
//  - 가격이나 기준가가 없는 종목은 세지 않는다 → n = 실제로 센 수. 방향은 화면과 같은 등락 함수(표시값 기준, 0.00%는 어느 쪽도 아님)
import type { Dir } from './format';

/** q: 티커 → [이름, 상장, 종류, …, 헤드라인 "ex:sym"(5), …, 레버리지(8)] (src/client/rows.ts HvRow), px: Binance 심볼 → 첫 값, dir: 기준가 없으면 null */
export function upDown(q: Record<string, readonly unknown[]>, px: (sym: string) => number | undefined, dir: (t: string, p: number) => Dir | null): [n: number, up: number, down: number] {
  let n = 0, u = 0, d = 0;
  for (const t in q) {
    const r = q[t], h = r[5] as string;
    if (r[2] === 'index' || r[8] || !h.startsWith('bn:')) continue;
    const p = px(h.slice(3)), m = p ? dir(t, p) : null;
    if (!m) continue;
    n++;
    if (m === 'up') u++; else if (m === 'down') d++;
  }
  return [n, u, d];
}
