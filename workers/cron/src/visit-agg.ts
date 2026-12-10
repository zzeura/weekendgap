// 방문 합계(순수 함수, 테스트용으로 분리). 브라우저가 방문을 시작할 때 presence 연결로 보낸 {v}(src/lib/visit.ts VisitSignal)를
// 날짜(KST)별 숫자로만 더한다. 티커·진입 종류·유입 경로 분류 외의 값(유입 호스트 등)은 버린다. 개인을 구분하는 값은 없다.
export const KINDS = ['home', 'stock', 'list', 'bundle', 'doc', 'guide', 'other'] as const;
export interface VisitAgg {
  day: string;
  /** 방문 횟수 */ visits: number;
  /** 방문자 수(오늘 첫 방문 신호 수, 측정 불가 포함) */ visitors: number;
  /** 생애 첫 방문 */ newV: number;
  /** 빈도를 잴 수 있는 방문자(측정 불가 제외) */ meas: number;
  /** localStorage를 못 쓰는 브라우저(측정 불가) */ unm: number;
  /** 오늘 2·5·10번째 방문에 닿은 방문자 */ r2: number; r5: number; r10: number;
  /** 최근 7일 중 2일 이상·4일 이상 방문한 오늘 방문자 */ d2: number; d4: number;
  /** 시간대(KST 0~23시)별 방문 횟수·방문자 수 */ hv: number[]; hu: number[];
  /** 진입 페이지 종류별 방문 */ kinds: Record<string, number>;
  /** 종목별 방문(진입 페이지가 종목인 방문) */ tick: Record<string, number>;
  /** 유입 경로별 방문자 */ refs: Record<string, number>;
  /** 내부(나·테스트·자동) 방문 신호 — 합계에서 뺀 수 */ ex: number;
}
export const emptyAgg = (day: string): VisitAgg => ({ day, visits: 0, visitors: 0, newV: 0, meas: 0, unm: 0, r2: 0, r5: 0, r10: 0, d2: 0, d4: 0, hv: Array(24).fill(0), hu: Array(24).fill(0), kinds: {}, tick: {}, refs: {}, ex: 0 });

export interface CleanV { f: 0 | 1; n: number; d7: number; nw: 0 | 1; k: string; t?: string; r?: string; u?: 1 }
/** 값 범위 검증. 틀리면 null(버림) */
export function cleanV(v: unknown): CleanV | null {
  if (!v || typeof v !== 'object') return null;
  const x = v as Record<string, unknown>;
  const bit = (b: unknown) => b === 0 || b === 1;
  if (!bit(x.f) || !bit(x.nw)) return null;
  if (!Number.isInteger(x.n) || (x.n as number) < 1 || (x.n as number) > 500) return null;
  if (!Number.isInteger(x.d7) || (x.d7 as number) < 1 || (x.d7 as number) > 7) return null;
  if (typeof x.k !== 'string' || !(KINDS as readonly string[]).includes(x.k)) return null;
  if (x.t !== undefined && (typeof x.t !== 'string' || !/^[A-Z0-9.]{1,12}$/.test(x.t))) return null;
  if (x.r !== undefined && (typeof x.r !== 'string' || x.r.length > 80)) return null;
  if (x.u !== undefined && x.u !== 1) return null;
  if (x.f === 0 && x.n === 1) return null; // 오늘 첫 방문이 아닌데 1번째일 수 없음
  return { f: x.f as 0 | 1, n: x.n as number, d7: x.d7 as number, nw: x.nw as 0 | 1, k: x.k, ...(x.t ? { t: x.t as string } : {}), ...(x.r !== undefined ? { r: x.r as string } : {}), ...(x.u ? { u: 1 as const } : {}) };
}

const TICK_MAX = 300;
/** 합계에 방문 하나를 더한다(내부면 ex만). ref = 유입 경로 분류 함수(호스트 → 'google' 등) */
export function addVisit(a: VisitAgg, v: CleanV, hour: number, internal: boolean, ref: (h: string) => string): VisitAgg {
  if (internal) { a.ex++; return a; }
  a.visits++;
  a.hv[hour]++;
  a.kinds[v.k] = (a.kinds[v.k] ?? 0) + 1;
  if (v.t && (a.tick[v.t] !== undefined || Object.keys(a.tick).length < TICK_MAX)) a.tick[v.t] = (a.tick[v.t] ?? 0) + 1;
  if (v.f) {
    a.visitors++;
    a.hu[hour]++;
    const k = ref(v.r ?? '');
    a.refs[k] = (a.refs[k] ?? 0) + 1;
    if (v.u) a.unm++;
    else {
      a.meas++;
      if (v.nw) a.newV++;
      if (v.d7 >= 2) a.d2++;
      if (v.d7 >= 4) a.d4++;
    }
  }
  if (!v.u) { if (v.n === 2) a.r2++; if (v.n === 5) a.r5++; if (v.n === 10) a.r10++; }
  return a;
}
