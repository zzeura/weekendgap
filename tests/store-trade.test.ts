// 가격 스토어(store.ts) 통합: 가짜 WebSocket으로 종목 상세 Binance 흐름을 검증
import { beforeAll, describe, expect, it, vi } from 'vitest';

class FakeWS {
  static all: FakeWS[] = [];
  readyState = 0; sent: string[] = []; url: string;
  onopen: ((e: any) => void) | null = null; onmessage: ((e: any) => void) | null = null; onclose: ((e: any) => void) | null = null;
  constructor(u: string) { this.url = u; FakeWS.all.push(this); }
  send(m: string) { this.sent.push(m); }
  close() { this.readyState = 3; this.onclose?.({}); }
  open() { this.readyState = 1; this.onopen?.({}); }
  msg(stream: string, data: object) { this.onmessage?.({ data: JSON.stringify({ stream, data }) }); }
}
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

let S: typeof import('../src/client/store');
let G: typeof import('../src/client/gap-watch');
beforeAll(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse('2026-12-09T12:56:00Z'));
  const listeners: Record<string, Function[]> = {};
  const g = globalThis as any;
  g.window = g; g.WebSocket = FakeWS; g.localStorage = mem(); g.sessionStorage = mem();
  Object.defineProperty(g, 'navigator', { value: { onLine: true, sendBeacon: () => true }, configurable: true });
  g.document = { hidden: false, addEventListener: (t: string, f: Function) => (listeners[t] ??= []).push(f), dispatchEvent: () => true, getElementById: () => null };
  g.CustomEvent = class { constructor(public type: string) {} };
  g.addEventListener = () => {};
  g.requestAnimationFrame = (f: Function) => setTimeout(() => f(), 0);
  g.MessageEvent = class { data: string; constructor(_t: string, o: any) { this.data = o.data; } };
  S = await import('../src/client/store');
  G = await import('../src/client/gap-watch'); // 종목 페이지가 첫 가격 뒤 불러오는 고장 감시
  const seed = await import('../src/client/seed24');
  G.startGapWatch({ main: seed.seedLast, venue: seed.seed24 });
});

describe('종목 상세 대표 가격·체결 시각', () => {
  it('티커만 가격이 바뀌면 대표 가격·시각 불변, 과거 aggTrade는 무시', async () => {
    S.watch({ ex: 'bn', sym: 'IONQUSDT' }, 'detail', () => {});
    vi.advanceTimersByTime(300);
    const ws = FakeWS.all.find((w) => w.url.includes('binance'))!;
    ws.open();
    const T = Date.parse('2026-12-09T12:56:00.400Z');
    ws.msg('ionqusdt@aggTrade', { e: 'aggTrade', s: 'IONQUSDT', p: '30.72', T, a: 1, l: 500 });
    expect(S.get('IONQUSDT')).toMatchObject({ px: 30.72, tt: T });
    // 티커: 가격 c가 달라도, 이벤트 시각 E가 더 늦어도 대표 가격·시각은 그대로
    ws.msg('ionqusdt@ticker', { e: '24hrTicker', s: 'IONQUSDT', c: '30.70', E: T + 900, q: '1000', L: 500 });
    expect(S.get('IONQUSDT')).toMatchObject({ px: 30.72, tt: T, vol: 1000 });
    // 그 뒤 도착한 체결(T가 티커 E보다 이름)도 받아야 한다(예전엔 E 때문에 버려졌다)
    ws.msg('ionqusdt@aggTrade', { e: 'aggTrade', s: 'IONQUSDT', p: '30.70', T: T + 500, a: 2, l: 501 });
    expect(S.get('IONQUSDT')).toMatchObject({ px: 30.70, tt: T + 500 });
    // 과거 체결은 무시
    ws.msg('ionqusdt@aggTrade', { e: 'aggTrade', s: 'IONQUSDT', p: '29.00', T: T - 1000, a: 0, l: 499 });
    expect(S.get('IONQUSDT')).toMatchObject({ px: 30.70, tt: T + 500 });
  });

  it('티커 L 앞섬 + 5초 무수신 → aggTrade 재구독, 10초 더 무수신 → REST 보정(메인: 최근 체결 aggTrades)', () => {
    const urls: string[] = [];
    (globalThis as any).fetch = vi.fn(async (u: string) => { urls.push(String(u)); return new Response('[]', { status: 200 }); });
    const rest = () => urls.filter((u) => u.includes('aggTrades?symbol=IONQUSDT')).length;
    const ws = FakeWS.all.find((w) => w.url.includes('binance'))!;
    ws.sent.length = 0;
    ws.msg('ionqusdt@ticker', { e: '24hrTicker', s: 'IONQUSDT', c: '30.80', E: Date.now(), q: '1000', L: 510 });
    vi.advanceTimersByTime(5_100);
    const subs = ws.sent.map((m) => JSON.parse(m)).filter((m) => m.method !== 'LIST_SUBSCRIPTIONS');
    vi.advanceTimersByTime(300); // 구독 묶음 전송
    const all = ws.sent.map((m) => JSON.parse(m)).filter((m) => m.method !== 'LIST_SUBSCRIPTIONS');
    expect(all.find((m) => m.method === 'UNSUBSCRIBE')?.params).toEqual(['ionqusdt@aggTrade']);
    expect(all.find((m) => m.method === 'SUBSCRIBE')?.params).toContain('ionqusdt@aggTrade');
    expect(subs.length).toBeGreaterThan(0);
    expect(rest()).toBe(0);
    vi.advanceTimersByTime(10_100);
    expect(rest()).toBe(1);
    expect(G.debugGaps()).toEqual({ resub: 1, rest: 1 });
    expect(S.get('IONQUSDT')?.px).toBe(30.70); // 티커 c(30.80)는 여전히 대표 가격이 아니다
  });
});

describe('재진입: 진입마다 REST 최근 체결, 응답 전 이전 값은 시각 숨김', () => {
  it('30초 안 재진입에도 ticker/price를 다시 부르고 더 최신 체결로 갱신, 5초 안 중복은 하나로', async () => {
    const calls: string[] = [];
    let price = '31.00', time = Date.now() + 1_000;
    (globalThis as any).fetch = vi.fn(async (u: string) => { calls.push(String(u)); return new Response(JSON.stringify([{ a: 800, p: price, q: '1', f: 900, l: 900, T: time, m: false }]), { status: 200 }); });
    const seed = await import('../src/client/seed24');
    // 첫 방문: 상세 구독 + 진입 REST
    const rel = S.watch({ ex: 'bn', sym: 'REENTUSDT' }, 'detail', () => {});
    await seed.seedLast('REENTUSDT');
    expect(S.get('REENTUSDT')).toMatchObject({ px: 31, tt: time });
    expect(S.isFresh(S.get('REENTUSDT'))).toBe(true);
    // 이탈 → 10초 뒤 실제 해제 → 30초 안 재진입
    rel();
    vi.advanceTimersByTime(20_000);
    S.watch({ ex: 'bn', sym: 'REENTUSDT' }, 'detail', () => {});
    expect(S.isFresh(S.get('REENTUSDT'))).toBe(false); // 응답 전: 이전 방문의 값 → 시각 숨김·흐리게
    price = '30.70'; time = Date.now() + 2_000;
    await seed.seedLast('REENTUSDT');
    expect(calls.filter((u) => u.includes('aggTrades?symbol=REENTUSDT&limit=100')).length).toBe(2); // 캐시 없이 다시 호출
    expect(S.get('REENTUSDT')).toMatchObject({ px: 30.7, tt: time });
    expect(S.isFresh(S.get('REENTUSDT'))).toBe(true);
    // 5초 안 연속 재진입은 같은 요청을 함께 쓴다
    await seed.seedLast('REENTUSDT');
    expect(calls.filter((u) => u.includes('aggTrades?symbol=REENTUSDT&limit=100')).length).toBe(2);
  });
});

describe('체결 ID 기준: aggTrade는 l(마지막 개별 체결 ID), a(묶음 ID) 아님', () => {
  it('a와 l이 다를 때 최신 판정·고장 감시 모두 l로 비교', () => {
    S.watch({ ex: 'bn', sym: 'IDCHKUSDT' }, 'detail', () => {});
    vi.advanceTimersByTime(300);
    const ws = [...FakeWS.all].reverse().find((w) => w.url.includes('binance'))!;
    if (ws.readyState === 0) ws.open();
    const T = Date.now() + 10_000;
    // 묶음 ID a=10, 개별 체결 범위 f=495~l=500
    ws.msg('idchkusdt@aggTrade', { e: 'aggTrade', s: 'IDCHKUSDT', p: '10.00', T, a: 10, f: 495, l: 500 });
    expect(S.get('IDCHKUSDT')).toMatchObject({ px: 10, tid: 500 });
    // 같은 시각, 개별 체결 ID 400(trades의 id)은 더 이전 → 무시(a=10보다 크지만 l=500보다 작다)
    S.putLastTrade('IDCHKUSDT', 9.5, T, 400);
    expect(S.get('IDCHKUSDT')?.px).toBe(10);
    // 같은 시각, id 501은 더 최신 → 반영
    S.putLastTrade('IDCHKUSDT', 10.1, T, 501);
    expect(S.get('IDCHKUSDT')).toMatchObject({ px: 10.1, tid: 501 });
    // 고장 감시: 티커 L=501(개별 ID) = 받은 체결 501 → 앞섬 아님(a=10과 비교했다면 앞섬으로 잘못 판단)
    const before = G.debugGaps().resub;
    ws.msg('idchkusdt@aggTrade', { e: 'aggTrade', s: 'IDCHKUSDT', p: '10.10', T: T + 1, a: 11, f: 501, l: 501 });
    ws.msg('idchkusdt@ticker', { e: '24hrTicker', s: 'IDCHKUSDT', c: '10.10', E: T + 2, q: '1', L: 501 });
    vi.advanceTimersByTime(6_000);
    expect(G.debugGaps().resub).toBe(before);
  });
});
