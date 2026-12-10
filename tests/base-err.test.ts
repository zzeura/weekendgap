// 기준가 ⓘ 실측 오차: 종목 값 / 같은 방식 묶음 평균 / 미측정, 그리고 문구(숫자는 데이터에서)
import { describe, it, expect } from 'vitest';
import { baseErrOf, MIN_TICKER_DAYS } from '../src/lib/base-err';
import { t } from '../src/lib/copy';
import closeCheck from '../data/close-check.json';

const data = {
  groups: { 'US:bn': { n: 120, days: 10, mean: 0.2051 }, 'US:hl': { n: 30, days: 8, mean: 0.0606 }, KR: { n: 75, days: 10, mean: 0.6355 } },
  tickers: { SPY: { n: 10, days: 10, mean: 0.1422 }, NVDA: { n: 2, days: 2, mean: 0.05 }, SMSN: { n: 4, days: 4, mean: 0.1479 } },
};

describe('baseErrOf', () => {
  it('검증한 종목은 그 종목 값', () => {
    expect(baseErrOf('SPY', 'US', 'bn', data)).toEqual({ mean: 0.1422, days: 10, scope: 'ticker' });
    expect(baseErrOf('SMSN', 'KR', 'hl', data)).toEqual({ mean: 0.1479, days: 4, scope: 'ticker' });
  });
  it(`표본이 ${MIN_TICKER_DAYS}거래일 미만이거나 검증 대상이 아니면 같은 방식 묶음 평균`, () => {
    expect(baseErrOf('NVDA', 'US', 'hl', data)).toEqual({ mean: 0.0606, days: 8, scope: 'group' });
    expect(baseErrOf('ABBV', 'US', 'bn', data)).toEqual({ mean: 0.2051, days: 10, scope: 'group' });
    expect(baseErrOf('LGE', 'KR', 'bn', data)).toEqual({ mean: 0.6355, days: 10, scope: 'group' });
  });
  it('xyz 외 HL dex(hlx)는 재지 않아 null', () => {
    expect(baseErrOf('XYZ', 'US', 'hlx', data)).toBeNull();
  });
  it('실제 데이터 파일: 세 묶음이 있고 평균이 양수', () => {
    for (const g of ['US:bn', 'US:hl', 'KR']) expect((closeCheck.groups as Record<string, { mean: number }>)[g].mean).toBeGreaterThan(0);
  });
});

describe('실측 오차 문구', () => {
  it('종목·묶음·한국(원화 환산), 숫자는 소수 2자리', () => {
    expect(t('ko').baseErr({ mean: 0.1422, days: 10, scope: 'ticker' }, false)).toBe('최근 10거래일 실제 종가와 평균 ±0.14% 차이였어요.');
    expect(t('ko').baseErr({ mean: 0.2051, days: 10, scope: 'group' }, false)).toBe('같은 방식으로 정한 종목들은 최근 10거래일 실제 종가와 평균 ±0.21% 차이였어요.');
    expect(t('ko').baseErr({ mean: 0.6355, days: 10, scope: 'ticker' }, true)).toBe('최근 10거래일 실제 종가와 평균 ±0.64% 차이였어요(원화 환산 기준).');
    expect(t('en').baseErr({ mean: 0.2051, days: 10, scope: 'group' }, false)).toBe('Stocks priced the same way differed from the official close by ±0.21% on average over the last 10 trading days.');
  });
});
