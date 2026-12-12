// 화면에 보이는 문구를 한곳에 모은다(ko 1차, en은 같은 원칙으로 따로).
// 원칙(2026-12-08):
//  - 화면에는 일상어만. 전문 용어(무기한선물·오라클·펀딩비 계산 등)는 ⓘ 설명·가격 안내 페이지 안에서만
//  - 해요체로 통일(법률 문서인 이용약관·개인정보처리방침 본문은 예외)
//  - 이름은 "무엇을 알 수 있나" 기준: 방법론 → 가격 안내, 적중률 → 정확도 기록
//  - 거래소 이름 괄호 구분(하이퍼리퀴드(xyz))은 같은 거래소가 두 줄일 때만(src/lib/venues.ts)
// 서버 렌더링은 t(lang)·copy(lang)를, 브라우저 코드는 아래 *_COPY 상수(필요한 것만 번들에 들어감)를 쓴다.
// 긴 설명 페이지(가격 안내·정확도 기록 본문)는 각 페이지 파일에 있고, 같은 원칙으로 쓴다.
import type { Lang } from './format';

const ko = {
  /** 푸터 첫 줄(한글 이름 · 영문 이름). 한국어 이름 "주말갭", 영문·도메인 "WeekendGap" */
  brand: '주말갭 · WeekendGap',
  /** 한 줄 문구(홈 제목 h1·기본 메타 설명) */
  slogan: '장이 닫혀도 주식은 움직인다',
  /** 이름 옆 설명(푸터·홈 소개·메타 설명에서 같은 말) */
  tagline: '주말·야간 24시간 실시간 주식 시세',
  /** og:site_name·홈 화면 이름 */
  siteName: '주말갭',
  siteDesc: '장이 닫혀도 주식은 움직인다. 주말갭은 주말·야간 24시간 실시간 주식 시세를 보여줘요. 미국주식·한국주식의 해외 거래소 선물 가격을 체결되는 순간 확인하세요.',
  search: '종목 이름이나 티커로 검색',
  searchLabel: '종목 검색',
  themeToggle: '테마 전환',
  watch: '관심종목',
  watchAdd: '관심종목에 추가',
  watchEmpty: '☆를 누르면 여기 모여요',
  krSection: '한국 주요 종목',
  usSection: '미국 종목 · 거래대금 순',
  newChips: '새로 추가된 종목',
  us: '미국', kr: '한국',
  open: '정규장 중', closed: '휴장',
  untilOpen: '개장까지', untilClose: '폐장까지',
  vsClose: (wd: string) => `${wd} 종가 대비`,
  baseNoteKR: '한국 정규장이 끝난 15:30의 선물 가격으로 추정한 종가예요.',
  baseNoteKRTail: '원화 가격은 한국거래소 호가 단위로 반올림하고, 등락률은 그 원화 가격 기준이에요. 그래서 달러 가격이 움직여도 원화·등락률은 한 단위씩 바뀌어요.',
  /** 기준가 ⓘ: 정규장 마감 순간 선물가 설명(미국) */
  baseLead: '정규장이 끝난 순간의 선물 가격으로 정한 값이에요.',
  /** 실측 오차 한 줄(data/close-check.json). group = 검증하지 않은 종목(같은 방식 묶음 평균), kr = 원화 환산 기준 */
  baseErr: (e: { mean: number; days: number; scope: 'ticker' | 'group' }, kr: boolean) =>
    `${e.scope === 'group' ? '같은 방식으로 정한 종목들은 ' : ''}최근 ${e.days}거래일 실제 종가와 평균 ±${e.mean.toFixed(2)}% 차이였어요${kr ? '(원화 환산 기준)' : ''}.`,
  baseErrNone: '오차는 아직 재지 못했어요.',
  weekendRef: '주말 참고가',
  updated: (a: string) => `${a} 갱신`,
  staleAgo: (a: string) => `${a} 가격`,
  krwToggle: '원화 환산',
  usdOnly: '달러',
  fxLabel: (r: string) => `환율 ${r}`,
  fxUsdt: 'USDT 기준(김프 포함)',
  liqLow: '거래 적음',
  liqMid: '거래량 보통',
  diverge: '거래소 간 가격 차이 큼',
  newBadge: '신규',
  exchanges: '거래소별 가격',
  exchange: '거래소', price: '가격', volume: '24h 거래대금',
  monday: '월요일엔?',
  mondayCollecting: '기록 수집 중',
  mondayFirst: (d: string) => `첫 집계: ${d}`,
  mondayStat: (n: number, err: string, hit: number) => `지난 ${n}주 평균 오차 ±${err} · 방향 일치 ${hit}/${n}`,
  accuracyLink: '정확도 기록 보기',
  faq: '자주 묻는 질문',
  related: '관련 종목',
  ad: '광고',
  disclaimer: '해외 거래소의 24시간 선물 가격이에요. 실제 주가와 다를 수 있고, 투자 권유가 아니에요.',
  sources: '가격 출처: 바이낸스, 하이퍼리퀴드',
  methodology: '가격 안내', accuracy: '정확도 기록', privacy: '개인정보처리방침', terms: '이용약관',
  colorRule: '등락 색',
  colorKr: '한국식(상승 빨강)', colorUs: '미국식(상승 초록)',
  chartHint: '기준가 이후 흐름 · 점선은 기준가',
  noResults: '찾는 종목이 없어요',
  allSupported: '지원 종목 전체 보기',
  unsupported: '선물 없음',
  recent: '최근 검색',
  retiredBanner: (d: string) => `${d}부터 선물 거래가 멈췄어요`,
  kind: { stock: '주식', etf: 'ETF', index: '지수' },
};

type Dict = typeof ko;

const en: Dict = {
  brand: 'WeekendGap',
  slogan: "Markets close. Prices don't.",
  tagline: 'Live stock prices, nights and weekends',
  siteName: 'WeekendGap',
  siteDesc: "Markets close. Prices don't. WeekendGap shows live stock prices, nights and weekends: offshore futures prices for US and Korean stocks, the moment a trade fills.",
  search: 'Search by name or ticker',
  searchLabel: 'Search',
  themeToggle: 'Toggle theme',
  watch: 'Watchlist',
  watchAdd: 'Add to watchlist',
  watchEmpty: 'Tap ☆ to collect tickers here',
  krSection: 'Korea',
  usSection: 'US stocks · by volume',
  newChips: 'Newly added',
  us: 'US', kr: 'Korea',
  open: 'Open', closed: 'Closed',
  untilOpen: 'opens in', untilClose: 'closes in',
  vsClose: (wd: string) => `vs ${wd} close`,
  baseNoteKR: 'Estimated close from the futures price at 15:30 KST, when the Korean regular session ends.',
  baseNoteKRTail: 'KRW prices are rounded to the KRX tick size and the change % is based on that KRW price, so they move one tick at a time even when the USD price moves.',
  baseLead: 'Set from the futures price at the moment the regular session ended.',
  baseErr: (e: { mean: number; days: number; scope: 'ticker' | 'group' }, kr: boolean) =>
    `${e.scope === 'group' ? 'Stocks priced the same way differed' : 'It differed'} from the official close by ±${e.mean.toFixed(2)}% on average over the last ${e.days} trading days${kr ? ' (after KRW conversion)' : ''}.`,
  baseErrNone: 'Its error has not been measured yet.',
  weekendRef: 'weekend reference',
  updated: (a: string) => `updated ${a}`,
  staleAgo: (a: string) => `price from ${a}`,
  krwToggle: 'KRW',
  usdOnly: 'USD',
  fxLabel: (r: string) => `FX ${r}`,
  fxUsdt: 'USDT-based (incl. kimchi premium)',
  liqLow: 'Thin trading',
  liqMid: 'Moderate volume',
  diverge: 'Large gap between exchanges',
  newBadge: 'New',
  exchanges: 'Prices by exchange',
  exchange: 'Exchange', price: 'Price', volume: '24h volume',
  monday: 'What about Monday?',
  mondayCollecting: 'Collecting records',
  mondayFirst: (d: string) => `first tally: ${d}`,
  mondayStat: (n: number, err: string, hit: number) => `Last ${n} wks avg error ±${err} · direction ${hit}/${n}`,
  accuracyLink: 'See accuracy record',
  faq: 'FAQ',
  related: 'Related',
  ad: 'Ad',
  disclaimer: 'These are 24-hour futures prices from offshore exchanges. They can differ from the actual stock price, and they’re not investment advice.',
  sources: 'Price sources: Binance, Hyperliquid',
  methodology: 'How prices work', accuracy: 'Accuracy', privacy: 'Privacy', terms: 'Terms',
  colorRule: 'Up/down colors',
  colorKr: 'Korean (up = red)', colorUs: 'US (up = green)',
  chartHint: 'Since reference close · dashed line = reference',
  noResults: 'No match',
  allSupported: 'All supported tickers',
  unsupported: 'No futures',
  recent: 'Recent',
  retiredBanner: (d: string) => `Futures trading stopped on ${d}`,
  kind: { stock: 'Stock', etf: 'ETF', index: 'Index' },
};


export const dict: Record<Lang, Dict> = { ko, en };
export const t = (lang: Lang) => dict[lang];

/** 공통·홈 문구(서버 렌더링) */
const extra = {
  ko: {
    common: { close: '닫기', disclaimer: ko.disclaimer },
    home: {
      /** 첫 방문 소개 한 줄(n = 지원 종목 수, 데이터에서). 320px에서도 한 줄이 되는 길이. 검색용 문구(seo.ts)와 별개 */
      intro: (n: number) => `장 닫힌 밤·주말에도 ${n}종목 실시간 가격`,
      byMarket: '시장별로 보기', usLink: '미국주식 24시간 시세', krLink: '한국주식 24시간 시세', skLink: '삼전닉스 시세',
      status: '장 상태', us: '미국', kr: '한국',
      // 홈 지수 타일 아래 요약. n = 실제로 센 종목 수(바이낸스 첫 값 가격과 기준가가 모두 있는 종목), 첫 값 전·실패 때는 summaryN(전체 수)
      summary: (n: number | string, up: number | string, down: number | string) => `레버리지 제외 ${n}개 · 상승 ${up} · 하락 ${down}`,
      summaryN: (n: number) => `레버리지 제외 ${n}개`,
      listTitle: '종목', tabW: '관심', tabR: '최근', tabP: '인기', edit: '편집', done: '완료',
      emptyW: '☆를 누르면 여기 모여요', emptyR: '본 종목이 여기 쌓여요',
      // 많이 움직인 종목: 주말 구간(isWeekendGap)엔 movers, 그 밖엔 moversNow. 실패 문구는 같은 높이 안에 한 줄(home-mv.ts)
      movers: '주말에 많이 움직인 종목', moversNow: '지금 많이 움직인 종목', moversWait: '잠시 후 다시 보여 드려요',
      mvEx: '레버리지·인버스 ETF 제외', mvVs: (b: string) => `${b} 대비`, mvPrev: '직전 종가', all: '전체 종목 보기 →',
    },
  },
  en: {
    common: { close: 'Close', disclaimer: en.disclaimer },
    home: {
      intro: (n: number) => `${n} tickers live, even nights & weekends`,
      byMarket: 'By market', usLink: 'US stocks, 24-hour prices', krLink: 'Korean stocks, 24-hour prices', skLink: '',
      status: 'Market status', us: 'US', kr: 'Korea',
      summary: (n: number | string, up: number | string, down: number | string) => `${n} stocks & ETFs (ex-leveraged) · ${up} up · ${down} down`,
      summaryN: (n: number) => `${n} stocks & ETFs (ex-leveraged)`,
      listTitle: 'Tickers', tabW: 'Watchlist', tabR: 'Recent', tabP: 'Popular', edit: 'Edit', done: 'Done',
      emptyW: 'Tap ☆ to collect tickers here', emptyR: 'Tickers you view show up here',
      movers: 'Biggest weekend movers', moversNow: 'Biggest movers now', moversWait: 'Back in a moment',
      mvEx: 'Excludes leveraged/inverse ETFs', mvVs: (b: string) => `vs ${b}`, mvPrev: 'prior close', all: 'All tickers →',
    },
  },
};
export const copy = (lang: Lang) => extra[lang];

// ── 브라우저 코드용(필요한 상수만 번들에 들어간다)
/** 홈 편집 버튼 */
/** 검색 드롭다운 */
// 검색창 문구는 src/lib/copy-search.ts(검색 묶음·헤더만 쓴다: 이 파일은 종목 페이지 첫 화면 묶음에 들어가므로 검색 문구가 첫 화면 JS를 늘리지 않게 분리)
export { SEARCH_COPY } from './copy-search';
/** 국내 선물 대신 해외 무기한 선물을 보여 주는 이유(FAQ·가격 안내) */
export const WHY_OFFSHORE = {
  ko: '국내 KRX 주식선물은 정규장에만 거래되어, 밤·주말 가격은 해외 거래소 무기한 선물(USD 기준)로 보여드려요.',
  en: 'KRX stock futures trade only during regular hours, so night and weekend prices come from offshore perpetual futures (in USD).',
};
/** 종목 페이지(브라우저 갱신 문구) */
export const STOCK_COPY = {
  ko: {
    reconnect: '다시 연결하는 중', fut: '선물',
    acc: (mae: string, all: boolean) => `지난 주말 선물 가격은 월요일 정규장 시작 직후와 평균 ${mae}% 달랐어요${all ? '(전체 평균)' : ''}`,
    main: '메인', vsMain: '메인 대비', now: '지금', next: '다음', traded: '체결',
  },
  en: {
    reconnect: 'Reconnecting', fut: 'futures',
    acc: (mae: string, all: boolean) => `Weekend futures were ${mae}% off Monday’s regular open on average${all ? ' (all tickers)' : ''}`,
    main: 'Main', vsMain: 'vs main', now: 'Now', next: 'Next', traded: 'trade',
  },
};

/** 종목 페이지 "실시간 거래" 카드(src/client/tape.ts). ⓘ 설명은 src/lib/terms.ts 'tape'(ⓘ 팝업 청크에만 실리게) */
export const TAPE_COPY = {
  ko: {
    title: '실시간 거래', fut: '선물',
    px: (cur: string) => (cur ? `가격(${cur})` : '가격'), qty: '수량', time: '시각', wait: '체결 대기 중', infoLabel: '실시간 거래 설명',
  },
  en: {
    title: 'Live trades', fut: 'futures',
    px: (cur: string) => (cur ? `Price (${cur})` : 'Price'), qty: 'Size', time: 'Time', wait: 'Waiting for trades', infoLabel: 'About live trades',
  },
};

/** 관리 화면(/admin/live, 한국어 전용) */
/** 푸터 "· 내부 접속"(?wg_internal=1로 표시된 브라우저에서만 보임, src/lib/internal.ts) */
export const INTERNAL_COPY = {
  ko: { tag: '· 내부 접속', help: '이 브라우저는 내부 접속(나·테스트)으로 표시돼 접속 수에서 빠져요. 해제하려면 주소 끝에 ?wg_internal=0을 붙여 한 번 열어 주세요.', off: '지금 해제' },
  en: { tag: '· Internal', help: 'This browser is marked as internal (me/test) and is left out of visitor counts. To undo, open the site once with ?wg_internal=0 at the end of the address.', off: 'Undo now' },
};

export const ADMIN_COPY = {
  title: '실시간 접속', appName: '주말갭 관리',
  now: '지금 접속 중', peak: '오늘 최고 동시 접속', pages: '지금 보고 있는 페이지', refs: '오늘 유입 경로', hist: '최근 24시간 동시 접속(5분 단위)',
  unit: '명', none: '아직 기록 없음', err: '불러오지 못했어요', authFail: '로그인 확인 실패(새로고침 또는 다시 로그인)',
  recent: '최근 5분 추이(이 화면을 연 뒤부터)',
  excl: '(나·테스트 {n}명 제외)', exclBot: '(로봇 {b}개 연결 제외)', exclBoth: '(나·테스트 {n}명 · 로봇 {b}개 연결 제외)',
  selfNote: '이 관리 화면은 접속 수에 들어가지 않아요. 내 브라우저·테스트 브라우저는 weekendgap.com/?wg_internal=1로 한 번 열어 두면 모든 숫자에서 빠져요(?wg_internal=0이면 해제).',
  ref: { blind: '블라인드', google: '구글', naver: '네이버', kakao: '카카오', direct: '직접', other: '기타' } as Record<string, string>,
  page: { '/ko': '홈', '/en': '홈(영문)', '/ko/stocks': '전체 종목', '/ko/methodology': '가격 안내', '/ko/accuracy': '정확도 기록' } as Record<string, string>,
  // 방문(2026-12-11). 방문 1회 = 페이지를 새로 열었거나 5분 넘게 안 보다가 다시 본 것(사이트 안 이동·5분 안 재진입은 같은 방문)
  exSw: '이 기기 집계 제외', exSwNote: '켜 두면 이 브라우저의 접속·방문은 모든 숫자에서 빠져요. 켤 때 오늘 이 기기에서 이미 센 방문도 합계에서 빼요.', exSwKeep: '브라우저 기록을 지우면 다시 켜야 해요. 평소 주소를 weekendgap.com/?wg_internal=1로 저장해 두면 열 때마다 자동으로 켜져요.',
  devOn: '이 기기: 제외 중', devOff: '이 기기: 집계에 포함됨', retracted: '오늘 이 기기에서 센 방문 {n}회를 합계에서 뺐어요',
  exToday: '오늘 제외된 방문 {n}회(나·테스트·자동 접속)', exBot: '로봇 연결에서 온 방문 {n}회도 뺐어요',
  today: '오늘', visitors: '방문자', visits: '방문 횟수', avg: '1인당 평균 방문', newRate: '새 방문자 비율',
  vsY: '어제 같은 시각 대비',
  defToday: '방문자 = 오늘 한 번 이상 온 브라우저 수. 방문 1회 = 페이지를 새로 열었거나 5분 넘게 안 보다가 다시 본 것. 새 방문자 = 이 브라우저의 첫 방문.',
  freq: '얼마나 자주 확인하나', freqBands: ['오늘 1회', '2~4회', '5~9회', '10회 이상'],
  defFreq: '오늘 방문 횟수별 방문자 수(저장소를 못 쓰는 브라우저 {u}명은 빼고 셈).',
  ret: '다시 오나', retBands: ['최근 7일 중 1일', '2~3일', '4일 이상'], defRet: '오늘 방문자가 최근 7일(오늘 포함) 중 며칠 왔는지.',
  when: '언제 오나', defWhen: '오늘 시간대별 방문 횟수(한국 시간). 아래 표는 최근 7일 요일별(토·일 강조).',
  what: '무엇을 보나', defWhat: '방문이 시작된 페이지 기준. 종목은 상위 20.',
  kindName: { home: '홈', stock: '종목', list: '전체 종목', bundle: '시장 묶음', doc: '안내·기록', guide: '안내 글', other: '기타' } as Record<string, string>,
  where: '어디서 오나', defWhere: '오늘 방문자 기준 유입 경로(첫 방문의 이전 페이지 도메인 분류).',
  days30: '최근 30일', defDays30: '날짜별 방문자·방문 횟수·1인당 평균·5회 이상 방문자 비율(측정 가능 기준).',
  th30: ['날짜', '방문자', '방문', '평균', '5회+'],
  // dataRefresh = GitHub Actions refresh-symbols(하이퍼리퀴드·미국 상장 목록·로고)가 끝까지 돈 마지막 날짜(UTC, data/refresh-status.json). 맥 예약 작업은 바이낸스·기준가 줄
  data: '데이터 상태', dataUniverse: '종목 목록 기준일', dataSnap: '스냅샷 생성', dataRefresh: 'GitHub 종목 갱신 마지막 완료(UTC)', dataBn: '바이낸스 목록 확인(맥)',
  dataMacUs: '미국 기준가 계산(맥)', dataMacKr: '한국 기준가 계산(맥)', dataMacFmt: '{d} 마감 · {n}종목',
  dataPartial: '부분 갱신', dataNone: '확인 불가',
  liveHead: '실시간 접속',
  // 이용 패턴(2026-12-12, src/client/admin-usage.ts). 방문 하나 단위 숫자를 날짜별로 더한 합계. 방문이 끝날 때(화면을 처음 떠날 때) 받는다
  usage: '이용 패턴', usD1: '오늘', usD7: '최근 7일',
  usN: '집계된 방문 {n}회(방문이 끝날 때 숫자만 받음)', usFew: '표본이 적어 참고만',
  usDw: '머문 시간', usDwBands: ['10초 미만', '10~60초', '1~5분', '5~15분', '15분 이상'],
  usDwDef: '방문 한 번에 화면이 실제로 보인 시간(다른 탭·앱에 가 있던 시간 제외). 처음 화면을 떠날 때까지.',
  usPg: '방문당 본 페이지', usPgBands: ['1장', '2~3장', '4~7장', '8장 이상'], usPgDef: '방문 한 번에 연 페이지 수(사이트 안 이동·새로고침 포함).',
  usK: '첫 페이지', usKDef: '방문이 시작된 페이지 종류.',
  usKind: { home: '홈', stock: '종목 상세', list: '전체 종목', bundle: '묶음', guide: '가이드', nofut: '선물 없음 안내', other: '기타', search: '검색' } as Record<string, string>,
  usTr: '이동 흐름', usTrDef: '페이지 종류 → 종류로 옮긴 횟수(많은 순 10). "검색 →"은 검색 목록에서 종목을 골라 이동. 어느 종목에서 어느 종목으로 갔는지는 세지 않음.',
  usS: '검색 사용', usSLabel: '검색을 쓴 방문', usSDef: '검색창에 입력했거나 검색 목록에서 고른 방문의 비율.',
  usDd: '종목 상세에 머문 시간', usDdBands: ['10초 미만', '10~60초', '1~5분', '5분 이상'], usDdDef: '종목 상세 페이지를 한 번 볼 때마다 화면이 보인 시간.',
  usPop: '많이 본 종목', usPopDef: '종목 페이지를 연 사람 수(같은 사람·같은 종목은 하루 1번, 인기 탭과 같은 집계). 상위 10.',
  usSt: '검색으로 많이 찾은 종목', usStDef: '검색 목록에서 골라 이동한 횟수. 상위 10.',
  usMiss: '못 찾은 검색어', usMissDef: '결과가 0건이었던 검색어(입력을 1.5초 멈춘 것만). 상위 10. 이 기록은 UTC 날짜라 오전 9시에 날이 바뀜.',
};

/** 이동 경로(홈 > 미국주식/한국주식 > 종목) 글자. 화면 nav와 BreadcrumbList 구조화 데이터가 같은 글자를 쓴다 */
export const CRUMB_COPY = {
  ko: { home: '홈', us: '미국주식', kr: '한국주식', label: '이동 경로' },
  en: { home: 'Home', us: 'US stocks', kr: 'Korean stocks', label: 'Breadcrumb' },
} as const;

/** 안내 글(/ko/guide, 한국어만): 이동 경로 이름, 글 아래 링크, 들어오는 링크 글자 */
export const GUIDE_COPY = {
  crumb: '안내',
  footer: '안내',
  more: '다른 안내 글',
  see: '함께 보기',
  disc: '이 글은 투자 권유가 아니에요. 가격은 공식 시세가 아닌 해외 거래소 선물 가격이에요.',
  methodLink: '주말·야간 주식 시세 안내 글 보기 →',
  /** 글 주제에 맞는 페이지 링크 */
  links: (slug: string): { href: string; text: string }[] =>
    slug === 'us-stock-hours' ? [{ href: '/ko/us', text: '미국주식 24시간 시세' }]
    : slug === 'kr-stock-hours' ? [{ href: '/ko/kr', text: '한국주식 24시간 시세' }, { href: '/ko/samsung-skhynix', text: '삼전닉스 시세' }]
    : [{ href: '/ko', text: '주말갭 홈' }, { href: '/ko/methodology', text: '가격 안내' }],
  /** 종목 페이지 "거래 시간" 표 아래 한 줄(그 종목이 상장된 시장의 거래 시간 글) */
  hoursSlug: (lst: 'US' | 'KR') => (lst === 'KR' ? 'kr-stock-hours' : 'us-stock-hours'),
} as const;

/** 종목 페이지 아래쪽 "거래 시간" 표·"이 가격의 출처"(정적 HTML). 시간 값은 market-session.ts sessionRanges에서만 */
export const HOURS_COPY = {
  ko: {
    h: (n: string) => `${n} 거래 시간(한국 시간)`, seg: '구분', std: '평소', dst: '서머타임',
    name: { day: '주간거래(국내 증권사)', pre: '프리마켓', regular: '정규장', after: '애프터마켓' } as Record<string, string>,
    krName: { pre: '프리마켓(NXT)', regular: '정규장', after: '애프터마켓(NXT 기준)' } as Record<string, string>,
    note: '평일 기준이고 휴장일에는 열리지 않아요. 그 밖의 시간에는 이 페이지의 선물 가격으로 볼 수 있어요.',
    src: '이 가격의 출처', guide: '가격 안내 →',
  },
  en: {
    h: (n: string) => `${n} trading hours (KST)`, seg: 'Session', std: 'Standard', dst: 'US daylight saving',
    name: { day: 'Day session (Korean brokers)', pre: 'Pre-market', regular: 'Regular', after: 'After-hours' } as Record<string, string>,
    krName: { pre: 'Pre-market (NXT)', regular: 'Regular', after: 'After-hours (NXT)' } as Record<string, string>,
    note: 'Weekdays only; closed on market holidays. At other times, follow the futures price on this page.',
    src: 'Where this price comes from', guide: 'How prices work →',
  },
} as const;
