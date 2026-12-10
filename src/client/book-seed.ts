// "실시간 거래" 카드 호가 첫 값(Binance): bookTicker 스트림은 호가가 바뀔 때만 오므로, 조용한 종목은 구독을 (다시) 시작해도 한참 비어 있다.
// 카드가 호가 구독을 시작할 때(진입·화면 이탈 뒤 복귀·숨김 탭 복귀·재연결) REST /fapi/v1/ticker/bookTicker?symbol= 1회로 채운다.
//  - 공식 문서(USDⓈ-M Market Data REST "Symbol Order Book Ticker", 2026-12 확인): IP weight 2(심볼 1개, 심볼 없이 5),
//    응답 { symbol, bidPrice, bidQty, askPrice, askQty, time(Transaction time) }, RPI 주문 제외.
//    이 응답의 X-MBX-USED-WEIGHT-1M 헤더는 정확하지 않다고 문서에 있어 성공 응답은 한도 판단(noteBan)에 넘기지 않는다
//  - 같은 심볼 5초 안 중복 호출은 하나로, 418/429 차단 상태 준수(차단 중이면 부르지 않고, 418/429 응답은 noteBan이 기록), 타임아웃 3초.
//    실패하면 null(스트림을 기다린다)
//  - 표시 여부는 카드가 정한다: 스트림 값과 거래소 시각(time ↔ 스트림 T)을 비교해 더 늦은 것만(tape.ts sink.bk와 같은 규칙)
//  - 카드(동적 import) 청크에만 들어간다(첫 화면 번들 아님)
import { noteBan, blockedUntil } from '../lib/exrest';

export type Book = { bid: number; ask: number; at: number };
export const BOOK_DEDUPE_MS = 5_000;
const calls = new Map<string, { at: number; p: Promise<Book | null> }>();

export function seedBook(sym: string): Promise<Book | null> {
  const c = calls.get(sym);
  if (c && Date.now() - c.at < BOOK_DEDUPE_MS) return c.p;
  const p = (blockedUntil('bn') > Date.now() ? Promise.reject() : fetch(`https://fapi.binance.com/fapi/v1/ticker/bookTicker?symbol=${sym}`, { signal: AbortSignal.timeout(3000) }))
    .then((r) => (r.ok ? r : noteBan('bn', r))).then((r) => r.json())
    .then((d: { symbol?: string; bidPrice?: string; askPrice?: string; time?: number }) =>
      d?.symbol === sym ? { bid: +d.bidPrice!, ask: +d.askPrice!, at: +d.time! || 0 } : null)
    .catch(() => null);
  calls.set(sym, { at: Date.now(), p });
  return p;
}
