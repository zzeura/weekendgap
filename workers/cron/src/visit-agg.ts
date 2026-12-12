// 방문 합계(순수 함수, 테스트용으로 분리). 브라우저가 방문을 시작할 때 presence 연결로 보낸 {v}(src/lib/visit.ts VisitSignal)를
// 날짜(KST)별 숫자로만 더한다. 티커·진입 종류·유입 경로 분류 외의 값(유입 호스트 등)은 버린다. 개인을 구분하는 값은 없다.
import { cleanU, addU, type UsageAgg, type UsageSignal } from '../../../src/lib/usage';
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
  /** 내부(나·테스트·자동) 방문 신호 — 합계에서 뺀 수(소급 제외로 뺀 방문 포함) */ ex: number;
  /** 알려진 검색·미리보기 로봇 연결에서 온 방문 신호(합계에 넣지 않음). 예전 행에는 없다 */ bot?: number;
  /** 관리 화면 소급 제외로 뺀 방문 수(ex에도 포함) */ rx?: number;
  /** 이용 패턴 합계(2026-12-12, src/lib/usage.ts). 예전 행에는 없다 */ u?: UsageAgg;
}
export const emptyAgg = (day: string): VisitAgg => ({ day, visits: 0, visitors: 0, newV: 0, meas: 0, unm: 0, r2: 0, r5: 0, r10: 0, d2: 0, d4: 0, hv: Array(24).fill(0), hu: Array(24).fill(0), kinds: {}, tick: {}, refs: {}, ex: 0, bot: 0, rx: 0 });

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

// ── 소급 제외(관리 화면 /admin/api/retract → cron /retract → Presence DO). 브라우저가 오늘 내부가 아닌 상태로 보낸 방문 신호 요약
//    (src/lib/visit.ts VisitLog)을 그대로 되돌린다: addVisit의 내부가 아닌 경우와 정확히 반대, 어떤 값도 0 아래로 내리지 않는다
export interface RetractBody { id: string; d: string; v: (CleanV & { h: number })[]; pr: string[]; u: UsageSignal[] }
export const RETRACT_MAX = 200, RETRACT_PR_MAX = 50, RETRACT_U_MAX = 100;
/** 값 범위 검증(틀린 항목이 하나라도 있으면 전체를 버림). today와 날짜가 다르면 null(어제 것은 이미 D1에 확정) */
export function cleanRetract(x: unknown, today: string): RetractBody | null {
  if (!x || typeof x !== 'object') return null;
  const b = x as Record<string, unknown>;
  if (typeof b.id !== 'string' || !/^[0-9a-f]{16}$/.test(b.id) || b.d !== today) return null;
  if (!Array.isArray(b.v) || b.v.length > RETRACT_MAX || !Array.isArray(b.pr) || b.pr.length > RETRACT_PR_MAX) return null;
  const v: RetractBody['v'] = [];
  for (const e of b.v) {
    const h = (e as { h?: unknown })?.h;
    if (!Number.isInteger(h) || (h as number) < 0 || (h as number) > 23) return null;
    const c = cleanV(e);
    if (!c || c.u) return null; // 측정 불가 신호는 기록되지 않는다
    v.push({ ...c, h: h as number });
  }
  if (!b.pr.every((r) => typeof r === 'string' && r.length <= 80)) return null;
  // 이용 패턴(예전 기록에는 없음)
  const u: UsageSignal[] = [];
  if (b.u !== undefined) {
    if (!Array.isArray(b.u) || b.u.length > RETRACT_U_MAX) return null;
    for (const e of b.u) { const c = cleanU(e); if (!c) return null; u.push(c); }
  }
  if (!v.length && !b.pr.length && !u.length) return null;
  return { id: b.id, d: b.d, v, pr: b.pr as string[], u };
}
const dec = (o: Record<string, number>, k: string) => { if ((o[k] ?? 0) > 0) { o[k]--; if (!o[k]) delete o[k]; } };
const decN = <K extends 'visits' | 'visitors' | 'newV' | 'meas' | 'r2' | 'r5' | 'r10' | 'd2' | 'd4'>(a: VisitAgg, k: K) => { if (a[k] > 0) a[k]--; };
/** 방문 하나를 합계에서 뺀다(addVisit의 내부가 아닌 경우의 반대, 0 아래로 내리지 않음) */
export function subVisit(a: VisitAgg, v: CleanV, hour: number, ref: (h: string) => string): VisitAgg {
  decN(a, 'visits');
  if (a.hv[hour] > 0) a.hv[hour]--;
  dec(a.kinds, v.k);
  if (v.t) dec(a.tick, v.t);
  if (v.f) {
    decN(a, 'visitors');
    if (a.hu[hour] > 0) a.hu[hour]--;
    dec(a.refs, ref(v.r ?? ''));
    decN(a, 'meas');
    if (v.nw) decN(a, 'newV');
    if (v.d7 >= 2) decN(a, 'd2');
    if (v.d7 >= 4) decN(a, 'd4');
  }
  if (v.n === 2) decN(a, 'r2'); if (v.n === 5) decN(a, 'r5'); if (v.n === 10) decN(a, 'r10');
  return a;
}
/** 기록 전체를 뺀다. n = 뺀 방문 수(합계에 남아 있던 만큼만), 같은 수를 제외(ex)·소급(rx)에 더한다 */
export function retract(a: VisitAgg, b: RetractBody, ref: (h: string) => string): { agg: VisitAgg; n: number } {
  let n = 0;
  for (const e of b.v) { if (a.visits > 0) n++; subVisit(a, e, e.h, ref); }
  for (const e of b.u) if (a.u) addU(a.u, e, -1); // 이용 패턴도 같은 만큼(0 아래로 내리지 않음)
  a.ex += n;
  a.rx = (a.rx ?? 0) + n;
  return { agg: a, n };
}
/** 같은 날 같은 기록 id는 한 번만. done = 저장된 그날 id 목록(날짜가 바뀌면 비움). 통과면 next를 저장 */
export function markRetract(done: { day: string; ids: string[] } | null, day: string, id: string): { ok: true; next: { day: string; ids: string[] } } | { ok: false; error: 'dup' | 'full' } {
  const ids = done?.day === day ? done.ids : [];
  if (ids.includes(id)) return { ok: false, error: 'dup' };
  if (ids.length >= 500) return { ok: false, error: 'full' };
  return { ok: true, next: { day, ids: [...ids, id] } };
}
