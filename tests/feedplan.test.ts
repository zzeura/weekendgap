// 대표가 스트림: <head> 인라인(EarlyWs.astro)과 스토어(feedplan.ts)가 같은 이름이어야 스토어가 연결을 넘겨받는다
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { bnTrade, bnTicker, bnMark, bnMini, bnUrl, BN_TP } from '../src/lib/feedplan';

describe('Binance 대표가 스트림(최근 체결가)', () => {
  it('상세 = aggTrade·ticker·markPrice, 행 = miniTicker, 첫 값 = REST ticker/price(전 종목)', () => {
    expect([bnTrade('TSLAUSDT'), bnTicker('TSLAUSDT'), bnMark('TSLAUSDT'), bnMini('TSLAUSDT'), BN_TP])
      .toEqual(['tslausdt@aggTrade', 'tslausdt@ticker', 'tslausdt@markPrice@1s', 'tslausdt@miniTicker', 'https://fapi.binance.com/fapi/v1/ticker/price']);
    expect(bnUrl('market', ['a', 'b'])).toBe('wss://fstream.binance.com/market/stream?streams=a/b');
  });
  it('EarlyWs 인라인이 같은 스트림 이름·REST 주소를 쓰고 /public·전 종목 배열은 열지 않는다', () => {
    const src = readFileSync('src/components/EarlyWs.astro', 'utf8');
    for (const x of ["'@aggTrade'", "'@ticker'", "'@markPrice@1s'", "'@miniTicker'", 'fstream.binance.com/market/stream', 'fapi.binance.com/fapi/v1/ticker/price', 'wg:ban:bn']) expect(src).toContain(x);
    expect(src).not.toMatch(/miniTicker@arr|ticker@arr|depth5|bookTicker|public\/stream/);
  });
});
