// 메인(헤드라인) 거래소 고르기(scripts/build-universe.ts). 하루치 거래대금만 보고 바꾸면 날마다 왔다 갔다 해서(2026-12-10 RIVN·EWZ·GME·NET → 다음 날 RIVN 되돌아감)
// 한 번 정한 메인은 다른 거래소가 며칠 연속 크게 앞설 때만 바꾼다:
//  - 후보(이번에 거래대금이 가장 큰 다른 거래소)가 직전 메인보다 24h 거래대금이 30% 이상 앞선 상태가 "서로 다른 날짜(KST)의 실행 3번 연속"이면 교체
//  - 같은 날짜에 여러 번 돌아도 하루 1번만 센다. 조건을 못 채운 날이 한 번이라도 있으면 연속 횟수 0(후보가 바뀌어도 1부터)
//  - 판단은 그 종목의 모든 거래소 거래대금을 이번 실행에서 새로 받았을 때만(GitHub·Cloudflare처럼 바이낸스를 못 받는 실행은 메인·연속 횟수 그대로)
//  - 즉시 교체: 직전 메인 계약이 목록에서 빠졌거나(상장폐지·거래 중지: HL isDelisted, 바이낸스 TRADING 아님) 이번에 새로 받은 거래대금이 0.
//    이때도 새 메인은 이번에 새로 받은 거래대금 1위
//  - 새 종목(직전 메인 없음): 새로 받은 거래대금 1위
export const HEAD_LEAD = 1.3;
export const HEAD_DAYS = 3;

/** 메인 교체 후보의 연속 기록(universe.json 종목의 sw). to = 후보 심볼, n = 연속 일수, d = 마지막으로 센 날짜(KST), r = 센 날의 거래대금 비율(후보 ÷ 메인) */
export interface HeadStreak { to: string; n: number; d: string; r: number[] }
export interface HeadVenue { ex: 'hl' | 'bn'; sym: string }
export interface HeadPick {
  head: string | undefined;
  sw?: HeadStreak;
  /** 이번 실행에서 메인이 바뀌었으면 그 내용(로그·커밋 메시지) */
  change?: { from: string | null; to: string; why: 'streak' | 'gone' | 'zero' | 'new'; r: number[] };
  /** 이번 실행에서 판단했나(모든 거래소 값을 새로 받았나) */
  judged: boolean;
}

/** 실행 날짜(KST, YYYY-MM-DD): 07:30 KST 맥 실행과 전날 밤 수동 실행이 UTC로는 같은 날이 되지 않게 */
export const kstDay = (now: number) => new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);
const r2 = (x: number) => Math.round(x * 100) / 100;

/**
 * @param vol 이번 실행에서 새로 받은 24h 거래대금(심볼 → USD). 없는 심볼 = 이번에 못 받음
 */
export function pickHead(venues: HeadVenue[], prevHead: string | undefined, prevSw: HeadStreak | undefined, vol: Map<string, number>, day: string): HeadPick {
  const fresh = venues.filter((v) => vol.has(v.sym));
  const top = [...fresh].sort((a, b) => vol.get(b.sym)! - vol.get(a.sym)!)[0];
  const pv = prevHead ? venues.find((v) => v.sym === prevHead) : undefined;
  const allFresh = fresh.length === venues.length;

  // 새 종목 · 직전 메인 계약이 사라짐: 새로 받은 거래대금 1위(새로 받은 값이 하나도 없으면 이전 방식대로 바이낸스 먼저)
  if (!pv) {
    const head = top?.sym ?? venues.find((v) => v.ex === 'bn')?.sym ?? venues[0]?.sym;
    return { head, judged: !!top, ...(head ? { change: { from: prevHead ?? null, to: head, why: prevHead ? 'gone' as const : 'new' as const, r: [] } } : {}) };
  }
  // 직전 메인의 이번 거래대금이 0(새로 받은 값): 즉시 교체
  if (vol.get(pv.sym) === 0 && top && top.sym !== pv.sym && vol.get(top.sym)! > 0) {
    return { head: top.sym, judged: true, change: { from: pv.sym, to: top.sym, why: 'zero', r: [] } };
  }
  // 한쪽이라도 이번에 못 받았으면 판단하지 않음: 메인·연속 기록 그대로
  if (!allFresh) return { head: pv.sym, sw: prevSw, judged: false };
  // 같은 날 이미 셌으면 그대로(하루 1번)
  if (prevSw?.d === day) return { head: pv.sym, sw: prevSw, judged: true };
  const pvVol = vol.get(pv.sym)!;
  const cand = fresh.filter((v) => v.sym !== pv.sym).sort((a, b) => vol.get(b.sym)! - vol.get(a.sym)!)[0];
  const lead = cand ? vol.get(cand.sym)! / pvVol : 0;
  if (!cand || !(lead >= HEAD_LEAD)) return { head: pv.sym, judged: true }; // 못 채움 → 0
  const sw: HeadStreak = prevSw?.to === cand.sym
    ? { to: cand.sym, n: prevSw.n + 1, d: day, r: [...prevSw.r, r2(lead)] }
    : { to: cand.sym, n: 1, d: day, r: [r2(lead)] };
  if (sw.n >= HEAD_DAYS) return { head: cand.sym, judged: true, change: { from: pv.sym, to: cand.sym, why: 'streak', r: sw.r } };
  return { head: pv.sym, sw, judged: true };
}

/** 로그·커밋 메시지 한 줄 */
export function headChangeText(t: string, c: NonNullable<HeadPick['change']>): string {
  const why = c.why === 'streak' ? `${HEAD_DAYS}일 연속 30% 이상 앞섬(후보÷메인 ${c.r.join('·')})` : c.why === 'gone' ? '직전 메인 계약 없음(상장폐지·거래 중지)' : c.why === 'zero' ? '직전 메인 거래대금 0' : '새 종목';
  return `${t} ${c.from ?? '-'} → ${c.to}: ${why}`;
}
