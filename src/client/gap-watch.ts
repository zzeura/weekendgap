// 체결 스트림 고장 감시(종목 페이지만, 첫 가격 뒤 동적 import: stock.ts). 홈·목록 첫 번들에 넣지 않는다.
//  @ticker의 마지막 체결 ID(L)가 받은 aggTrade의 마지막 체결 ID(l)보다 앞섰는데 5초 안에 그 체결이 aggTrade로 안 오면 aggTrade 다시 구독 1회 + 콘솔 경고,
//  그 뒤 10초 안에도 안 오면 REST 1회로 맞춤(메인 = 최근 체결 aggTrades, 다른 거래소 = ticker/24hr). 반복 시 60초에 1회 이하, 따라잡으면 처음부터(src/lib/bn-trade.ts).
//  횟수는 ?debug=1 패널. 불러오기 전(첫 가격 직후 잠깐)의 티커는 보지 않는다(판단에 5초가 걸려 영향 없음)
import { gw, last, detailTrade, isMain, resubTrade } from './store';
import { gapCheck, newGap, GAP_RESUB_MS, GAP_REST_MS, type Gap } from '../lib/bn-trade';
import { bnTrade } from '../lib/feedplan';

const gaps = new Map<string, Gap>();
const gapT = new Map<string, number>();
const stats = { resub: 0, rest: 0 };
// REST 보정(stock.ts가 넣는다: seed24.ts를 이 청크로 끌고 와 첫 번들이 갈라지지 않게). main = 최근 체결 aggTrades, venue = ticker/24hr
let fix: { main: (sym: string) => void; venue: (sym: string) => void } | null = null;
export const debugGaps = () => ({ ...stats });

function run(sym: string) {
  const g = gaps.get(sym);
  if (!g) return;
  clearTimeout(gapT.get(sym));
  if (!detailTrade(sym)) { gaps.delete(sym); return; }
  if (document.hidden) return; // 숨김 중에는 판단하지 않는다(보이면 티커가 다시 부른다)
  const r = gapCheck(g, Date.now());
  const stream = bnTrade(sym);
  if (r === 'resub') {
    stats.resub++;
    console.warn(`[wg] ${stream}: 티커 마지막 체결 ID ${g.tickerL} > 받은 aggTrade ${g.aggL}, 5초 무수신 → 다시 구독`);
    resubTrade(sym);
  } else if (r === 'rest') {
    stats.rest++;
    console.warn(`[wg] ${stream}: 다시 구독 뒤 10초에도 체결 무수신 → REST로 맞춤`);
    (isMain(sym) ? fix?.main : fix?.venue)?.(sym);
  }
  // 아직 앞서 있으면 다음 판단 시각에 다시
  if (g.since !== null) gapT.set(sym, window.setTimeout(() => run(sym), g.stage === 0 ? GAP_RESUB_MS + 50 : GAP_REST_MS + 50));
}

export function startGapWatch(f: typeof fix) {
  fix = f;
  gw.seen = (sym, L) => {
    let g = gaps.get(sym);
    if (!g) { gaps.set(sym, (g = newGap())); g.aggL = last(sym)?.tid ?? 0; }
    if (L > g.tickerL) g.tickerL = L;
    run(sym);
  };
  gw.agg = (sym, l) => { const g = gaps.get(sym); if (g && l > g.aggL) g.aggL = l; };
}
