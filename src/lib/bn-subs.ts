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

/**
 * 짧은 숨김(탭 전환 등): 15초 안에 돌아오면 구독을 유지하고(메시지는 저장소에 받되 화면 갱신만 멈춤) 복귀 때 REST 보정을 하지 않는다.
 * 단 그 사이 메시지를 정말 계속 받았을 때만: 소켓 재연결 없음 + 수신 공백(앱 ping 5초마다 응답이 오므로 평소 5초 이내)이 8초 이하.
 * iOS처럼 숨김 중 페이지가 얼면 타이머·메시지가 멈춰 공백이 생긴다 → 지금처럼 REST로 맞춘다. 15초가 넘으면 지금처럼 구독 해제·복귀 때 보정
 */
export const SHORT_HIDE_MS = 15_000, HIDE_GAP_OK_MS = 8_000;
export function hideContinuous(s: { hiddenMs: number; long: boolean; maxGapMs: number; reconnected: boolean }): boolean {
  return !s.long && s.hiddenMs <= SHORT_HIDE_MS && s.maxGapMs <= HIDE_GAP_OK_MS && !s.reconnected;
}
