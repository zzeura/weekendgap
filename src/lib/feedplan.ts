// 거래소 WebSocket 연결 계획(주소·구독). <head> 인라인 스크립트(서버 렌더)와 공용 가격 스토어(src/client/store.ts)가
// 같은 스트림 이름을 써서, 인라인이 먼저 연 연결을 스토어가 그대로 넘겨받는다.
export interface PlanVenue { ex: 'hl' | 'bn'; sym: string; dex?: string }

export const HL_WS = 'wss://api.hyperliquid.xyz/ws';
export const BN_WS = (path: 'market' | 'public') => `wss://fstream.binance.com/${path}/stream`;

/** 실험 플래그: Binance 첫 값으로 depth5@100ms 중간가도 받아 bookTicker보다 먼저 오면 그 값을 쓴다(첫 markPrice가 오면 해제) */
export const FIRST_DEPTH5 = true;

export const bnMark = (sym: string) => `${sym.toLowerCase()}@markPrice@1s`;
export const bnTicker = (sym: string) => `${sym.toLowerCase()}@ticker`;
export const bnBook = (sym: string) => `${sym.toLowerCase()}@bookTicker`;
export const bnDepth = (sym: string) => `${sym.toLowerCase()}@depth5@100ms`;
export const bnUrl = (path: 'market' | 'public', streams: string[]) => `${BN_WS(path)}?streams=${streams.join('/')}`;

/** 링크·요소에 붙이는 헤드라인 거래소 표기: "bn:IONQUSDT" / "hl:xyz:IONQ" */
export const headAttr = (v: { ex: string; sym: string } | null | undefined) => (v ? `${v.ex}:${v.sym}` : undefined);
