// 종목·지수 페이지 FAQ(검색 유입용 정적 HTML). 화면 문구와 FAQPage 구조화 데이터가 같은 글을 쓴다.
import type { StockVM } from './data';
import type { Lang } from './format';
import { mondayOpenSentence } from './market-session';
import { WHY_OFFSHORE } from './copy';

export interface QA { q: string; a: string }

/**
 * FAQ 질문에 쓰는 줄임말: 널리 쓰는 줄임말만 골라 둔 목록. 실제로 쓰는 값은 그 종목의 별칭 데이터(data/aliases.ko.json)에
 * 있을 때만(데이터에 없는 줄임말은 만들지 않는다). 오타·발음 표기(샘숭·테술라 등)는 검색용이라 넣지 않는다
 */
const FAQ_ABBR = ['삼전', '하닉', '현차', '삼전기', '한미반', '엘전', '엔비', '테슬', '팔란', '마소', '브컴', '슈마컴', '속슬', '속스', '숏큐', '코베', '로빈', '겜스탑', '버크셔', '구글', '페북'];
/** 종목의 FAQ 줄임말(없으면 null) */
export const faqAbbr = (s: Pick<StockVM, 'aliases'>): string | null => FAQ_ABBR.find((a) => s.aliases.includes(a)) ?? null;

export function stockFaq(s: StockVM, lang: Lang): QA[] {
  const kr = (s.lst ?? s.mkt) === 'KR';
  const name = lang === 'ko' ? s.ko : s.en;
  if (lang === 'en') {
    return [
      { q: `How can I see the ${name} weekend price?`, a: `This page shows, live, the price of the ${s.t} perpetual future on the offshore venue (Binance or Hyperliquid) with the largest 24h volume: the latest trade price on Binance, or the current Mark price on Hyperliquid. Futures trade around the clock, including nights, weekends and holidays. It is a reference price, not an official exchange quote.${kr ? ` ${WHY_OFFSHORE.en}` : ''}` },
      { q: 'How different is it from the actual stock price?', a: `The base price is estimated from futures at the regular-session close, and futures can drift from the stock while the market is closed. See the <a href="/en/accuracy">accuracy record</a>.` },
      { q: 'When can I trade on Monday?', a: mondayOpenSentence(kr ? 'KR' : 'US') },
      { q: 'What is the funding rate?', a: 'A rate exchanged between longs and shorts each funding interval to keep the perpetual close to the index price.' },
    ];
  }
  const close = kr ? '한국 정규장 마감' : '미국 정규장 마감';
  const abbr = faqAbbr(s);
  return [
    { q: abbr ? `${abbr}(${name}) 주말 시세는 어디서 보나요?` : `${name} 주말 가격은 어떻게 알 수 있나요?`, a: `해외 거래소(바이낸스·하이퍼리퀴드)에 상장된 ${s.t} 무기한선물 중 24시간 거래대금이 가장 큰 거래소(메인)의 선물가를 이 페이지에서 실시간으로 보여 줘요. 주말·야간·휴장 중에도 선물은 24시간 거래되기 때문이에요.${kr ? ` ${WHY_OFFSHORE.ko}` : ''} 공식 거래소 시세가 아닌 참고가예요.` },
    { q: '표시된 가격은 실제 주가와 얼마나 다른가요?', a: `등락의 기준가는 ${close} 시점의 선물 가격으로 추정한 값이라 공식 종가와 조금 다를 수 있어요(공식 종가 데이터는 거래소 정보이용계약이 필요해요). 또 장이 닫힌 야간·주말 동안 선물은 수요에 따라 움직여 월요일 정규장 개장 직후 가격과 차이가 날 수 있어요. 실제 차이는 <a href="/ko/accuracy">정확도 기록</a>에서 확인할 수 있어요.` },
    { q: '월요일 몇 시부터 거래할 수 있나요?', a: mondayOpenSentence(kr ? 'KR' : 'US') },
    { q: '펀딩비는 무엇인가요?', a: '무기한선물 가격을 지수가(현물 기준 가격) 가까이 붙잡기 위해 롱과 숏이 정산 주기마다 주고받는 비율이에요. 양수면 롱이 숏에게, 음수면 숏이 롱에게 내요. 바이낸스는 종목별 4·8시간, 하이퍼리퀴드는 1시간마다 정산해요.' },
  ];
}

export const faqJsonLd = (items: QA[]) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: items.map((x) => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } })),
});
