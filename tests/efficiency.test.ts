// 효율 정리(2026-12): 미리 구독은 REST 없음, 메인이 아닌 Binance 거래소는 스트림만, 짧은 숨김(15초)은 구독 유지
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { hideContinuous, SHORT_HIDE_MS, HIDE_GAP_OK_MS } from '../src/lib/bn-subs';

class FakeWS {
  static all: FakeWS[] = [];
  readyState = 0; sent: any[] = []; url: string;
  onopen: ((e: any) => void) | null = null; onmessage: ((e: any) => void) | null = null; onclose: ((e: any) => void) | null = null;
  constructor(u: string) { this.url = u; FakeWS.all.push(this); }
  send(m: string) { this.sent.push(JSON.parse(m)); }
  close() { this.readyState = 3; this.onclose?.({}); }
  open() { this.readyState = 1; this.onopen?.({}); }
  msg(stream: string, data: object) { this.onmessage?.({ data: JSON.stringify({ stream, data }) }); }
}
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const listeners: Record<string, Function[]> = {};
const doc = { hidden: false, addEventListener: (t: string, f: Function) => (listeners[t] ??= []).push(f), dispatchEvent: () => true, getElementById: () => null };
const setHidden = (h: boolean) => { doc.hidden = h; for (const f of listeners.visibilitychange ?? []) f(); };
const urls: string[] = [];

let S: typeof import('../src/client/store');
const refresh = vi.fn();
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
  g.fetch = vi.fn(async (u: string) => { urls.push(String(u)); return new Response('[]', { status: 200 }); });
  S = await import('../src/client/store');
  S.onDetailRefresh(refresh); // 종목 페이지를 한 번 연 탭(stock.ts가 넣는 함수)
});
const bn = () => FakeWS.all.find((w) => w.url.includes('fstream.binance.com/market'))!;
const subs = (w: FakeWS) => w.sent.filter((m) => m.method === 'SUBSCRIBE').flatMap((m) => m.params as string[]);

describe('종목 링크 미리 구독(마우스 올림·누르기 시작)', () => {
  it('pre는 체결·티커만 구독하고 REST는 부르지 않는다. 실제로 누르면(warm) 진입 REST', async () => {
    const rel = S.watch({ ex: 'bn', sym: 'PREUSDT' }, 'pre');
    await vi.advanceTimersByTimeAsync(300);
    bn().open();
    await vi.advanceTimersByTimeAsync(300);
    expect([...new Set([...bn().url.split('streams=')[1].split('/'), ...subs(bn())])].filter((x) => x.startsWith('preusdt'))).toEqual(['preusdt@aggTrade', 'preusdt@ticker']);
    expect(refresh).not.toHaveBeenCalled();
    expect(urls.length).toBe(0);
    S.warm('PREUSDT');
    expect(refresh).toHaveBeenCalledWith('PREUSDT', 1); // 값 없음: ticker/24hr + 최근 체결
    rel();
  });
});

describe('메인이 아닌 Binance 거래소(venue)', () => {
  it('체결·티커 스트림만, REST는 ticker/24hr만(최근 체결 aggTrades 없음), 카드 체결 묶음 없음', async () => {
    refresh.mockClear();
    const tr = vi.fn();
    S.sink.tr = tr;
    S.watch({ ex: 'bn', sym: 'VENUSDT' }, 'venue', () => {});
    expect(refresh).toHaveBeenCalledWith('VENUSDT', 0);
    await vi.advanceTimersByTimeAsync(300);
    expect(subs(bn()).filter((x) => x.startsWith('venusdt')).sort()).toEqual(['venusdt@aggTrade', 'venusdt@ticker']);
    expect(subs(bn()).some((x) => x.includes('markPrice'))).toBe(false);
    const T = Date.now();
    bn().msg('venusdt@aggTrade', { e: 'aggTrade', s: 'VENUSDT', p: '12.5', T, a: 1, l: 10 });
    expect(S.get('VENUSDT')).toMatchObject({ px: 12.5, tt: T }); // 메인 대비 %는 지금처럼 체결가로
    bn().msg('venusdt@ticker', { e: '24hrTicker', s: 'VENUSDT', c: '12.9', E: T + 500, q: '5000', L: 10 });
    expect(S.get('VENUSDT')).toMatchObject({ px: 12.5, vol: 5000 }); // 티커 c는 대표 가격으로 안 씀(거래대금만)
    expect(tr).not.toHaveBeenCalled();
    // 24hr 첫 값(lastPrice·closeTime): 체결 시각으로 쓰지 않는다
    S.putRest('VENUSDT', 13, T + 1000, 6000);
    expect(S.get('VENUSDT')).toMatchObject({ px: 13, kind: 'rest', tt: T });
    S.sink.tr = undefined;
  });
});

describe('짧은 숨김(15초) 경계', () => {
  it('hideContinuous: 15초·수신 공백 8초까지 이어짐, 넘거나 재연결·오래 숨김이면 아님', () => {
    const ok = { hiddenMs: SHORT_HIDE_MS, long: false, maxGapMs: HIDE_GAP_OK_MS, reconnected: false };
    expect(hideContinuous(ok)).toBe(true);
    expect(hideContinuous({ ...ok, hiddenMs: SHORT_HIDE_MS + 1 })).toBe(false);
    expect(hideContinuous({ ...ok, maxGapMs: HIDE_GAP_OK_MS + 1 })).toBe(false);
    expect(hideContinuous({ ...ok, reconnected: true })).toBe(false);
    expect(hideContinuous({ ...ok, long: true })).toBe(false);
  });

  it('3초 숨김(수신 계속): 해제·재구독·REST 없음, 숨김 중 체결이 저장소에 반영. 16초면 해제 → 복귀 때 재구독 + REST', async () => {
    const w = bn();
    S.watch({ ex: 'bn', sym: 'HIDEUSDT' }, 'detail', () => {});
    await vi.advanceTimersByTimeAsync(300);
    const T = Date.now();
    w.msg('hideusdt@aggTrade', { e: 'aggTrade', s: 'HIDEUSDT', p: '20', T, a: 1, l: 1 });
    w.msg('hideusdt@ticker', { e: '24hrTicker', s: 'HIDEUSDT', c: '20', E: T, q: '1000', L: 1 });
    refresh.mockClear(); w.sent.length = 0;
    setHidden(true);
    for (let i = 1; i <= 3; i++) { await vi.advanceTimersByTimeAsync(1000); w.msg('hideusdt@aggTrade', { e: 'aggTrade', s: 'HIDEUSDT', p: String(20 + i), T: T + i * 1000, a: 1 + i, l: 1 + i }); }
    setHidden(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(S.hideCont()).toBe(true);
    expect(w.sent.filter((m) => m.method === 'SUBSCRIBE' || m.method === 'UNSUBSCRIBE')).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
    expect(S.get('HIDEUSDT')).toMatchObject({ px: 23, live: true });

    // 16초: 15초가 지나는 순간 해제, 복귀하면 재구독 + 놓친 사이 REST
    setHidden(true);
    for (let i = 0; i < 16; i++) { await vi.advanceTimersByTimeAsync(1000); w.onmessage?.({ data: JSON.stringify({ result: [], id: 1 }) }); }
    expect(w.sent.some((m) => m.method === 'UNSUBSCRIBE' && m.params.includes('hideusdt@aggTrade'))).toBe(true);
    setHidden(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(S.hideCont()).toBe(false);
    expect(subs(w)).toContain('hideusdt@aggTrade');
    expect(refresh).toHaveBeenCalledWith('HIDEUSDT', 1);
  });

  it('15초 안이라도 수신 공백(얼어 있던 페이지)이면 REST로 맞춘다', async () => {
    const w = bn();
    w.msg('hideusdt@aggTrade', { e: 'aggTrade', s: 'HIDEUSDT', p: '30', T: Date.now(), a: 100, l: 100 });
    refresh.mockClear();
    setHidden(true);
    await vi.advanceTimersByTimeAsync(10_000); // 그 사이 메시지 없음(ping 응답도 없음)
    setHidden(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(S.hideCont()).toBe(false);
    expect(refresh).toHaveBeenCalledWith('HIDEUSDT', 1);
  });
});
