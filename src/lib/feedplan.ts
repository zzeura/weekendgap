// 거래소 WebSocket 연결 계획(주소·구독). <head> 인라인 스크립트(서버 렌더)와 공용 가격 스토어(src/client/store.ts)가
// 같은 스트림 이름을 써서, 인라인이 먼저 연 연결을 스토어가 그대로 넘겨받는다.
export interface PlanVenue { ex: 'hl' | 'bn'; sym: string; dex?: string }

export const HL_WS = 'wss://api.hyperliquid.xyz/ws';
export const BN_WS = (path: 'market' | 'public') => `wss://fstream.binance.com/${path}/stream`;

// 대표가 = 각 거래소 화면 헤더와 같은 값:
//  - Binance: 최근 체결가. 모두 /market 엔드포인트(공식 라우팅: /market = aggTrade·ticker·miniTicker·markPrice·kline 등 일반 시세,
//    /public = bookTicker·depth 같은 고빈도 호가 → 이제 쓰지 않음)
//    · 종목 페이지(detail): <sym>@aggTrade(체결 즉시) + <sym>@ticker(c = 마지막 체결가: 첫 값·24h 거래대금) + <sym>@markPrice@1s(펀딩·진단용 마크가, 대표가 아님)
//    · 목록(row): !miniTicker@arr 하나(1초, 바뀐 종목만, c = 마지막 체결가, q = 24h 거래대금) + 첫 값용 <sym>@miniTicker(첫 c를 받으면 해제)
//  - Hyperliquid: activeAssetCtx.markPx(웹 화면 헤더의 "Mark")
export const BN_ARR = '!miniTicker@arr';
export const bnMark = (sym: string) => `${sym.toLowerCase()}@markPrice@1s`;
export const bnTicker = (sym: string) => `${sym.toLowerCase()}@ticker`;
export const bnTrade = (sym: string) => `${sym.toLowerCase()}@aggTrade`;
export const bnMini = (sym: string) => `${sym.toLowerCase()}@miniTicker`;
export const bnUrl = (path: 'market' | 'public', streams: string[]) => `${BN_WS(path)}?streams=${streams.join('/')}`;

