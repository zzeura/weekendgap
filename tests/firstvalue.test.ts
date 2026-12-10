// 체결이 전혀 없는 종목: 첫 값은 REST ticker/price(전 종목 1회)로 채워지고, 스파크라인 캔들이 실패해도 빈 회색 박스 대신 기준선만
import { describe, it, expect, vi, beforeAll } from 'vitest';

vi.mock('../src/client/candles', async (orig) => ({
  ...(await orig<typeof import('../src/client/candles')>()),
  getCandles: () => Promise.reject(new Error('network')),
  cachedCandles: () => null,
}));

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const fetchMock = vi.fn(async (u: unknown) => String(u).includes('/ticker/24hr') ? new Response(JSON.stringify(
  { symbol: 'DETAILUSDT', lastPrice: '31.07', quoteVolume: '5000000', closeTime: 1_700_000_000_500 }), { status: 200 })
  : String(u).includes('/aggTrades?symbol=DETAILUSDT&limit=100') ? new Response(JSON.stringify([{ a: 5, p: '31.00', q: '1', f: 5, l: 6, T: 1_700_000_000_300, m: true }, { a: 6, p: '31.05', q: '2', f: 7, l: 7, T: 1_700_000_000_400, m: false }]), { status: 200 })
  : new Response(JSON.stringify([
  { symbol: 'QUIETUSDT', price: '12.50', time: 1_700_000_000_000 },
  { symbol: 'OTHERUSDT', price: '3.00', time: 1_700_000_000_000 },
]), { status: 200 }));
// 소켓은 열리지도 메시지를 보내지도 않는다(체결 없음)
class DeadWs { readyState = 0; onopen = null; onmessage = null; onclose = null; onerror = null; send() {} close() {} addEventListener() {} }
const els: any[] = [];
let ioCb: ((es: any[]) => void) | null = null;

beforeAll(() => {
  const doc = { hidden: false, visibilityState: 'visible', addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; }, querySelectorAll: () => els, getElementById: () => null };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', Object.assign(globalThis, { addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('WebSocket', DeadWs);
  vi.stubGlobal('localStorage', mem());
  vi.stubGlobal('sessionStorage', mem());
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
  vi.stubGlobal('IntersectionObserver', class { constructor(cb: any) { ioCb = cb; } observe() {} disconnect() {} });
});

describe('Binance 첫 값(체결 없는 종목)', () => {
  it('체결 스트림이 아무것도 안 보내도 REST 최근 체결가로 바로 채워지고, 60초 안에는 다시 부르지 않는다', async () => {
    const st = await import('../src/client/store');
    const cb = vi.fn();
    st.watch({ ex: 'bn', sym: 'QUIETUSDT' }, 'row', cb);
    const seed = await st.seedBn();
    const v = st.get('QUIETUSDT');
    expect(v?.px).toBe(12.5);
    expect(v?.kind).toBe('rest');
    expect(v?.tt).toBe(0); // REST 시각은 체결 시각으로 쓰지 않는다(실제 aggTrade를 받기 전엔 시각 숨김)
    expect(cb).toHaveBeenCalledWith('QUIETUSDT');
    expect(seed?.get('OTHERUSDT')?.[0]).toBe(3); // 화면 밖 종목도 결과에(움직인 종목 순위용)
    await st.seedBn();
    st.watch({ ex: 'bn', sym: 'OTHERUSDT' }, 'row');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe('https://fapi.binance.com/fapi/v1/ticker/price');
  });
});

describe('종목 상세 첫 값 + 거래대금(체결 없는 종목)', () => {
  it('종목 상세: ticker/24hr는 24h 거래대금만, 가격·체결 시각은 aggTrades?limit=100의 최신 1건 한 쌍', async () => {
    const st = await import('../src/client/store');
    st.watch({ ex: 'bn', sym: 'DETAILUSDT' }, 'detail', () => {});
    const m = await import('../src/client/seed24');
    await m.seed24('DETAILUSDT');
    expect(st.last('DETAILUSDT')?.vol).toBe(5_000_000);
    expect(st.get('DETAILUSDT')).toBeNull(); // lastPrice(통계 시각)는 대표 가격이 아니다
    await m.seedLast('DETAILUSDT');
    const v = st.get('DETAILUSDT');
    expect(v?.px).toBe(31.05);
    expect(v?.tt).toBe(1_700_000_000_400);
    const calls = fetchMock.mock.calls.map((c) => String((c as unknown[])[0]));
    expect(calls.filter((u) => u.includes('/ticker/24hr'))).toEqual(['https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=DETAILUSDT']);
  });
});

describe('관심종목 스파크라인', () => {
  it('캔들 요청이 실패하면 스켈레톤 대신 기준선만 그린다', async () => {
    const el = { dataset: { t: 'AAA' }, innerHTML: '', classList: { removed: [] as string[], remove(c: string) { this.removed.push(c); } } };
    els.push(el);
    const m = await import('../src/client/wl-spark');
    m.startWlSpark(() => ({ v: { ex: 'bn', sym: 'AAAUSDT' }, baseTs: 1, base: 10, dir: 'flat' }));
    ioCb!([{ isIntersecting: true, target: el }]);
    await new Promise((r) => setTimeout(r, 20));
    expect(el.innerHTML).toBe(m.BASE_ONLY);
    expect(el.innerHTML).toContain('<line');
    expect(el.innerHTML).not.toContain('polyline');
    expect(el.classList.removed).toContain('sk');
  });
});
