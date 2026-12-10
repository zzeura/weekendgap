import { describe, it, expect } from 'vitest';
import { emptyAgg, cleanV, addVisit } from '../workers/cron/src/visit-agg';

const ref = (h: string) => (h.includes('naver') ? 'naver' : h ? 'other' : 'direct');
describe('방문 합계(서버)', () => {
  it('값 범위 검증', () => {
    expect(cleanV({ f: 1, n: 1, d7: 1, nw: 1, k: 'home' })).toBeTruthy();
    expect(cleanV({ f: 1, n: 0, d7: 1, nw: 1, k: 'home' })).toBeNull();
    expect(cleanV({ f: 1, n: 1, d7: 8, nw: 1, k: 'home' })).toBeNull();
    expect(cleanV({ f: 1, n: 1, d7: 1, nw: 1, k: 'x' })).toBeNull();
    expect(cleanV({ f: 1, n: 1, d7: 1, nw: 1, k: 'stock', t: '<b>' })).toBeNull();
    expect(cleanV({ f: 0, n: 1, d7: 1, nw: 0, k: 'home' })).toBeNull();
    expect(cleanV('x')).toBeNull();
  });
  it('방문자·방문·도달·7일·시간대·종류·종목·유입, 측정 불가·내부 따로', () => {
    let a = emptyAgg('2026-12-11');
    a = addVisit(a, cleanV({ f: 1, n: 1, d7: 3, nw: 0, k: 'stock', t: 'NVDA', r: 'search.naver.com' })!, 10, false, ref);
    a = addVisit(a, cleanV({ f: 0, n: 2, d7: 3, nw: 0, k: 'home' })!, 11, false, ref);
    a = addVisit(a, cleanV({ f: 1, n: 1, d7: 1, nw: 1, k: 'home', r: '' })!, 11, false, ref);
    a = addVisit(a, cleanV({ f: 1, n: 1, d7: 1, nw: 0, k: 'home', u: 1 })!, 12, false, ref);
    a = addVisit(a, cleanV({ f: 1, n: 1, d7: 1, nw: 1, k: 'home' })!, 12, true, ref);
    expect(a).toMatchObject({ visits: 4, visitors: 3, meas: 2, unm: 1, newV: 1, r2: 1, d2: 1, d4: 0, ex: 1, tick: { NVDA: 1 }, refs: { naver: 1, direct: 2 }, kinds: { stock: 1, home: 3 } });
    expect(a.hv[11]).toBe(2);
    expect(a.hu[11]).toBe(1);
  });
});

import { todayCard, freqBands, returnBands, topN, weekday } from '../src/lib/visit-view';
describe('관리 화면 방문 숫자', () => {
  it('오늘 카드·빈도·재방문·상위·요일', () => {
    const t = { ...emptyAgg('2026-12-11'), visits: 30, visitors: 10, newV: 2, meas: 8, r2: 5, r5: 2, r10: 1, d2: 4, d4: 1 };
    const y = { ...emptyAgg('2026-12-10'), hv: Array(24).fill(1), hu: Array(24).fill(1) };
    expect(todayCard(t, y, 9)).toMatchObject({ visitors: 10, visits: 30, avg: 3, newRate: 0.25, dVisitors: 0, dVisits: 20 });
    expect(todayCard(t, null, 9).dVisitors).toBeNull();
    expect(freqBands(t)).toEqual([3, 3, 1, 1]);
    expect(returnBands(t)).toEqual([4, 3, 1]);
    expect(topN({ A: 1, B: 3, C: 2 }, 2)).toEqual([['B', 3], ['C', 2]]);
    expect(weekday('2026-12-12')).toBe(6);
  });
});
