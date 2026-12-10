// 같이 보는 종목 자동 선택(src/lib/related.ts): 사람이 정한 목록 먼저 → theme 같은 종목 → 같은 기초자산 ETF·본주 → 같은 시장·종류 거래대금 순, 자기 자신 제외, 5개
import { describe, it, expect } from 'vitest';
import { pickRelated as pr, etfFamily as ef } from '../src/lib/related';
import { related, liveStocks, byTicker } from '../src/lib/data';

type T = { t: string; en: string; ko: string; kind: 'stock' | 'etf' | 'index'; mkt: 'US' | 'KR'; vol: number; theme?: string; retired?: boolean };
// 실제 StockVM 대신 필요한 필드만 가진 가짜 종목
const pickRelated = pr as unknown as (s: T, all: T[], manual?: string[]) => { s: T; auto: boolean; why: string }[];
const etfFamily = ef as unknown as (s: T, all: T[]) => T[];
const mk = (t: string, theme: string, vol: number, o: Partial<T> = {}): T => ({ t, en: `${t} Inc`, ko: t, kind: 'stock', mkt: 'US', vol, theme, ...o });
const all: T[] = [
  mk('AAA', 'semis', 100), mk('BBB', 'semis', 300), mk('CCC', 'semis', 200), mk('DDD', 'ai', 900), mk('EEE', 'ai', 800),
  mk('FFF', 'ai', 700), mk('GGG', 'etc', 50), mk('HHH', 'etc', 40), mk('OLD', 'semis', 9999, { retired: true }),
  mk('AAAU', 'etc', 10, { kind: 'etf', en: 'Daily AAA Inc Bull 2X Shares' }), mk('KKK', 'korea', 5, { mkt: 'KR' }),
];
const pick = (t: string, manual?: string[]) => pickRelated(all.find((x) => x.t === t)!, all, manual);

describe('같이 보는 종목 자동 선택', () => {
  it('theme 같은 종목이 먼저(거래대금 순), 자기 자신·거래 중단 제외, 5개', () => {
    const r = pick('AAA');
    expect(r).toHaveLength(5);
    expect(r.map((x) => x.s.t).slice(0, 2)).toEqual(['BBB', 'CCC']);
    expect(r.slice(0, 2).every((x) => x.why === 'theme' && x.auto)).toBe(true);
    expect(r.map((x) => x.s.t)).not.toContain('AAA');
    expect(r.map((x) => x.s.t)).not.toContain('OLD');
  });
  it('theme 다음은 같은 기초자산 ETF, 그다음 같은 시장·종류 거래대금 순', () => {
    const r = pick('AAA');
    expect(r[2]).toMatchObject({ why: 'etf' }); expect(r[2].s.t).toBe('AAAU');
    expect(r.slice(3).map((x) => [x.s.t, x.why])).toEqual([['DDD', 'market'], ['EEE', 'market']]);
    expect(etfFamily(all.find((x) => x.t === 'AAAU')!, all).map((x) => x.t)).toEqual(['AAA']);
  });
  it('theme "etc"는 공통점으로 쓰지 않음', () => {
    expect(pick('GGG').find((x) => x.s.t === 'HHH')?.why).not.toBe('theme');
  });
  it('사람이 정한 목록이 그대로 먼저(auto=false), 모자라면 자동으로 채움', () => {
    const r = pick('DDD', ['CCC', 'DDD', 'NOPE']);
    expect(r[0]).toMatchObject({ auto: false, why: 'manual' }); expect(r[0].s.t).toBe('CCC');
    expect(r).toHaveLength(5);
    expect(r.slice(1).every((x) => x.auto)).toBe(true);
    expect(r.slice(1, 3).map((x) => x.s.t)).toEqual(['EEE', 'FFF']);
  });
  it('실제 데이터: 모든 종목 5개, 자기 자신 없음, 중복 없음, 수동 목록 순서 유지', () => {
    for (const s of liveStocks) {
      const r = related(s);
      expect(r, s.t).toHaveLength(5);
      expect(r.map((x) => x.s.t)).not.toContain(s.t);
      expect(new Set(r.map((x) => x.s.t)).size).toBe(5);
    }
    const nv = related(byTicker.get('NVDA')!);
    expect(nv.map((x) => x.s.t)).toEqual(['AMD', 'AVGO', 'TSM', 'MU', 'SKHX']);
    expect(nv.every((x) => !x.auto)).toBe(true);
  });
});
