import type { StockVM } from './data';
import type { Lang } from './format';

export interface QA { q: string; a: string }

export function stockFaq(s: StockVM, lang: Lang): QA[] {
  const kr = (s.lst ?? s.mkt) === 'KR';
  const close = kr ? '한국 정규장 종가(15:30 KST)' : '미국 정규장 종가(16:00 ET)';
  const venues = [...new Set(s.quotes.map((q) => (q.ex === 'hl' ? 'Hyperliquid' : 'Binance')))].join('·');
  if (lang === 'en') {
    return [
      { q: `Where does the ${s.t} weekend price come from?`, a: `It is the 24h-volume-weighted median of mark prices of ${s.t} perpetual futures on ${venues}. It is a reference price, not an official exchange quote.` },
      { q: 'What is the reference (base) price?', a: `The last regular-session close (${kr ? '15:30 KST' : '16:00 ET'}). Change = representative price / base − 1.` },
      { q: 'How close is it to the Monday open?', a: 'We record the pre-open estimate and the actual open every first trading day after a break and publish the error on the Accuracy page.' },
      { q: 'Why does the price move when the market is closed?', a: 'Perpetual futures trade 24/7. While the stock market is closed they are tied to it only through the oracle and funding, so gaps can grow.' },
    ];
  }
  return [
    { q: `${s.ko} 주말 시세는 어디서 나오나요?`, a: `${venues}에 상장된 ${s.t} 무기한선물 중 24시간 거래대금이 가장 큰 거래소(메인)의 선물가(마크 가격)를 그대로 보여 줍니다. 공식 거래소 시세가 아닌 참고가입니다.` },
    { q: '기준가는 무엇인가요?', a: `직전 ${close}입니다. 공식 종가 데이터는 거래소 정보이용계약이 필요해, 정규장 종료 시점의 선물 가격으로 추정하고 오차 범위를 함께 표시합니다. 등락률은 "선물가 ÷ 기준가 − 1"입니다.` },
    { q: '월요일 시초가와 얼마나 맞나요?', a: '휴장 후 첫 거래일마다 개장 5분 전 선물가(주말 예상가)와 개장 5분 후 지수가(실제 시초가)를 기록해 적중률 페이지에 오차와 방향 적중률을 공개합니다.' },
    { q: '장이 닫혔는데 왜 가격이 움직이나요?', a: '무기한선물은 24시간 거래됩니다. 현물 시장이 닫힌 동안에는 지수가와 펀딩비로만 현물과 묶여 있어 실제 시초가와 차이가 날 수 있습니다.' },
  ];
}

export const faqJsonLd = (items: QA[]) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: items.map((x) => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } })),
});
