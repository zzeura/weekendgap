// 홈 종목 탭 [관심 | 최근 | 인기] 상태(순수 함수: 홈 인라인 스크립트·home.ts와 테스트가 같은 규칙을 쓴다)
//  - 처음 탭: 관심종목이 있으면 관심, 없고 최근 본 종목이 있으면 최근, 둘 다 없으면 인기. 사용자가 직접 고른 탭('wg:tab')은 기억
//  - 편집(순서·삭제)은 관심 탭에만. 편집 중 마지막 종목을 지우면 편집 종료 + 고른 탭 기억을 지워 자동 선택으로(→ 최근 또는 인기)
//  - 최근: 최근 본 종목 페이지 최대 5개('wg:seen', 검색창의 최근 검색 'wg:recent'와 별개). 인기: 서버가 홈 HTML에 끼워 넣은 목록(진짜 링크)
//  - 'wg:wadd' = 사용자가 직접 추가한 티커 기록(2026-12부터). 기록 없는 기본값이 저장소에 섞여 있으면 마이그레이션으로 뺀다
/** 인기 순위 기본 목록(방문 기록이 적을 때). 예전 "추천"과 같은 종목(삼성전자·SK하이닉스 먼저) */
export const DEFAULT_WATCH = ['SMSN', 'SKHX', 'NVDA', 'TSLA'];
export const RECENT_MAX = 5;

export type HomeTab = 'w' | 'r' | 'p';
export interface WlView { tab: HomeTab; rows: string[] | null; editing: boolean; editBtn: boolean; empty: boolean }

/** 보일 탭: 고른 탭이 있으면 그것, 없으면 관심 → 최근 → 인기 순으로 내용이 있는 첫 탭 */
export function homeTab(saved: string[], recent: string[], chosen: HomeTab | null): HomeTab {
  if (chosen === 'w' || chosen === 'r' || chosen === 'p') return chosen;
  return saved.length ? 'w' : recent.length ? 'r' : 'p';
}

/** 화면 상태. rows=null이면 인기 탭(서버가 그린 목록을 그대로 보인다) */
export function wlView(saved: string[], recent: string[], chosen: HomeTab | null, editing: boolean): WlView {
  const tab = homeTab(saved, recent, chosen);
  const rows = tab === 'w' ? saved : tab === 'r' ? recent : null;
  const ed = tab === 'w' && saved.length > 0;
  return { tab, rows, editing: ed && editing, editBtn: ed, empty: rows !== null && rows.length === 0 };
}

/** 종목 페이지를 볼 때: 맨 앞에, 중복 없이, 최대 5개 */
export function pushRecent(recent: string[], t: string, max = RECENT_MAX): string[] {
  return [t, ...recent.filter((x) => x !== t)].slice(0, max);
}

/** 편집 모드에서 삭제: 마지막이면 편집 종료 + 고른 탭 기억 해제(resetTab → 자동 선택) */
export function wlRemove(saved: string[], editing: boolean, t: string): { saved: string[]; editing: boolean; resetTab: boolean } {
  const next = saved.filter((x) => x !== t);
  return { saved: next, editing: next.length ? editing : false, resetTab: !next.length };
}

/** 추가(☆): 맨 앞에, 직접 추가 기록에도 남긴다 */
export function wlAdd(saved: string[], added: string[], t: string): { saved: string[]; added: string[] } {
  return { saved: saved.includes(t) ? saved : [t, ...saved], added: added.includes(t) ? added : [...added, t] };
}

/**
 * 저장소 정리: 추천(기본값)이 직접 추가 기록 없이 저장돼 있으면 뺀다(직접 추가한 항목은 보존).
 *  - added가 null(기록이 생기기 전 사용자): 기본값이 "전부" 들어 있을 때만(추천이 섞여 저장된 흔적) 기본값을 뺀다
 *  - added가 있으면: 기본값 중 기록에 없는 것만 뺀다
 * 돌려주는 added는 이후 기준(남은 저장 목록 전체를 직접 추가로 본다)
 */
export function wlMigrate(stored: string[], added: string[] | null, defaults: string[]): { saved: string[]; added: string[] } {
  const def = new Set(defaults);
  let saved = stored;
  if (added === null) {
    if (defaults.length && defaults.every((t) => stored.includes(t))) saved = stored.filter((t) => !def.has(t));
  } else saved = stored.filter((t) => !def.has(t) || added.includes(t));
  return { saved, added: added === null ? [...saved] : added.filter((t) => saved.includes(t)) };
}
