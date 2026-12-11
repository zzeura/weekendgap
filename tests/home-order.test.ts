// 홈 첫 화면 순서: 한국 정규장 중이면 미국 먼저, 그 밖(평일 저녁·밤·주말·한국 휴장일·목록이 오래됨)은 한국 먼저.
// 인기 탭 8줄(한국 묶음 3 + 인기 5, 중복 없음, 두 순서는 같은 종목), 홈 인라인 스크립트가 src/lib/popular.ts krFirst와 같은 판단을 하는지
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { krRegularWindows } from '../src/lib/market-session';
import { krFirst, krBlock, popLists, krWire, krScript, POP_ROWS } from '../src/lib/popular';

const kst = (s: string) => Date.parse(`${s}+09:00`);
const BUILD = kst('2026-12-11T06:00:00'); // 금요일 아침 빌드
const W = krRegularWindows(BUILD, 14);

// 홈 인라인 스크립트(HomePage.astro가 krScript로 넣는 글자 그대로, 코스피200 타일·__wgKF)를 실행
it('HomePage.astro가 krScript를 인라인으로 넣음', () => { expect(fs.readFileSync('src/components/HomePage.astro', 'utf8')).toContain('set:html={krScript(kw)}'); });
function inline(now: number, build = BUILD): boolean {
  const k = krWire(build, krRegularWindows(build, 14));
  const g: { __wgKF?: boolean } = {};
  const order = ['SPX', 'NDX', 'KR200'];
  const tile = { t: 'KR200' }, ix = { querySelector: () => tile, prepend: () => { order.splice(order.indexOf('KR200'), 1); order.unshift('KR200'); } };
  new Function('Date', 'window', 'document', krScript(k))({ now: () => now }, g, { querySelector: () => ix });
  expect(order[0] === 'KR200').toBe(g.__wgKF);
  return g.__wgKF!;
}

describe('홈 순서 판단(시각별)', () => {
  const cases: [string, string, boolean][] = [
    ['평일 한국 장중(월 10:00)', '2026-12-14T10:00:00', false],
    ['정규장 시작 순간(월 09:00)', '2026-12-14T09:00:00', false],
    ['정규장 시작 직전(월 08:59)', '2026-12-14T08:59:00', true],
    ['장 마감 직후(월 15:30)', '2026-12-14T15:30:00', true],
    ['장 마감 1분 전(월 15:29)', '2026-12-14T15:29:00', false],
    ['평일 밤(화 22:00, 미국 정규장)', '2026-12-15T22:00:00', true],
    ['토요일 11:00', '2026-12-12T11:00:00', true],
    ['한국 휴장일(성탄절 금 10:00)', '2026-12-25T10:00:00', true],
    ['한국 연말 휴장일(목 10:00)', '2026-12-31T10:00:00', true],
    ['새해 첫 거래일 지연 개장 전(월 09:30)', '2027-01-04T09:30:00', true],
    ['새해 첫 거래일 개장 뒤(월 11:00)', '2027-01-04T11:00:00', false],
    ['목록이 오래됨(빌드 15일 뒤 평일 장중)', '2026-12-28T10:00:00', true],
  ];
  // 빌드는 각 시각 이틀 전(목록 안), 마지막 경우만 12-11 빌드(목록 끝 12-25 지남)
  for (const [name, at, kf] of cases) it(`${name} → ${kf ? '한국 먼저' : '미국 먼저'}`, () => {
    const now = kst(at), stale = name.startsWith('목록이 오래됨'), build = stale ? BUILD : now - 2 * 86_400_000;
    expect(krFirst(now, krRegularWindows(build, 14), build + 14 * 86_400_000)).toBe(kf);
    expect(inline(now, build)).toBe(kf);
  });
  it('인라인 스크립트도 목록 끝(빌드 + 14일)이 지나면 한국 먼저', () => {
    expect(inline(BUILD + 14 * 86_400_000 + 60_000)).toBe(true);
  });
  it('인라인으로 넘기는 목록: 거래일은 비트로, 시간이 다른 날(새해 지연 개장)만 시각까지', () => {
    const k = krWire(kst('2026-12-28T06:00:00'), krRegularWindows(kst('2026-12-28T06:00:00'), 14));
    expect([k.O, k.C]).toEqual([540, 930]);
    expect(k.X).toEqual({ 7: [600, 930] }); // 2027-01-04 10:00~15:30
    expect(k.M >> 7 & 1).toBe(1);
    expect(k.M >> 3 & 1).toBe(0); // 12-31 연말 휴장
    expect(k.M >> 5 & 1).toBe(0); // 01-02 토요일
  });
  it('장 시간은 market-session 설정에서: 한국 정규장 09:00~15:30, 주말·휴장일 없음', () => {
    expect(W.every(([a, z]) => z - a === 390 * 60_000)).toBe(true);
    const ny = krRegularWindows(kst('2027-01-02T00:00:00'), 3)[0]; // 새해 첫 거래일 10:00 지연 개장(holidays.ts)
    expect(new Date(ny[0] + 9 * 3_600_000).toISOString().slice(0, 16)).toBe('2027-01-04T10:00');
    const days = W.map(([a]) => new Date(a + 9 * 3_600_000).toISOString().slice(0, 10));
    expect(days).not.toContain('2026-12-12');
    expect(days).not.toContain('2026-12-25');
    expect(days).not.toContain('2026-12-31');
  });
});

describe('인기 탭 8줄', () => {
  const cand = [
    { t: 'NVDA', mkt: 'US' as const, vol: 900 }, { t: 'SKHX', mkt: 'KR' as const, vol: 800 }, { t: 'MU', mkt: 'US' as const, vol: 700 },
    { t: 'SMSN', mkt: 'KR' as const, vol: 300 }, { t: 'GOOGL', mkt: 'US' as const, vol: 250 }, { t: 'HYUNDAI', mkt: 'KR' as const, vol: 5 },
    { t: 'SEMCO', mkt: 'KR' as const, vol: 4 }, { t: 'TSLA', mkt: 'US' as const, vol: 200 }, { t: 'AAPL', mkt: 'US' as const, vol: 150 }, { t: 'META', mkt: 'US' as const, vol: 100 },
  ];
  const fill = [...cand].sort((a, b) => b.vol - a.vol).map((x) => x.t);
  const kr = krBlock(cand);
  const check = (p: { us: string[]; kr: string[] }) => {
    expect(p.us).toHaveLength(POP_ROWS);
    expect(new Set(p.us).size).toBe(POP_ROWS); // 중복 없음
    expect([...p.kr].sort()).toEqual([...p.us].sort()); // 같은 종목, 순서만 다름
  };
  it('한국 묶음 = 삼성전자·SK하이닉스·거래대금 1위 한국 종목', () => expect(kr).toEqual(['SMSN', 'SKHX', 'HYUNDAI']));
  it('인기 5개(미국 4·한국 1) → 미국 먼저: 인기 → 한국 묶음, 한국 먼저: 한국 묶음 → 인기', () => {
    const p = popLists(['NVDA', 'MU', 'SEMCO', 'GOOGL', 'TSLA'], kr, fill);
    check(p);
    expect(p.us).toEqual(['NVDA', 'MU', 'SEMCO', 'GOOGL', 'TSLA', 'SMSN', 'SKHX', 'HYUNDAI']);
    expect(p.kr).toEqual(['SMSN', 'SKHX', 'HYUNDAI', 'NVDA', 'MU', 'SEMCO', 'GOOGL', 'TSLA']);
  });
  it('인기에 한국 묶음 종목이 있으면 한 번만, 모자란 만큼 거래대금 순으로 채움', () => {
    const p = popLists(['SKHX', 'NVDA', 'SMSN', 'TSLA', 'AAPL'], kr, fill);
    check(p);
    expect(p.us).toEqual(['SKHX', 'NVDA', 'SMSN', 'TSLA', 'AAPL', 'HYUNDAI', 'MU', 'GOOGL']);
    expect(p.kr).toEqual(['SMSN', 'SKHX', 'HYUNDAI', 'NVDA', 'TSLA', 'AAPL', 'MU', 'GOOGL']);
  });
  it('방문자 30명 미만 기본 목록(4개)도 8줄', () => {
    const p = popLists(['SMSN', 'SKHX', 'NVDA', 'TSLA'], kr, fill);
    check(p);
    expect(p.kr.slice(0, 3)).toEqual(['SMSN', 'SKHX', 'HYUNDAI']);
    expect(p.us.slice(0, 4)).toEqual(['SMSN', 'SKHX', 'NVDA', 'TSLA']);
    // 인기 5번째는 거래대금 순으로 채우고, 그 아래 한국 묶음(중복 제외)
    expect(p.us[4]).toBe(fill.find((t) => !['SMSN', 'SKHX', 'NVDA', 'TSLA', 'HYUNDAI'].includes(t)));
    expect(p.us[5]).toBe('HYUNDAI');
  });
  it('그릴 수 없는 종목(행 HTML 없음)은 빼고 채움', () => {
    const p = popLists(['NVDA', 'GONE', 'MU', 'TSLA', 'AAPL'], kr, fill, (t) => t !== 'GONE');
    check(p);
    expect(p.us).not.toContain('GONE');
  });
});

describe('인기 탭 8줄이어도 거래소 REST는 위 4줄만', () => {
  it('스파크라인: 인기 탭 5번째 줄부터만 보이는 종목은 요청하지 않음(popTail)', async () => {
    const { popTail } = await import('../src/client/wl-spark');
    const li = Array.from({ length: 8 }, (_, i) => ({ i }));
    const pop = { children: li };
    const el = (row: number | null, hidden = false) => ({
      closest: (s: string) => (s === '[hidden]' ? (hidden ? {} : null) : row === null ? null : Object.assign(li[row], { parentElement: pop })),
    });
    const g = globalThis as { document?: unknown };
    const old = g.document;
    const set = (xs: unknown[]) => { g.document = { querySelectorAll: () => xs }; };
    try {
      set([el(5)]); expect(popTail('X')).toBe(true);
      set([el(3)]); expect(popTail('X')).toBe(false);
      set([el(6), el(null)]); expect(popTail('X')).toBe(false); // 다른 목록에도 보이면 요청
      set([el(6), el(null, true)]); expect(popTail('X')).toBe(true); // 숨은 목록은 세지 않음
      set([]); expect(popTail('X')).toBe(false);
    } finally { g.document = old; }
  });
  it('기준가 계산 대상: 인기 탭은 위 4줄만', () => {
    expect(fs.readFileSync('src/client/home.ts', 'utf8')).toContain("#pop:not([hidden]) .wr[data-t]:nth-child(-n+4)");
  });
});
