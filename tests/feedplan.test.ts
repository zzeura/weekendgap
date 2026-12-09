// 대표가 스트림: <head> 인라인(EarlyWs.astro)과 스토어(feedplan.ts)가 같은 이름이어야 스토어가 연결을 넘겨받는다
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { bnTrade, bnTicker, bnMark, bnMini, BN_ARR, bnUrl } from '../src/lib/feedplan';

describe('Binance 대표가 스트림(최근 체결가, /market 하나)', () => {
  it('상세 = aggTrade·ticker·markPrice, 행 = !miniTicker@arr + miniTicker', () => {
    expect([bnTrade('TSLAUSDT'), bnTicker('TSLAUSDT'), bnMark('TSLAUSDT'), bnMini('TSLAUSDT'), BN_ARR])
      .toEqual(['tslausdt@aggTrade', 'tslausdt@ticker', 'tslausdt@markPrice@1s', 'tslausdt@miniTicker', '!miniTicker@arr']);
    expect(bnUrl('market', ['a', 'b'])).toBe('wss://fstream.binance.com/market/stream?streams=a/b');
  });
  it('EarlyWs 인라인이 같은 스트림 이름을 쓰고 /public·bookTicker는 쓰지 않는다', () => {
    const src = readFileSync('src/components/EarlyWs.astro', 'utf8');
    for (const x of ["'@aggTrade'", "'@ticker'", "'@markPrice@1s'", "'@miniTicker'", 'A: BN_ARR', 'fstream.binance.com/market/stream']) expect(src).toContain(x);
    expect(src).not.toMatch(/bookTicker|depth5|\/public\//);
  });
});
