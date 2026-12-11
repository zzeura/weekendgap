// 종목·지수 페이지 FAQ(검색 유입용 정적 HTML). 화면 문구와 FAQPage 구조화 데이터가 같은 글을 쓴다.
import type { StockVM } from './data';
import type { Lang } from './format';
import { mondayOpenSentence, afterHoursQA } from './market-session';
import { WHY_OFFSHORE } from './copy';
import { venueShort } from './venues';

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
      { q: `How can I see the ${name} weekend price?`, a: `This page shows, live, the price of the ${s.t} perpetual future on the main offshore venue (Binance or Hyperliquid), picked by 24h volume and changed only when another venue stays well ahead for several days: the latest trade price on Binance, or the current Mark price on Hyperliquid. Futures trade around the clock, including nights, weekends and holidays. It is a reference price, not an official exchange quote.${kr ? ` ${WHY_OFFSHORE.en}` : ''}` },
      { q: 'How different is it from the actual stock price?', a: `The base price is estimated from futures at the regular-session close, and futures can drift from the stock while the market is closed. See the <a href="/en/accuracy">accuracy record</a>.` },
      { q: 'When can I trade on Monday?', a: mondayOpenSentence(kr ? 'KR' : 'US') },
      ...ahQA(s, name, 'en'),
      ...venueQA(s, name, 'en'),
    ];
  }
  const close = kr ? '한국 정규장 마감' : '미국 정규장 마감';
  const abbr = faqAbbr(s);
  return [
    { q: abbr ? `${abbr}(${name}) 주말 시세는 어디서 보나요?` : `${name} 주말 가격은 어떻게 알 수 있나요?`, a: `해외 거래소(바이낸스·하이퍼리퀴드)에 상장된 ${s.t} 무기한선물 중 메인 거래소(24시간 거래대금으로 정하고, 다른 곳이 며칠 연속 크게 앞설 때만 바꿈)의 선물가를 이 페이지에서 실시간으로 보여 줘요. 주말·야간·휴장 중에도 선물은 24시간 거래되기 때문이에요.${kr ? ` ${WHY_OFFSHORE.ko}` : ''} 공식 거래소 시세가 아닌 참고가예요.` },
    { q: '표시된 가격은 실제 주가와 얼마나 다른가요?', a: `등락의 기준가는 ${close} 시점의 선물 가격으로 추정한 값이라 공식 종가와 조금 다를 수 있어요(공식 종가 데이터는 거래소 정보이용계약이 필요해요). 또 장이 닫힌 야간·주말 동안 선물은 수요에 따라 움직여 월요일 정규장 개장 직후 가격과 차이가 날 수 있어요. 실제 차이는 <a href="/ko/accuracy">정확도 기록</a>에서 확인할 수 있어요.` },
    { q: '월요일 몇 시부터 거래할 수 있나요?', a: mondayOpenSentence(kr ? 'KR' : 'US') },
    ...ahQA(s, name, 'ko'),
    ...venueQA(s, name, 'ko'),
    ...nightQA(s, name, abbr),
  ];
}

/**
 * "{거래소}에서 거래되는 {종목명} 선물 가격인가요?"(2026-12-11, 검색어 "바이낸스 삼성전자" 등). 메인 거래소·계약 이름은 data/universe.json 그대로.
 * 대상: 미국 상장 종목·ETF(한국 관련 ETF·ADS 포함) 전부, 한국 상장은 바이낸스에 계약이 있는 종목만. 지수는 없음.
 * 메인이 하이퍼리퀴드면 질문도 하이퍼리퀴드로(바이낸스 계약은 답에 다른 계약으로)
 */
function venueQA(s: StockVM, name: string, lang: Lang): QA[] {
  const h = s.headVenue;
  if (!h || s.kind === 'index') return [];
  const kr = (s.lst ?? s.mkt) === 'KR';
  if (kr && !s.venues.some((v) => v.ex === 'bn')) return [];
  const ko = lang === 'ko';
  const venue = venueShort(h, lang);
  const others = [...new Set(s.quotes.filter((q) => q.sym !== h.sym).map((q) => q.sym))];
  const what = h.ex === 'bn' ? (ko ? '가장 최근 체결가' : 'its latest trade') : (ko ? '거래소 화면 상단의 Mark 가격' : 'the header Mark price');
  return [ko
    ? { q: `${venue}에서 거래되는 ${name} 선물 가격인가요?`, a: `네. 이 페이지의 큰 가격은 메인 거래소인 ${venue}의 ${h.sym} 무기한 선물 가격이에요(${what}).${others.length ? ` 다른 해외 거래소 계약(${others.join(', ')})의 가격은 아래 거래소 표에서 따로 볼 수 있어요.` : ''} 공식 거래소 시세가 아닌 참고가예요.` }
    : { q: `Is this the ${name} futures price on ${venue}?`, a: `Yes. The headline price is the ${h.sym} perpetual futures price on ${venue}, the main venue (${what}).${others.length ? ` Other offshore contracts (${others.join(', ')}) are shown separately in the exchange table below.` : ''} It is a reference price, not an official exchange quote.` }];
}

/**
 * "야선" 질문(한국어만). '야선'은 보통 한국거래소의 야간선물을 가리키는 말이라, 이 페이지 가격(해외 거래소 24시간 무기한 선물)과 다르다는 것을 먼저 밝힌다.
 * 한국거래소 야간 거래의 시간·대상 상품은 저장소·공식 출처로 확인하지 못해 숫자·상품명을 쓰지 않는다(docs/guide-sources.md)
 *  - 한국 상장 종목·ETF: "{줄임말 또는 종목명} 야선은 어디서 보나요?" / 코스피200: "코스피 야선과 같은 건가요?"
 */
function nightQA(s: StockVM, name: string, abbr: string | null): QA[] {
  if ((s.lst ?? s.mkt) !== 'KR') return [];
  const h = s.headVenue;
  if (s.kind === 'index') {
    if (s.t !== 'KR200' || !h) return [];
    return [{ q: '코스피 야선과 같은 건가요?', a: `아니에요. '코스피 야선'은 보통 한국거래소가 운영하는 야간 시간대의 코스피200 선물 거래를 가리키는 말이에요. 이 페이지의 ${name} 가격은 해외 거래소 ${venueShort(h, 'ko')}에 상장된 ${h.sym} 무기한 선물 가격이라, 거래소와 상품이 달라 같은 시각에도 가격이 다를 수 있어요. 이 선물은 주말에도 거래돼서 주말 동안의 움직임도 볼 수 있어요.` }];
  }
  return [{ q: `${abbr ?? name} 야선은 어디서 보나요?`, a: `'야선'은 보통 한국거래소가 운영하는 야간 시간대의 선물 거래(야간선물)를 가리키는 말이에요. 이 페이지의 가격은 그것과 다른, 해외 거래소에서 24시간 거래되는 ${name} 무기한 선물 가격이에요. 그래도 밤사이와 주말에 ${name} 선물 가격이 어떻게 움직이는지는 여기서 볼 수 있어요.` }];
}

/**
 * 프리장·애프터장 질문(종목당 1개). 지수는 빼고, 한국 상장은 개별 주식만(넥스트레이드 거래 대상인지 저장소 데이터로 확인할 수 없는 한국 상장 ETF는 뺌).
 * 미국 상장(한국 관련 ETF·ADS 포함)은 모두 미국 거래 시간 기준
 */
function ahQA(s: StockVM, name: string, lang: Lang): QA[] {
  if (s.kind === 'index') return [];
  const kr = (s.lst ?? s.mkt) === 'KR';
  if (kr && s.kind !== 'stock') return [];
  return [afterHoursQA(kr ? 'KR' : 'US', name, lang)];
}

export const faqJsonLd = (items: QA[]) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: items.map((x) => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } })),
});

/** 삼전닉스 페이지(/ko/samsung-skhynix) 질문. 사실은 종목 FAQ와 같은 근거(메인 거래소 선물가·WHY_OFFSHORE·장 시간 함수) */
export function skFaq(): QA[] {
  return [
    { q: '삼전닉스 주말 시세는 어디서 보나요?', a: `이 페이지에서 삼성전자와 SK하이닉스의 해외 거래소 무기한선물 가격을 실시간으로 볼 수 있어요. 종목마다 메인 거래소(24시간 거래대금으로 정한 곳)의 가격이에요. ${WHY_OFFSHORE.ko} 공식 거래소 시세가 아닌 참고가예요.` },
    { q: '야간·주말 가격이 월요일 시가와 같나요?', a: '같지 않을 수 있어요. 장이 닫힌 야간·주말 동안 선물은 수요에 따라 움직여 다음 거래일 개장 직후 가격과 차이가 날 수 있어요. 실제 차이는 <a href="/ko/accuracy">정확도 기록</a>에서 확인할 수 있어요.' },
    { q: '월요일 몇 시부터 거래할 수 있나요?', a: mondayOpenSentence('KR') },
  ];
}
