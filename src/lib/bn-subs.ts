// Binance /market 구독 계산(순수 함수: store.ts와 테스트가 같이 쓴다)
//  - 숨김 탭이면 원하는 스트림 = 없음(전부 UNSUBSCRIBE), 다시 보이면 지금 원하는 스트림 전부를 다시 SUBSCRIBE.
//    "이미 구독함" 판단은 소켓에 실제로 보낸 목록(sent)만 기준으로 한다(숨김 중 해제한 스트림을 구독된 것으로 보지 않는다)
//  - 체결 스트림 고장 감시는 src/lib/bn-trade.ts(티커 마지막 체결 ID 기준)
export function diffStreams(sent: Set<string>, wanted: string[], hidden: boolean): { add: string[]; del: string[]; next: Set<string> } {
  const w = new Set(hidden ? [] : wanted);
  return { add: [...w].filter((x) => !sent.has(x)), del: [...sent].filter((x) => !w.has(x)), next: w };
}

/** 첫 값 고르기: 지금 값(cur, 거래소 시각 xt)과 REST 값(rest) 중 더 최신 체결 하나만. 'rest' = REST 값으로 교체, 'keep' = 지금 값 유지 */
export function pickNewer(cur: { xt: number } | null, rest: { xt: number }): 'rest' | 'keep' {
  return cur && rest.xt < cur.xt ? 'keep' : 'rest';
}
