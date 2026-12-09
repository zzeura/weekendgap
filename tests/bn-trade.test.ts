import { describe, expect, it } from 'vitest';
import { acceptTrade, kstHMS, gapCheck, newGap } from '../src/lib/bn-trade';

describe('대표 가격·체결 시각 = 체결 이벤트 한 쌍', () => {
  it('과거 이벤트(T가 더 이름)는 가격·시각 모두 무시', () => {
    expect(acceptTrade({ tt: 2000, tid: 50 }, 1999, 60)).toBe(false);
    expect(acceptTrade({ tt: 2000, tid: 50 }, 2001, 51)).toBe(true);
  });
  it('같은 시각이면 체결 ID가 더 클 때만', () => {
    expect(acceptTrade({ tt: 2000, tid: 50 }, 2000, 50)).toBe(false);
    expect(acceptTrade({ tt: 2000, tid: 50 }, 2000, 51)).toBe(true);
  });
  it('시각 표기: KST, 초 단위 내림', () => {
    expect(kstHMS(Date.parse('2026-12-09T12:55:59.999Z'))).toBe('21:55:59');
    expect(kstHMS(Date.parse('2026-12-09T12:56:00.001Z'))).toBe('21:56:00');
  });
});

describe('고장 감시: 티커 L 앞섬', () => {
  it('5초 무수신 → 재구독, 10초 더 무수신 → REST 보정, 60초 안 반복 없음', () => {
    const g = newGap(); g.aggL = 100; g.tickerL = 105;
    expect(gapCheck(g, 0)).toBe('none');
    expect(gapCheck(g, 4_999)).toBe('none');
    expect(gapCheck(g, 5_000)).toBe('resub');
    expect(gapCheck(g, 14_999)).toBe('none');
    expect(gapCheck(g, 15_000)).toBe('rest');
    expect(gapCheck(g, 16_000)).toBe('none');
    // 따라잡으면 처음부터, 60초 안 같은 상황이면 재구독·보정 없음
    g.aggL = 105; expect(gapCheck(g, 20_000)).toBe('none');
    g.tickerL = 110; gapCheck(g, 21_000);
    expect(gapCheck(g, 26_000)).toBe('none');
    expect(gapCheck(g, 36_000)).toBe('none');
  });
  it('그 사이 aggTrade가 따라잡으면 아무것도 안 함', () => {
    const g = newGap(); g.aggL = 100; g.tickerL = 101;
    gapCheck(g, 0); g.aggL = 101;
    expect(gapCheck(g, 6_000)).toBe('none');
  });
});
