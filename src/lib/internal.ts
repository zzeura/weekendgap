// 내부 접속 표시(나·테스트 브라우저): weekendgap.com/?wg_internal=1로 한 번 열면 이 브라우저를 내부로 표시(?wg_internal=0이면 해제).
// 쿠키 wg_internal=1(1년, Path=/, SameSite=Lax, Secure) + localStorage "wg:internal"="1"을 저장하고 주소에서 쿼리를 지운다.
// 접속 세기(src/client/presence.ts)가 이 표시를 함께 보내 /admin/live에서 실제 접속자와 따로 센다. 사람을 식별하는 값은 아니다.
export const INTERNAL_PARAM = 'wg_internal';
export const INTERNAL_LS = 'wg:internal';
const YEAR = 31_536_000;

export interface InternalEnv {
  setCookie(c: string): void;
  ls: Pick<Storage, 'setItem' | 'removeItem'> | null;
}

/** 주소의 ?wg_internal=1/0을 처리한다. 처리했으면 쿼리를 지운 새 주소(path+search+hash), 아니면 null */
export function applyInternalParam(href: string, env: InternalEnv): string | null {
  const u = new URL(href);
  const v = u.searchParams.get(INTERNAL_PARAM);
  if (v === null) return null;
  if (v === '1') {
    env.setCookie(`${INTERNAL_PARAM}=1; Max-Age=${YEAR}; Path=/; SameSite=Lax; Secure`);
    try { env.ls?.setItem(INTERNAL_LS, '1'); } catch { /* 저장 불가 */ }
  } else if (v === '0') {
    env.setCookie(`${INTERNAL_PARAM}=; Max-Age=0; Path=/; SameSite=Lax; Secure`);
    try { env.ls?.removeItem(INTERNAL_LS); } catch { /* 저장 불가 */ }
  }
  u.searchParams.delete(INTERNAL_PARAM);
  return u.pathname + u.search + u.hash;
}

/** 이 브라우저가 내부로 표시됐는지(쿠키 또는 localStorage) */
export function isInternal(cookie: string, lsVal: string | null): boolean {
  return lsVal === '1' || /(?:^|;\s*)wg_internal=1(?:;|$)/.test(cookie);
}
