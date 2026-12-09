// 내부 접속 표시(나·테스트 브라우저): weekendgap.com/?wg_internal=1로 한 번 열면 이 브라우저를 내부로 표시(?wg_internal=0이면 해제).
// 쿠키 wg_internal=1(1년, Path=/, SameSite=Lax, Secure) + localStorage "wg:internal"="1"을 저장하고 주소에서 쿼리를 지운다.
// - 첫 진입: <head> 맨 앞 인라인 스크립트(INTERNAL_HEAD_JS, src/layouts/Base.astro)가 어떤 연결보다 먼저 처리
// - 서버도 같은 쿠키를 응답에 심는다(functions/_middleware.ts: Safari는 스크립트로 만든 쿠키를 7일로 줄이므로), 루트(/) 리다이렉트는 쿼리를 유지
// - 사이트 내 이동(ClientRouter)으로 쿼리가 붙은 주소에 온 경우: common.ts가 applyInternalParam으로 처리
// 접속 세기(src/client/presence.ts)가 모든 메시지에 내부 여부(i)를 붙이고, 서버는 쿠키도 함께 본다. 사람을 식별하는 값은 아니다.
export const INTERNAL_PARAM = 'wg_internal';
export const INTERNAL_LS = 'wg:internal';
const YEAR = 31_536_000;
export const INTERNAL_SET_COOKIE = `${INTERNAL_PARAM}=1; Max-Age=${YEAR}; Path=/; SameSite=Lax; Secure`;
export const INTERNAL_CLEAR_COOKIE = `${INTERNAL_PARAM}=; Max-Age=0; Path=/; SameSite=Lax; Secure`;

/** <head> 맨 앞 인라인 스크립트(번들 전, 모든 연결보다 먼저). applyInternalParam과 같은 동작 */
export const INTERNAL_HEAD_JS = `(function(){try{var m=location.search.match(/[?&]${INTERNAL_PARAM}=([^&#]*)/);if(!m)return;var v=m[1];
if(v==='1'){document.cookie='${INTERNAL_SET_COOKIE}';try{localStorage.setItem('${INTERNAL_LS}','1')}catch(e){}}
else if(v==='0'){document.cookie='${INTERNAL_CLEAR_COOKIE}';try{localStorage.removeItem('${INTERNAL_LS}')}catch(e){}}
var u=new URL(location.href);u.searchParams.delete('${INTERNAL_PARAM}');history.replaceState(history.state,'',u.pathname+u.search+u.hash)}catch(e){}})();`;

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
    env.setCookie(INTERNAL_SET_COOKIE);
    try { env.ls?.setItem(INTERNAL_LS, '1'); } catch { /* 저장 불가 */ }
  } else if (v === '0') {
    env.setCookie(INTERNAL_CLEAR_COOKIE);
    try { env.ls?.removeItem(INTERNAL_LS); } catch { /* 저장 불가 */ }
  }
  u.searchParams.delete(INTERNAL_PARAM);
  return u.pathname + u.search + u.hash;
}

/** 이 브라우저가 내부로 표시됐는지(쿠키 또는 localStorage) */
export function isInternal(cookie: string, lsVal: string | null): boolean {
  return lsVal === '1' || /(?:^|;\s*)wg_internal=1(?:;|$)/.test(cookie);
}
