// 등락 공용 함수: 화면에 보이는 가격·기준가끼리(src/lib/format.ts move/moveOf)
import { describe, it, expect } from 'vitest';
import { move, moveOf } from '../src/lib/format';

const view = (m: ReturnType<typeof move>) => [m.dir, m.pct, m.amt ? `${m.sign}${m.amt}` : ''];

describe('move: 표시값 기준 등락', () => {
  it('₩160,200 / ₩160,200 → 0.00% 중립, 금액 없음', () => {
    expect(view(move(160_200, 160_200, 'krw'))).toEqual(['flat', '0.00%', '']);
    // 원값은 달라도 호가 단위로 같은 값이면 중립(예전 "▼0.02% ₩0")
    expect(view(move(160_170, 160_220, 'krw'))).toEqual(['flat', '0.00%', '']);
  });
  it('₩160,300 / ₩160,200 → +0.06% +₩100', () => {
    expect(view(move(160_300, 160_200, 'krw'))).toEqual(['up', '▲0.06%', '+₩100']);
  });
  it('원화 보기 ↔ 달러 보기: %는 본래 통화 기준 그대로(같은 함수, 같은 결과)', () => {
    const rate = 1450, px = 160_300 / rate, base = 160_200 / rate;
    expect(moveOf('stock', 'KR', px, base, rate).pct).toBe('▲0.06%');
    expect(moveOf('stock', 'US', 31.08, 31.21, rate).pct).toBe('▼0.42%');
  });
  it('$31.08 / $31.21 → −0.42% −$0.13', () => {
    expect(view(move(31.08, 31.21, 'usd'))).toEqual(['down', '▼0.42%', '−$0.13']);
  });
  it('원값은 달라도 표시값이 같으면($31.2149 / $31.2101 → 둘 다 $31.21) 0.00% 중립, 금액 없음', () => {
    expect(view(move(31.2149, 31.2101, 'usd'))).toEqual(['flat', '0.00%', '']);
  });
  it('$31.2150은 화면에 $31.22로 보이므로(반올림) $31.2149와는 −$0.01: 화면 숫자와 일치', () => {
    expect(view(move(31.2149, 31.215, 'usd'))).toEqual(['down', '▼0.03%', '−$0.01']);
  });
  it('$2.01 / $2.00 → +0.50% +$0.01', () => {
    expect(view(move(2.01, 2.0, 'usd'))).toEqual(['up', '▲0.50%', '+$0.01']);
  });
  it('$0.8123 / $0.8100 → +0.28% +$0.0023', () => {
    expect(view(move(0.8123, 0.81, 'usd'))).toEqual(['up', '▲0.28%', '+$0.0023']);
  });
});
