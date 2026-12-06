// 거래소 WebSocket 연결 계획(주소·구독 메시지). 종목 페이지의 <head> 인라인 스크립트(서버 렌더)와
// 클라이언트 피드(feed.ts)가 같은 함수로 만들어, 인라인이 먼저 연 연결을 피드가 그대로 넘겨받는다.
export interface PlanVenue { ex: 'hl' | 'bn'; sym: string }

export const HL_WS = 'wss://api.hyperliquid.xyz/ws';
export const BN_WS = (path: 'market' | 'public') => `wss://fstream.binance.com/${path}/stream`;

/** HL 구독: 상세(마크·오라클·펀딩·거래대금 + 최우선 호가) */
export const hlDetailSubs = (coin: string) => [
  { method: 'subscribe', subscription: { type: 'activeAssetCtx', coin } },
  { method: 'subscribe', subscription: { type: 'bbo', coin } },
];
/** HL 구독: 목록 행(마크·오라클만 쓰지만 같은 채널) */
export const hlRowSub = (coin: string) => ({ method: 'subscribe', subscription: { type: 'activeAssetCtx', coin } });

/** Binance 스트림 이름 */
export const bnMark = (sym: string) => `${sym.toLowerCase()}@markPrice@1s`;
export const bnTicker = (sym: string) => `${sym.toLowerCase()}@ticker`;
export const bnBook = (sym: string) => `${sym.toLowerCase()}@bookTicker`;
export const bnUrl = (path: 'market' | 'public', streams: string[]) => `${BN_WS(path)}?streams=${streams.join('/')}`;

/** 종목 페이지(모든 거래소 상세) 연결 계획 */
export function detailPlan(venues: PlanVenue[]) {
  const hl = venues.filter((v) => v.ex === 'hl').map((v) => v.sym);
  const bn = venues.filter((v) => v.ex === 'bn').map((v) => v.sym);
  const out: { url: string; subs?: object[] }[] = [];
  if (hl.length) out.push({ url: HL_WS, subs: hl.flatMap(hlDetailSubs) });
  if (bn.length) {
    // 첫 표시는 bookTicker(중간값)가 가장 빠르다 → public을 먼저 연다
    out.push({ url: bnUrl('public', bn.map(bnBook)) });
    out.push({ url: bnUrl('market', [...bn.map(bnMark), ...bn.map(bnTicker)]) });
  }
  return out;
}
