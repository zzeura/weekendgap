// 종목 상세(Binance) 대표 가격·체결 시각 = 체결 이벤트 한 쌍으로만(순수 함수: store.ts와 테스트가 같이 쓴다)
//  - 갱신하는 것: aggTrade의 p·T(체결 ID l), 진입·보정 REST ticker/price의 price·time
//  - @ticker는 24h 거래대금 통계 + 고장 감시(마지막 체결 ID L)만. 대표 가격을 바꾸지 않는다
//  - 과거 이벤트 무시: 체결 시각 T가 지금 표시보다 이르면(같으면 체결 ID가 작거나 같으면) 가격·시각 모두 그대로
export interface TradeCur { tt: number; tid: number }
export function acceptTrade(cur: TradeCur, T: number, id = 0): boolean {
  if (!(T > 0)) return false;
  if (T > cur.tt) return true;
  return T === cur.tt && id > cur.tid;
}

/** 체결 시각(ms) → KST "HH:MM:SS", 초 단위 내림(floor) */
export const kstHMS = (ms: number) => new Date(Math.floor(ms / 1000) * 1000 + 9 * 3_600_000).toISOString().slice(11, 19);

/**
 * 고장 감시: @ticker의 마지막 체결 ID(L)가 받은 aggTrade의 마지막 체결 ID(l)보다 앞섰는데
 *  5초 안에 그 체결이 aggTrade로 안 오면 'resub'(다시 구독 1회), 그 뒤 10초 안에도 안 오면 'rest'(REST ticker/price 1회로 보정).
 *  같은 상황 반복 시 재구독·보정 모두 60초에 1회 이하. 따라잡으면 처음부터
 */
export const GAP_RESUB_MS = 5_000, GAP_REST_MS = 10_000, GAP_REPEAT_MS = 60_000;
export interface Gap { tickerL: number; aggL: number; since: number | null; stage: 0 | 1 | 2; stageAt: number; resubAt: number; restAt: number }
export const newGap = (): Gap => ({ tickerL: 0, aggL: 0, since: null, stage: 0, stageAt: 0, resubAt: -Infinity, restAt: -Infinity });
export function gapCheck(g: Gap, now: number): 'none' | 'resub' | 'rest' {
  if (!g.tickerL || g.tickerL <= g.aggL) { g.since = null; g.stage = 0; return 'none'; }
  if (g.since === null) { g.since = now; return 'none'; }
  if (g.stage === 0 && now - g.since >= GAP_RESUB_MS) {
    g.stage = 1; g.stageAt = now;
    if (now - g.resubAt >= GAP_REPEAT_MS) { g.resubAt = now; return 'resub'; }
    return 'none';
  }
  if (g.stage === 1 && now - g.stageAt >= GAP_REST_MS) {
    g.stage = 2;
    if (now - g.restAt >= GAP_REPEAT_MS) { g.restAt = now; return 'rest'; }
  }
  return 'none';
}
