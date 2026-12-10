// 검색용 제목·설명(src/lib/seo.ts): 길이, 빠진 값, "{종목명} 주말 시세" 덩어리, 종목 소개가 종목마다 다른지, FAQ 줄임말
import { describe, it, expect } from 'vitest';
import { liveStocks, usStocks, byTicker } from '../src/lib/data';
import { stockTitle, stockDesc, stockIntro, homeTitle, homeDesc, bundleTitle, bundleDesc, bundleHead, bundleIntro, TITLE_MAX, BRAND } from '../src/lib/seo';
import { stockFaq, faqAbbr } from '../src/lib/faq';

const L = (s: string) => [...s].length;
const stocks = liveStocks.filter((s) => s.kind !== 'index');
const get = (t: string) => byTicker.get(t)!;

describe('제목', () => {
  it('한국어 종목: "{종목명} 주말 시세" 덩어리, 이름 "주말갭", 미국 종목은 (티커)', () => {
    expect(stockTitle(get('SMSN'), 'ko')).toBe('삼성전자 주말 시세 · 야간 24시간 실시간 | 주말갭');
    expect(stockTitle(get('NVDA'), 'ko')).toBe(`${get('NVDA').ko}(NVDA) 주말 시세 · 야간 24시간 실시간 | 주말갭`);
    for (const s of stocks) {
      const x = stockTitle(s, 'ko');
      const who = (s.lst ?? s.mkt) === 'KR' ? s.ko : `${s.ko}(${s.t})`;
      expect(x.startsWith(`${who} 주말 시세`), s.t).toBe(true);
      expect(x.endsWith(`| ${BRAND.ko}`)).toBe(true);
      // 40자 안팎: 넘으면 "실시간" → "24시간" 순으로 빠진다(이름이 길어 가장 짧은 꼴도 넘는 것만 예외)
      if (L(x) > TITLE_MAX) expect(x, s.t).toBe(`${who} 주말 시세 · 야간 | 주말갭`);
      expect(x).not.toMatch(/undefined|null/);
    }
  });
  it('지수는 "{지수명} 선물 실시간", 영문은 WeekendGap', () => {
    expect(stockTitle(get('KR200'), 'ko')).toBe(`${get('KR200').ko} 선물 실시간 | 주말갭`);
    expect(stockTitle(get('NVDA'), 'en')).toBe(`${get('NVDA').en} (NVDA) weekend & overnight price, live | WeekendGap`);
  });
  it('홈·묶음', () => {
    expect(homeTitle('ko')).toBe('주말 주식 시세 · 야간 24시간 실시간 | 주말갭');
    expect(homeTitle('en')).toBe('Weekend & overnight stock prices, live | WeekendGap');
    expect(bundleTitle('us', 'ko')).toBe('미국주식 24시간 시세 · 주말·야간 실시간 | 주말갭');
    expect(bundleTitle('kr', 'ko')).toBe('한국주식 24시간 시세 · 주말·야간 실시간 | 주말갭');
    expect(bundleTitle('us', 'en')).toBe('US stocks, 24-hour prices · nights & weekends, live | WeekendGap');
    expect(bundleTitle('kr', 'en')).toBe('Korean stocks, 24-hour prices · nights & weekends, live | WeekendGap');
    expect(bundleHead('us', 'ko')).toBe('미국주식 24시간 시세');
    expect(bundleHead('kr', 'en')).toBe('Korean stocks, 24-hour prices');
  });
});

describe('설명', () => {
  it('한국어 종목: 80~110자, 이름·티커(한국은 종목코드)·주말·야간·24시간·선물·체결', () => {
    for (const s of liveStocks) {
      const d = stockDesc(s, 'ko');
      expect(L(d), `${s.t} ${d}`).toBeGreaterThanOrEqual(80);
      expect(L(d), `${s.t} ${d}`).toBeLessThanOrEqual(110);
      for (const w of ['주말', '야간', '24시간', '선물', '체결', s.ko]) expect(d, s.t).toContain(w);
      if (s.kind !== 'index') expect(d).toContain((s.lst ?? s.mkt) === 'KR' && s.code ? s.code : s.t);
      expect(d).not.toMatch(/undefined|null/);
    }
  });
  it('홈: 80~110자, 필수 검색어', () => {
    const d = homeDesc('ko', liveStocks.length);
    expect(L(d)).toBeGreaterThanOrEqual(80);
    expect(L(d)).toBeLessThanOrEqual(110);
    for (const w of ['주말갭', '미국주식', '한국주식', '삼성전자', 'SK하이닉스', '엔비디아', '선물', '체결']) expect(d).toContain(w);
  });
  it('묶음: 상위 종목 이름과 종목 수', () => {
    expect(bundleDesc('us', 'ko', ['엔비디아', '테슬라'], 200)).toContain('엔비디아·테슬라 등 200종목');
    for (const b of ['us', 'kr'] as const) for (const w of ['주말', '야간', '24시간']) {
      expect(bundleDesc(b, 'ko', ['a'], 1), `${b} desc`).toContain(w);
      expect(bundleIntro(b, 'ko', 1).join(' '), `${b} intro`).toContain(w);
    }
  });
});

describe('종목 소개', () => {
  it('거래대금 상위 20종목 소개가 서로 다르고, 이름을 뺀 문장 틀도 여러 가지', () => {
    const top = usStocks.slice(0, 20);
    const texts = top.map((s) => stockIntro(s, 'ko').p.join(' '));
    expect(new Set(texts).size).toBe(20);
    const masked = top.map((s, i) => texts[i].split(s.ko).join('{N}').split(s.t).join('{T}'));
    expect(new Set(masked).size).toBeGreaterThan(3);
  });
  it('한국·미국·지수 틀이 다르다(다음 거래일 / 월요일)', () => {
    const kr = stockIntro(get('SMSN'), 'ko'), us = stockIntro(get('NVDA'), 'ko'), ix = stockIntro(get('KR200'), 'ko');
    expect(kr.h).toBe('삼성전자 주말·야간 시세');
    expect(kr.p.join(' ')).toContain('다음 거래일');
    expect(kr.p.join(' ')).toContain('종목코드 005930');
    expect(us.p.join(' ')).toContain('월요일');
    expect(ix.h).toBe(`${get('KR200').ko} 선물 실시간`);
    expect(stockIntro(get('NVDA'), 'en').h).toContain('weekend & overnight price');
  });
});

describe('FAQ 줄임말', () => {
  it('별칭 데이터에 있는 줄임말만, 질문 하나에 한 번', () => {
    expect(faqAbbr(get('SMSN'))).toBe('삼전');
    expect(stockFaq(get('SMSN'), 'ko')[0].q).toBe('삼전(삼성전자) 주말 시세는 어디서 보나요?');
    expect(stockFaq(get('SKHX'), 'ko')[0].q).toContain('하닉(');
    for (const s of liveStocks) {
      const a = faqAbbr(s);
      if (a) expect(s.aliases).toContain(a);
      const n = stockFaq(s, 'ko').filter((x) => a && x.q.includes(`${a}(`)).length;
      expect(n).toBe(a ? 1 : 0);
    }
  });
});
