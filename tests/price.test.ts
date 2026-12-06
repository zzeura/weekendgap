import { describe, expect, it } from 'vitest';
import { weightedMedian, divergence, isDivergent, liquidity, change, aggregate } from '../src/lib/price';

describe('대표가: 24h 거래대금 가중 중앙값', () => {
  it('거래소 1곳이면 그 가격', () => {
    expect(weightedMedian([{ px: 32.2, vol: 1e6 }])).toBe(32.2);
  });
  it('거래대금이 큰 쪽이 과반이면 그 가격', () => {
    expect(weightedMedian([{ px: 100, vol: 9e6 }, { px: 101, vol: 1e6 }])).toBe(100);
  });
  it('3곳: 누적 가중치가 절반을 처음 넘는 가격', () => {
    // 정렬: 99(1) 100(3) 102(5) → 절반 4.5 → 누적 1, 4, 9 → 102
    expect(weightedMedian([{ px: 102, vol: 5 }, { px: 99, vol: 1 }, { px: 100, vol: 3 }])).toBe(102);
  });
  it('정확히 절반이면 양쪽 평균', () => {
    expect(weightedMedian([{ px: 100, vol: 5 }, { px: 102, vol: 5 }])).toBe(101);
  });
  it('거래대금이 모두 0이면 단순 중앙값', () => {
    expect(weightedMedian([{ px: 1, vol: 0 }, { px: 3, vol: 0 }, { px: 2, vol: 0 }])).toBe(2);
  });
  it('가격이 없거나 0인 거래소는 무시', () => {
    expect(weightedMedian([{ px: NaN, vol: 9e9 }, { px: 0, vol: 1 }, { px: 50, vol: 1 }])).toBe(50);
    expect(weightedMedian([])).toBeNull();
  });
  it('이상치 1곳이 소량이면 대표가를 끌어가지 못한다(평균과의 차이)', () => {
    expect(weightedMedian([{ px: 100, vol: 4e6 }, { px: 100.1, vol: 3e6 }, { px: 130, vol: 1e5 }])).toBe(100);
  });
});

describe('거래소 간 괴리 배지(0.7%)', () => {
  it('0.7% 이하는 배지 없음', () => {
    expect(isDivergent([{ px: 100, vol: 1 }, { px: 100.7, vol: 1 }], 100)).toBe(false);
  });
  it('0.7% 초과는 배지', () => {
    expect(isDivergent([{ px: 100, vol: 1 }, { px: 100.71, vol: 1 }], 100)).toBe(true);
  });
  it('괴리율 = (최고 − 최저) / 대표가, 1곳이면 0', () => {
    expect(divergence([{ px: 99, vol: 1 }, { px: 101, vol: 1 }], 100)).toBeCloseTo(0.02);
    expect(divergence([{ px: 99, vol: 1 }], 99)).toBe(0);
  });
  it('aggregate도 같은 규칙으로 diverge를 낸다', () => {
    expect(aggregate([{ px: 100, vol: 5 }, { px: 101, vol: 1 }], 0.005).diverge).toBe(true);
    expect(aggregate([{ px: 100, vol: 5 }, { px: 100.5, vol: 1 }], 0.005).diverge).toBe(false);
  });
});

describe('보조 지표', () => {
  it('유동성 등급', () => {
    expect(liquidity(499_999)).toBe('low');
    expect(liquidity(500_000)).toBe('mid');
    expect(liquidity(5_000_000)).toBeNull();
  });
  it('등락 = 대표가/기준가 − 1', () => {
    expect(change(110, 100)).toBeCloseTo(0.1);
    expect(change(110, 0)).toBeNull();
  });
  it('스프레드 0.5% 초과면 호가 얇음', () => {
    expect(aggregate([{ px: 10, vol: 1, sp: 0.006 }], 0.005).thin).toBe(true);
    expect(aggregate([{ px: 10, vol: 1, sp: 0.004 }], 0.005).thin).toBe(false);
  });
});
