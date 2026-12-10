// 체결 메시지 → 공용 체결 형식(가격 스토어가 정적으로 싣는 부분만: 버퍼·집계는 src/lib/tape.ts, 카드가 뜰 때 동적 로드)
export interface Tr { id: number | string; px: number; q: number; t: number; buy: boolean }

/** Binance aggTrade(스트림·REST 같은 필드): a 집계 체결 ID, p 가격, q 수량, T 체결 시각, m 사는 쪽이 메이커(= 파는 쪽이 체결시킴) */
export const bnTr = (d: { a: number | string; p: string; q: string; T: number | string; m: boolean }): Tr => ({ id: +d.a, px: +d.p, q: +d.q, t: +d.T, buy: !d.m });

/** Hyperliquid trades 채널 data(WsTrade[]) → 체결. 형식이 다르면 빈 배열 */
export function hlTrades(data: unknown): Tr[] {
  if (!Array.isArray(data)) return [];
  const out: Tr[] = [];
  for (const x of data as { px?: string; sz?: string; time?: number; tid?: number; side?: string }[]) {
    if (!x || (x.side !== 'B' && x.side !== 'A') || !(+x.px! > 0) || !(+x.time! > 0)) continue;
    out.push({ id: `${x.time}:${x.tid}`, px: +x.px!, q: +x.sz!, t: +x.time!, buy: x.side === 'B' });
  }
  return out;
}
