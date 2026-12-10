// "실시간 거래" 카드: 체결 버퍼(8줄·최신순·ID 중복 제거), 최근 5분 집계(경계·10건 미만 숨김), Hyperliquid 체결 파싱
import { describe, it, expect } from 'vitest';
import { Tape, bnTr, hlTrades, fmtQ, ROWS, WIN_MS, HOLD_MS, rowTone, aggArea, connStep, type ConnState, type Tr } from '../src/lib/tape';
import { moveOf } from '../src/lib/format';
import { TAPE_COPY } from '../src/lib/copy';

const T0 = 1_700_000_000_000;
const tr = (id: number, t: number, buy = true, px = 10, q = 1): Tr => ({ id, px, q, t, buy });

describe('체결 버퍼', () => {
  it('8줄 유지·최신이 위', () => {
    const x = new Tape(T0);
    x.add(Array.from({ length: 12 }, (_, i) => tr(i + 1, T0 + i * 1000)), T0 + 20_000);
    expect(x.rows).toHaveLength(ROWS);
    expect(x.rows.map((r) => r.id)).toEqual([12, 11, 10, 9, 8, 7, 6, 5]);
    // 순서가 섞여 와도 시각 순(같은 시각이면 ID 큰 쪽이 위)
    x.add([tr(14, T0 + 30_000), tr(13, T0 + 30_000, true, 11)], T0 + 31_000); // 같은 순간이어도 가격이 다르면 다른 줄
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

  it('놓친 사이(Binance) 뒤에도 가진 체결은 집계에 남고, REST 묶음이 오면 빈 사이를 메운다(ID 중복 무시)', () => {
    const x = new Tape(T0);
    x.add([tr(1, T0 + 1000), tr(2, T0 + 2000)], T0 + 3000);
    x.gap(T0 + 10_000);
    expect(x.agg(T0 + 11_000).n).toBe(2);
    x.add([tr(3, T0 + 9_000)], T0 + 11_000); // 놓친 사이에 있었던 체결도 받으면 센다
    expect(x.agg(T0 + 11_000).n).toBe(3);
    x.rest([tr(2, T0 + 2000), tr(3, T0 + 9_000), tr(4, T0 + 10_500)], T0 + 11_000);
    expect(x.agg(T0 + 11_000).n).toBe(4);
    x.gap(T0 + 12_000, true); // HL: 줄·집계 함께 비움
    expect(x.rows).toHaveLength(0);
    expect(x.agg(T0 + 12_000).n).toBe(0);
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
  it('같은 ms·가격·방향만 한 줄로(수량 합), 집계는 원래 체결 기준', () => {
    const x = new Tape(T0);
    const t = T0 + 10_000;
    // 같은 순간 7건(같은 가격·방향) + 같은 순간 다른 가격 1건 + 같은 순간 반대 방향 1건 + 이전 체결 1건
    x.add([...Array.from({ length: 7 }, (_, i) => tr(100 + i, t, true, 10, 0.1 * (i + 1))), tr(200, t, true, 10.5, 1), tr(201, t, false, 10, 2), tr(50, T0 + 1000)], t + 100);
    expect(x.rows).toHaveLength(4);
    const same = x.rows.find((r) => r.px === 10 && r.buy && r.t === t)!;
    expect(same.q).toBeCloseTo(2.8);
    expect(x.rows.filter((r) => r.t === t)).toHaveLength(3);
    expect(x.agg(t + 100).n).toBe(10);
  });
  it('REST 묶음과 스트림의 같은 체결(같은 ID)은 한 번만', () => {
    const x = new Tape(T0);
    const d = { a: 7, p: '10', q: '0.5', T: T0 + 1000, m: false };
    x.rest([bnTr(d)], T0 + 2000);
    x.add([bnTr({ ...d })], T0 + 2000);
    expect(x.rows).toHaveLength(1);
    expect(x.rows[0].q).toBe(0.5);
    expect(x.agg(T0 + 2000).n).toBe(1);
  });
  it('합친 뒤 최신 8줄', () => {
    const x = new Tape(T0);
    const xs = Array.from({ length: 30 }, (_, i) => tr(i + 1, T0 + Math.floor(i / 3) * 1000)); // 3건씩 같은 순간 → 10줄
    x.add(xs, T0 + 20_000);
    expect(x.rows).toHaveLength(ROWS);
    expect(x.rows[0]).toMatchObject({ t: T0 + 9000, q: 3 });
    expect(x.agg(T0 + 20_000).n).toBe(30);
  });
});

describe('카드 표시', () => {
  it('수량은 소수 둘째 자리 고정', () => {
    expect([0.6, 0.19, 0.5, 11.95, 3, 1234.5].map(fmtQ)).toEqual(['0.60', '0.19', '0.50', '11.95', '3.00', '1,234.50']);
  });
  it('0건이면 "체결 없음"(받은 구간이 5분 미만이면 그 분)', () => {
    expect(TAPE_COPY.ko.none(5)).toBe('최근 5분 체결 없음');
    expect(TAPE_COPY.ko.none(2)).toBe('최근 2분 체결 없음');
    expect(TAPE_COPY.en.none(5)).toBe('No trades in the last 5 min');
  });
});

describe('놓친 사이 뒤 집계 복원(hold)', () => {
  // 진입 때 REST 묶음(3분 치) + 스트림 → 숨김 → 복귀: gap 뒤 보정 묶음이 오기 전엔 "모름"(pending), 오면 묶음의 가장 오래된 체결부터 복원
  const seen = () => { const x = new Tape(T0); x.rest(Array.from({ length: 100 }, (_, i) => tr(i + 1, T0 - 180_000 + i * 1800)), T0); return x; };
  it('Binance(wait): 보정 묶음 전엔 pending, 묶음이 오면 from = 가장 오래된 체결, 건수 복원', () => {
    const x = seen(), back = T0 + 40_000;
    x.gap(back, false, true);
    expect(x.agg(back).pending).toBe(true);
    expect(x.agg(back + HOLD_MS - 1).pending).toBe(true);
    const batch = Array.from({ length: 100 }, (_, i) => tr(1000 + i, back - 200_000 + i * 2000)); // 복귀 보정: 놓친 사이 포함 최근 100건
    x.rest(batch, back + 150);
    const a = x.agg(back + 150);
    expect(a.pending).toBe(false);
    expect(x.from).toBe(Math.min(T0 - 180_000, back - 200_000)); // gap은 이어받기 시작을 되돌리지 않는다(가진 체결을 그대로 셈)
    expect(a.n).toBe(100 + x.win.filter((y) => +y.id < 1000).length); // 진입 묶음 중 5분 안 체결 + 보정 묶음
  });
  it('Binance(wait): 보정이 HOLD_MS 안에 안 오면(보이는 중 재연결) 가진 체결로 센다 — "체결 없음"이 아님', () => {
    const x = seen(), back = T0 + 40_000;
    x.gap(back, false, true);
    const a = x.agg(back + HOLD_MS);
    expect(a.pending).toBe(false);
    expect(a.n).toBeGreaterThan(0);
    expect(a.start).toBeLessThanOrEqual(x.rows[x.rows.length - 1].t);
  });
  it('Hyperliquid(wait 없음): 바로 지금 규칙, 줄·집계 함께 비움', () => {
    const x = seen(), back = T0 + 40_000;
    x.gap(back, true);
    expect(x.agg(back)).toMatchObject({ pending: false, n: 0 });
    expect(x.rows).toHaveLength(0);
  });
  it('다시 gap(재연결)하면 기다림도 다시, 그 뒤 같은 묶음을 다시 넣어도 건수가 늘지 않음(ID 중복 무시)', () => {
    const x = seen(), back = T0 + 40_000;
    const batch = Array.from({ length: 100 }, (_, i) => tr(1000 + i, back - 200_000 + i * 2000));
    x.gap(back, false, true); x.rest(batch, back + 150);
    const n1 = x.agg(back + 150).n;
    x.gap(back + 800, false, true); // 소켓 재연결 → 놓친 사이 다시
    expect(x.agg(back + 800).pending).toBe(true);
    x.rest(batch, back + 800); // 끊긴 뒤 받은 묶음을 다시 넣음(tape.ts resync)
    expect(x.agg(back + 800)).toMatchObject({ pending: false, n: n1 });
    expect(x.from).toBe(Math.min(T0 - 180_000, back - 200_000)); // gap은 이어받기 시작을 되돌리지 않는다(가진 체결을 그대로 셈)
  });
});

describe('줄과 집계의 일치(불변 조건)', () => {
  // 최근 N분 안의 체결이 줄에 하나라도 있으면 집계는 0건이 아니다. N = 화면 문구와 같은 계산(src/client/tape.ts)
  const minsOf = (a: ReturnType<Tape['agg']>, now: number) => (a.full ? 5 : Math.max(1, Math.floor((now - a.start) / 60_000)));
  const holds = (x: Tape, now: number) => { const a = x.agg(now); return a.n > 0 || !x.rowsWithin(now, minsOf(a, now) * 60_000); };
  it('재현 경로: REST 묶음으로 채운 뒤 조용한 종목, 보이는 중 재연결(보정 없음) → 3초 뒤에도 줄과 집계가 일치', () => {
    const now = T0;
    const x = new Tape(now);
    x.rest(Array.from({ length: 100 }, (_, i) => tr(i + 1, now - 200_000 + i * 2000)), now); // 가장 최근 체결 2초 전
    for (const dt of [0, 30_000, 60_000]) expect(holds(x, now + dt)).toBe(true);
    const rc = now + 60_000;
    x.gap(rc, false, true); // 재연결 resync(REST 없음)
    for (const dt of [0, HOLD_MS, HOLD_MS + 5_000, 50_000]) expect(holds(x, rc + dt), `+${dt}`).toBe(true);
    expect(x.agg(rc + HOLD_MS).n).toBeGreaterThan(0);
  });
  it('여러 경로(초기화 → 복원)를 섞어도 항상 일치', () => {
    const x = new Tape(T0);
    let t = T0, id = 1;
    const step = (ms: number) => { t += ms; expect(holds(x, t), `t+${t - T0}`).toBe(true); };
    x.add([tr(id++, t - 500)], t); step(1000);
    x.gap(t, false, true); step(HOLD_MS);
    x.add([tr(id++, t - 100), tr(id++, t - 50)], t); step(20_000);
    x.gap(t, false, true); x.rest([tr(id++, t - 90_000), tr(id++, t - 1000)], t); step(10);
    x.gap(t, false, false); step(70_000);
    x.gap(t, true); step(0); // HL: 줄도 비움
    x.add([tr(id++, t)], t); step(30_000);
  });
  it('5분이 지난 체결은 줄에만 남고 집계·N분 구간 밖(체결 없음 표시 가능)', () => {
    const x = new Tape(T0);
    x.add([tr(1, T0)], T0);
    const later = T0 + WIN_MS + 1000;
    const a = x.agg(later);
    expect(a.n).toBe(0);
    expect(x.rowsWithin(later, 5 * 60_000)).toBe(false);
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

describe('집계 영역 한 상태(새로고침 직후 가운데만 빈 틀이던 문제)', () => {
  it('첫 REST 묶음 직후: pending 아님 → 집계 영역 전체가 값(비율 포함)', () => {
    const now = T0;
    const x = new Tape(now);
    x.rest(Array.from({ length: 100 }, (_, i) => tr(i + 1, now - 100_000 + i * 1000)), now);
    const a = x.agg(now);
    expect(aggArea(a, false)).toEqual({ wait: false, ratio: true });
  });
  it('부분 빈 틀 없음: 빈 틀이면 비율도 보이지 않는다(가능한 모든 조합)', () => {
    for (const pending of [true, false]) for (const show of [true, false]) for (const odd of [true, false]) {
      const st = aggArea({ pending, show }, odd);
      expect(st.wait && st.ratio).toBe(false);
      expect(st.wait).toBe(pending || odd);
    }
  });
  it('체결이 잦은 종목: 첫 묶음과 실시간 체결이 겹쳐도(같은 ID·같은 순간) 건수가 두 번 세지지 않고 바로 값', () => {
    const now = T0;
    const x = new Tape(now);
    const stream = Array.from({ length: 30 }, (_, i) => tr(1000 + i, now - 3000 + i * 100)); // 1초에 10건, 카드 전에 온 스트림
    x.add(stream, now);
    const batch = Array.from({ length: 100 }, (_, i) => tr(930 + i, now - 10_000 + i * 100)); // 진입 묶음: 스트림과 일부 겹침(1000~1029)
    x.rest(batch, now);
    const a = x.agg(now);
    expect(a.n).toBe(new Set([...stream, ...batch].map((y) => y.id)).size);
    expect(aggArea(a, false).wait).toBe(false);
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
