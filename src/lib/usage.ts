// 이용 패턴 집계(2026-12-12, 순수 함수). 방문 하나 단위로 브라우저가 숫자만 모았다가(sessionStorage, src/client/usage.ts) 방문이 끝날 때
// sendBeacon 1회(/api/usage)로 보낸다. 서버는 정해진 구간·종류만 받아 날짜(KST)별 합계에 더한다(workers/cron/src/presence.ts → visit_daily 같은 행).
// 개인을 구분하는 값(방문자 id·IP·User-Agent·개인별 이동 경로)은 만들지도 보내지도 않는다. 이동은 "종류 → 종류" 횟수만(어떤 종목에서 어떤 종목으로인지는 없음).
// 방문 1회 = src/lib/visit.ts와 같다(새로 열었거나 5분 넘게 안 보다가 다시 봄). 이 탭에서 방문이 시작됐을 때만 모은다(같은 방문의 다른 탭은 세지 않음).
// 방문 끝 = 화면을 처음 떠날 때(숨김·탭 닫기). 5분 안에 돌아와 이어진 부분은 이미 보낸 뒤라 세지 않는다(방문당 전송 1회).

/** 페이지 종류: 홈 · 종목 상세 · 전체 종목 · 묶음(미국·한국·삼전닉스) · 가이드 · 선물 없음 안내(선물 없는 종목 페이지) · 기타 */
export const U_KINDS = ['home', 'stock', 'list', 'bundle', 'guide', 'nofut', 'other'] as const;
export type UKind = (typeof U_KINDS)[number];
/** 이동의 출발이 "검색"(검색창에서 종목을 골라 이동) */
export const U_FROM = [...U_KINDS, 'search'] as const;

/** 머문 시간(보인 시간만) 구간: 10초 미만 · 10~60초 · 1~5분 · 5~15분 · 15분 이상 */
export const DW_EDGES = [10_000, 60_000, 300_000, 900_000];
/** 본 페이지 수 구간: 1 · 2~3 · 4~7 · 8 이상 */
export const PG_EDGES = [2, 4, 8];
/** 종목 상세 한 번에 머문 시간 구간: 10초 미만 · 10~60초 · 1~5분 · 5분 이상 */
export const DD_EDGES = [10_000, 60_000, 300_000];
export const band = (x: number, edges: number[]) => { let i = 0; while (i < edges.length && x >= edges[i]) i++; return i; };

/** 경로(+ 선물 없는 종목 페이지 표시) → 종류 */
export function usageKind(path: string, nofut: boolean): UKind {
  const p = path.replace(/\/+$/, '');
  if (/^\/(ko|en)?$/.test(p)) return 'home';
  if (/^\/(ko|en)\/stock\/[A-Za-z0-9.]{1,12}$/.test(p)) return nofut ? 'nofut' : 'stock';
  if (/^\/(ko|en)\/stocks$/.test(p)) return 'list';
  if (/^\/(ko|en)\/(us|kr|samsung-skhynix)$/.test(p)) return 'bundle';
  if (/^\/ko\/guide(\/|$)/.test(p)) return 'guide';
  return 'other';
}

// ── 한 방문의 진행 상태(이 탭 sessionStorage 'wg:us'에만)
export const USAGE_SS = 'wg:us';
export interface UsageState {
  /** 마지막으로 기록한 시각(다른 문서로 넘어가도 같은 방문인지: 5분) */ la: number;
  /** 보인 시간 합(ms, 지금 보이는 구간 제외) */ vis: number;
  /** 지금 보이기 시작한 시각(숨김이면 0) */ vs: number;
  /** 본 페이지 수 */ pg: number;
  /** 첫 페이지 종류 */ k0: UKind;
  /** 지금 페이지 종류, 그 페이지를 시작할 때의 보인 시간 합 */ ck: UKind; cv: number;
  /** 이동 횟수 "출발>도착" */ tr: Record<string, number>;
  /** 검색을 썼음(검색어 입력 또는 검색 목록에서 선택) */ s: 0 | 1;
  /** 종목 상세 머문 시간 구간별 횟수(끝난 상세만) */ dd: number[];
  /** 검색으로 고른 종목별 횟수 */ st: Record<string, number>;
  /** 이미 보냄 */ sent: 0 | 1;
}
const VISIT_GAP = 5 * 60_000;
export const TR_MAX = 30, ST_MAX = 10, CNT_MAX = 200;
const visNow = (s: UsageState, now: number) => s.vis + (s.vs ? Math.max(0, now - s.vs) : 0);

/** 방문 시작(이 탭): 첫 페이지 1장 */
export const usBegin = (now: number, visible: boolean, k: UKind): UsageState =>
  ({ la: now, vis: 0, vs: visible ? now : 0, pg: 1, k0: k, ck: k, cv: 0, tr: {}, s: 0, dd: [0, 0, 0, 0], st: {}, sent: 0 });

/** 저장값 → 이어서 쓸 상태(깨졌거나 5분 넘게 지났거나 이미 보냈으면 null) */
export function usLoad(raw: string | null, now: number): UsageState | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as UsageState;
    if (typeof s?.la !== 'number' || typeof s.vis !== 'number' || !Array.isArray(s.dd) || !(U_KINDS as readonly string[]).includes(s.ck)) return null;
    if (s.sent || now - s.la > VISIT_GAP || now < s.la) return null;
    return s;
  } catch { return null; }
}

/** 상세 하나가 끝남: 그 페이지에서 보인 시간 구간 +1 */
function endPage(s: UsageState, now: number) {
  if (s.ck === 'stock') s.dd[band(visNow(s, now) - s.cv, DD_EDGES)]++;
}
/** 페이지 이동(사이트 안 이동·같은 탭 새 문서). pick = 검색 목록에서 고른 종목(있으면 출발 = 검색) */
export function usPage(s: UsageState, now: number, k: UKind, pick?: string): UsageState {
  endPage(s, now);
  const key = `${pick ? 'search' : s.ck}>${k}`;
  if (s.tr[key] !== undefined || Object.keys(s.tr).length < TR_MAX) s.tr[key] = Math.min(CNT_MAX, (s.tr[key] ?? 0) + 1);
  if (pick) {
    s.s = 1;
    if (s.st[pick] !== undefined || Object.keys(s.st).length < ST_MAX) s.st[pick] = Math.min(20, (s.st[pick] ?? 0) + 1);
  }
  s.pg = Math.min(CNT_MAX, s.pg + 1);
  s.ck = k; s.cv = visNow(s, now); s.la = now;
  return s;
}
/** 보임·숨김 */
export function usVis(s: UsageState, now: number, visible: boolean): UsageState {
  if (visible && !s.vs) s.vs = now;
  if (!visible && s.vs) { s.vis += Math.max(0, now - s.vs); s.vs = 0; }
  s.la = now;
  return s;
}

/** 서버로 보내는 숫자(구간 번호·종류만) */
export interface UsageSignal {
  /** 머문 시간 구간(0~4) */ dw: number;
  /** 본 페이지 수 구간(0~3) */ pg: number;
  /** 첫 페이지 종류 */ k: UKind;
  /** 이동 "출발>도착" 횟수 */ tr: Record<string, number>;
  /** 검색 사용 */ s: 0 | 1;
  /** 종목 상세 머문 시간 구간별 횟수(길이 4) */ dd: number[];
  /** 검색으로 고른 종목별 횟수 */ st: Record<string, number>;
}
/** 방문 끝: 지금 페이지까지 마무리한 신호(상태는 바꾸지 않음) */
export function usSignal(s0: UsageState, now: number): UsageSignal {
  const s: UsageState = JSON.parse(JSON.stringify(s0));
  endPage(s, now);
  return { dw: band(visNow(s, now), DW_EDGES), pg: band(s.pg, PG_EDGES), k: s.k0, tr: s.tr, s: s.s, dd: s.dd, st: s.st };
}
/**
 * 방문 끝으로 보고 보낼지: 숨김·탭 닫기(pagehide) 때. 이미 보냈으면 안 보냄.
 * 방금(3초 안) 같은 사이트 링크를 눌렀으면(라우터가 아직 없어 새 문서로 이동 중) 끝이 아니다 → 다음 문서가 이어서 센다
 */
export const usShouldSend = (s: UsageState | null, now: number, navAt: number) => !!s && !s.sent && !(navAt && now - navAt < 3000);

// ── 서버: 검증·합계
const isTick = (t: unknown): t is string => typeof t === 'string' && /^[A-Z0-9.]{1,12}$/.test(t);
const okN = (n: unknown, max = CNT_MAX): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max;
/** 값 범위 검증. 정해진 구간·종류 밖이거나 상한을 넘으면 null(전체를 버림). tickerOk = 종목 목록에 있는지(서버가 venues·전체 종목 목록으로) */
export function cleanU(x: unknown, tickerOk: (t: string) => boolean = () => true): UsageSignal | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (!okN(o.dw, DW_EDGES.length) || !okN(o.pg, PG_EDGES.length)) return null;
  if (typeof o.k !== 'string' || !(U_KINDS as readonly string[]).includes(o.k)) return null;
  if (o.s !== 0 && o.s !== 1) return null;
  if (!Array.isArray(o.dd) || o.dd.length !== DD_EDGES.length + 1 || !o.dd.every((n) => okN(n))) return null;
  if (!o.tr || typeof o.tr !== 'object' || Array.isArray(o.tr)) return null;
  const tr: Record<string, number> = {};
  const te = Object.entries(o.tr as Record<string, unknown>);
  if (te.length > TR_MAX) return null;
  for (const [k, n] of te) {
    const [a, b, ...rest] = k.split('>');
    if (rest.length || !(U_FROM as readonly string[]).includes(a) || !(U_KINDS as readonly string[]).includes(b) || !okN(n) || !n) return null;
    tr[k] = n;
  }
  if (!o.st || typeof o.st !== 'object' || Array.isArray(o.st)) return null;
  const st: Record<string, number> = {};
  const se = Object.entries(o.st as Record<string, unknown>);
  if (se.length > ST_MAX) return null;
  for (const [t, n] of se) {
    if (!isTick(t) || !okN(n, 20) || !n) return null;
    if (tickerOk(t)) st[t] = n; // 목록에 없는 종목은 그 항목만 버림
  }
  return { dw: o.dw, pg: o.pg, k: o.k as UKind, tr, s: o.s, dd: o.dd as number[], st };
}

/** 날짜별 합계(visit_daily의 VisitAgg.u) */
export interface UsageAgg {
  /** 보고된 방문 수 */ n: number;
  /** 머문 시간 구간별 방문 */ dw: number[];
  /** 본 페이지 수 구간별 방문 */ pg: number[];
  /** 첫 페이지 종류별 방문 */ k: Record<string, number>;
  /** 이동 "출발>도착" 횟수 */ tr: Record<string, number>;
  /** 검색을 쓴 방문 */ s: number;
  /** 종목 상세 머문 시간 구간별 횟수 */ dd: number[];
  /** 검색으로 고른 종목별 횟수 */ st: Record<string, number>;
}
export const emptyU = (): UsageAgg => ({ n: 0, dw: Array(DW_EDGES.length + 1).fill(0), pg: Array(PG_EDGES.length + 1).fill(0), k: {}, tr: {}, s: 0, dd: Array(DD_EDGES.length + 1).fill(0), st: {} });
const ST_KEEP = 300;
const bump = (o: Record<string, number>, k: string, d: number) => {
  if (d > 0 && o[k] === undefined && Object.keys(o).length >= ST_KEEP) return;
  const v = Math.max(0, (o[k] ?? 0) + d);
  if (v) o[k] = v; else delete o[k];
};
/** 방문 하나를 더한다(sign = -1이면 뺀다: 소급 제외, 0 아래로 내리지 않음) */
export function addU(a0: UsageAgg | undefined, u: UsageSignal, sign: 1 | -1 = 1): UsageAgg {
  const a = a0 ?? emptyU();
  const inc = (xs: number[], i: number, d: number) => { xs[i] = Math.max(0, (xs[i] ?? 0) + d); };
  a.n = Math.max(0, a.n + sign);
  inc(a.dw, u.dw, sign);
  inc(a.pg, u.pg, sign);
  bump(a.k, u.k, sign);
  for (const [k, n] of Object.entries(u.tr)) bump(a.tr, k, sign * n);
  if (u.s) a.s = Math.max(0, a.s + sign);
  u.dd.forEach((n, i) => inc(a.dd, i, sign * n));
  for (const [t, n] of Object.entries(u.st)) bump(a.st, t, sign * n);
  return a;
}
/** 여러 날 합치기(관리 화면 최근 7일) */
export function sumU(xs: (UsageAgg | undefined)[]): UsageAgg {
  const a = emptyU();
  for (const x of xs) {
    if (!x) continue;
    a.n += x.n; a.s += x.s;
    x.dw.forEach((n, i) => (a.dw[i] += n)); x.pg.forEach((n, i) => (a.pg[i] += n)); x.dd.forEach((n, i) => (a.dd[i] += n));
    for (const o of ['k', 'tr', 'st'] as const) for (const [k, n] of Object.entries(x[o])) a[o][k] = (a[o][k] ?? 0) + n;
  }
  return a;
}
