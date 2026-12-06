import { describe, expect, it } from 'vitest';
import { lastClose, nextSession, currentSession, isFirstDayAfterBreak, sessionOn } from '../src/lib/market';

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 16) + 'Z';
const at = (s: string) => Date.parse(s);

describe('기준가 시각: 서머타임', () => {
  it('서머타임 전(EST) 금요일 16:00 ET = 21:00 UTC', () => {
    expect(iso(lastClose('US', at('2026-03-07T12:00:00Z')).close)).toBe('2026-03-06T21:00Z');
  });
  it('서머타임 시작(3/8) 뒤(EDT) 금요일 16:00 ET = 20:00 UTC', () => {
    expect(iso(lastClose('US', at('2026-03-14T12:00:00Z')).close)).toBe('2026-03-13T20:00Z');
  });
  it('서머타임 종료(11/1) 뒤 다시 21:00 UTC', () => {
    expect(iso(lastClose('US', at('2026-11-07T12:00:00Z')).close)).toBe('2026-11-06T21:00Z');
  });
  it('개장 시각도 서머타임을 따른다(09:30 ET)', () => {
    expect(iso(nextSession('US', at('2026-03-14T00:00:00Z')).open)).toBe('2026-03-16T13:30Z');
    expect(iso(nextSession('US', at('2026-02-28T00:00:00Z')).open)).toBe('2026-03-02T14:30Z'); // EST
    expect(iso(nextSession('US', at('2026-03-07T00:00:00Z')).open)).toBe('2026-03-09T13:30Z'); // 3/8 시작 직후 월요일은 EDT
  });
  it('한국은 서머타임이 없다: 15:30 KST = 06:30 UTC', () => {
    expect(iso(lastClose('KR', at('2026-07-04T00:00:00Z')).close)).toBe('2026-07-03T06:30Z');
  });
});

describe('기준가 시각: 휴장일', () => {
  it('성금요일(4/3) 휴장 → 주말 기준가는 목요일 종가', () => {
    const s = lastClose('US', at('2026-04-04T15:00:00Z'));
    expect(s.date).toBe('2026-04-02');
    expect(iso(s.close)).toBe('2026-04-02T20:00Z');
  });
  it('추석 연휴(9/24·25) → 수요일 종가, 다음 개장은 월요일', () => {
    expect(lastClose('KR', at('2026-09-27T03:00:00Z')).date).toBe('2026-09-23');
    expect(nextSession('KR', at('2026-09-27T03:00:00Z')).date).toBe('2026-09-28');
  });
  it('연말 휴장(12/31) 뒤 첫 거래일은 10:00 KST 지연 개장', () => {
    expect(lastClose('KR', at('2026-12-31T03:00:00Z')).date).toBe('2026-12-30');
    const n = nextSession('KR', at('2026-12-31T03:00:00Z'));
    expect(n.date).toBe('2027-01-04');
    expect(iso(n.open)).toBe('2027-01-04T01:00Z');
  });
  it('수능일은 10:00 개장·16:30 폐장', () => {
    const s = sessionOn('KR', 2026, 11, 19)!;
    expect(iso(s.open)).toBe('2026-11-19T01:00Z');
    expect(iso(s.close)).toBe('2026-11-19T07:30Z');
  });
  it('추수감사절 다음 날은 13:00 ET 조기 폐장', () => {
    expect(iso(sessionOn('US', 2026, 11, 27)!.close)).toBe('2026-11-27T18:00Z');
  });
});

describe('기준가 시각: 월요일 휴장', () => {
  const mon = at('2026-01-19T15:00:00Z'); // MLK Day(월) 미국 장중 시각
  it('월요일이 휴장이면 장이 열리지 않고 기준가는 금요일 종가 그대로', () => {
    expect(currentSession('US', mon)).toBeNull();
    expect(lastClose('US', mon).date).toBe('2026-01-16');
  });
  it('다음 개장은 화요일이며, 휴장 후 첫 거래일로 판정된다(적중률 기록일)', () => {
    const n = nextSession('US', at('2026-01-17T12:00:00Z'));
    expect(n.date).toBe('2026-01-20');
    expect(isFirstDayAfterBreak('US', n)).toBe(true);
  });
  it('평일 연속 거래일은 첫 거래일이 아니다', () => {
    expect(isFirstDayAfterBreak('US', sessionOn('US', 2026, 1, 21)!)).toBe(false);
  });
  it('장중에는 전 거래일 종가가 기준', () => {
    expect(lastClose('US', at('2026-01-21T16:00:00Z')).date).toBe('2026-01-20');
  });
});
