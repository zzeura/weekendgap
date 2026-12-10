import { describe, it, expect } from 'vitest';
import { visitStart, visitTouch, pageKind, parseState, autoInternal, kstDay } from '../src/lib/visit';

const T0 = Date.parse('2026-12-11T01:00:00Z'); // KST 10:00
const M = 60_000;
describe('방문 세기', () => {
  it('첫 방문: 오늘 첫·생애 첫·7일 중 1일', () => {
    const { st, sig } = visitStart(null, T0, { k: 'home', r: 'search.naver.com' });
    expect(sig).toEqual({ f: 1, n: 1, d7: 1, nw: 1, k: 'home', r: 'search.naver.com' });
    expect(st).toMatchObject({ d: '2026-12-11', n: 1, f: '2026-12-11' });
  });
  it('5분 안의 재진입·사이트 안 이동은 같은 방문, 5분 넘게 안 보다 돌아오면 새 방문', () => {
    let { st } = visitStart(null, T0, { k: 'home' });
    let r = visitStart(st, T0 + 4 * M, { k: 'stock', t: 'NVDA' });
    expect(r.sig).toBeNull();
    st = visitTouch(r.st, T0 + 6 * M);
    r = visitStart(st, T0 + 12 * M, { k: 'stock', t: 'NVDA' });
    expect(r.sig).toMatchObject({ f: 0, n: 2, d7: 1, nw: 0, k: 'stock', t: 'NVDA' });
  });
  it('날짜 경계는 한국 시간 00:00, 7일 창', () => {
    expect(kstDay(Date.parse('2026-12-10T14:59:00Z'))).toBe('2026-12-10');
    expect(kstDay(Date.parse('2026-12-10T15:00:00Z'))).toBe('2026-12-11');
    let st = visitStart(null, Date.parse('2026-12-03T01:00:00Z'), { k: 'home' }).st;
    st = visitStart(st, Date.parse('2026-12-08T01:00:00Z'), { k: 'home' }).st;
    const r = visitStart(st, Date.parse('2026-12-10T01:00:00Z'), { k: 'home' });
    expect(r.sig).toMatchObject({ f: 1, n: 1, d7: 2, nw: 0 }); // 12-03은 7일 창 밖
    expect(r.st.f).toBe('2026-12-03');
  });
  it('페이지 종류·티커, 저장값 검증, 자동 내부', () => {
    expect(pageKind('/ko')).toEqual({ k: 'home' });
    expect(pageKind('/ko/stock/smsn')).toEqual({ k: 'stock', t: 'SMSN' });
    expect(pageKind('/ko/samsung-skhynix').k).toBe('bundle');
    expect(pageKind('/ko/guide/perpetual-futures').k).toBe('guide');
    expect(parseState('{"d":1}')).toBeNull();
    expect(parseState('x')).toBeNull();
    expect(autoInternal('weekendgap.com', false)).toBe(false);
    expect(autoInternal('abc.weekendgap.pages.dev', false)).toBe(true);
    expect(autoInternal('localhost', false)).toBe(true);
    expect(autoInternal('weekendgap.com', true)).toBe(true);
  });
});
