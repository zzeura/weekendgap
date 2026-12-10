// 거래소 WebSocket 연결 계획(주소·구독). <head> 인라인 스크립트(서버 렌더)와 공용 가격 스토어(src/client/store.ts)가
// 같은 스트림 이름을 써서, 인라인이 먼저 연 연결을 스토어가 그대로 넘겨받는다.
export interface PlanVenue { ex: 'hl' | 'bn'; sym: string; dex?: string }

export const HL_WS = 'wss://api.hyperliquid.xyz/ws';
export const BN_WS = (path: 'market' | 'public') => `wss://fstream.binance.com/${path}/stream`;

// 대표가 = 각 거래소 화면 헤더와 같은 값:
//  - Binance: 최근 체결가(공식 라우팅: /market = aggTrade·ticker·miniTicker·kline 등 일반 시세, /public = bookTicker·depth 고빈도 호가)
//    · 종목 페이지(detail): /market <sym>@aggTrade(체결 즉시) + <sym>@ticker(24h 거래대금·체결 고장 감시). 마크가·펀딩(markPrice)은 쓰지 않아 구독하지 않는다
//    · 목록(row): 화면 근처 행만 /market <sym>@miniTicker(c = 마지막 체결가, q = 24h 거래대금). 전 종목 배열은 쓰지 않는다
//      지금 화면에 보이는 행은 <sym>@aggTrade를 더해 체결 즉시(store.ts level 'live', rows.ts). miniTicker는 약 2초 간격이라
//    · 체결 스트림은 체결이 있을 때만 오므로 첫 값은 REST ticker/price(전 종목 1회): 체결이 뜸한 종목도 바로 값이 있다. 움직인 종목 순위도 이 결과로
//  - Hyperliquid: activeAssetCtx.markPx(웹 화면 헤더의 "Mark"). 체결가로 바꾸지 않은 이유: trades 구독 직후 최근 체결을 준다는 내용이 공식 문서에 없고, 가격 REST는 금지라 첫 값을 바로 못 받는다
/** 첫 값용 REST(전 종목 최근 체결가, weight 2). 페이지 로드당 1회·탭당 60초에 1번: store.ts seedBn, EarlyWs.astro */
export const BN_TP = 'https://fapi.binance.com/fapi/v1/ticker/price';
/** 종목 상세 첫 값 + 24h 거래대금(심볼 1개, weight 1). ?symbol=XXX. 페이지 진입당 1회: store.ts seed24, EarlyWs.astro */
export const BN_T24 = 'https://fapi.binance.com/fapi/v1/ticker/24hr';
/** 종목 상세 진입 때 최근 집계 체결 100건(weight 20, 공식 문서 Compressed/Aggregate Trades List 2026-12 확인). ?symbol=XXX&limit=100.
 *  최신 1건 = 대표 가격·체결 시각, 나머지 = "실시간 거래" 카드 체결 목록·최근 5분 집계. ticker/price의 time은 실측 평균 2.8초·최대 7초 늦어서(2026-12-09) 이것으로 */
export const BN_AGG = 'https://fapi.binance.com/fapi/v1/aggTrades';
export const BN_AGG_LIMIT = 100;
export const bnTicker = (sym: string) => `${sym.toLowerCase()}@ticker`;
export const bnTrade = (sym: string) => `${sym.toLowerCase()}@aggTrade`;
export const bnMini = (sym: string) => `${sym.toLowerCase()}@miniTicker`;
/** 최우선 호가(실시간). 공식 문서상 /public 경로 */
export const bnBook = (sym: string) => `${sym.toLowerCase()}@bookTicker`;
export const bnUrl = (path: 'market' | 'public', streams: string[]) => `${BN_WS(path)}?streams=${streams.join('/')}`;


/**
 * 대표(헤드라인) 거래소를 다음 순위로 넘길지. 대표 거래소는 빌드 때 24h 거래대금 1위로 정해 두고(실시간 거래대금으로 바꾸지 않는다),
 * 거래대금을 못 받았거나(체결이 뜸한 종목) 값이 아직 없다는 이유만으로는 바꾸지 않는다.
 *  - Binance: 접속 불가(첫 연결 실패)거나, 12초 넘게 값이 없고 소켓도 닫혀 있을 때만
 *  - Hyperliquid: 구독하면 바로 현재 값을 주므로 12초 넘게 값이 없으면(점검 등)
 */
export function headDead(ex: 'hl' | 'bn', s: { binanceDown: boolean; hasVal: boolean; connected: boolean; waitedMs: number }): boolean {
  if (ex === 'bn' && s.binanceDown) return true;
  if (s.hasVal || s.waitedMs <= 12_000) return false;
  return ex === 'hl' || !s.connected;
}
