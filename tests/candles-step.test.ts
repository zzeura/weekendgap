// 스파크라인 봉 간격: 구간(직전 정규장 마감 → 지금) 길이에 맞춰 점이 대략 20~98개, 5개 미만이면 기준선만
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { pickStep, cacheTtl, MIN_PTS } from '../src/client/candles';
import { BASE_ONLY, rebin } from '../src/client/wl-spark';

const M = 60_000;
const CLOSE = Date.UTC(2026, 11, 10, 6, 30); // 한국장 마감 15:30 KST

describe('pickStep: 구간 길이별 간격(경계값)', () => {
  const at = (min: number) => pickStep(CLOSE, CLOSE + min * M);
  it('97분 이하 1분, 98분부터 5분', () => {
    expect(at(0)).toMatchObject({ iv: '1m', n: 1 });
    expect(at(4)).toMatchObject({ iv: '1m', n: 5 });
    expect(at(97)).toMatchObject({ iv: '1m', n: 98 });
    expect(at(97.99)).toMatchObject({ iv: '1m', n: 98 });
    expect(at(98)).toMatchObject({ iv: '5m', n: 20 });
  });
  it('8시간 5분 미만 5분, 그 뒤 15분 → 30분', () => {
    expect(at(489.99)).toMatchObject({ iv: '5m', n: 98 });
    expect(at(490)).toMatchObject({ iv: '15m', n: 33 });
    expect(at(1469.99)).toMatchObject({ iv: '15m', n: 98 });
    expect(at(1470)).toMatchObject({ iv: '30m', n: 50 });
  });
  it('기준 시각이 봉 경계가 아니어도 점(= limit - 1)은 98개 이하', () => {
    for (let off = 0; off < 60; off += 7) for (let min = 1; min < 6000; min += 13) {
      const r = pickStep(CLOSE + off * 1000 + 13 * M, CLOSE + off * 1000 + 13 * M + min * M);
      expect(r.n).toBeLessThanOrEqual(98);
      if (min >= 120) expect(r.n).toBeGreaterThanOrEqual(20);
    }
  });
  it('캐시 유효 시간: 1m 2분 · 5m 5분 · 15m 이상 15분', () => {
    expect(cacheTtl(M)).toBe(2 * M);
    expect(cacheTtl(5 * M)).toBe(5 * M);
    expect(cacheTtl(15 * M)).toBe(15 * M);
    expect(cacheTtl(4 * 60 * M)).toBe(15 * M);
  });
  it('rebin: 간격 2배, 출발점 유지, 각 구간 마지막 값', () => {
    const d = { t0: 0, step: M, px: [10, 1, 2, 3, 4, 5, 6] };
    rebin(d);
    expect(d).toEqual({ t0: 0, step: 2 * M, px: [10, 3, 5, 6] });
  });
});

// ── 가짜 klines 응답으로 홈 스파크라인을 끝까지 돌려 본다(요청 횟수·점 개수)
const IV: Record<string, number> = { '1m': 1, '5m': 5, '15m': 15, '30m': 30, '1h': 60 };
const calls: string[] = [];
const fetchMock = vi.fn(async (u: unknown) => {
  const url = new URL(String(u));
  calls.push(url.search);
  const s = IV[url.searchParams.get('interval')!] * M, st = Number(url.searchParams.get('startTime')), et = Number(url.searchParams.get('endTime'));
  const lim = Number(url.searchParams.get('limit'));
  const out: unknown[] = [];
  for (let t = st; t <= et && out.length < lim; t += s) out.push([t, '1', '1', '1', String(100 + out.length), '1']);
  return new Response(JSON.stringify(out), { status: 200 });
});
type El = { dataset: { t: string }; innerHTML: string; isConnected: boolean; classList: { has: boolean; contains: () => boolean; remove: () => void } };
const els: El[] = [];
let ioCb: ((es: unknown[]) => void) | null = null;
const mem = () => { const m = new Map<string, string>(); return { get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

beforeAll(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { querySelectorAll: (q: string) => els.filter((e) => q.includes(`"${e.dataset.t}"`)) });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('localStorage', mem());
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('IntersectionObserver', class { constructor(cb: (es: unknown[]) => void) { ioCb = cb; } observe() {} disconnect() {} });
});
afterAll(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
beforeEach(() => { calls.length = 0; els.length = 0; });

const pts = (h: string) => (h.match(/points="([^"]*)"/)?.[1].split(' ').length ?? 0);
async function run(sym: string, afterMin: number) {
  vi.setSystemTime(CLOSE + afterMin * M);
  const el: El = { dataset: { t: sym }, innerHTML: '', isConnected: true, classList: { has: true, contains() { return this.has; }, remove() { this.has = false; } } };
  els.push(el);
  const { startWlSpark } = await import('../src/client/wl-spark');
  const sp = startWlSpark(() => ({ v: { ex: 'bn', sym }, baseTs: CLOSE, base: 100, dir: 'up' }));
  ioCb!([{ isIntersecting: true, target: el }]);
  await vi.advanceTimersByTimeAsync(1000);
  return { el, sp };
}

describe('시점별 스파크라인(가짜 응답): 점 개수·요청 횟수', () => {
  it.each([
    ['마감 5분 뒤', 5, '1m', 6],
    ['마감 30분 뒤', 30, '1m', 31],
    ['마감 3시간 뒤', 180, '5m', 37],
    ['주말 40시간 뒤', 40 * 60, '30m', 81],
  ])('%s', async (_n, min, iv, n) => {
    const { el, sp } = await run(`S${min}USDT`, min);
    expect(calls.length).toBe(1);
    expect(calls[0]).toContain(`interval=${iv}`);
    expect(Number(new URLSearchParams(calls[0]).get('limit'))).toBeLessThanOrEqual(99);
    expect(pts(el.innerHTML)).toBe(n);
    // 같은 페이지의 실시간 틱은 요청 없이 끝점만 잇는다
    sp.tick(`S${min}USDT`, 123);
    expect(calls.length).toBe(1);
    sp.dispose();
  });

  it('마감 2분 뒤: 요청하지 않고 기준선만, 점 5개가 되는 시각에 1회 요청해 선', async () => {
    const { el, sp } = await run('EARLYUSDT', 2);
    expect(calls.length).toBe(0);
    expect(el.innerHTML).toBe(BASE_ONLY);
    await vi.advanceTimersByTimeAsync((MIN_PTS - 1 - 2) * M);
    expect(calls.length).toBe(1);
    expect(pts(el.innerHTML)).toBe(MIN_PTS);
    sp.dispose();
  });

  it('캐시: 1분 캔들은 2분 동안 다시 요청하지 않음, 지나면 다시', async () => {
    const a = await run('CACHEUSDT', 30);
    a.sp.dispose();
    expect(calls.length).toBe(1);
    const b = await run('CACHEUSDT', 31);
    expect(calls.length).toBe(1);
    expect(pts(b.el.innerHTML)).toBe(31);
    b.sp.dispose();
    await run('CACHEUSDT', 33);
    expect(calls.length).toBe(2);
  });
});
