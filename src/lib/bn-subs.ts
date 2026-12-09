// Binance /market 구독 계산(순수 함수: store.ts와 테스트가 같이 쓴다)
//  - 숨김 탭이면 원하는 스트림 = 없음(전부 UNSUBSCRIBE), 다시 보이면 지금 원하는 스트림 전부를 다시 SUBSCRIBE.
//    "이미 구독함" 판단은 소켓에 실제로 보낸 목록(sent)만 기준으로 한다(숨김 중 해제한 스트림을 구독된 것으로 보지 않는다)
//  - aggTrade 감시: 상세 aggTrade 구독 뒤 20초 동안 체결 0건인데 같은 심볼의 24h 티커 체결 수(n)나 마지막 가격(c)이 바뀌었다면
//    (= 실제 체결이 있었다) 구독이 빠진 것으로 보고 1회 다시 구독한다
export function diffStreams(sent: Set<string>, wanted: string[], hidden: boolean): { add: string[]; del: string[]; next: Set<string> } {
  const w = new Set(hidden ? [] : wanted);
  return { add: [...w].filter((x) => !sent.has(x)), del: [...sent].filter((x) => !w.has(x)), next: w };
}

export const AGG_WATCH_MS = 20_000;
export interface AggWatch { since: number; agg: number; n0: number | null; c0: number | null; n: number | null; c: number | null; retried: boolean }

/** 'resub' = 다시 구독할 때(1회만), 'wait' = 아직 판단 이름, 'ok' = 정상(체결을 받았거나 실제로 체결이 없었다) */
export function aggVerdict(w: AggWatch, now: number): 'resub' | 'wait' | 'ok' {
  if (w.agg > 0) return 'ok';
  if (now - w.since < AGG_WATCH_MS) return 'wait';
  const traded = (w.n0 !== null && w.n !== null && w.n > w.n0) || (w.c0 !== null && w.c !== null && w.c !== w.c0);
  return traded && !w.retried ? 'resub' : 'ok';
}

/** 첫 값 고르기: 지금 값(cur, 거래소 시각 xt)과 REST 값(rest) 중 더 최신 체결 하나만. 'rest' = REST 값으로 교체, 'keep' = 지금 값 유지 */
export function pickNewer(cur: { xt: number } | null, rest: { xt: number }): 'rest' | 'keep' {
  return cur && rest.xt < cur.xt ? 'keep' : 'rest';
}
