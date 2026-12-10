// 관리 화면 방문 숫자 계산(순수 함수). 입력 = 날짜별 합계(workers/cron/src/visit-agg.ts VisitAgg). 관리 화면 스크립트(src/client/admin-visits.ts)만 쓴다
export interface Agg {
  day: string; visits: number; visitors: number; newV: number; meas: number; unm: number;
  r2: number; r5: number; r10: number; d2: number; d4: number; hv: number[]; hu: number[];
  kinds: Record<string, number>; tick: Record<string, number>; refs: Record<string, number>; ex: number; bot?: number; rx?: number;
}
const sum = (xs: number[], upto = 23) => xs.slice(0, upto + 1).reduce((a, b) => a + b, 0);
export const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

/** "오늘" 카드: 방문자·방문 횟수·1인당 평균·새 방문자 비율 + 어제 같은 시각(KST 시 단위, 지금 시각이 든 시간까지) 대비 증감 */
export function todayCard(t: Agg, y: Agg | null, hourNow: number) {
  const yv = y ? sum(y.hu, hourNow) : null, yn = y ? sum(y.hv, hourNow) : null;
  return {
    visitors: t.visitors, visits: t.visits, avg: ratio(t.visits, t.visitors), newRate: ratio(t.newV, t.meas),
    dVisitors: yv === null ? null : t.visitors - yv, dVisits: yn === null ? null : t.visits - yn,
  };
}
/** 얼마나 자주: 오늘 1회 · 2~4회 · 5~9회 · 10회 이상(측정 가능한 방문자 기준) */
export const freqBands = (t: Agg) => [t.meas - t.r2, t.r2 - t.r5, t.r5 - t.r10, t.r10].map((n) => Math.max(0, n));
/** 다시 오나: 최근 7일 중 1일 · 2~3일 · 4일 이상(오늘 방문자, 측정 가능 기준) */
export const returnBands = (t: Agg) => [t.meas - t.d2, t.d2 - t.d4, t.d4].map((n) => Math.max(0, n));
/** 상위 n(값 큰 순) */
export const topN = (o: Record<string, number>, n: number) => Object.entries(o).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
/** 요일(KST 날짜 문자열) 0=일 */
export const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
