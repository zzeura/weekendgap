// "실시간 거래" 카드: 체결 버퍼(최신순·ID 중복 제거·같은 순간 합치기), 놓친 사이 뒤 목록 메우기, Hyperliquid 체결 파싱
import { describe, it, expect } from 'vitest';
import { Tape, bnTr, hlTrades, fmtQ, ROWS, rowTone, connStep, type ConnState, type Tr } from '../src/lib/tape';
import { moveOf } from '../src/lib/format';

const T0 = 1_700_000_000_000;
const tr = (id: number, t: number, buy = true, px = 10, q = 1): Tr => ({ id, px, q, t, buy });

describe('체결 버퍼', () => {
  it('최대 ROWS줄 유지·최신이 위(화면은 그중 6줄)', () => {
    const x = new Tape();
    x.add(Array.from({ length: 12 }, (_, i) => tr(i + 1, T0 + i * 1000)), T0 + 20_000);
    expect(x.rows).toHaveLength(ROWS);
    expect(x.rows.map((r) => r.id)).toEqual([12, 11, 10, 9, 8, 7, 6, 5]);
    // 순서가 섞여 와도 시각 순(같은 시각이면 ID 큰 쪽이 위)
    x.add([tr(14, T0 + 30_000), tr(13, T0 + 30_000, true, 11)], T0 + 31_000); // 같은 순간이어도 가격이 다르면 다른 줄
    expect(x.rows.slice(0, 3).map((r) => r.id)).toEqual([14, 13, 12]);
  });

  it('같은 체결 ID는 한 번만(REST 묶음과 스트림이 겹쳐도)', () => {
    const x = new Tape();
    const now = T0 + 10_000;
    expect(x.add([tr(5, T0 + 5000), tr(6, T0 + 6000)], now)).toBe(true);
    expect(x.add([tr(4, T0 + 4000), tr(5, T0 + 5000), tr(6, T0 + 6000)], now)).toBe(false); // 맨 윗줄 그대로
    expect(x.rows.map((r) => r.id)).toEqual([6, 5, 4]);
    x.add([tr(6, T0 + 6000)], now);
    expect(x.rows).toHaveLength(3);
  });

  it('Binance aggTrade: m=false가 매수 체결, ID = 집계 체결 ID a', () => {
    expect(bnTr({ a: 26129, p: '31.41', q: '2.5', T: T0, m: false })).toEqual({ id: 26129, px: 31.41, q: 2.5, t: T0, buy: true });
    expect(bnTr({ a: 1, p: '31.41', q: '1', T: T0, m: true }).buy).toBe(false);
  });
});

describe('놓친 사이 뒤 목록', () => {
  it('Binance: 가진 체결은 줄에 남고(비지 않음), 보정 묶음이 오면 빈 사이를 메운다(ID 중복 무시)', () => {
    const x = new Tape();
    x.add([tr(1, T0 + 1000), tr(2, T0 + 2000)], T0 + 3000);
    x.gap();
    expect(x.rows.map((r) => r.id)).toEqual([2, 1]);
    x.add([tr(2, T0 + 2000), tr(3, T0 + 9_000), tr(4, T0 + 10_500)], T0 + 11_000); // 복귀 보정 REST 묶음
    expect(x.rows.map((r) => r.id)).toEqual([4, 3, 2, 1]);
    x.add([tr(2, T0 + 2000), tr(3, T0 + 9_000), tr(4, T0 + 10_500)], T0 + 11_800); // 재연결 resync가 같은 묶음을 다시 넣어도 그대로
    expect(x.rows).toHaveLength(4);
  });
  it('Hyperliquid: 줄을 비우고, 다시 구독하며 오는 최근 체결로 채운다(같은 ID도 다시 받음)', () => {
    const x = new Tape();
    x.add([tr(1, T0 + 1000), tr(2, T0 + 2000)], T0 + 3000);
    x.gap(true);
    expect(x.rows).toHaveLength(0);
    x.add([tr(2, T0 + 2000), tr(3, T0 + 5000)], T0 + 6000);
    expect(x.rows.map((r) => r.id)).toEqual([3, 2]);
  });
  it('오래 쌓여도 원본은 최신 100건, 중복 ID 표는 커지지 않는다', () => {
    const x = new Tape();
    for (let k = 0; k < 20; k++) x.add(Array.from({ length: 50 }, (_, i) => tr(k * 50 + i + 1, T0 + (k * 50 + i) * 10)), T0 + 20_000);
    expect(x.raw).toHaveLength(100);
    expect(x.rows[0].id).toBe(1000);
    x.add([tr(1000, T0 + 9990)], T0 + 20_000);
    expect(x.rows.filter((r) => r.id === 1000)).toHaveLength(1);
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

describe('같은 순간 체결 합치기(표시용)', () => {
  it('같은 ms·가격·방향만 한 줄로(수량 합)', () => {
    const x = new Tape();
    const t = T0 + 10_000;
    // 같은 순간 7건(같은 가격·방향) + 같은 순간 다른 가격 1건 + 같은 순간 반대 방향 1건 + 이전 체결 1건
    x.add([...Array.from({ length: 7 }, (_, i) => tr(100 + i, t, true, 10, 0.1 * (i + 1))), tr(200, t, true, 10.5, 1), tr(201, t, false, 10, 2), tr(50, T0 + 1000)], t + 100);
    expect(x.rows).toHaveLength(4);
    const same = x.rows.find((r) => r.px === 10 && r.buy && r.t === t)!;
    expect(same.q).toBeCloseTo(2.8);
    expect(x.rows.filter((r) => r.t === t)).toHaveLength(3);
    expect(x.raw).toHaveLength(10); // 원본은 합치지 않은 그대로
  });
  it('REST 묶음과 스트림의 같은 체결(같은 ID)은 한 번만', () => {
    const x = new Tape();
    const d = { a: 7, p: '10', q: '0.5', T: T0 + 1000, m: false };
    x.add([bnTr(d)], T0 + 2000);
    x.add([bnTr({ ...d })], T0 + 2000);
    expect(x.rows).toHaveLength(1);
    expect(x.rows[0].q).toBe(0.5);
  });
  it('합친 뒤 최신 8줄', () => {
    const x = new Tape();
    const xs = Array.from({ length: 30 }, (_, i) => tr(i + 1, T0 + Math.floor(i / 3) * 1000)); // 3건씩 같은 순간 → 10줄
    x.add(xs, T0 + 20_000);
    expect(x.rows).toHaveLength(ROWS);
    expect(x.rows[0]).toMatchObject({ t: T0 + 9000, q: 3 });
  });
});

describe('카드 표시', () => {
  it('수량은 소수 둘째 자리 고정', () => {
    expect([0.6, 0.19, 0.5, 11.95, 3, 1234.5].map(fmtQ)).toEqual(['0.60', '0.19', '0.50', '11.95', '3.00', '1,234.50']);
  });
});

describe('체결 줄 색(한국식)', () => {
  // 가격 칸 판정은 큰 가격과 같은 moveOf(표시값 기준). 기준가를 모르면 null
  const us = (px: number, base: number | null) => (base === null ? null : moveOf('stock', 'US', px, base, 1400).dir);
  const kr = (px: number, base: number | null) => (base === null ? null : moveOf('stock', 'KR', px, base, 1400).dir);
  it('가격: 기준가 위 빨강(up)·아래 파랑(down)·같음/모름 본문색', () => {
    expect(rowTone(us(31.2, 30), true)[0]).toBe('up');
    expect(rowTone(us(29.5, 30), true)[0]).toBe('down');
    expect(rowTone(us(30.001, 30), true)[0]).toBe(''); // 화면 $30.00 = 기준가
    expect(rowTone(us(31, null), true)[0]).toBe('');
  });
  it('국내 종목은 원화 표시가(KRX 호가 단위) 기준', () => {
    // 기준 100.00달러 × 1400 = 140,000원. 100.0001달러 = 140,000.14원 → 140,000원(같음), 100.05달러 = 140,070원 → 140,100원(위)
    expect(rowTone(kr(100.0001, 100), false)[0]).toBe('');
    expect(rowTone(kr(100.05, 100), false)[0]).toBe('up');
    expect(rowTone(kr(99.9, 100), false)[0]).toBe('down');
  });
  it('수량: 사는 쪽 체결 빨강(up), 파는 쪽 파랑(down) — 가격 색과 독립', () => {
    expect(rowTone('down', true)[1]).toBe('up');
    expect(rowTone('up', false)[1]).toBe('down');
    expect(rowTone(null, true)).toEqual(['', 'up']);
    expect(rowTone('flat', false)).toEqual(['', 'down']);
  });
});

describe('연결 상태: 첫 연결은 놓친 사이가 아님', () => {
  it('카드가 연결 전에 시작(다른 소켓 알림으로 !ok 먼저) → 첫 연결은 그리기만, 그 뒤 끊김 → 다시 연결은 resync', () => {
    const s: ConnState = { everOk: false, lost: false };
    expect(connStep(s, false)).toBe('render'); // HL 소켓이 먼저 열려 알림: 바이낸스는 아직 연결 전
    expect(connStep(s, true)).toBe('render'); // 바이낸스 첫 연결: 빈 틀 3초 없음
    expect(connStep(s, true)).toBe('render');
    expect(connStep(s, false)).toBe('lost'); // 실제 끊김(끊긴 시각 기록 1번)
    expect(connStep(s, false)).toBe('render');
    expect(connStep(s, true)).toBe('resync'); // 다시 연결: 놓친 사이
  });
  it('연결된 상태로 시작하면 끊김 → 재연결이 resync', () => {
    const s: ConnState = { everOk: true, lost: false };
    expect(connStep(s, false)).toBe('lost');
    expect(connStep(s, true)).toBe('resync');
  });
});
