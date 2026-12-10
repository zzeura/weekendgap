// 회귀(2026-12): 사이트 내 이동으로 종목 상세에 들어가면 "실시간 거래" 카드가 REST 최근 체결로 채워지지 않던 문제.
//  원인: 검색 결과를 누르는 순간 미리 구독(common.ts prefetch → watch 'detail' → 이전 페이지의 detailRefresh)이 이전 페이지에서
//  seedLast(B)를 불러, 묶음이 이전 페이지 카드(심볼 A) sink로 가서 버려지고, B 페이지의 seedLast는 5초 중복 합치기로 다시 오지 않았다.
//  + 숨김 중 도착한 REST 응답이 값을 "이어짐"(live)으로 만들어 복귀 REST가 건너뛰어졌다.
//  실제 ClientRouter 이동은 Playwright로 확인(scripts/check-tape-nav.mjs). 여기서는 스토어·seedLast 경로만
import { beforeAll, describe, expect, it, vi } from 'vitest';

class FakeWS {
  static all: FakeWS[] = [];
  readyState = 0; url: string;
  onopen: ((e: any) => void) | null = null; onmessage: ((e: any) => void) | null = null; onclose: ((e: any) => void) | null = null;
  constructor(u: string) { this.url = u; FakeWS.all.push(this); }
  send() {}
  close() { this.readyState = 3; this.onclose?.({}); }
  open() { this.readyState = 1; this.onopen?.({}); }
}
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const listeners: Record<string, Function[]> = {};
const doc = { hidden: false, addEventListener: (t: string, f: Function) => (listeners[t] ??= []).push(f), dispatchEvent: () => true, getElementById: () => null };
const setHidden = (h: boolean) => { doc.hidden = h; for (const f of listeners.visibilitychange ?? []) f(); };
const calls: string[] = [];
const batch = (n: number, t0: number) => Array.from({ length: n }, (_, i) => ({ a: 100 + i, p: '30.00', q: '1', f: 1, l: 200 + i, T: t0 + i * 1000, m: i % 2 === 0 }));

let S: typeof import('../src/client/store');
let seed: typeof import('../src/client/seed24');
beforeAll(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse('2026-12-10T03:00:00Z'));
  const g = globalThis as any;
  g.window = g; g.WebSocket = FakeWS; g.localStorage = mem(); g.sessionStorage = mem();
  Object.defineProperty(g, 'navigator', { value: { onLine: true, sendBeacon: () => true }, configurable: true });
  g.document = doc;
  g.addEventListener = () => {};
  g.requestAnimationFrame = (f: Function) => setTimeout(() => f(), 0);
  g.MessageEvent = class { data: string; constructor(_t: string, o: any) { this.data = o.data; } };
  g.fetch = vi.fn(async (u: string) => { calls.push(String(u)); return new Response(JSON.stringify(batch(100, Date.now() - 200_000)), { status: 200 }); });
  S = await import('../src/client/store');
  seed = await import('../src/client/seed24');
});
const aggCalls = (sym: string) => calls.filter((u) => u.includes(`aggTrades?symbol=${sym}`)).length;

describe('사이트 내 이동: REST 묶음이 새 카드에 닿는다', () => {
  it('이전 페이지(A 카드)에서 미리 부른 B 묶음은 버려지지 않고 60초 보관, 5초 안 재호출 없이 B 카드가 쓴다', async () => {
    // 페이지 A: 상세 구독 + A 카드의 sink(다른 심볼은 거른다)
    S.onDetailRefresh((s) => { seed.seedLast(s); });
    S.watch({ ex: 'bn', sym: 'AAAUSDT' }, 'detail', () => {});
    FakeWS.all.find((w) => w.url.includes('binance'))!.open();
    const gotA: string[] = [];
    S.sink.tr = (sym) => { gotA.push(sym); };
    // 검색 결과 누르기 시작(prefetch): 이전 페이지에서 B의 seedLast
    const pre = S.watch({ ex: 'bn', sym: 'BBBUSDT' }, 'detail');
    await vi.advanceTimersByTimeAsync(0);
    expect(aggCalls('BBBUSDT')).toBe(1);
    expect(S.get('BBBUSDT')?.tt).toBeGreaterThan(0); // 대표 가격·시각은 그대로 채워짐(증상과 같음)
    pre();
    // 페이지 전환: A 카드 정리 → B 페이지 진입 seedLast(5초 안이라 중복 합치기)
    S.sink.tr = undefined;
    S.watch({ ex: 'bn', sym: 'BBBUSDT' }, 'detail', () => {});
    await seed.seedLast('BBBUSDT');
    expect(aggCalls('BBBUSDT')).toBe(1); // 새 REST 호출 없음
    // B 카드 시작: 보관본으로 채운다
    const r = S.recentRest('BBBUSDT');
    expect(r?.xs).toHaveLength(100);
    expect(r!.at).toBeGreaterThanOrEqual(S.subSince({ ex: 'bn', sym: 'BBBUSDT' })); // 지금 구독이 이어지는 동안 받은 묶음 → 집계 구간도 확장
    expect(seed.restDiag).toMatchObject({ sym: 'BBBUSDT', st: '성공', n: 100 });
  });

  it('60초 지난 묶음은 쓰지 않는다(오래된 값 표시 금지)', async () => {
    await vi.advanceTimersByTimeAsync(60_000);
    expect(S.recentRest('BBBUSDT')).toBeNull();
  });
});

describe('숨김 복귀', () => {
  it('숨김 중 도착한 REST 응답은 이어짐으로 치지 않아, 보이면 다시 REST로 맞춘다', async () => {
    S.watch({ ex: 'bn', sym: 'CCCUSDT' }, 'detail', () => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(aggCalls('CCCUSDT')).toBe(1);
    await vi.advanceTimersByTimeAsync(6_000); // 5초 중복 합치기 지남
    // REST를 보낸 직후 숨김 → 응답은 숨김 중에 도착
    const p = seed.seedLast('CCCUSDT');
    setHidden(true);
    await p;
    expect(aggCalls('CCCUSDT')).toBe(2);
    expect(S.last('CCCUSDT')?.live).toBe(false);
    await vi.advanceTimersByTimeAsync(6_000);
    setHidden(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(aggCalls('CCCUSDT')).toBe(3); // 복귀 보정 REST(새 호출 종류 아님: 같은 seedLast)
  });
});
