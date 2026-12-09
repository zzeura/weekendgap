// 운영 사이트(weekendgap.com)를 자동으로 여는 도구는 시작할 때 반드시 내부 표시를 한다(CLAUDE.md 규칙):
// /admin/live 접속자 수에서 빠지게(쿠키 wg_internal=1 + localStorage "wg:internal"="1", src/lib/internal.ts와 같은 값).
//   Playwright: const ctx = await browser.newContext(); await markInternal(ctx);  (page를 열기 전에)
//   curl: -b 'wg_internal=1' (INTERNAL_COOKIE_HEADER)
import { SITE } from '../../src/config.ts';
import { INTERNAL_LS, INTERNAL_PARAM } from '../../src/lib/internal.ts';

export const INTERNAL_COOKIE_HEADER = `${INTERNAL_PARAM}=1`;

interface Ctx {
  addCookies(c: { name: string; value: string; url: string; expires?: number; sameSite?: 'Lax'; secure?: boolean }[]): Promise<void>;
  addInitScript(fn: (k: string) => void, arg: string): Promise<void>;
}

export async function markInternal(ctx: Ctx, site = SITE) {
  await ctx.addCookies([{ name: INTERNAL_PARAM, value: '1', url: site, expires: Math.floor(Date.now() / 1000) + 31_536_000, sameSite: 'Lax', secure: true }]);
  await ctx.addInitScript((k) => { try { localStorage.setItem(k, '1'); } catch { /* 저장소 불가 */ } }, INTERNAL_LS);
}
