// 검색용 제목·설명(src/lib/seo.ts): 길이, 빠진 값, "{종목명} 주말 시세" 덩어리, 종목 소개가 종목마다 다른지, FAQ 줄임말
import { describe, it, expect } from 'vitest';
import { liveStocks, usStocks, byTicker } from '../src/lib/data';
import { stockTitle, stockDesc, stockIntro, homeTitle, homeDesc, bundleTitle, bundleDesc, bundleHead, bundleIntro, TITLE_MAX, BRAND, skTitle, skDesc } from '../src/lib/seo';
import { stockFaq, faqAbbr, skFaq } from '../src/lib/faq';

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
    expect(stockTitle(get('KR200'), 'ko')).toBe(`${get('KR200').ko} 선물 실시간 · 야간·주말 24시간 | 주말갭`);
    for (const t of ['NDX', 'SPX']) expect(stockTitle(get(t), 'ko')).toBe(`${get(t).ko} 선물 실시간 · 야간·주말 24시간 | 주말갭`);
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

describe('검색 보강(2026-12-11)', () => {
  it('종목 소개 첫 문장·메타 설명에 "{종목명} 24시간 시세"가 한 번씩(지수 제외)', () => {
    for (const s of liveStocks.filter((x) => x.kind !== 'index')) {
      const w = `${s.ko} 24시간 시세`;
      expect(stockIntro(s, 'ko').p[0], s.t).toContain(w);
      expect(stockDesc(s, 'ko').split(w).length - 1, s.t).toBe(1);
    }
  });
  it('지수: 코스피200 본문에만 "야간선물", 나스닥100·S&P500은 CME와 다른 상품', () => {
    const k = get('KR200');
    expect(stockIntro(k, 'ko').p.join(' ')).toContain('한국거래소의 코스피200 야간선물이 아니라');
    expect(stockTitle(k, 'ko') + stockDesc(k, 'ko')).not.toContain('야간선물');
    for (const t of ['NDX', 'SPX']) expect(stockIntro(get(t), 'ko').p.join(' ')).toContain('시카고상업거래소(CME) 선물과는 다른 상품');
  });
  it('프리장·애프터장 질문: 미국 종목·한국 개별주에 1개, 지수에는 없음, 영문도 같은 자리', () => {
    const q = (t: string, l: 'ko' | 'en') => stockFaq(get(t), l).filter((x) => /프리장·애프터장|애프터마켓\(NXT\)|after-hours/.test(x.q));
    expect(q('NVDA', 'ko')[0].q).toBe('엔비디아 프리장·애프터장이 끝난 시간에도 가격을 볼 수 있나요?');
    expect(q('NVDA', 'ko')[0].a).toMatch(/주간거래\(데이마켓\) \d\d:\d\d~\d\d:\d\d/);
    expect(q('SMSN', 'ko')[0].q).toBe('삼성전자 시간외 거래·애프터마켓(NXT)이 끝난 밤에도 가격을 볼 수 있나요?');
    expect(q('SMSN', 'en')).toHaveLength(1);
    expect(q('KR200', 'ko')).toHaveLength(0);
    expect(q('KODEX200', 'ko')).toHaveLength(0);
  });
  it('삼전닉스 페이지: 제목·설명 검색어, 질문 2~3개', () => {
    expect(skTitle).toBe('삼전닉스 주말 시세 · 삼성전자·SK하이닉스 24시간 실시간 | 주말갭');
    for (const w of ['삼전닉스', '삼성전자', 'SK하이닉스', '주말', '야간', '24시간', '선물']) expect(skDesc).toContain(w);
    expect(skDesc.split('요.').length - 1).toBe(2);
    expect(skFaq().length).toBeGreaterThanOrEqual(2);
    expect(skFaq().length).toBeLessThanOrEqual(3);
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

describe('FAQ 거래소·야선 질문', () => {
  const NEW = /선물 가격인가요\?$|야선|futures price on /;
  it('종목마다 새 질문 2개 이하(영문은 거래소 질문 1개 이하), 한 페이지에 같은 질문 없음, 모든 질문이 종목 사이에서도 겹치지 않음', () => {
    const seen = new Map<string, string>();
    for (const s of liveStocks) for (const l of ['ko', 'en'] as const) {
      const qs = stockFaq(s, l).map((x) => x.q);
      expect(new Set(qs).size, `${s.t} ${l}`).toBe(qs.length);
      const extra = qs.filter((q) => NEW.test(q));
      expect(extra.length, `${s.t} ${l}`).toBeLessThanOrEqual(l === 'ko' ? 2 : 1);
      if (l === 'en') expect(qs.some((q) => /야선/.test(q))).toBe(false);
      for (const q of extra) { expect(seen.get(q), q).toBeUndefined(); seen.set(q, s.t); }
    }
  });
  it('질문 종류: 한국 개별주 = 거래소(바이낸스 계약이 있을 때)+야선, 미국 = 거래소, 코스피200 = 야선 1개', () => {
    const qs = (t: string) => stockFaq(get(t), 'ko').map((x) => x.q).filter((q) => NEW.test(q));
    expect(qs('SMSN')).toEqual(['바이낸스에서 거래되는 삼성전자 선물 가격인가요?', '삼전 야선은 어디서 보나요?']);
    expect(qs('SKHX')).toEqual(['바이낸스에서 거래되는 SK하이닉스 선물 가격인가요?', '하닉 야선은 어디서 보나요?']);
    expect(qs('NVDA')).toEqual([`바이낸스에서 거래되는 ${get('NVDA').ko} 선물 가격인가요?`]);
    expect(qs('KR200')).toEqual(['코스피 야선과 같은 건가요?']);
    expect(stockFaq(get('KR200'), 'ko').find((x) => x.q.includes('야선'))!.a).toContain('한국거래소');
    for (const s of liveStocks) for (const x of stockFaq(s, 'ko')) {
      // 거래소 질문의 거래소 = 메인 거래소
      const m = x.q.match(/^(바이낸스|하이퍼리퀴드)에서 거래되는/);
      if (m) expect(m[1]).toBe(s.headVenue!.ex === 'bn' ? '바이낸스' : '하이퍼리퀴드');
      if (/야선/.test(x.q)) expect(x.a).toMatch(/해외 거래소/);
    }
  });
});
