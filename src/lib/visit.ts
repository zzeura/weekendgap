// 방문 세기(브라우저 localStorage만, 서버에는 개인을 구분할 수 없는 합계만). src/client/presence.ts가 쓰고, 서버 집계는 workers/cron/src/visit-agg.ts.
// 방문 1회 = 페이지를 새로 열었거나 5분 넘게 화면을 안 보다가 다시 본 것. 사이트 안 이동·5분 안의 재진입(새로고침·새 탭 포함)은 같은 방문. 머문 시간 조건 없음.
// 저장(키 wg:vs): d 오늘 날짜(KST) · n 오늘 방문 횟수 · days 최근 7일 중 방문한 날짜 · f 첫 방문 날짜 · ls 마지막으로 본 시각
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
