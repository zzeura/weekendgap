// 사이트 전역 설정. 운영 중 바꿀 일이 있는 값은 모두 여기에 둔다.

/** 정식 도메인(canonical, sitemap, hreflang 기준). 도메인 구매 전에도 이 값을 유지한다. */
export const SITE = 'https://weekendgap.com';

/** /en 색인 허용 여부. false면 /en 전 페이지에 noindex를 넣고 sitemap에서 뺀다. */
export const EN_INDEXABLE = false;

/** AdSense 승인 후 true + 클라이언트 ID 입력. false면 광고 슬롯은 같은 높이로 자리만 차지하고 비어 있다(CLS 0). */
export const ADS_ENABLED = false;
/**
 * 검색 엔진 소유 확인(HTML 메타 태그). 값을 넣으면 모든 페이지 <head>에 태그가 들어가고, 비어 있으면 출력하지 않는다.
 * 네이버 서치어드바이저: <meta name="naver-site-verification" content="여기 값">의 content 값
 * 빙 웹마스터 도구: <meta name="msvalidate.01" content="여기 값">의 content 값
 * (구글은 도메인 DNS 인증이라 여기 없음)
 */
export const NAVER_SITE_VERIFICATION = 'd19dc032e258c25d4b14d3e612873fd76f978ef8';
export const BING_SITE_VERIFICATION = '';
/**
 * 다음(Daum) 웹마스터도구 소유 확인 PIN. 값이 있으면 robots.txt 맨 아래에 "#DaumWebMasterTool:{값}" 줄을 넣고, 비어 있으면 넣지 않는다.
 * (2026-12-11: 다음 웹마스터도구에서 발급받은 인증 줄 "#DaumWebMasterTool:{값}"의 값. robots.txt에 공개되는 값이라 저장소에 둬도 됨)
 */
export const DAUM_WEBMASTER_TOKEN = '24cde5d26f8cbf9e4038f067316d7bd880e8ad9fbea3bc2036e386b13000551e:B5EkreSpcB4xXMZcGTwTDQ==';
/** IndexNow 키(공개 값). 사이트 루트 /{키}.txt에 같은 값이 있어야 한다(public/). scripts/indexnow.ts가 쓴다 */
export const INDEXNOW_KEY = 'd76b9a035ca370fc6a55230adc162b61';
export const ADSENSE_CLIENT = ''; // 예: 'ca-pub-0000000000000000'
/** 종목 페이지 두 번째 슬롯(FAQ 아래). 자리만 확보해 두고 지금은 렌더링하지 않는다 */
export const ADS_STOCK_SLOT2 = false;

/** Cloudflare Web Analytics 토큰. 비어 있으면 스크립트를 넣지 않는다. */
export const CF_ANALYTICS_TOKEN = '';

/** 시세 판단 기준값 */
export const DIVERGENCE_THRESHOLD = 0.007; // 헤드라인 대비 다른 거래소 괴리 0.7%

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
