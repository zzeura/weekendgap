// 사이트 전체 용어(ko/en)와 ⓘ 설명. 화면·방법론·FAQ가 같은 단어를 쓴다.
import { TAPE_COPY } from './copy';

export type TermKey = 'gap' | 'funding' | 'spread' | 'mark' | 'index' | 'vol' | 'vsmain' | 'tape';
type T = { label: string; orig: string; desc: string };

export const TERMS: Record<'ko' | 'en', Record<TermKey, T>> = {
  ko: {
    gap: { label: '지수 대비', orig: 'Mark vs Index', desc: '선물가가 지수가보다 얼마나 높거나 낮은지(선물가 ÷ 지수가 − 1). 주말에 선물이 현물보다 앞서 움직인 정도예요.' },
    funding: { label: '펀딩비', orig: 'Funding rate', desc: '선물가를 지수가 쪽으로 붙잡기 위해 롱·숏이 정산 주기마다 주고받는 비율이에요(바이낸스는 종목별 4·8시간, 하이퍼리퀴드는 1시간마다). 양수면 롱이 숏에게 내요.' },
    spread: { label: '호가 차이', orig: 'Bid-ask spread', desc: '가장 낮은 매도 호가와 가장 높은 매수 호가의 차이(중간가 대비 %). 클수록 거래가 얇아요.' },
    mark: { label: '선물가', orig: 'Mark price', desc: '거래소가 손익·청산 계산에 쓰는 무기한선물 기준 가격이에요. 이 사이트의 가격은 메인 거래소의 선물가예요.' },
    index: { label: '지수가', orig: 'Index price', desc: '거래소가 현물 시장 가격으로 산출한 기초자산 가격이에요(Hyperliquid는 오라클가). 휴장 중에는 거래소 내부 규칙으로 움직여요.' },
    vol: { label: '24h 거래대금', orig: '24h volume', desc: '최근 24시간 동안 이 거래소에서 거래된 금액(달러)이에요. 가장 큰 거래소를 메인으로 써요.' },
    vsmain: { label: '메인 대비', orig: 'vs main venue', desc: '이 거래소 선물가가 메인 거래소 선물가보다 얼마나 높거나 낮은지예요.' },
    tape: { label: TAPE_COPY.ko.title, orig: '', desc: '가격 색은 기준 종가보다 높으면 빨강, 낮으면 파랑이에요.<br>수량 색은 사는 쪽이 체결시키면 빨강, 파는 쪽이면 파랑이에요.<br>수량은 선물 계약 단위예요. 주식 수와 같지 않을 수 있어요.<br>매수·매도 가격 차이가 작을수록 거래가 활발해요.' },
  },
  en: {
    gap: { label: 'vs Index', orig: 'Mark vs Index', desc: 'How far the mark price is above or below the index price (mark ÷ index − 1).' },
    funding: { label: 'Funding', orig: 'Funding rate', desc: 'Rate paid between longs and shorts each funding interval (Binance 4–8h per contract, Hyperliquid hourly).' },
    spread: { label: 'Spread', orig: 'Bid-ask spread', desc: 'Gap between the best ask and best bid as a % of mid. Wider means thinner trading.' },
    mark: { label: 'Mark', orig: 'Mark price', desc: 'The perpetual futures price the venue uses for PnL and liquidation. Prices here are the main venue’s mark.' },
    index: { label: 'Index', orig: 'Index price', desc: 'The venue’s spot-based reference price (oracle on Hyperliquid).' },
    vol: { label: '24h volume', orig: '24h volume', desc: 'USD traded on this venue in the last 24 hours. The largest venue is the main one.' },
    vsmain: { label: 'vs main', orig: 'vs main venue', desc: 'How far this venue’s mark is from the main venue’s mark.' },
    tape: { label: TAPE_COPY.en.title, orig: '', desc: 'Prices are red above the reference close and blue below it.<br>Sizes are red when a buyer started the trade and blue when a seller did.<br>Size is in futures contract units, which may not equal shares.<br>The smaller the bid-ask gap, the more active the trading.' },
  },
};
