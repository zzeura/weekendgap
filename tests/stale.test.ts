// 놓친 사이 맞추기: 구독 해제 중 가격이 바뀐 종목이 다시 보이면 REST 재조회 값으로, 숨김 탭은 구독 해제(수신 없음) → 복귀 시 재구독 + 최신 값.
// 차트 다시 그리기는 250ms당 최대 1회
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { throttle } from '../src/lib/throttle';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
let restPx = '10', restT = 1;
const fetchMock = vi.fn(async () => new Response(JSON.stringify([{ symbol: 'QAUSDT', price: restPx, time: restT }]), { status: 200 }));
const sent: any[] = [], urls: string[] = [];
let ws: FakeWs | null = null;
class FakeWs {
  readyState = 0; onopen: any = null; onmessage: any = null; onclose: any = null;
  constructor(public url: string) { ws = this; urls.push(url); setTimeout(() => { this.readyState = 1; this.onopen?.({}); }, 0); }
  send(s: string) { const m = JSON.parse(s); sent.push(m); setTimeout(() => this.onmessage?.({ data: JSON.stringify({ id: m.id, result: null }) }), 0); }
  close() { this.readyState = 3; this.onclose?.({}); }
}
const hs = new Map<string, Set<() => void>>();
const doc = {
  hidden: false,
  addEventListener: (e: string, f: () => void) => { if (!hs.has(e)) hs.set(e, new Set()); hs.get(e)!.add(f); },
  removeEventListener() {}, dispatchEvent() { return true; }, querySelectorAll: () => [], getElementById: () => null,
};
const setHidden = (h: boolean) => { doc.hidden = h; hs.get('visibilitychange')?.forEach((f) => f()); };
const mini = (c: number, E: number) => ws!.onmessage({ data: JSON.stringify({ stream: 'qausdt@miniTicker', data: { e: '24hrMiniTicker', s: 'QAUSDT', c: String(c), E, q: '1' } }) });

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', Object.assign(globalThis, { addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('WebSocket', FakeWs);
  vi.stubGlobal('localStorage', mem());
  vi.stubGlobal('sessionStorage', mem());
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
});

describe('놓친 사이 맞추기(Binance 목록 행)', () => {
  it('구독 해제 중 가격이 바뀐 종목이 다시 보이면 REST 재조회 값으로 갱신(응답 전까지 기존 값 유지)', async () => {
    const st = await import('../src/client/store');
    let off = st.watch({ ex: 'bn', sym: 'QAUSDT' }, 'row', () => {});
    await vi.advanceTimersByTimeAsync(300);
    expect(st.get('QAUSDT')?.px).toBe(10);
    mini(11, 1000);
    expect(st.get('QAUSDT')?.px).toBe(11);
    off();
    await vi.advanceTimersByTimeAsync(10_500); // 해제(10초 뒤) → UNSUBSCRIBE
    expect(sent.some((m) => m.method === 'UNSUBSCRIBE' && m.params.includes('qausdt@miniTicker'))).toBe(true);
    restPx = '15'; restT = 50_000; // 해제 중 체결
    await vi.advanceTimersByTimeAsync(60_000); // 60초 캐시가 지남
    const calls = fetchMock.mock.calls.length;
    off = st.watch({ ex: 'bn', sym: 'QAUSDT' }, 'row', () => {});
    const v0 = st.last('QAUSDT')!; // (소켓이 유휴로 닫혔다 다시 여는 중일 수 있어 last: 화면은 기존 값을 흐리게 유지)
    expect(v0.px).toBe(11); // 응답 전에는 기존 값
    expect(st.isOld(v0)).toBe(true); // 60초 넘음 → 흐리게
    await vi.advanceTimersByTimeAsync(300);
    expect(fetchMock.mock.calls.length).toBe(calls + 1); // 재조회 1회
    const v = st.get('QAUSDT')!;
    expect(v.px).toBe(15);
    expect(st.isOld(v)).toBe(false);

    // ── 숨김: 15초 동안은 구독 유지(짧은 숨김), 지나면 구독 해제(수신 자체 중단), 해제 뒤 메시지는 반영 안 됨
    sent.length = 0;
    setHidden(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(sent.some((m) => m.method === 'UNSUBSCRIBE')).toBe(false);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(sent.some((m) => m.method === 'UNSUBSCRIBE' && m.params.includes('qausdt@miniTicker'))).toBe(true);
    mini(99, 999_999);
    expect(st.last('QAUSDT')?.px).toBe(15);
    // ── 복귀: 즉시 재구독 + REST로 최신 값
    restPx = '16'; restT = 200_000;
    await vi.advanceTimersByTimeAsync(61_000);
    sent.length = 0; urls.length = 0;
    setHidden(false);
    await vi.advanceTimersByTimeAsync(1_500);
    // 유휴로 닫혔던 소켓을 바로 다시 열어(주소에 구독 포함) 또는 열린 소켓에 SUBSCRIBE로 재구독
    expect(urls.some((u) => u.includes('qausdt@miniTicker')) || sent.some((m) => m.method === 'SUBSCRIBE' && m.params.includes('qausdt@miniTicker'))).toBe(true);
    expect(st.get('QAUSDT')?.px).toBe(16);
    off();
  });
});

describe('차트 다시 그리기 제한', () => {
  it('체결이 몰려도 250ms당 최대 1회', async () => {
    const f = vi.fn();
    const d = throttle(f, 250);
    for (let i = 0; i < 100; i++) { d(); await vi.advanceTimersByTimeAsync(10); } // 1초 동안 100번
    await vi.advanceTimersByTimeAsync(250);
    expect(f.mock.calls.length).toBeLessThanOrEqual(5);
    expect(f.mock.calls.length).toBeGreaterThanOrEqual(4);
  });
});
