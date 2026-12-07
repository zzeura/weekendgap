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
export const DIVERGENCE_THRESHOLD = 0.007; // 헤드라인 대비 다른 거래소 괴리 0.7%

/**
 * 기준가(정규장 종가) 근사 방식별 실측 최대 오차(%, data/base-experiment.json, 2026-12-01~04).
 * 화면에 "공식 종가와 ±x.xx% 이내"로 표시한다. 시장(미국/한국)·소스별로 나누고,
 * 미국은 레버리지·인버스 ETF(lev)와 그 외(reg)를 나눈다(최대 오차가 레버리지 ETF 한 건에서 나왔기 때문).
 * 한국은 화면에 보이는 원화 기준가(선물 USD × ECB 환율)와 KRX 종가의 실측 최대 오차다(2026-12 재측정).
 * trade[XYZ] 오라클은 15:20~16:05 외부 가격이 없어 장 마감 동시호가를 반영하지 못하므로 오차가 크다. hlx(다른 HL dex)는 미측정.
 */
export const BASE_ERR_MAX: Record<'US' | 'KR', Record<'hl' | 'bn', { reg: number; lev: number }>> = {
  US: { hl: { reg: 0.33, lev: 0.97 }, bn: { reg: 0.48, lev: 0.93 } },
  KR: { hl: { reg: 2.15, lev: 2.15 }, bn: { reg: 3.33, lev: 3.33 } },
};
/** 레버리지·인버스 ETF 판별: 영문명 배수·방향 표기 + 이름에 표기가 없는 티커 */
export const LEVERAGED_RE = /\b[23]X\b|\bBull\b|\bBear\b|Ultra|Inverse|\bShort\b/i;
export const LEVERAGED_EXTRA = ['SNXX'];
/** 근사에 쓰는 시각: 정규장 폐장 후 몇 분 시점의 1분봉 종가인지 */
export const BASE_OFFSET_MIN: Record<'US' | 'KR', Record<'hl' | 'bn' | 'hlx', number>> = {
  US: { hl: 0, bn: 0, hlx: 0 },
  // 한국: 2026-12 기준 시점 비교(data/base-experiment.json, ECB 환산 평균 오차 15:30 0.674% < 15:35 0.718%)로 HL도 15:30:00 정각(종가 동시호가 종료)으로 변경
  KR: { hl: 0, bn: 0, hlx: 0 },
};
export const LIQ_LOW_USD = 500_000; // 24h 거래대금 합계 50만 달러 미만 → 신뢰도 낮음
export const LIQ_MID_USD = 5_000_000; // 500만 달러 미만 → 보통
export const THIN_SPREAD = 0.005; // 매수-매도 스프레드 0.5% 초과 → '호가 얇음'
export const STALE_MS = 60_000; // 60초 넘게 틱이 없으면 회색 처리
export const NEW_LISTING_DAYS = 7; // "새로 추가된 종목" 칩 노출 기간
export const RETIRED_NOINDEX_DAYS = 30; // 거래 중단 후 이 기간이 지나면 noindex + sitemap 제외

/** 런타임 API(같은 도메인의 Pages Functions) */
export const API_BASE = '/api';
