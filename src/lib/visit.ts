// 방문 세기(브라우저 localStorage만, 서버에는 개인을 구분할 수 없는 합계만). src/client/presence.ts가 쓰고, 서버 집계는 workers/cron/src/visit-agg.ts.
// 방문 1회 = 페이지를 새로 열었거나 5분 넘게 화면을 안 보다가 다시 본 것. 사이트 안 이동·5분 안의 재진입(새로고침·새 탭 포함)은 같은 방문. 머문 시간 조건 없음.
// 저장(키 wg:vs): d 오늘 날짜(KST) · n 오늘 방문 횟수 · days 최근 7일 중 방문한 날짜 · f 첫 방문 날짜 · ls 마지막으로 본 시각
import type { UsageSignal } from './usage';
export const VISIT_LS = 'wg:vs';
export const VISIT_GAP = 5 * 60_000;
const DAY = 86_400_000;

export interface VisitState { d: string; n: number; days: string[]; f: string; ls: number }
/** 방문이 새로 시작될 때 presence 연결에 실어 보내는 값 */
export interface VisitSignal {
  /** 오늘 첫 방문 */ f: 0 | 1;
  /** 오늘 몇 번째 방문(1~) */ n: number;
  /** 최근 7일(오늘 포함) 중 방문한 날 수 */ d7: number;
  /** 이 브라우저의 생애 첫 방문 */ nw: 0 | 1;
  /** 진입 페이지 종류 */ k: PageKind;
  /** 진입 페이지가 종목이면 티커 */ t?: string;
  /** 유입 도메인(호스트만, 같은 사이트·없음은 '') — 서버가 경로 종류로만 분류하고 버린다 */ r?: string;
  /** localStorage를 못 쓰는 브라우저(오늘 첫 방문으로 한 번만, 빈도 집계 제외) */ u?: 1;
}
export type PageKind = 'home' | 'stock' | 'list' | 'bundle' | 'doc' | 'guide' | 'other';
export const PAGE_KINDS: PageKind[] = ['home', 'stock', 'list', 'bundle', 'doc', 'guide', 'other'];

export const kstDay = (ts: number) => new Date(ts + 9 * 3_600_000).toISOString().slice(0, 10);
const dayBefore = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) - n * DAY).toISOString().slice(0, 10);

/** 경로 → 진입 페이지 종류·티커 */
export function pageKind(path: string): { k: PageKind; t?: string } {
  const p = path.replace(/\/+$/, '');
  if (/^\/(ko|en)?$/.test(p)) return { k: 'home' };
  const m = p.match(/^\/(ko|en)\/stock\/([A-Za-z0-9.]{1,12})$/);
  if (m) return { k: 'stock', t: m[2].toUpperCase() };
  if (/^\/(ko|en)\/stocks$/.test(p)) return { k: 'list' };
  if (/^\/(ko|en)\/(us|kr|samsung-skhynix)$/.test(p)) return { k: 'bundle' };
  if (/^\/(ko|en)\/(methodology|accuracy|privacy|terms)$/.test(p)) return { k: 'doc' };
  if (/^\/ko\/guide\//.test(p)) return { k: 'guide' };
  return { k: 'other' };
}

export function parseState(raw: string | null): VisitState | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as VisitState;
    if (typeof s.d !== 'string' || typeof s.n !== 'number' || !Array.isArray(s.days) || typeof s.f !== 'string' || typeof s.ls !== 'number') return null;
    return s;
  } catch { return null; }
}

/**
 * 화면을 볼 때(페이지 열기·숨김에서 돌아옴) 부른다. 마지막으로 본 뒤 5분이 지났으면 새 방문 → { st, sig }, 아니면 sig = null(ls만 갱신).
 * where = 진입 페이지 종류·티커·유입 도메인
 */
export function visitStart(prev: VisitState | null, now: number, where: { k: PageKind; t?: string; r?: string }): { st: VisitState; sig: VisitSignal | null } {
  if (prev && now - prev.ls <= VISIT_GAP && now >= prev.ls) return { st: { ...prev, ls: now }, sig: null };
  const today = kstDay(now);
  const first = !prev || prev.d !== today;
  const n = first ? 1 : prev!.n + 1;
  const from = dayBefore(today, 6);
  const days = [...new Set([...(prev?.days ?? []), today])].filter((d) => d >= from && d <= today).sort();
  const st: VisitState = { d: today, n, days, f: prev?.f ?? today, ls: now };
  const sig: VisitSignal = { f: first ? 1 : 0, n, d7: days.length, nw: prev ? 0 : 1, k: where.k };
  if (where.t) sig.t = where.t;
  if (where.r !== undefined) sig.r = where.r;
  return { st, sig };
}

/** 보는 중 주기적으로·숨길 때: 마지막으로 본 시각만 갱신 */
export const visitTouch = (s: VisitState, now: number): VisitState => ({ ...s, ls: now });

/** 자동 내부 판정: 자동화 브라우저(navigator.webdriver), 로컬(localhost·127.0.0.1), 미리보기(*.pages.dev) */
export function autoInternal(host: string, webdriver: boolean): boolean {
  return webdriver || host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.pages.dev');
}

// ── 소급 제외용 기록(2026-12-11): 이 브라우저가 오늘 실제로 보낸(내부가 아닌) 방문 신호의 요약. 이 브라우저 localStorage에만, 하루치(KST 날짜가 바뀌면 버림).
//    관리 화면(Access 인증)이 이 기기를 제외로 표시할 때 한 번 보내 합계에서 빼고 비운다(src/client/admin-visits.ts → /admin/api/retract).
//    id = 그날 처음 기록할 때 만든 임의 값(같은 날 두 번 빼지 않게 서버가 그날만 기억). 사람·기기를 가리키는 값이 아니다
export const VLOG_LS = 'wg:vlog';
/** 보낸 방문 신호 + 보낸 시각의 시(KST 0~23) */
export type VisitLogEntry = VisitSignal & { h: number };
/** v = 방문 신호들, pr = 실시간 접속의 탭 첫 연결 때 보낸 유입 도메인들, u = 보낸 이용 패턴(src/lib/usage.ts), x = 이미 소급함(그날은 다시 쌓지·보내지 않음) */
export interface VisitLog { d: string; id: string; v: VisitLogEntry[]; pr: string[]; u?: UsageSignal[]; x?: 1 }
export const LOG_MAX = 200, LOG_PR_MAX = 50, LOG_U_MAX = 100;
export const kstHour = (ts: number) => new Date(ts + 9 * 3_600_000).getUTCHours();

/** 저장값 → 오늘 기록(날짜가 다르거나 깨졌으면 null = 자정에 비움) */
export function readLog(raw: string | null, now: number): VisitLog | null {
  if (!raw) return null;
  try {
    const x = JSON.parse(raw) as VisitLog;
    if (x?.d !== kstDay(now) || typeof x.id !== 'string' || !Array.isArray(x.v) || !Array.isArray(x.pr)) return null;
    return x;
  } catch { return null; }
}
/** 보낸 값 하나를 기록에 더한다(없거나 어제 것이면 새로). 이미 소급한 날이면 그대로 */
export function logAdd(log: VisitLog | null, now: number, newId: () => string, add: { v?: VisitSignal; pr?: string; u?: UsageSignal }): VisitLog {
  const d = kstDay(now);
  const l: VisitLog = log && log.d === d ? log : { d, id: newId(), v: [], pr: [] };
  if (l.x) return l;
  if (add.v && l.v.length < LOG_MAX) l.v.push({ ...add.v, h: kstHour(now) });
  if (add.pr !== undefined && l.pr.length < LOG_PR_MAX) l.pr.push(add.pr);
  if (add.u && (l.u ??= []).length < LOG_U_MAX) l.u.push(add.u);
  return l;
}

/**
 * 방문으로 셀지: 페이지가 실제로 화면에 보일 때(visibilityState = visible)만. 숨긴 채 열린 페이지(백그라운드 탭·미리 렌더링)는
 * 처음 보일 때 "새로 연 페이지"(유입 도메인 포함)로 센다. deferred = 숨긴 채 열려 아직 세지 않음
 */
export function visitGate(visible: boolean, opened: boolean, deferred: boolean): { run: boolean; opened: boolean; deferred: boolean } {
  if (!visible) return { run: false, opened: false, deferred: deferred || opened };
  return { run: true, opened: opened || deferred, deferred: false };
}
