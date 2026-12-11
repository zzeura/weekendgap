// 메인 거래소 교체 규칙(scripts/lib/head-pick.ts): 3일(서로 다른 날짜) 연속 30% 이상 앞설 때만 교체
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { pickHead, kstDay, headChangeText, type HeadStreak } from '../scripts/lib/head-pick';

const V = [{ ex: 'bn' as const, sym: 'RIVNUSDT' }, { ex: 'hl' as const, sym: 'xyz:RIVN' }];
const vol = (bn: number | null, hl: number | null) => new Map<string, number>([...(bn === null ? [] : [['RIVNUSDT', bn] as [string, number]]), ...(hl === null ? [] : [['xyz:RIVN', hl] as [string, number]])]);

/** 날짜별 실행을 차례로 돌린다(같은 날 여러 번도) */
function run(steps: [string, number | null, number | null][], head = 'RIVNUSDT', sw?: HeadStreak) {
  const out = [];
  for (const [d, b, h] of steps) {
    const p = pickHead(V, head, sw, vol(b, h), d);
    head = p.head!; sw = p.sw;
    out.push(p);
  }
  return { head, sw, out };
}

describe('메인 거래소 교체: 3일 연속 30% 이상', () => {
  it('하루만 앞서면 교체 안 됨(12-10 RIVN처럼)', () => {
    const r = run([['2026-12-10', 1.09, 1.49]]);
    expect(r.head).toBe('RIVNUSDT');
    expect(r.sw).toEqual({ to: 'xyz:RIVN', n: 1, d: '2026-12-10', r: [1.37] });
  });
  it('30% 미만은 세지 않음', () => {
    expect(run([['2026-12-10', 100, 129]]).sw).toBeUndefined();
  });
  it('서로 다른 날짜 3번 연속이면 교체, 커밋 메시지용 비율 3개', () => {
    const r = run([['2026-12-10', 100, 140], ['2026-12-11', 100, 150], ['2026-12-12', 100, 131]]);
    expect(r.head).toBe('xyz:RIVN');
    expect(r.sw).toBeUndefined();
    expect(r.out[2].change).toEqual({ from: 'RIVNUSDT', to: 'xyz:RIVN', why: 'streak', r: [1.4, 1.5, 1.31] });
    expect(headChangeText('RIVN', r.out[2].change!)).toBe('RIVN RIVNUSDT → xyz:RIVN: 3일 연속 30% 이상 앞섬(후보÷메인 1.4·1.5·1.31)');
  });
  it('중간에 한 번이라도 못 채우면 0부터', () => {
    const r = run([['2026-12-10', 100, 140], ['2026-12-11', 100, 140], ['2026-12-12', 100, 110], ['2026-12-13', 100, 140], ['2026-12-14', 100, 140]]);
    expect(r.head).toBe('RIVNUSDT');
    expect(r.sw?.n).toBe(2);
  });
  it('같은 날짜에 여러 번 돌아도 1번만 셈(조건을 못 채운 같은 날 실행도 끊지 않음)', () => {
    const r = run([['2026-12-10', 100, 140], ['2026-12-10', 100, 150], ['2026-12-10', 100, 100], ['2026-12-11', 100, 140]]);
    expect(r.head).toBe('RIVNUSDT');
    expect(r.sw).toEqual({ to: 'xyz:RIVN', n: 2, d: '2026-12-11', r: [1.4, 1.4] });
  });
  it('한쪽 값을 이번에 못 받은 실행(GitHub의 바이낸스)은 판단하지 않음: 메인·연속 기록 그대로', () => {
    const r = run([['2026-12-10', 100, 140], ['2026-12-11', null, 900], ['2026-12-12', 100, 140]]);
    expect(r.out[1]).toMatchObject({ head: 'RIVNUSDT', judged: false, sw: { n: 1, d: '2026-12-10' } });
    expect(r.sw?.n).toBe(2); // 12-11은 세지도 끊지도 않음
  });
  it('직전 메인 계약이 사라지면(상장폐지·거래 중지) 즉시, 새로 받은 거래대금 1위로', () => {
    const p = pickHead([V[1], { ex: 'hl', sym: 'io:RIVN' }], 'RIVNUSDT', { to: 'xyz:RIVN', n: 1, d: 'x', r: [2] }, new Map([['xyz:RIVN', 5], ['io:RIVN', 9]]), '2026-12-10');
    expect(p).toMatchObject({ head: 'io:RIVN', change: { from: 'RIVNUSDT', to: 'io:RIVN', why: 'gone' } });
    expect(p.sw).toBeUndefined();
  });
  it('직전 메인의 이번 거래대금이 0이면 즉시(후보도 새로 받은 값)', () => {
    expect(pickHead(V, 'RIVNUSDT', undefined, vol(0, 3), '2026-12-10')).toMatchObject({ head: 'xyz:RIVN', change: { why: 'zero' } });
    expect(pickHead(V, 'xyz:RIVN', undefined, vol(null, 0), '2026-12-10').head).toBe('xyz:RIVN'); // 후보(바이낸스)를 못 받았으면 그대로
  });
  it('새 종목은 새로 받은 거래대금 1위', () => {
    expect(pickHead(V, undefined, undefined, vol(5, 9), '2026-12-10')).toMatchObject({ head: 'xyz:RIVN', change: { why: 'new' } });
    expect(pickHead(V, undefined, undefined, vol(null, 9), '2026-12-10').head).toBe('xyz:RIVN');
  });
  it('후보가 바뀌면 1부터', () => {
    const W = [...V, { ex: 'hl' as const, sym: 'io:RIVN' }];
    const p = pickHead(W, 'RIVNUSDT', { to: 'xyz:RIVN', n: 2, d: '2026-12-10', r: [1.4, 1.4] }, new Map([['RIVNUSDT', 100], ['xyz:RIVN', 120], ['io:RIVN', 200]]), '2026-12-11');
    expect(p).toMatchObject({ head: 'RIVNUSDT', sw: { to: 'io:RIVN', n: 1, r: [2] } });
  });
  it('날짜는 KST(07:30 KST 실행과 전날 22:32 KST 수동 실행은 다른 날)', () => {
    expect(kstDay(Date.UTC(2026, 11, 10, 13, 32))).toBe('2026-12-10');
    expect(kstDay(Date.UTC(2026, 11, 10, 22, 30))).toBe('2026-12-11');
  });
});

describe('메인이 바뀌어도 기준가 방식(bm)은 그대로: 거래소 구성으로만 정함', () => {
  it('build-universe의 bm은 head를 보지 않음', () => {
    const s = fs.readFileSync('scripts/build-universe.ts', 'utf8');
    const line = s.split('\n').find((l) => l.includes('g.bm ='))!;
    expect(line).not.toContain('head');
    expect(line).toContain("v.dex === 'xyz'");
  });
});

describe('기준가 거래소가 메인과 다를 수 있다는 안내(가격 안내 페이지, 한·영)', () => {
  it('문구 있음', () => {
    const s = fs.readFileSync('src/components/pages/Methodology.astro', 'utf8');
    expect(s).toContain('기준가를 정하는 거래소는 <b>메인 거래소와 다를 수 있어요.</b>');
    expect(s).toContain('It may come from a different exchange than the main one');
  });
});
