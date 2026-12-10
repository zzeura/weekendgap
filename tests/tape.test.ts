// "실시간 거래" 카드: 체결 버퍼(8줄·최신순·ID 중복 제거), 최근 5분 집계(경계·10건 미만 숨김), Hyperliquid 체결 파싱
import { describe, it, expect } from 'vitest';
import { Tape, bnTr, hlTrades, ROWS, WIN_MS, type Tr } from '../src/lib/tape';

const T0 = 1_700_000_000_000;
const tr = (id: number, t: number, buy = true, px = 10, q = 1): Tr => ({ id, px, q, t, buy });

describe('체결 버퍼', () => {
  it('8줄 유지·최신이 위', () => {
    const x = new Tape(T0);
    x.add(Array.from({ length: 12 }, (_, i) => tr(i + 1, T0 + i * 1000)), T0 + 20_000);
    expect(x.rows).toHaveLength(ROWS);
    expect(x.rows.map((r) => r.id)).toEqual([12, 11, 10, 9, 8, 7, 6, 5]);
    // 순서가 섞여 와도 시각 순(같은 시각이면 ID 큰 쪽이 위)
    x.add([tr(14, T0 + 30_000), tr(13, T0 + 30_000)], T0 + 31_000);
    expect(x.rows.slice(0, 3).map((r) => r.id)).toEqual([14, 13, 12]);
  });

  it('같은 체결 ID는 한 번만(REST 묶음과 스트림이 겹쳐도)', () => {
    const x = new Tape(T0);
    const now = T0 + 10_000;
    expect(x.add([tr(5, T0 + 5000), tr(6, T0 + 6000)], now)).toBe(true);
    expect(x.rest([tr(4, T0 + 4000), tr(5, T0 + 5000), tr(6, T0 + 6000)], now)).toBe(false); // 맨 윗줄 그대로
    expect(x.rows.map((r) => r.id)).toEqual([6, 5, 4]);
    expect(x.agg(now).n).toBe(3);
    x.add([tr(6, T0 + 6000)], now);
    expect(x.rows).toHaveLength(3);
  });

  it('Binance aggTrade: m=false가 매수 체결, ID = 집계 체결 ID a', () => {
    expect(bnTr({ a: 26129, p: '31.41', q: '2.5', T: T0, m: false })).toEqual({ id: 26129, px: 31.41, q: 2.5, t: T0, buy: true });
    expect(bnTr({ a: 1, p: '31.41', q: '1', T: T0, m: true }).buy).toBe(false);
  });
});

describe('최근 5분 집계', () => {
  it('5분 경계: now − t가 5분 미만만 센다', () => {
    const now = T0 + WIN_MS + 1000;
    const x = new Tape(T0 - 1);
    x.add([tr(1, now - WIN_MS), tr(2, now - WIN_MS + 1), tr(3, now - 1000)], now);
    expect(x.agg(now).n).toBe(2);
    expect(x.agg(now + 1).n).toBe(1); // 1ms 뒤 2번도 빠진다
    expect(x.rows).toHaveLength(3); // 목록은 5분과 무관
  });

  it('거래대금(가격×수량) 기준 비중, 10건 미만이면 숨김', () => {
    const x = new Tape(T0);
    const now = T0 + 60_000;
    // 매수 9건 × $10, 매도 1건 × $60 → 매수 60%
    x.add([...Array.from({ length: 9 }, (_, i) => tr(i + 1, T0 + i * 100, true, 10, 1)), tr(10, T0 + 5000, false, 20, 3)], now - 1);
    const a = x.agg(now);
    expect(a).toMatchObject({ n: 10, vol: 150, buyPct: 60, sellPct: 40, show: true });
    const y = new Tape(T0);
    y.add(Array.from({ length: 9 }, (_, i) => tr(i + 1, T0 + i)), now);
    expect(y.agg(now).show).toBe(false);
  });

  it('놓친 사이 뒤에는 그때부터 다시 세고, REST 묶음이 오면 그 가장 오래된 체결부터 센다', () => {
    const x = new Tape(T0);
    x.add([tr(1, T0 + 1000), tr(2, T0 + 2000)], T0 + 3000);
    x.gap(T0 + 10_000);
    expect(x.agg(T0 + 11_000).n).toBe(0);
    x.add([tr(3, T0 + 9_000)], T0 + 11_000); // 놓친 사이(from 이전) 체결: 목록엔, 집계엔 안 넣음
    expect(x.agg(T0 + 11_000).n).toBe(0);
    x.rest([tr(2, T0 + 2000), tr(3, T0 + 9_000), tr(4, T0 + 10_500)], T0 + 11_000);
    expect(x.agg(T0 + 11_000).n).toBe(3);
    x.gap(T0 + 12_000, true);
    expect(x.rows).toHaveLength(0);
  });
});

describe('Hyperliquid 체결 파싱(WsTrade[])', () => {
  it('side B = 매수 체결, A = 매도 체결, ID = 시각:tid', () => {
    const xs = hlTrades([
      { coin: 'xyz:NVDA', side: 'B', px: '145.2', sz: '0.5', hash: '0x', time: T0, tid: 123, users: ['a', 'b'] },
      { coin: 'xyz:NVDA', side: 'A', px: '145.1', sz: '2', hash: '0x', time: T0 + 1, tid: 124, users: ['a', 'b'] },
    ]);
    expect(xs).toEqual([
      { id: `${T0}:123`, px: 145.2, q: 0.5, t: T0, buy: true },
      { id: `${T0 + 1}:124`, px: 145.1, q: 2, t: T0 + 1, buy: false },
    ]);
  });
  it('형식이 다르면 버린다', () => {
    expect(hlTrades(null)).toEqual([]);
    expect(hlTrades([{ side: 'X', px: '1', sz: '1', time: T0, tid: 1 }, { side: 'B', px: '0', sz: '1', time: T0, tid: 2 }])).toEqual([]);
  });
});
