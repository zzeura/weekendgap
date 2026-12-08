// 홈 "인기" 탭 순위(순수 함수: cron Worker와 테스트가 같이 쓴다)
//  - 종목 페이지 방문자 수(브라우저당·종목당 하루 1회, 서버도 IP 해시 기준 종목당 하루 1회)를 D1 pop_daily(date KST, t, n)에 일별 집계
//  - 점수 = 오늘×1 + 어제×0.5 + 그저께×0.25. 지수·레버리지/인버스 ETF 제외, 한 시장(미국/한국) 최대 4개, 상위 5개
//  - 사흘 합계 방문자 30명 미만이면 기본 목록
export const POP_N = 5, POP_PER_MKT = 4, POP_MIN_VISITORS = 30;
export const POP_WEIGHTS = [1, 0.5, 0.25];

export interface PopStock { t: string; mkt: 'US' | 'KR'; kind?: string; lev?: 0 | 1 }

/** days[0] = 오늘, days[1] = 어제, days[2] = 그저께: 티커 → 방문자 수 */
export function popularRank(days: Record<string, number>[], stocks: PopStock[], defaults: string[]): string[] {
  const by = new Map(stocks.map((s) => [s.t, s]));
  let total = 0;
  const score = new Map<string, number>();
  days.slice(0, 3).forEach((d, i) => {
    for (const [t, n] of Object.entries(d)) {
      total += n;
      score.set(t, (score.get(t) ?? 0) + n * POP_WEIGHTS[i]);
    }
  });
  if (total < POP_MIN_VISITORS) return defaults;
  const out: string[] = [];
  const per: Record<string, number> = {};
  for (const [t] of [...score].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    const s = by.get(t);
    if (!s || s.kind === 'index' || s.lev) continue;
    if ((per[s.mkt] ?? 0) >= POP_PER_MKT) continue;
    per[s.mkt] = (per[s.mkt] ?? 0) + 1;
    out.push(t);
    if (out.length >= POP_N) break;
  }
  return out.length ? out : defaults;
}

/** KST 날짜 문자열(YYYY-MM-DD), off일 전 */
export function kstDate(now: number, off = 0): string {
  return new Date(now + 9 * 3_600_000 - off * 86_400_000).toISOString().slice(0, 10);
}
