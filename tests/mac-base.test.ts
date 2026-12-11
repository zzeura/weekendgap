// 맥 기준가 계산(scripts/lib/mac-base-run.ts)과 스냅샷 우선순위(src/lib/mac-base.ts). 거래소는 가짜(호출 수만 셈)
import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { runMacBase, macAnyDue, type MacRunIn } from '../scripts/lib/mac-base-run';
import { macDue, pickMac, macItem, saneBase, closesAround, MAC_AFTER_MS, MAC_GAP_MS } from '../src/lib/mac-base';
import { macStale } from '../src/lib/mac-stale';
import { lastClose } from '../src/lib/market';
import { fetchBaseApprox } from '../src/lib/base';

// 2026-12-11(금) 07:40 KST = 12-10(목) 22:40 UTC. 미국 12-10 마감 = 21:00 UTC
const NOW = Date.UTC(2026, 11, 10, 22, 40);
const US = lastClose('US', NOW).close;
const bn = (t: string, mkt: 'US' | 'KR' = 'US', extra: object = {}) => ({ t, mkt, bm: 'bn', venues: [{ ex: 'bn' as const, sym: `${t}USDT` }], ...extra });

function input(o: Partial<MacRunIn> = {}) {
  const base = vi.fn(async (_m: string, v: { sym: string }[], _c: number) => ({ px: 100, src: `bn:last:${v[0].sym}` }));
  const sleep = vi.fn(async () => {});
  const server = vi.fn(async () => ({ fx: { rate: 1400 }, base: {} as Record<string, { px: number; ts: number; kind?: string; fx?: number }> }));
  const inp: MacRunIn = {
    now: NOW, stocks: [bn('AAA'), bn('BBB'), { t: 'HLX', mkt: 'US', bm: 'hl', venues: [{ ex: 'hl', dex: 'xyz', sym: 'xyz:HLX' }] }, bn('OLD')],
    retired: { OLD: '2026-12-01' }, prev: {}, tried: {}, server, base, sleep, gapMs: MAC_GAP_MS, log: () => {}, ...o,
  };
  return { inp, base: inp.base as typeof base, sleep, server: inp.server as typeof server };
}

describe('맥 기준가: 언제 계산하나', () => {
  it('마감 30분 뒤부터, 같은 마감은 1번', () => {
    expect(macDue('US', US + MAC_AFTER_MS - 1)).toBeNull();
    expect(macDue('US', US + MAC_AFTER_MS, undefined)).toBe(US);
    expect(macDue('US', NOW, US)).toBeNull();
    expect(macAnyDue(NOW, { US, KR: lastClose('KR', NOW).close })).toBe(false);
  });
  it('한국은 15:30 마감 30분 뒤(16:00 KST)부터', () => {
    const prevKr = Date.UTC(2026, 11, 10, 6, 30); // 어제(12-10) 마감은 이미 시도
    expect(macDue('KR', Date.UTC(2026, 11, 11, 6, 59), prevKr)).toBeNull(); // 15:59 KST: 오늘 마감 30분 전
    expect(macDue('KR', Date.UTC(2026, 11, 11, 7, 0), prevKr)).toBe(Date.UTC(2026, 11, 11, 6, 30)); // 16:00 KST
  });
});

describe('맥 기준가: 호출', () => {
  it('바이낸스 방식·상장 시장·살아 있는 종목만, 종목당 1회, 0.6초 간격', async () => {
    const { inp, base, sleep } = input({ tried: { KR: lastClose('KR', NOW).close } });
    const r = await runMacBase(inp);
    expect(base.mock.calls.map((c) => c[1][0].sym)).toEqual(['AAAUSDT', 'BBBUSDT']);
    expect(base.mock.calls.every((c) => c[0] === 'US' && c[2] === US)).toBe(true);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(MAC_GAP_MS);
    expect(r.changed).toBe(true);
    expect(r.out.US).toMatchObject({ close: US, date: '2026-12-10', n: 2, items: { AAA: { px: 100, src: 'bn:last:AAAUSDT', fx: 1400 } } });
    expect(r.tried.US).toBe(US);
  });
  it('분당 가중치 5% 미만: 0.6초 간격이면 분당 100회(klines limit 2 = weight 1) < 2400의 5%', () => {
    expect(60_000 / MAC_GAP_MS).toBeLessThan(2400 * 0.05);
  });
  it('서버에 공식·군중 확정 값이 있으면 부르지 않음(대체값은 다시 계산)', async () => {
    const { inp, base } = input({
      tried: { KR: lastClose('KR', NOW).close },
      server: async () => ({ fx: { rate: 1400 }, base: { AAA: { px: 99, ts: US, kind: 'provisional' }, BBB: { px: 101, ts: US, kind: 'fallback', fx: 1390 } } }),
    });
    const r = await runMacBase(inp);
    expect(base.mock.calls.map((c) => c[1][0].sym)).toEqual(['BBBUSDT']);
    expect(r.out.US!.items).toEqual({ BBB: { px: 100, src: 'bn:last:BBBUSDT', fx: 1390 } });
  });
  it('이미 시도한 마감은 부르지 않음, 수동(--now)은 이미 계산한 종목만 빼고', async () => {
    const prev = { US: { close: US, date: '2026-12-10', at: 1, n: 1, items: { AAA: { px: 100, src: 'bn:last:AAAUSDT' } } } };
    const a = input({ prev, tried: { US, KR: lastClose('KR', NOW).close } });
    const r1 = await runMacBase(a.inp);
    expect(a.server).not.toHaveBeenCalled();
    expect(a.base).not.toHaveBeenCalled();
    expect(r1.changed).toBe(false);
    const b = input({ prev, tried: { US, KR: lastClose('KR', NOW).close }, force: true });
    await runMacBase(b.inp);
    expect(b.base.mock.calls.map((c) => c[1][0].sym)).toEqual(['BBBUSDT']);
  });
  it('마감 30분 전이면 수동이어도 부르지 않음', async () => {
    const { inp, base, server } = input({ now: US + 60_000, force: true });
    await runMacBase(inp);
    expect(server).not.toHaveBeenCalled();
    expect(base).not.toHaveBeenCalled();
  });
  it('실패하면 1번만 다시, 그래도 실패하면 건너뜀', async () => {
    let n = 0;
    const { inp, base } = input({
      tried: { KR: lastClose('KR', NOW).close },
      base: vi.fn(async (_m, v) => { if (v[0].sym === 'AAAUSDT') { n++; throw new Error('binance 500'); } return { px: 100, src: 'bn:last:BBBUSDT' }; }),
    });
    const r = await runMacBase(inp);
    expect(n).toBe(2);
    expect(base).toHaveBeenCalledTimes(3);
    expect(Object.keys(r.out.US!.items)).toEqual(['BBB']);
    expect(r.logs[0]).toMatchObject({ failed: 1, done: 1, calls: 3 });
  });
  it('418/429면 즉시 멈추고 해제 시각을 돌려줌(시도 기록은 남김)', async () => {
    const { inp, base } = input({ base: vi.fn(async () => { throw Object.assign(new Error('bn REST paused'), { until: NOW + 999 }); }) });
    const r = await runMacBase(inp);
    expect(base).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ blocked: true, until: NOW + 999, changed: false });
    expect(r.tried.US).toBe(US);
  });
  it('전부 네트워크 실패면 시도 기록을 남기지 않음(다음 실행에 다시)', async () => {
    const { inp } = input({ base: vi.fn(async () => { throw new Error('fetch failed'); }), tried: { KR: lastClose('KR', NOW).close } });
    const r = await runMacBase(inp);
    expect(r.unreachable).toBe(true);
    expect(r.tried.US).toBeUndefined();
  });
  it('/api/base를 못 읽으면 바이낸스를 부르지 않음', async () => {
    const { inp, base } = input({ server: async () => { throw new Error('offline'); } });
    const r = await runMacBase(inp);
    expect(base).not.toHaveBeenCalled();
    expect(r.unreachable).toBe(true);
  });
  it('직전 값과 30% 넘게 다르면 기록 안 함', async () => {
    const { inp } = input({ tried: { KR: lastClose('KR', NOW).close }, server: async () => ({ fx: { rate: 1400 }, base: { AAA: { px: 50, ts: US - 86_400_000, kind: 'provisional' } } }) });
    const r = await runMacBase(inp);
    expect(Object.keys(r.out.US!.items)).toEqual(['BBB']);
    expect(r.logs[0].rejected).toBe(1);
    expect(saneBase(129.9, 100)).toBe(true);
    expect(saneBase(131, 100)).toBe(false);
    expect(saneBase(5, null)).toBe(true);
  });
  it('계산 함수는 브라우저와 같은 fetchBaseApprox(bm=bn)를 그대로 씀', () => {
    const src = fs.readFileSync('scripts/mac-base.ts', 'utf8');
    expect(src).toContain("fetchBaseApprox(mkt, 'bn', venues, close)");
    expect(fs.readFileSync('src/client/base-est.ts', 'utf8')).toContain('fetchBaseApprox(mkt, bm, venues, closeTs, hlPost)');
    expect(typeof fetchBaseApprox).toBe('function');
  });
});

describe('스냅샷 우선순위: 공식 > 군중 확정 > 맥 > 그 밖', () => {
  const mi = { px: 100, src: 'bn:last:AAAUSDT', fx: 1400 };
  it('맥 값이 없으면 원래 순서(null)', () => expect(pickMac({ px: 1, ts: US, kind: 'fallback' }, null)).toBeNull());
  it('대체값보다 맥', () => expect(pickMac({ px: 99, ts: US, kind: 'fallback', fx: 1 }, mi)).toEqual({ px: 100, kind: 'mac', src: 'mac:bn:last:AAAUSDT', fx: 1400 }));
  it('군중 확정이 맥보다 먼저', () => expect(pickMac({ px: 99, ts: US, kind: 'provisional', src: 'crowd:bn:last:AAAUSDT' }, mi)).toMatchObject({ px: 99, kind: 'provisional' }));
  it('같은 마감의 맥 값만', () => {
    const mac = { US: { close: US, date: '', at: 0, n: 1, items: { AAA: mi } } };
    expect(macItem(mac, 'AAA', 'US', US)).toBe(mi);
    expect(macItem(mac, 'AAA', 'US', US + 1)).toBeNull();
    expect(macItem(mac, 'AAA', 'KR', US)).toBeNull();
  });
  it('빌드 스크립트가 공식 다음에 pickMac을 씀', () => {
    const s = fs.readFileSync('scripts/build-snapshot.ts', 'utf8');
    expect(s).toMatch(/d\?\.kind === 'official' \? null : pickMac\(d, macItem\(mac, s\.t, lst, close\)\)/);
  });
});

describe('관리 화면 경고(미국 기준가 계산(맥))', () => {
  const cl = closesAround('US', NOW);
  it('빌드가 넘기는 마감 목록: 휴장 반영, 직전 마감 포함', () => {
    expect(cl).toContain(US);
    expect(cl.every((x, i) => i === 0 || x > cl[i - 1])).toBe(true);
    expect(cl).not.toContain(Date.UTC(2026, 11, 25, 21, 0)); // 크리스마스 휴장
  });
  it('직전 미국 마감 4시간 뒤에도 그 마감 값이 없으면 경고', () => {
    expect(macStale({ close: US }, cl, US + 5 * 3_600_000)).toBe(false);
    expect(macStale({ close: US - 86_400_000 }, cl, US + 3 * 3_600_000)).toBe(false);
    expect(macStale({ close: US - 86_400_000 }, cl, US + 5 * 3_600_000)).toBe(true);
    expect(macStale(undefined, cl, US + 5 * 3_600_000)).toBe(true);
    expect(macStale({ close: US }, cl, US + 3 * 86_400_000 + 5 * 3_600_000)).toBe(true); // 다음 거래일(월) 마감까지 지남
  });
});
