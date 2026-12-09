// 등락 공용 함수: 화면에 보이는 가격·기준가끼리(src/lib/format.ts move/moveOf)
import { describe, it, expect } from 'vitest';
import { move, moveOf, pricePair, toneVar, rateFor } from '../src/lib/format';
import { readFileSync } from 'node:fs';

describe('pricePair: 다른 통화 = 화면 표시값에서 환산', () => {
  const rate = 1312.34;
  it('원값 $31.6512와 $31.6489가 둘 다 $31.65면 원화도 같은 값', () => {
    const a = pricePair('stock', 'US', 31.6512, rate), b = pricePair('stock', 'US', 31.6489, rate);
    expect(a[0]).toBe('$31.65');
    expect(a).toEqual(b);
    expect(a[1]).toBe(`₩${Math.round(31.65 * rate).toLocaleString('en-US')}`);
  });
  it('한국 종목: 원화 = 가격 × 기준 환율(KRX 호가 단위), 달러 = 지금 USD 가격 그대로', () => {
    const a = pricePair('stock', 'KR', 160_220 / rate, rate);
    expect(a[1]).toBe('₩160,200');
    expect(a[0]).toBe(`$${(160_220 / rate).toFixed(2)}`);
  });
});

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

describe('색 = 표시 등락률 부호 하나(숫자·차트 일치)', () => {
  it('기준가 근처 원값 +0.004%($2,500.10 / $2,500.00)는 표시 0.00% → 중립, 숫자·차트 같은 회색', () => {
    const m = move(2500.1, 2500, 'usd');
    expect((2500.1 - 2500) / 2500 * 100).toBeCloseTo(0.004, 6);
    expect(view(m)).toEqual(['flat', '0.00%', '']);
    expect(m.r).toBe(0);
    // 숫자 class(.flat)와 차트 선 색 변수가 같은 변수
    const css = readFileSync('src/styles/global.css', 'utf8');
    for (const d of ['up', 'down', 'flat'] as const) expect(css).toContain(`.${d}{color:var(${toneVar(d)})}`);
    expect(toneVar(m.dir)).toBe('--mu');
  });
  it('표시 0.01% 이상이면 방향색', () => {
    expect(move(2500.25, 2500, 'usd').dir).toBe('up');
    expect(move(2499.75, 2500, 'usd').dir).toBe('down');
  });
});

describe('한국 종목 FX 중립: 기준 시점 환율 고정', () => {
  it('지금 환율 1300 → 1400으로 바뀌어도 등락률·원화 표시가 불변(달러 보조는 지금 USD 그대로)', () => {
    const base = 100, px = 103.37, bfx = 1350; // 기준가 $100(기준 시점 환율 1,350 → ₩135,000), 지금 $103.37
    const at = (cur: number) => {
      const r = rateFor('KR', cur, bfx);
      return { m: moveOf('stock', 'KR', px, base, r), p: pricePair('stock', 'KR', px, r), b: pricePair('stock', 'KR', base, r) };
    };
    const a = at(1300), z = at(1400);
    expect(z).toEqual(a);
    expect(a.b[1]).toBe('₩135,000');
    expect(a.p[1]).toBe('₩139,500'); // 135,000 × 1.0337 = 139,549.5 → 호가 단위(100원) 반올림
    expect(a.m.pct).toBe('▲3.33%'); // 표시값끼리: 139,500 / 135,000 − 1
    expect(a.p[0]).toBe('$103.37');
    // 환율은 등락률에 쓰지 않는다: USD 비율과 같은 방향·크기(호가 단위 반올림 범위 안)
    expect(Math.abs(a.m.r - (px / base - 1))).toBeLessThan(0.005);
  });
  it('미국 상장은 지금 환율(rateFor가 bfx를 무시)', () => {
    expect(rateFor('US', 1400, 1350)).toBe(1400);
    expect(rateFor('KR', 1400, null)).toBe(1400);
  });
});
