// 홈 관심종목·추천 상태(순수 함수: 브라우저 코드와 테스트가 같이 쓴다)
//  - 저장된 관심종목(localStorage 'wg:watch')이 0개일 때만 추천(DEFAULT_WATCH)을 보여 준다. 추천은 저장 대상도, 편집 대상도 아니다
//  - 편집 모드는 저장된 관심종목에만. 편집 중 마지막 종목을 지우면 편집을 끝내고 추천 상태로
//  - 'wg:wadd' = 사용자가 직접 추가한 티커 기록(2026-12부터). 기록 없는 기본값이 저장소에 섞여 있으면 마이그레이션으로 뺀다
/** 관심종목이 비어 있는 첫 방문자에게 보여 줄 추천(삼성전자·SK하이닉스 먼저) */
export const DEFAULT_WATCH = ['SMSN', 'SKHX', 'NVDA', 'TSLA'];

export interface WlView { mode: 'saved' | 'rec'; rows: string[]; editing: boolean; editBtn: boolean; hint: boolean }

export function wlView(saved: string[], editing: boolean, defaults: string[]): WlView {
  if (!saved.length) return { mode: 'rec', rows: defaults, editing: false, editBtn: false, hint: true };
  return { mode: 'saved', rows: saved, editing, editBtn: true, hint: false };
}

/** 편집 모드에서 삭제: 마지막이면 편집 종료 */
export function wlRemove(saved: string[], editing: boolean, t: string): { saved: string[]; editing: boolean } {
  const next = saved.filter((x) => x !== t);
  return { saved: next, editing: next.length ? editing : false };
}

/** 추가(+ 버튼·☆): 맨 앞에, 직접 추가 기록에도 남긴다 */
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
