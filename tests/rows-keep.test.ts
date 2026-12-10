// 목록 행 가격을 잃지 않는다: 화면 밖 → 안(구독 해제 후 재구독), 다시 그린 행, REST를 받은 뒤(60초 지나서도) 새로 마운트된 행
import { describe, it, expect, vi, beforeAll } from 'vitest';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
let tpCalls = 0;
const fetchMock = vi.fn(async (u: unknown) => {
  if (String(u).includes('/fapi/v1/ticker/price')) {
    tpCalls++;
    return new Response(JSON.stringify([{ symbol: 'QAUSDT', price: '10', time: 1 }, { symbol: 'QBUSDT', price: '20', time: 1 }]), { status: 200 });
  }
  return new Response('null', { status: 404 }); // /api/base 등
});
class DeadWs { readyState = 0; send() {} close() {} addEventListener() {} } // 체결 없음: 아무 메시지도 오지 않는다

// 아주 작은 가짜 DOM: 행 = [data-t] 요소, 안에 .px(.c-usd/.c-krw)·.chg
function row(t: string) {
  const cu = { textContent: '' }, ck = { textContent: '' };
  const px = { classList: cls(['sk']), querySelectorAll: () => [cu, ck] };
  const chg = { textContent: '', className: 'chg sk' };
  return { dataset: { t }, isConnected: true, classList: cls([]), cu, px, querySelector: (s: string) => (s === '.px' ? px : s === '.chg' ? chg : null) };
}
function cls(init: string[]) {
  const s = new Set(init);
  return { contains: (c: string) => s.has(c), add: (c: string) => void s.add(c), remove: (...c: string[]) => c.forEach((x) => s.delete(x)) };
}
let els: ReturnType<typeof row>[] = [];
// 관찰자가 여럿(화면 근처·지금 보임)이어도 모두에게 알린다(실제 브라우저처럼)
const ios: ((es: { isIntersecting: boolean; target: unknown }[]) => void)[] = [];
const see = (el: unknown, on: boolean) => ios.forEach((f) => f([{ isIntersecting: on, target: el }]));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

beforeAll(() => {
  vi.stubGlobal('document', {
    hidden: false, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true }, getElementById: () => null,
    querySelectorAll: (q: string) => { const t = q.match(/^\[data-t="([^"]+)"\]:not\(button\)$/)?.[1]; return t ? els.filter((e) => e.dataset.t === t && e.isConnected) : []; },
  });
  vi.stubGlobal('window', Object.assign(globalThis, { addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('WebSocket', DeadWs);
  vi.stubGlobal('localStorage', mem());
  vi.stubGlobal('sessionStorage', mem());
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
  vi.stubGlobal('IntersectionObserver', class { constructor(cb: (typeof ios)[number]) { ios.push(cb); } observe() {} unobserve() {} disconnect() {} });
});

describe('목록 행 가격 유지(체결이 전혀 없는 종목)', () => {
  it('화면 밖으로 나가 구독이 풀렸다가 돌아와도, 다시 그린 행이어도 저장소 값으로 바로 그린다', async () => {
    const { startRows } = await import('../src/client/rows');
    const q = { QA: ['QA', 'US', 'stock', null, null, 'bn:QAUSDT', '', 0, 0, '', 0], QB: ['QB', 'US', 'stock', null, null, 'bn:QBUSDT', '', 0, 0, '', 0] };
    const a = row('QA');
    els = [a];
    const rows = startRows({ fx: 1400, q } as any, () => els as any);
    see(a, true);
    await tick(20);
    expect(a.cu.textContent).toContain('10');
    expect(a.px.classList.contains('sk')).toBe(false);
    expect(tpCalls).toBe(1);

    // 화면 밖 → 구독 해제(250ms 묶음 뒤) → 다시 안: 받은 값 그대로
    see(a, false);
    await tick(300);
    see(a, true);
    expect(a.cu.textContent).toContain('10');

    // 탭 전환 등으로 행을 새로 그림: 새 요소(스켈레톤)가 들어오면 바로 같은 값
    a.isConnected = false;
    const a2 = row('QA');
    els = [a2];
    rows.rescan();
    see(a2, true);
    expect(a2.cu.textContent).toContain('10');
    expect(a2.px.classList.contains('sk')).toBe(false);

    // REST를 받은 지 60초가 지난 뒤 새로 마운트된 행(체결 없음): 한 번 더 받아서 채운다
    const now = Date.now();
    const spy = vi.spyOn(Date, 'now').mockReturnValue(now + 61_000);
    const b = row('QB');
    els = [a2, b];
    rows.rescan();
    see(b, true);
    await tick(300);
    expect(b.cu.textContent).toContain('20');
    expect(tpCalls).toBe(2);
    spy.mockRestore();
    rows.dispose();
  });
});
