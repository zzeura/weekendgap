import { describe, expect, it } from 'vitest';
import { applyInternalParam, isInternal, INTERNAL_LS } from '../src/lib/internal';
import { countAtts } from '../workers/cron/src/presence-count';

function env() {
  const cookies: string[] = [];
  const m = new Map<string, string>();
  return { cookies, m, e: { setCookie: (c: string) => { cookies.push(c); }, ls: { setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } } } };
}

describe('?wg_internal', () => {
  it('=1이면 쿠키(1년·Path=/·Lax·Secure)와 localStorage를 저장하고 쿼리만 지운다', () => {
    const x = env();
    expect(applyInternalParam('https://weekendgap.com/ko/stock/IONQ?wg_internal=1&a=b#c', x.e)).toBe('/ko/stock/IONQ?a=b#c');
    expect(x.cookies).toEqual(['wg_internal=1; Max-Age=31536000; Path=/; SameSite=Lax; Secure']);
    expect(x.m.get(INTERNAL_LS)).toBe('1');
    expect(isInternal('a=1; wg_internal=1', null)).toBe(true);
    expect(isInternal('', '1')).toBe(true);
  });
  it('=0이면 둘 다 해제', () => {
    const x = env();
    applyInternalParam('https://weekendgap.com/?wg_internal=1', x.e);
    expect(applyInternalParam('https://weekendgap.com/?wg_internal=0', x.e)).toBe('/');
    expect(x.cookies[1]).toMatch(/^wg_internal=; Max-Age=0; Path=\//);
    expect(x.m.has(INTERNAL_LS)).toBe(false);
    expect(isInternal('wg_internal=0; other=1', null)).toBe(false);
  });
  it('쿼리가 없으면 아무것도 안 한다', () => {
    const x = env();
    expect(applyInternalParam('https://weekendgap.com/ko?wg_internal_x=1', x.e)).toBeNull();
    expect(x.cookies).toEqual([]);
  });
});

describe('접속 세기: 내부 접속 분리', () => {
  it('내부 하트비트는 실제 접속자·페이지 순위에 안 잡히고 내부 수에만 잡힌다', () => {
    const c = countAtts([{ p: '/ko' }, { p: '/ko', i: 1 }, { p: '/ko/stock/IONQ', i: 1 }, { p: null }]);
    expect(c.real).toBe(2);
    expect(c.internal).toBe(2);
    expect(c.top).toEqual([['/ko', 1]]);
  });
  it('내부만 있으면 실제 0명', () => {
    expect(countAtts([{ p: '/ko', i: 1 }])).toEqual({ real: 0, internal: 1, top: [] });
  });
});
