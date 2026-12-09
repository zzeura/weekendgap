// 대표가 스트림: <head> 인라인(EarlyWs.astro)과 스토어(feedplan.ts)가 같은 이름이어야 스토어가 연결을 넘겨받는다
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { bnTrade, bnTicker, bnMark, bnMini, bnUrl, BN_TP, headDead } from '../src/lib/feedplan';

describe('Binance 대표가 스트림(최근 체결가)', () => {
  it('상세 = aggTrade·ticker·markPrice, 행 = miniTicker, 첫 값 = REST ticker/price(전 종목)', () => {
    expect([bnTrade('TSLAUSDT'), bnTicker('TSLAUSDT'), bnMark('TSLAUSDT'), bnMini('TSLAUSDT'), BN_TP])
      .toEqual(['tslausdt@aggTrade', 'tslausdt@ticker', 'tslausdt@markPrice@1s', 'tslausdt@miniTicker', 'https://fapi.binance.com/fapi/v1/ticker/price']);
    expect(bnUrl('market', ['a', 'b'])).toBe('wss://fstream.binance.com/market/stream?streams=a/b');
  });
  it('EarlyWs 인라인이 같은 스트림 이름·REST 주소를 쓰고 /public·전 종목 배열은 열지 않는다', () => {
    const src = readFileSync('src/components/EarlyWs.astro', 'utf8');
    for (const x of ["'@aggTrade'", "'@ticker'", "'@markPrice@1s'", "'@miniTicker'", 'fstream.binance.com/market/stream', 'fapi.binance.com/fapi/v1/ticker/', "'24hr?symbol='", "q('price')", 'wg:ban:bn']) expect(src).toContain(x);
    expect(src).not.toMatch(/miniTicker@arr|ticker@arr|depth5|bookTicker|public\/stream/);
  });
});

describe('대표 거래소 유지', () => {
  const s = { binanceDown: false, hasVal: false, connected: true, waitedMs: 60_000 };
  it('Binance 거래대금·값을 못 받아도(체결 뜸함) 소켓이 살아 있으면 대표 거래소를 바꾸지 않는다', () => {
    expect(headDead('bn', s)).toBe(false);
    expect(headDead('bn', { ...s, hasVal: true })).toBe(false);
  });
  it('Binance 접속 불가 · 소켓 닫힘 + 12초 무값이면 넘긴다, HL은 12초 무값이면 넘긴다', () => {
    expect(headDead('bn', { ...s, binanceDown: true, hasVal: true })).toBe(true);
    expect(headDead('bn', { ...s, connected: false })).toBe(true);
    expect(headDead('bn', { ...s, connected: false, waitedMs: 5_000 })).toBe(false);
    expect(headDead('hl', s)).toBe(true);
  });
});
