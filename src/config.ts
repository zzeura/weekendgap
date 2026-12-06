// 사이트 전역 설정. 운영 중 바꿀 일이 있는 값은 모두 여기에 둔다.

/** 정식 도메인(canonical, sitemap, hreflang 기준). 도메인 구매 전에도 이 값을 유지한다. */
export const SITE = 'https://weekendgap.com';

/** /en 색인 허용 여부. false면 /en 전 페이지에 noindex를 넣고 sitemap에서 뺀다. */
export const EN_INDEXABLE = false;

/** AdSense 승인 후 true + 클라이언트 ID 입력. false면 광고 슬롯은 같은 높이로 자리만 차지하고 비어 있다(CLS 0). */
export const ADS_ENABLED = false;
export const ADSENSE_CLIENT = ''; // 예: 'ca-pub-0000000000000000'
/** 종목 페이지 두 번째 슬롯(FAQ 아래). 자리만 확보해 두고 지금은 렌더링하지 않는다 */
export const ADS_STOCK_SLOT2 = false;

/** Cloudflare Web Analytics 토큰. 비어 있으면 스크립트를 넣지 않는다. */
export const CF_ANALYTICS_TOKEN = '';

/** 시세 판단 기준값 */
export const DIVERGENCE_THRESHOLD = 0.007; // 거래소 간 괴리 0.7%
export const LIQ_LOW_USD = 500_000; // 24h 거래대금 합계 50만 달러 미만 → 신뢰도 낮음
export const LIQ_MID_USD = 5_000_000; // 500만 달러 미만 → 보통
export const THIN_SPREAD = 0.005; // 매수-매도 스프레드 0.5% 초과 → '호가 얇음'
export const STALE_MS = 60_000; // 60초 넘게 틱이 없으면 회색 처리
export const NEW_LISTING_DAYS = 7; // "새로 추가된 종목" 칩 노출 기간
export const RETIRED_NOINDEX_DAYS = 30; // 거래 중단 후 이 기간이 지나면 noindex + sitemap 제외

/** 런타임 API(같은 도메인의 Pages Functions) */
export const API_BASE = '/api';
