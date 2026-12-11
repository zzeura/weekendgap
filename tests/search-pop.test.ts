// 검색창(빈 검색어) 인기 종목: 고르기(최근 검색·지금 종목 제외, 다음 순위로 채움), 순위 순서(홈 인기 탭과 같음), 제목 문구, 거래소 호출 없음
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { pickPopular, curTicker, POP_SHOW, POP_LONG } from '../src/lib/search-pop';
import { searchPopList, popLists } from '../src/lib/popular';
import { SEARCH_COPY } from '../src/lib/copy';
import type { SearchItem } from '../src/lib/search';

const it_ = (t: string): SearchItem => ({ t, m: 'US', s: 1 });
const L = (ts: string[]) => ts.map(it_);

describe('인기 6개 고르기', () => {
  const list = L(['SMSN', 'SKHX', 'NVDA', 'TSLA', 'IONQ', 'PLTR', 'AAPL', 'MSFT', 'AMD', 'META']);
  it('최근 검색이 없으면 앞에서 6개', () => {
    expect(pickPopular(list, []).map((x) => x.t)).toEqual(['SMSN', 'SKHX', 'NVDA', 'TSLA', 'IONQ', 'PLTR']);
  });
  it('최근 검색·지금 보는 종목은 빼고 다음 순위로 채움, 중복 없음', () => {
    const got = pickPopular([...list, ...L(['NVDA'])], ['NVDA', 'IONQ', 'SMSN']).map((x) => x.t);
    expect(got).toEqual(['SKHX', 'TSLA', 'PLTR', 'AAPL', 'MSFT', 'AMD']);
    expect(new Set(got).size).toBe(got.length);
  });
  it('후보가 모자라면 있는 만큼만(빈 칸 없음), 받지 못했으면 0개', () => {
    expect(pickPopular(L(['A', 'B', 'C']), ['B'])).toHaveLength(2);
    expect(pickPopular([], ['B'])).toHaveLength(0);
  });
  it('지금 보는 종목 페이지의 티커', () => {
    expect(curTicker('/ko/stock/NVDA')).toBe('NVDA');
    expect(curTicker('/en/stock/brk.b')).toBe('BRK.B');
    expect(curTicker('/ko')).toBeNull();
    expect(curTicker('/ko/stocks')).toBeNull();
  });
  it('서버 후보는 최근 검색 최대 5개 + 지금 종목을 빼고도 6개를 채울 길이', () => {
    expect(POP_LONG).toBeGreaterThanOrEqual(5 + 1 + POP_SHOW);
  });
});

describe('순위 순서 = 홈 인기 탭', () => {
  const pop = ['NVDA', 'TSLA', 'IONQ', 'PLTR', 'AAPL'], kr = ['SMSN', 'SKHX', 'HYUNDAI'], fill = ['MSFT', 'AMD', 'META', 'AMZN', 'GOOGL', 'NFLX', 'COIN', 'MSTR'];
  it('앞 8개가 홈 인기 탭 8줄과 같은 순서(미국 먼저·한국 먼저 모두), 뒤는 거래대금 순 채움', () => {
    const home = popLists(pop, kr, fill);
    expect(searchPopList(pop, kr, fill, () => true, false, POP_LONG).slice(0, 8)).toEqual(home.us);
    expect(searchPopList(pop, kr, fill, () => true, true, POP_LONG).slice(0, 8)).toEqual(home.kr);
    expect(searchPopList(pop, kr, fill, () => true, true, POP_LONG)).toHaveLength(POP_LONG);
  });
});

describe('제목 문구', () => {
  it('실제 방문 순위 = "지금 많이 보는 종목", 기본 목록 = "많이 찾는 종목"(영문 Trending now / Popular)', () => {
    expect([SEARCH_COPY.ko.popV, SEARCH_COPY.ko.popD]).toEqual(['지금 많이 보는 종목', '많이 찾는 종목']);
    expect([SEARCH_COPY.en.popV, SEARCH_COPY.en.popD]).toEqual(['Trending now', 'Popular']);
    const ui = fs.readFileSync('src/client/search-ui.ts', 'utf8');
    expect(ui).toContain('pd!.v ? L.popV : L.popD');
    // 서버: KV 순위가 기본 목록과 다를 때만 v = 1, 홈: 미들웨어가 순위를 바꿨을 때만 data-v="1"
    expect(fs.readFileSync('functions/api/popular.ts', 'utf8')).toMatch(/real = !!top\?\.length && top\.join\(','\) !== DEFAULT_WATCH\.join\(','\)/);
    expect(fs.readFileSync('functions/_middleware.ts', 'utf8')).toContain("el.setAttribute('data-v', '1')");
  });
});

describe('검색창 열기: 거래소 요청·구독 없음', () => {
  it('검색 묶음은 가격 스토어·거래소 주소를 쓰지 않고, 인기 목록은 자체 서버(/api/popular) 또는 홈 화면 목록만', () => {
    const ui = fs.readFileSync('src/client/search-ui.ts', 'utf8');
    expect(ui).not.toMatch(/from '\.\/store'|binance|hyperliquid|fapi|WebSocket/i);
    expect([...ui.matchAll(/fetch\('([^']+)'/g)].map((m) => m[1]).sort()).toEqual(['/all-symbols.json', '/api/popular', '/search-index.json']);
    const api = fs.readFileSync('functions/api/popular.ts', 'utf8');
    expect(api).not.toMatch(/binance|hyperliquid|fapi|https?:\/\//i);
  });
  it('순위를 못 받으면 인기 영역 없이(빈 틀 없음), 다음 열기 때 다시 받음', () => {
    const ui = fs.readFileSync('src/client/search-ui.ts', 'utf8');
    expect(ui).toContain("(pl.length ? grp('ddh-p'");
    expect(ui).toContain('catch { popLoading = null; return null; }');
  });
});
