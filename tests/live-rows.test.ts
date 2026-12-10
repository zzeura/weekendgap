import { describe, it, expect } from 'vitest';
import { liveSync } from '../src/lib/live-rows';

// 가짜 타이머(시각을 직접 넘긴다)
function timers() {
  let now = 0, id = 0;
  const q = new Map<number, { at: number; f: () => void }>();
  return {
    setT: (f: () => void, ms: number) => { q.set(++id, { at: now + ms, f }); return id; },
    clearT: (i: number) => { q.delete(i); },
    tick(ms: number) { now += ms; for (const [i, x] of [...q].sort((a, z) => a[1].at - z[1].at)) if (x.at <= now) { q.delete(i); x.f(); } },
  };
}

describe('보이는 행 구독 전환(live-rows)', () => {
  const mk = (ok = (t: string) => t !== 'HL') => {
    const T = timers(), log: string[] = [];
    const s = liveSync({ ok, sub: (t) => log.push(`+${t}`), unsub: (t) => log.push(`-${t}`), setT: T.setT, clearT: T.clearT, delay: 300 });
    return { s, T, log };
  };
  it('처음 보이는 행은 바로 구독(첫 화면 체결 즉시)', () => {
    const { s, T, log } = mk();
    s.update(['A', 'B']);
    T.tick(0);
    expect(log).toEqual(['+A', '+B']);
  });
  it('빠른 스크롤: 300ms 안에 바뀐 집합은 마지막 것만, 지나간 행은 구독·해제가 나가지 않는다', () => {
    const { s, T, log } = mk();
    s.update(['A']); T.tick(0); log.length = 0;
    s.update(['B']); T.tick(100);
    s.update(['C']); T.tick(100);
    s.update(['D']); T.tick(299);
    expect(log).toEqual([]);
    T.tick(1);
    expect(log).toEqual(['-A', '+D']);
    expect([...s.current()]).toEqual(['D']);
  });
  it('체결 스트림이 없는 거래소(ok=false) 행은 구독하지 않는다', () => {
    const { s, T, log } = mk();
    s.update(['HL', 'A']); T.tick(0);
    expect(log).toEqual(['+A']);
  });
  it('상한(max)을 넘지 않는다', () => {
    const T = timers(), n: string[] = [];
    const s = liveSync({ ok: () => true, sub: (t) => n.push(t), unsub: () => {}, setT: T.setT, clearT: T.clearT, max: 3 });
    s.update(['a', 'b', 'c', 'd', 'e']); T.tick(0);
    expect(n).toEqual(['a', 'b', 'c']);
  });
  it('정리하면 남은 구독을 모두 해제', () => {
    const { s, T, log } = mk();
    s.update(['A', 'B']); T.tick(0); log.length = 0;
    s.dispose();
    expect(log.sort()).toEqual(['-A', '-B']);
  });
});
