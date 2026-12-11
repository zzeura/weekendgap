// 홈 인기 탭 아래 줄(5~8번째) 스파크라인은 화면에 보일 때만 캔들을 부르는지, 지수 타일 아래 상승·하락 수 계산(src/lib/updown.ts)
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import { upDown } from '../src/lib/updown';

const getCandles = vi.fn(async (_v: { sym: string }) => ({ t0: 0, step: 60_000, px: [1, 2, 3, 4, 5, 6], src: 'bn' }));
vi.mock('../src/client/candles', () => ({
  getCandles, cachedCandles: () => null, MIN_PTS: 5,
  pickStep: () => ({ iv: '5m', step: 300_000, t0: 0, n: 50 }),
}));
vi.mock('../src/lib/exrest', () => ({ blockedUntil: () => 0 }));

describe('인기 탭 스파크라인: 보이는 줄만 캔들 요청', () => {
  let cb: (es: { target: unknown; isIntersecting: boolean }[]) => void = () => {};
  const g = globalThis as Record<string, unknown>;
  const saved = { document: g.document, window: g.window, IntersectionObserver: g.IntersectionObserver };
  const els = Array.from({ length: 8 }, (_, i) => ({ dataset: { t: `T${i + 1}` }, innerHTML: '', isConnected: true, classList: { remove() {}, contains: () => false } }));
  beforeEach(() => {
    vi.useFakeTimers();
    getCandles.mockClear();
    g.window = globalThis;
    g.document = { querySelectorAll: (s: string) => (s === '.wsp[data-t]' ? els : els.filter((e) => s.includes(`"${e.dataset.t}"`))) };
    g.IntersectionObserver = class { constructor(f: typeof cb) { cb = f; } observe() {} disconnect() {} };
  });
  afterEach(() => { vi.useRealTimers(); Object.assign(g, saved); });
  it('첫 화면에 보이는 4줄만 → 4건, 스크롤로 5~8번째가 보이면 줄당 1건 더', async () => {
    const { startWlSpark } = await import('../src/client/wl-spark');
    startWlSpark((t) => ({ v: { ex: 'bn', sym: t }, baseTs: 1, base: 1, dir: 'flat' }));
    cb(els.slice(0, 4).map((target) => ({ target, isIntersecting: true })));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(getCandles.mock.calls.map((c) => c[0].sym)).toEqual(['T1', 'T2', 'T3', 'T4']);
    cb([...els.slice(0, 4).map((target) => ({ target, isIntersecting: false })), ...els.slice(4).map((target) => ({ target, isIntersecting: true }))]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(getCandles).toHaveBeenCalledTimes(8); // 이미 받은 위 4줄은 다시 부르지 않음
  });
});

describe('상승·하락 수(진입 시점, 새 요청 없음)', () => {
  const q: Record<string, unknown[]> = {
    A: ['A', 'US', 'stock', 0, 0, 'bn:AUSDT', '', 0, 0],
    B: ['B', 'US', 'stock', 0, 0, 'bn:BUSDT', '', 0, 0],
    C: ['C', 'KR', 'stock', 0, 0, 'bn:CUSDT', '', 0, 0], // 기준가 없음
    D: ['D', 'US', 'etf', 0, 0, 'bn:DUSDT', '', 0, 1], // 레버리지
    E: ['E', 'US', 'index', 0, 0, 'bn:EUSDT', '', 0, 0], // 지수
    F: ['F', 'US', 'stock', 0, 0, 'hl:xyz:F', 'bn:FUSDT', 0, 0], // 메인이 하이퍼리퀴드: 거래소 섞지 않음
    G: ['G', 'US', 'stock', 0, 0, 'bn:GUSDT', '', 0, 0], // 첫 값 없음
    H: ['H', 'US', 'stock', 0, 0, 'bn:HUSDT', '', 0, 0], // 보합
  };
  const px: Record<string, number> = { AUSDT: 11, BUSDT: 9, CUSDT: 5, DUSDT: 5, EUSDT: 5, FUSDT: 5, HUSDT: 10 };
  const base: Record<string, number> = { A: 10, B: 10, D: 4, E: 4, F: 4, G: 4, H: 10 };
  const dir = (t: string, p: number) => (base[t] ? (p > base[t] ? 'up' : p < base[t] ? 'down' : 'flat') : null);
  it('기준가·첫 값이 없는 종목, 지수·레버리지, 메인이 Binance가 아닌 종목은 세지 않고, 분모 = 실제로 센 수', () => {
    expect(upDown(q, (s) => px[s], dir)).toEqual([3, 1, 1]); // A 상승 · B 하락 · H 보합
  });
  it('첫 값이 하나도 없으면 0개(화면은 종목 수만)', () => expect(upDown(q, () => undefined, dir)[0]).toBe(0));
});

describe('홈 요약 줄', () => {
  const home = fs.readFileSync('src/components/HomePage.astro', 'utf8'), js = fs.readFileSync('src/client/home.ts', 'utf8');
  it('빌드 스냅샷 값은 빈 틀(sk) 안에만: 화면 숫자는 진입 시점 값, 못 받으면 종목 수만', () => {
    expect(home).toContain('<p class="ixs num" id="ixs" aria-busy="true"');
    expect(home).toContain('data-n={c.home.summaryN(fut.length)}><span class="sk">{c.home.summary(fut.length, up, down)}</span>');
    expect(fs.readFileSync('src/client/home-sum.ts', 'utf8')).toContain('show(sm.dataset.n!)'); // 6초 안에 첫 값이 없거나 실패
    expect(js).toContain("import('./home-sum')");
  });
  it('ⓘ 설명(지수 3개·레버리지/인버스 ETF를 세지 않는 이유)', () => expect(home).toContain('data-tip="sum"'));
});

describe('ⓘ 설명: 바이낸스 방식 종목 기준가는 장 마감 뒤 한 번에 계산(맥), 그 전엔 브라우저 계산', () => {
  it('한국어·영문 모두', async () => {
    const { TERMS } = await import('../src/lib/terms');
    expect(TERMS.ko.sum.desc).toContain('장이 끝나면 한 번에 계산해 넣어요');
    expect(TERMS.ko.sum.desc).toContain('방문자 브라우저의 계산이 모일 때까지 빠져서');
    expect(TERMS.en.sum.desc).toContain('computed in one batch after the close');
    expect(TERMS.en.sum.desc).toContain('visitors’ browsers confirm it');
  });
});
