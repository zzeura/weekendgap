import { describe, expect, it } from 'vitest';
import { diffStreams, pickNewer } from '../src/lib/bn-subs';

describe('숨김 → 복귀 재구독', () => {
  const want = ['ionqusdt@aggTrade', 'ionqusdt@ticker', 'ionqusdt@markPrice@1s'];
  it('숨기면 전부 해제, 다시 보이면 aggTrade 포함 전부 다시 구독', () => {
    let sent = new Set(want);
    const h = diffStreams(sent, want, true);
    expect(h.add).toEqual([]);
    expect(h.del.sort()).toEqual([...want].sort());
    sent = h.next;
    const v = diffStreams(sent, want, false);
    expect(v.add).toContain('ionqusdt@aggTrade');
    expect(v.add.sort()).toEqual([...want].sort());
    expect(v.del).toEqual([]);
  });
  it('보이는 동안 이미 보낸 스트림은 다시 보내지 않음', () => {
    expect(diffStreams(new Set(want), want, false)).toMatchObject({ add: [], del: [] });
  });
});

describe('진입 시 최근 체결 1건과 첫 값: 더 최신 체결 하나만', () => {
  it('값이 없으면 REST 체결', () => expect(pickNewer(null, { xt: 100 })).toBe('rest'));
  it('REST 체결이 더 최신이면 교체', () => expect(pickNewer({ xt: 90 }, { xt: 100 })).toBe('rest'));
  it('이미 더 최신 값(aggTrade 등)이 있으면 유지', () => expect(pickNewer({ xt: 110 }, { xt: 100 })).toBe('keep'));
});
