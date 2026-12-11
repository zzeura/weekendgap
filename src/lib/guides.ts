// 안내 글 초안(/ko/guide/…): 공개 전 검토용. noindex·sitemap 제외·사이트 어디에서도 링크하지 않음(src/pages/ko/guide/[slug].astro).
// 모든 문장에 근거 키를 단다(SRC). 근거 목록은 scripts/guide-sources.ts가 docs/guide-sources.md로 쓴다.
// 시간 값은 market-session.ts 함수에서만(하드코딩 금지). 날짜가 바뀌면 틀려지는 값(수수료·특정 날짜 제도·실측 숫자)은 쓰지 않는다.
import { sessionRanges, type SessionRange } from './market-session';

export const SRC = {
  ms: 'src/lib/market-session.ts (장 시간 설정·주석: 미국 ET 구간, 한국 NXT·KRX 구간, 거래일 계산)',
  hol: 'src/lib/holidays.ts + src/lib/market-session.ts 주석(휴장·조기 폐장·수능일·새해 지연 개장)',
  why: 'src/lib/copy.ts WHY_OFFSHORE(국내 KRX 주식선물은 정규장에만 거래)',
  meth: 'src/components/pages/Methodology.astro(가격 안내: 출처·가격·등락률·기준가·한계)',
  methLim: 'src/components/pages/Methodology.astro "한계" 목록',
  methBase: 'src/components/pages/Methodology.astro "기준가(종가 · 추정)"',
  methFx: 'src/components/pages/Methodology.astro "원화 환산"',
  methTape: 'src/components/pages/Methodology.astro "실시간 거래(체결 줄)"',
  methAcc: 'src/components/pages/Methodology.astro "정확도 기록"',
  faq: 'src/lib/faq.ts stockFaq(주말·야간·휴장 중에도 선물은 24시간 거래)',
  close: 'data/close-check.json(npm run check:close 실측: 종목·시장별 평균 오차가 다름)',
  hlSpec: 'https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications ("perpetuals are derivatives products without expiration date")',
  bnPerp: 'https://www.binance.com/en/support/faq/what-are-perpetual-futures-contracts-360033524991 ("There is no expiration or settlement of Perpetual Contracts.")',
  hlFund: 'https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding (펀딩 목적·방향·"paid every hour")',
  bnFund: 'https://www.binance.com/en/support/faq/introduction-to-binance-futures-funding-rates-360033525031 (펀딩 목적·"default funding interval is every 8 hours"·간격 변경 가능)',
  hlMark: 'https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices ("Mark price is the median of the following prices": 오라클·호가·최근 체결·다른 거래소)',
  hip3: 'https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals ("setting oracle prices"는 시장을 연 배포자 책임)',
  site: '이 사이트 동작(src/components/StockPage.astro·Header.astro: 검색창, 종목 페이지 구성)',
  // 아래는 초안(guideDrafts)에서만
  acc: 'src/components/pages/Accuracy.astro(정확도 기록: 비교 시각·비교값·오차·방향 일치 정의) + functions/api/accuracy.ts',
  idx: 'src/lib/seo.ts indexDiff(코스피200 페이지: 한국거래소 야간선물이 아니라 해외 거래소 선물)',
  accD1: '미확인: 운영 /api/accuracy의 recent4w.{KR,US,index}.mae(n = 건수). 2026-12-11 맥에서 읽음: 기록이 2026-12-07 하루뿐(KR n=3 mae 0.0119, US n=0, 지수 n=1 mae 0.0057, 방향 비교 nDir 0) → 표본이 너무 적어 숫자를 넣지 않음. 휴장 뒤 첫 거래일 기록이 몇 주 쌓인 뒤 채운다',
  unv: '미확인: 저장소·공식 출처로 확인하지 못함(일반적인 용어 설명)',
} as const;
export type SrcKey = keyof typeof SRC;

/** 문장 하나와 그 근거 */
export type S = [string, SrcKey | SrcKey[]];
export interface Section { h: string; s: S[]; table?: { head: string[]; rows: string[][]; src: SrcKey } }
export interface Guide { slug: string; title: string; lead: S[]; sections: Section[] }

const by = (m: 'US' | 'KR') => Object.fromEntries(sessionRanges(m).map((x) => [x.name, x])) as Record<string, SessionRange>;

export function guides(): Guide[] {
  const u = by('US'), k = by('KR');
  const r = (x: SessionRange) => `${x.start}~${x.end}`, rs = (x: SessionRange) => `${x.startS}~${x.endS}`;
  return [
    {
      slug: 'weekend-stock-price', title: '주말에 주식 시세를 보는 방법',
      lead: [['주말에는 미국과 한국 주식시장이 모두 닫혀 있어서 증권사 앱의 주가가 금요일에 멈춰 있어요.', ['ms']], ['그래도 주말 동안 시장 분위기를 가늠해 볼 방법이 있어요.', 'faq']],
      sections: [
        { h: '주말에는 주식시장이 열리지 않아요', s: [
          ['미국과 한국의 정규장, 프리마켓, 애프터마켓은 모두 평일에만 열려요.', 'ms'],
          ['공휴일에도 열리지 않고, 국내 거래소의 주식선물도 정규장 시간에만 거래돼요.', ['hol', 'why']],
        ] },
        { h: '해외 거래소의 주식 선물은 주말에도 거래돼요', s: [
          ['일부 해외 거래소에는 미국·한국 주식을 기초로 한 무기한 선물이 상장돼 있어요.', 'meth'],
          ['이 선물은 주말·야간·휴장 중에도 24시간 거래돼요.', 'faq'],
          ['그래서 주식시장이 닫힌 동안에도 선물 가격은 계속 움직여요.', 'methLim'],
        ] },
        { h: '주말갭에서 보는 방법', s: [
          ['위쪽 검색창에 종목 이름이나 티커를 넣고 종목 페이지로 들어가면 돼요.', 'site'],
          ['종목 페이지의 큰 가격은 24시간 거래대금으로 정한 메인 거래소의 선물 가격이에요.', 'meth'],
          ['바이낸스는 최근 체결가, 하이퍼리퀴드는 화면 상단의 Mark 가격을 보여 줘요.', 'meth'],
          ['등락률은 정규장이 끝난 순간의 선물 가격과 지금 선물 가격을 비교한 값이에요.', 'meth'],
        ] },
        { h: '볼 때 알아 둘 점', s: [
          ['이 가격은 공식 거래소 시세가 아니라 해외 거래소 선물 가격이에요.', 'meth'],
          ['주말 선물 가격은 현물 시장과 직접 이어져 있지 않아서 월요일 시초가와 크게 다를 수 있어요.', 'methLim'],
          ['거래가 적은 종목은 몇 건의 주문만으로도 가격이 크게 움직일 수 있어요.', 'methLim'],
          ['투자 판단의 근거로 쓰기보다 분위기를 살펴보는 참고용으로 봐 주세요.', 'methLim'],
        ] },
      ],
    },
    {
      slug: 'perpetual-futures', title: '무기한 선물이란? 주식 가격과 왜 다를까',
      lead: [['주말갭의 가격은 주식이 아니라 해외 거래소의 무기한 선물 가격이에요.', 'meth'], ['무기한 선물이 어떤 상품인지, 왜 주식 가격과 꼭 같지 않은지 정리했어요.', 'meth']],
      sections: [
        { h: '만기가 없는 선물이에요', s: [
          ['보통의 선물에는 만기일이 있지만, 무기한 선물에는 만기나 결제일이 없어요.', ['hlSpec', 'bnPerp']],
          ['그래서 만기를 맞춰 다음 계약으로 옮길 필요 없이 같은 계약이 계속 거래돼요.', ['hlSpec', 'bnPerp']],
        ] },
        { h: '펀딩으로 기초자산 가격 가까이 묶여요', s: [
          ['만기가 없는 대신, 선물 가격이 기초자산 가격에서 너무 멀어지지 않도록 펀딩이라는 정산을 해요.', ['hlFund', 'bnFund']],
          ['선물 가격이 기초자산 기준 가격보다 높으면 보통 매수 쪽이 매도 쪽에 펀딩을 내고, 낮으면 반대로 내요.', ['hlFund', 'bnFund']],
          ['하이퍼리퀴드는 펀딩을 1시간마다 주고받고, 바이낸스는 기본 8시간마다이지만 계약에 따라 간격이 바뀔 수 있어요.', ['hlFund', 'bnFund']],
        ] },
        { h: '주식 가격과 다를 수 있는 이유', s: [
          ['주식시장이 닫힌 동안에는 선물 가격이 현물과 직접 이어지지 않고 참여자 수요에 따라 움직여요.', 'methLim'],
          ['하이퍼리퀴드의 Mark 가격은 오라클 가격, 호가와 최근 체결, 다른 거래소 가격을 함께 써서 정해지는 값이에요.', 'hlMark'],
          ['하이퍼리퀴드에서는 주식 선물 시장을 연 쪽이 오라클 가격을 정하고, 같은 종목이라도 거래소마다 선물 가격이 조금씩 다를 수 있어요.', ['hip3', 'meth']],
          ['선물 수량은 계약 단위라서 주식 수와 같지 않을 수 있어요.', 'methTape'],
        ] },
        { h: '주말갭이 보여 주는 값', s: [
          ['주말갭은 여러 거래소 가격을 섞거나 평균하지 않고, 메인 거래소의 가격을 그대로 보여 줘요.', 'meth'],
          ['다른 거래소 가격은 종목 페이지의 거래소별 가격에서 따로 볼 수 있어요.', 'meth'],
        ] },
      ],
    },
    {
      slug: 'us-stock-hours', title: '미국 주식 거래 시간 정리(한국 시간)',
      lead: [['미국 주식은 정규장 말고도 프리마켓, 애프터마켓, 국내 증권사의 주간거래로 하루 대부분 거래할 수 있어요.', 'ms'], ['한국 시간으로 언제 열리는지 정리했어요.', 'ms']],
      sections: [
        { h: '구간별 시간', s: [
          [`평소 기준으로 주간거래 ${r(u.day)}, 프리마켓 ${r(u.pre)}, 정규장 ${r(u.regular)}, 애프터마켓 ${r(u.after)}이에요.`, 'ms'],
          ['정규장은 밤에 시작해 다음 날 새벽에 끝나요.', 'ms'],
          ['주간거래는 국내 증권사가 미국 대체거래소를 통해 열어 주는 구간이에요.', 'ms'],
        ], table: { head: ['구분', '평소', '서머타임'], rows: [['주간거래', r(u.day), rs(u.day)], ['프리마켓', r(u.pre), rs(u.pre)], ['정규장', r(u.regular), rs(u.regular)], ['애프터마켓', r(u.after), rs(u.after)]], src: 'ms' } },
        { h: '서머타임에는 한 시간씩 당겨져요', s: [
          ['미국 시간은 뉴욕 시간 기준이라 서머타임 동안은 한국 시간으로 모든 구간이 한 시간 일찍 열리고 닫혀요.', 'ms'],
          [`예를 들어 정규장은 서머타임 때 ${rs(u.regular)}이에요.`, 'ms'],
        ] },
        { h: '주간거래는 전날 저녁부터 시작해요', s: [
          ['주간거래는 뉴욕 시간 전날 저녁 8시에 시작하는 구간이라 그다음 거래일에 속해요.', 'ms'],
          ['그래서 한 주의 거래는 한국 시간 월요일 오전 주간거래로 시작돼요.', 'ms'],
          ['금요일 애프터마켓이 끝나면 월요일 주간거래 전까지는 미국 주식을 거래할 수 없어요.', 'ms'],
        ] },
        { h: '휴장일과 조기 폐장', s: [
          ['미국 휴장일에는 그날에 속한 구간이 모두 닫혀요.', ['ms', 'hol']],
          ['조기 폐장일에는 정규장이 일찍 끝나고 애프터마켓 끝나는 시간도 달라질 수 있어요.', 'hol'],
          ['장이 닫힌 시간의 움직임은 주말갭에서 해외 거래소 선물 가격으로 볼 수 있어요.', 'faq'],
        ] },
      ],
    },
    {
      slug: 'kr-stock-hours', title: '한국 주식 거래 시간 정리(정규장·NXT)',
      lead: [['한국 주식은 한국거래소 정규장에 더해 넥스트레이드(NXT)의 프리마켓과 애프터마켓에서도 거래할 수 있어요.', 'ms'], ['시간대를 한눈에 볼 수 있게 정리했어요.', 'ms']],
      sections: [
        { h: '구간별 시간', s: [
          [`프리마켓은 ${r(k.pre)}, 정규장은 ${r(k.regular)}, 애프터마켓은 ${r(k.after)}이에요.`, 'ms'],
          ['프리마켓은 넥스트레이드에서 열리고, 정규장은 한국거래소 정규 시간이에요.', 'ms'],
          ['한국은 서머타임이 없어서 일 년 내내 시간이 같아요.', 'ms'],
        ], table: { head: ['구분', '시간'], rows: [['프리마켓(NXT)', r(k.pre)], ['정규장', r(k.regular)], ['애프터마켓(NXT 기준)', r(k.after)]], src: 'ms' } },
        { h: '구간 사이에는 짧은 틈이 있어요', s: [
          [`프리마켓이 끝나는 ${k.pre.end}부터 정규장이 열리는 ${k.regular.start}까지, 정규장이 끝나는 ${k.regular.end}부터 애프터마켓이 열리는 ${k.after.start}까지는 거래가 잠시 멈춰요.`, 'ms'],
          ['애프터마켓은 넥스트레이드가 한국거래소보다 먼저 시작해서 넥스트레이드 시간 기준으로 적었어요.', 'ms'],
        ] },
        { h: '날짜에 따라 시간이 달라지는 날', s: [
          ['공휴일에는 열리지 않고, 수능일이나 새해 첫 거래일처럼 개장 시간이 늦춰지는 날이 있어요.', 'hol'],
          ['이런 날의 시간은 주말갭 종목 페이지의 거래 시간 카드에 반영돼요.', ['hol', 'site']],
        ] },
        { h: '장이 닫힌 밤과 주말에는', s: [
          [`애프터마켓이 끝나는 ${k.after.end} 뒤의 밤과 주말에는 한국 주식을 거래할 수 없어요.`, 'ms'],
          ['국내 거래소의 주식선물도 정규장에만 거래돼서, 밤·주말 가격은 해외 거래소의 무기한 선물로 볼 수 있어요.', 'why'],
          ['해외 선물 가격은 달러 기준이고, 공식 시세가 아니라 참고용 가격이에요.', ['why', 'meth']],
        ] },
      ],
    },
    {
      slug: 'futures-vs-monday-open', title: '주말 선물 가격과 월요일 시가가 다른 이유',
      lead: [['주말 동안 오른 선물 가격을 보고 월요일에 그 가격 그대로 시작할 거라고 생각하기 쉬워요.', 'methLim'], ['실제로는 차이가 날 수 있는데, 그 이유를 정리했어요.', 'methLim']],
      sections: [
        { h: '주말 선물은 현물 시장과 직접 이어져 있지 않아요', s: [
          ['주식시장이 닫힌 동안 선물 가격은 선물 거래 참여자들의 수요에 따라 움직여요.', 'methLim'],
          ['월요일 시초가는 주식시장에 모인 주문으로 정해지기 때문에 주말 선물 가격과 크게 다를 수 있어요.', 'methLim'],
        ] },
        { h: '거래가 적으면 가격이 크게 흔들려요', s: [
          ['거래가 적은 종목은 몇 건의 주문만으로도 선물 가격이 크게 움직일 수 있어요.', 'methLim'],
          ['그래서 거래대금이 작은 종목일수록 주말 가격을 조심해서 봐야 해요.', 'methLim'],
        ] },
        { h: '등락률의 기준도 추정값이에요', s: [
          ['주말갭의 등락률은 정규장이 끝난 순간의 선물 가격을 기준으로 계산해요.', 'methBase'],
          ['이 기준가는 공식 종가가 아닌 추정이라 실제 종가와 조금 차이가 나고, 그 차이는 종목마다 달라요.', ['methBase', 'close']],
          ['한국 종목은 해외 선물이 장 마감 동시호가 결과를 바로 반영하지 못해 차이가 더 커요.', 'methBase'],
        ] },
        { h: '환율과 거래소 장애도 영향을 줘요', s: [
          ['한국 종목의 원화 가격은 기준가를 정할 때의 환율로 고정해 계산하고, 주말에는 외환시장도 닫혀 있어요.', 'methFx'],
          ['거래소 장애나 가격 지연으로 값이 멈추거나 빠질 수도 있어요.', 'methLim'],
          ['주말갭은 휴장 뒤 첫 거래일마다 개장 직전 선물 가격과 개장 직후 비교값을 기록해 정확도 기록에 공개해요.', 'methAcc'],
        ] },
      ],
    },
  ];
}

/** 근거가 미확인인 키: 공개 글에는 쓰지 않는다(tests/guides.test.ts) */
export const UNVERIFIED: readonly SrcKey[] = ['accD1', 'unv'];

/** 안내 글 초안(/ko/draft/…): 공개 전 검토용. noindex·sitemap 제외·사이트 어디에서도 링크하지 않음(src/pages/ko/draft/[slug].astro).
 *  공개할 때는 미확인 문장(UNVERIFIED 근거)을 확인하거나 빼고 guides()로 옮긴다. */
export function guideDrafts(): Guide[] {
  return [
    {
      slug: 'night-futures', title: '야선이 뭔가요? 야간선물과 해외 24시간 선물의 차이',
      lead: [["'야선'은 보통 야간선물을 줄여 부르는 말로, 한국거래소가 운영하는 야간 시간대의 선물 거래를 가리켜요.", 'unv'], ['주말갭에서 보는 해외 거래소의 24시간 선물과 어떻게 다른지 정리했어요.', 'meth']],
      sections: [
        { h: '야선은 국내 거래소의 야간 거래예요', s: [
          ['야간 거래가 열리는 시간과 거래할 수 있는 상품은 한국거래소가 정해요.', 'unv'],
          ['국내 거래소의 개별 주식선물은 정규장 시간에만 거래돼요.', 'why'],
          ['그래서 개별 종목의 밤사이 선물 가격은 국내 거래소에서 볼 수 없어요.', 'why'],
        ] },
        { h: '해외 24시간 선물은 다른 거래소의 다른 상품이에요', s: [
          ['바이낸스·하이퍼리퀴드 같은 해외 거래소에는 미국·한국 주식과 지수를 기초로 한 무기한 선물이 상장돼 있어요.', 'meth'],
          ['이 선물은 만기가 없고, 주말·야간·휴장 중에도 24시간 거래돼요.', ['hlSpec', 'bnPerp', 'faq']],
          ['가격은 달러 기준이라 한국 종목은 환율로 바꿔 원화 가격을 함께 보여 줘요.', ['why', 'methFx']],
        ] },
        { h: '같은 시각에도 가격이 다를 수 있어요', s: [
          ['거래소와 상품이 다르니 같은 시각에도 야간선물과 해외 선물의 가격은 다를 수 있어요.', ['meth', 'hip3']],
          ['해외 선물은 주말에도 거래돼서 주말 동안의 움직임도 볼 수 있어요.', 'faq'],
          ['다만 장이 닫힌 동안의 선물 가격은 현물과 직접 이어지지 않아 다음 거래일 시세와 다를 수 있어요.', 'methLim'],
        ] },
        { h: '주말갭에서 보는 방법', s: [
          ['종목 페이지의 큰 가격은 메인 거래소의 무기한 선물 가격이에요.', 'meth'],
          ['코스피200 페이지도 한국거래소의 야간선물이 아니라 해외 거래소 선물 가격을 보여 줘요.', 'idx'],
          ['공식 시세가 아니라 참고용 가격이니 분위기를 살펴보는 용도로 봐 주세요.', ['meth', 'methLim']],
        ] },
      ],
    },
    {
      slug: 'monday-gap', title: '월요일 시초가는 주말 선물 가격대로 열릴까요?',
      lead: [['주말에 해외 선물 가격이 크게 움직이면 월요일 주식도 그 가격대로 시작할지 궁금해지기 쉬워요.', 'methLim'], ['갭상승·갭하락이라는 말의 뜻과, 주말 선물 가격이 실제로 얼마나 맞았는지 확인하는 방법을 정리했어요.', 'acc']],
      sections: [
        { h: '갭상승과 갭하락', s: [
          ['갭상승은 시초가가 직전 거래일 종가보다 높게 시작하는 것을 말해요.', 'unv'],
          ['반대로 갭하락은 시초가가 직전 종가보다 낮게 시작하는 것을 말해요.', 'unv'],
          ['주말갭의 등락률은 정규장이 끝난 순간의 선물 가격을 기준으로 계산해서, 주말 선물이 그 뒤 얼마나 움직였는지 볼 수 있어요.', 'methBase'],
        ] },
        { h: '주말 선물 가격대로 열린다는 보장은 없어요', s: [
          ['주식시장이 닫힌 동안 선물 가격은 선물 거래 참여자들의 수요에 따라 움직여요.', 'methLim'],
          ['월요일 시초가는 주식시장에 모인 주문으로 정해져서 주말 선물 가격과 다를 수 있어요.', 'methLim'],
          ['거래가 적은 종목은 몇 건의 주문만으로도 선물 가격이 크게 움직일 수 있어요.', 'methLim'],
          ['한국 종목의 원화 가격은 기준가를 정할 때의 환율로 고정해 계산하고, 주말에는 외환시장도 닫혀 있어요.', 'methFx'],
        ] },
        { h: '실제로 얼마나 맞았는지는 정확도 기록에서 봐요', s: [
          ['주말갭은 휴장 뒤 첫 거래일마다 정규장 개장 직전 선물 가격과 개장 직후 비교값을 기록해요.', 'acc'],
          ['오차는 주말 선물 가격을 비교값으로 나눈 뒤 1을 뺀 값이고, 방향 일치는 기준가보다 오르고 내린 방향이 같았는지를 봐요.', 'acc'],
          ['최근 4주 평균 오차는 한국 종목 ○○%, 미국 종목 ○○%, 지수 ○○%였어요.', 'accD1'],
          ['미국 종목의 비교값은 공식 체결가가 아닌 하이퍼리퀴드 오라클 가격이고, 한국 종목은 공식 시초가가 아닌 개장 직후 선물 체결가예요.', 'acc'],
        ] },
        { h: '볼 때 알아 둘 점', s: [
          ['기준가도 공식 종가가 아닌 추정값이라 실제 종가와 조금 차이가 나요.', ['methBase', 'close']],
          ['주말 선물 가격은 공식 시세가 아니라 해외 거래소 선물 가격이에요.', 'meth'],
          ['월요일 시초가를 알려 주는 값이 아니라 주말 동안의 분위기를 살펴보는 참고용으로 봐 주세요.', 'methLim'],
        ] },
      ],
    },
  ];
}

/** 글자 수(공백 포함, 제목 제외): 600~1,000자 목표 */
export const guideLen = (g: Guide) => [...[...g.lead, ...g.sections.flatMap((x) => x.s)].map((x) => x[0]).join(' ')].length + g.sections.reduce((n, x) => n + [...x.h].length, 0);
