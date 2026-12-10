// 접속 세기(src/client/presence.ts) 실제 흐름: 숨긴 채 열린 페이지(백그라운드 탭·미리 렌더링)는 방문으로 세지 않고, 처음 보일 때 센다.
// 내부가 아닌 상태로 보낸 방문·유입은 오늘치 기록(wg:vlog)에 남는다(관리 화면 소급 제외용)
import { describe, it, expect, vi, beforeAll } from 'vitest';

const store = new Map<string, string>();
const hs = new Map<string, ((ev?: unknown) => void)[]>();
const fire = (e: string) => (hs.get(e) ?? []).forEach((f) => f());
const socks: FakeWs[] = [];
class FakeWs {
  static OPEN = 1;
  readyState = 0; sent: { v?: Record<string, unknown>; r?: string; i?: number }[] = []; onopen: (() => void) | null = null; onclose: unknown = null; onerror: unknown = null;
  constructor(public url: string) { socks.push(this); }
  open() { this.readyState = 1; this.onopen?.(); }
  send(s: string) { this.sent.push(JSON.parse(s)); }
  close() { this.readyState = 3; }
}
const doc = { hidden: true, visibilityState: 'hidden', referrer: 'https://m.search.naver.com/x', cookie: '', addEventListener: (e: string, f: () => void) => { hs.set(e, [...(hs.get(e) ?? []), f]); } };

beforeAll(() => {
  vi.stubGlobal('location', { pathname: '/ko/stock/NVDA', host: 'weekendgap.com', hostname: 'weekendgap.com', protocol: 'https:' });
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  const ss = new Map<string, string>();
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => ss.get(k) ?? null, setItem: (k: string, v: string) => void ss.set(k, v) });
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('document', doc);
  vi.stubGlobal('navigator', { webdriver: false });
  vi.stubGlobal('WebSocket', FakeWs);
  vi.stubGlobal('window', { WebSocket: FakeWs, setTimeout, clearTimeout, setInterval: () => 0, clearInterval });
});

describe('화면이 보일 때만 방문', () => {
  it('숨긴 채 열면 방문 신호·방문 기록 없음 → 처음 보일 때 "새로 연 페이지"(유입 포함)로 한 번', async () => {
    const { startPresence } = await import('../src/client/presence');
    startPresence();
    expect(socks).toHaveLength(0); // 숨김: 연결도 하지 않는다
    expect(store.get('wg:vs')).toBeUndefined();
    Object.assign(doc, { hidden: false, visibilityState: 'visible' });
    fire('visibilitychange');
    socks[0].open();
    const vs = socks[0].sent.filter((m) => m.v);
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ i: 0, v: { f: 1, n: 1, nw: 1, k: 'stock', t: 'NVDA', r: 'm.search.naver.com' } });
    // 소급 제외용 오늘 기록: 보낸 신호 그대로 + 시, 탭 첫 연결의 유입 도메인
    const log = JSON.parse(store.get('wg:vlog')!);
    expect(log.v).toEqual([{ ...vs[0].v, h: expect.any(Number) }]);
    expect(log.pr).toEqual(['m.search.naver.com']);
    expect(log.id).toMatch(/^[0-9a-f]{16}$/);
  });
});
