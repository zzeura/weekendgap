// 거래소 WebSocket 연결 계획(주소·구독). <head> 인라인 스크립트(서버 렌더)와 공용 가격 스토어(src/client/store.ts)가
// 같은 스트림 이름을 써서, 인라인이 먼저 연 연결을 스토어가 그대로 넘겨받는다.
export interface PlanVenue { ex: 'hl' | 'bn'; sym: string; dex?: string }

export const HL_WS = 'wss://api.hyperliquid.xyz/ws';
export const BN_WS = (path: 'market' | 'public') => `wss://fstream.binance.com/${path}/stream`;

// 대표가 = 각 거래소 화면 헤더와 같은 값:
//  - Binance: 최근 체결가(공식 라우팅: /market = aggTrade·ticker·miniTicker·markPrice·kline 등 일반 시세, /public = bookTicker·depth 고빈도 호가)
//    · 종목 페이지(detail): /market <sym>@aggTrade(체결 즉시) + <sym>@ticker(c = 마지막 체결가, 24h 거래대금) + <sym>@markPrice@1s(펀딩·진단용, 대표가 아님)
//    · 목록(row): 화면 근처 행만 /market <sym>@miniTicker(c = 마지막 체결가, q = 24h 거래대금). 전 종목 배열은 쓰지 않는다
//    · 체결 스트림은 체결이 있을 때만 오므로 첫 값은 REST ticker/price(전 종목 1회): 체결이 뜸한 종목도 바로 값이 있다. 움직인 종목 순위도 이 결과로
//  - Hyperliquid: activeAssetCtx.markPx(웹 화면 헤더의 "Mark")
/** 첫 값용 REST(전 종목 최근 체결가, weight 2). 페이지 로드당 1회·탭당 60초에 1번: store.ts seedBn, EarlyWs.astro */
export const BN_TP = 'https://fapi.binance.com/fapi/v1/ticker/price';
export const bnMark = (sym: string) => `${sym.toLowerCase()}@markPrice@1s`;
export const bnTicker = (sym: string) => `${sym.toLowerCase()}@ticker`;
export const bnTrade = (sym: string) => `${sym.toLowerCase()}@aggTrade`;
export const bnMini = (sym: string) => `${sym.toLowerCase()}@miniTicker`;
export const bnUrl = (path: 'market' | 'public', streams: string[]) => `${BN_WS(path)}?streams=${streams.join('/')}`;

