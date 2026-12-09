import { describe, expect, it } from 'vitest';
import { feedLine, feedText, fitHide, TRADE_OLD_MS } from '../src/lib/feed-line';

const at = Date.parse('2026-12-09T06:14:41Z'); // 15:14:41 KST

describe('상단 첫 줄: 실시간 출처', () => {
  it('체결 전: "{거래소} 선물"만, 점 회색', () => {
    const l = feedLine('바이낸스', 0, at, 'ko');
    expect(feedText(l)).toBe('바이낸스 선물');
    expect(l.live).toBe(false);
  });
  it('체결 후: "{거래소} 선물 · HH:MM:SS 체결"(KST), 점 켜짐', () => {
    const l = feedLine('하이퍼리퀴드', at, at + 5_000, 'ko');
    expect(feedText(l)).toBe('하이퍼리퀴드 선물 · 15:14:41 체결');
    expect(l.live).toBe(true);
    expect(l.old).toBe(false);
  });
  it('마지막 체결 10분 경과: 회색(old)', () => {
    expect(feedLine('바이낸스', at, at + TRADE_OLD_MS - 1).old).toBe(false);
    const l = feedLine('바이낸스', at, at + TRADE_OLD_MS);
    expect(l.old).toBe(true);
    expect(l.live).toBe(false);
  });
});

describe('넘침 시 숨김 순서', () => {
  const l = feedLine('하이퍼리퀴드', at, at, 'ko');
  const width = (h: { traded: boolean; fut: boolean }) => feedText(l, h).length;
  it('넉넉하면 아무것도 숨기지 않음', () => {
    expect(fitHide(true, (h) => width(h) > 40)).toEqual({ traded: false, fut: false });
  });
  it('조금 좁으면 "체결"만 숨김', () => {
    const h = fitHide(true, (x) => width(x) > 22);
    expect(h).toEqual({ traded: true, fut: false });
    expect(feedText(l, h)).toBe('하이퍼리퀴드 선물 · 15:14:41');
  });
  it('더 좁으면 "선물"도 숨김', () => {
    const h = fitHide(true, (x) => width(x) > 18);
    expect(h).toEqual({ traded: true, fut: true });
    expect(feedText(l, h)).toBe('하이퍼리퀴드 · 15:14:41');
  });
  it('체결 전이면 바로 "선물" 숨김 단계', () => {
    expect(fitHide(false, () => true)).toEqual({ traded: false, fut: true });
  });
});
