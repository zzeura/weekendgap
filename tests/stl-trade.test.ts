// 상단 첫 줄: 체결을 받으면 시각·점이 갱신되는지(src/client/stl.ts tradeClock). 최소한의 가짜 DOM으로
import { beforeEach, describe, expect, it, vi } from 'vitest';

class El {
  hidden = false; textContent = ''; scrollWidth = 100; clientWidth = 200; offsetWidth = 0;
  private c = new Set<string>();
  classList = {
    add: (x: string) => this.c.add(x), remove: (x: string) => this.c.delete(x), contains: (x: string) => this.c.has(x),
    toggle: (x: string, on?: boolean) => { const v = on ?? !this.c.has(x); if (v) this.c.add(x); else this.c.delete(x); return v; },
  };
}
let els: Record<string, El>;
beforeEach(() => {
  els = { btm: new El(), btt: new El(), sdl: new El(), stll: new El(), btw: new El(), svf: new El() };
  els.btm.hidden = true;
  (globalThis as any).document = { getElementById: (id: string) => els[id] ?? null };
});

describe('체결 수신 시 첫 줄 갱신', () => {
  it('첫 체결: 시각 표시(KST), 점 켜짐', async () => {
    const { tradeClock } = await import('../src/client/stl');
    vi.useFakeTimers(); vi.setSystemTime(Date.parse('2026-12-09T06:14:45Z'));
    const t = tradeClock('ko');
    expect(els.sdl.classList.contains('on')).toBe(false);
    t.set(Date.parse('2026-12-09T06:14:41Z'));
    expect(els.btm.hidden).toBe(false);
    expect(els.btt.textContent).toBe('15:14:41');
    expect(els.sdl.classList.contains('on')).toBe(true);
    // 다음 체결: 시각 바뀌고 점 반짝(.fl)
    t.set(Date.parse('2026-12-09T06:14:50Z'));
    expect(els.btt.textContent).toBe('15:14:50');
    expect(els.sdl.classList.contains('fl')).toBe(true);
    // 10분 경과: 점 회색, 시각 보조 색
    vi.setSystemTime(Date.parse('2026-12-09T06:25:00Z'));
    t.age();
    expect(els.sdl.classList.contains('on')).toBe(false);
    expect(els.btm.classList.contains('old')).toBe(true);
    vi.useRealTimers();
  });
});
