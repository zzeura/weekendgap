// 사이트 전체 용어(ko/en)와 ⓘ 설명. 화면·방법론·FAQ가 같은 단어를 쓴다.
import { TAPE_COPY } from './copy';

export type TermKey = 'gap' | 'spread' | 'mark' | 'index' | 'vol' | 'vsmain' | 'tape' | 'sum';
type T = { label: string; orig: string; desc: string };

export const TERMS: Record<'ko' | 'en', Record<TermKey, T>> = {
  ko: {
    gap: { label: '지수 대비', orig: 'Mark vs Index', desc: '선물가가 지수가보다 얼마나 높거나 낮은지(선물가 ÷ 지수가 − 1). 주말에 선물이 현물보다 앞서 움직인 정도예요.' },
    spread: { label: '호가 차이', orig: 'Bid-ask spread', desc: '가장 낮은 매도 호가와 가장 높은 매수 호가의 차이(중간가 대비 %). 클수록 거래가 얇아요.' },
    mark: { label: '선물가', orig: 'Mark price', desc: '거래소가 손익·청산 계산에 쓰는 무기한선물 기준 가격이에요. 이 사이트의 가격은 메인 거래소의 선물가예요.' },
    index: { label: '지수가', orig: 'Index price', desc: '거래소가 현물 시장 가격으로 산출한 기초자산 가격이에요(Hyperliquid는 오라클가). 휴장 중에는 거래소 내부 규칙으로 움직여요.' },
    vol: { label: '24h 거래대금', orig: '24h volume', desc: '최근 24시간 동안 이 거래소에서 거래된 금액(달러)이에요. 메인 거래소는 이 값으로 정하고, 한 번 정하면 다른 곳이 며칠 연속 크게 앞설 때만 바꿔요.' },
    vsmain: { label: '메인 대비', orig: 'vs main venue', desc: '이 거래소 선물가가 메인 거래소 선물가보다 얼마나 높거나 낮은지예요.' },
    tape: { label: TAPE_COPY.ko.title, orig: '', desc: '가격 색은 기준 종가보다 높으면 빨강, 낮으면 파랑이에요.<br>수량 색은 사는 쪽이 체결시키면 빨강, 파는 쪽이면 파랑이에요.<br>수량은 선물 계약 단위예요. 주식 수와 같지 않을 수 있어요.<br>매수·매도 가격 차이가 작을수록 거래가 활발해요.<br>거래소가 공식으로 내보내는 체결 기록을 그대로 보여 줘요. 거래소 화면은 여러 체결을 한 줄로 묶어 보여 줘서 줄 수와 수량, 시각이 조금 다르게 보일 수 있어요.' },
    sum: { label: '상승·하락 수', orig: '', desc: '지수 3개와 레버리지·인버스 ETF는 다른 종목과 방향이 겹쳐 세지 않아요. 페이지를 연 순간의 바이낸스 체결가와 기준가가 모두 있는 종목만 셌어요.<br>기준가를 바이낸스 1분봉으로 정하는 종목은 장이 끝나면 한 번에 계산해 넣어요(미국 종목은 한국 시간 아침 7시 반쯤, 한국 종목은 오후 4시쯤). 그 전이나 계산이 빠진 날에는 방문자 브라우저의 계산이 모일 때까지 빠져서, 센 수가 적을 수 있어요.' },
  },
  en: {
    gap: { label: 'vs Index', orig: 'Mark vs Index', desc: 'How far the mark price is above or below the index price (mark ÷ index − 1).' },
    spread: { label: 'Spread', orig: 'Bid-ask spread', desc: 'Gap between the best ask and best bid as a % of mid. Wider means thinner trading.' },
    mark: { label: 'Mark', orig: 'Mark price', desc: 'The perpetual futures price the venue uses for PnL and liquidation. Prices here are the main venue’s latest trade (Binance) or current Mark price (Hyperliquid).' },
    index: { label: 'Index', orig: 'Index price', desc: 'The venue’s spot-based reference price (oracle on Hyperliquid).' },
    vol: { label: '24h volume', orig: '24h volume', desc: 'USD traded on this venue in the last 24 hours. The main venue is picked by this and changes only when another venue stays well ahead for several days in a row.' },
    vsmain: { label: 'vs main', orig: 'vs main venue', desc: 'How far this venue’s mark is from the main venue’s mark.' },
    tape: { label: TAPE_COPY.en.title, orig: '', desc: 'Prices are red above the reference close and blue below it.<br>Sizes are red when a buyer started the trade and blue when a seller did.<br>Size is in futures contract units, which may not equal shares.<br>The smaller the bid-ask gap, the more active the trading.<br>These are the exchange’s official trade records as published. Exchange websites group several trades into one line, so line counts, sizes and times can look slightly different.' },
    sum: { label: 'Up / down count', orig: '', desc: 'The 3 index futures and leveraged / inverse ETFs are left out because they move with other tickers. Counted at page load from Binance trade prices, only for tickers that have a reference close.<br>For tickers whose reference close comes from Binance 1-minute candles, it is computed in one batch after the close (around 7:30 AM KST for US tickers, 4 PM KST for Korean ones). Before that, or on a day it is missed, they are left out until visitors’ browsers confirm it, so the count can be lower.' },
  },
};
