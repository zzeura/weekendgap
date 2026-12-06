import { describe, expect, it } from 'vitest';
import { choseong, prepare, search, type SearchItem } from '../src/lib/search';

const items: SearchItem[] = [
  { t: 'IONQ', ko: '아이온큐', en: 'IonQ', m: 'US', s: 1, v: 2e6, a: ['아온큐', '이온큐'] },
  { t: 'ION', ko: '아이온', en: 'Ion Beam', m: 'US' },
  { t: 'NVDA', ko: '엔비디아', en: 'NVIDIA', m: 'US', s: 1, v: 9e8, a: ['엔비'] },
  { t: 'SMSN', ko: '삼성전자', en: 'Samsung Electronics', m: 'KR', s: 1, v: 3e7, a: ['삼전'], c: '005930' },
  { t: '005930', ko: '삼성전자', m: 'KR' },
  { t: '009150', ko: '삼성전기', m: 'KR' },
  { t: 'SKHX', ko: 'SK하이닉스', en: 'SK hynix', m: 'KR', s: 1, v: 2e8, a: ['하닉'], c: '000660' },
  { t: 'PLTR', ko: '팔란티어', en: 'Palantir', m: 'US', s: 1, v: 3e7, a: ['팔티어'] },
  { t: 'AAPL', ko: '애플', en: 'Apple', m: 'US', s: 1, v: 5e7 },
  { t: 'APP', ko: '앱러빈', en: 'AppLovin', m: 'US', s: 1, v: 6e7 },
];
const idx = items.map(prepare);
const ts = (q: string) => search(idx, q).map((x) => x.t);

describe('초성', () => {
  it('한글 음절 → 초성, 영문은 그대로', () => {
    expect(choseong('아이온큐')).toBe('ㅇㅇㅇㅋ');
    expect(choseong('sk하이닉스')).toBe('skㅎㅇㄴㅅ');
  });
});

describe('검색 정렬: 지원 > 티커 완전일치 > 접두어 > 포함 > 초성, 동점이면 거래대금', () => {
  it('티커 완전일치가 접두어보다 먼저', () => {
    expect(ts('app')[0]).toBe('APP');
    expect(ts('app')).toEqual(['APP', 'AAPL'].filter((t) => ts('app').includes(t)));
  });
  it('지원 종목은 미지원보다 항상 위(미지원 ION이 티커 완전일치여도)', () => {
    expect(ts('ion')).toEqual(['IONQ', 'ION']);
  });
  it('한글명 접두어', () => {
    expect(ts('아이온')[0]).toBe('IONQ');
  });
  it('한글명 포함(하이닉스 ⊂ SK하이닉스)', () => {
    expect(ts('하이닉스')).toEqual(['SKHX']);
  });
  it('별칭: 삼전 → 삼성전자, 팔티어 → 팔란티어', () => {
    expect(ts('삼전')[0]).toBe('SMSN');
    expect(ts('팔티어')).toEqual(['PLTR']);
  });
  it('초성: ㅇㅇㅋ → 아이온큐, ㅅㅅㅈ → 삼성전자·삼성전기', () => {
    expect(ts('ㅇㅇㅋ')).toEqual(['IONQ']);
    expect(ts('ㅅㅅㅈ')).toEqual(['SMSN', '009150']);
  });
  it('같은 등급이면 거래대금 순', () => {
    // 'a' 접두어: APP(6e7) > AAPL(5e7)
    const r = ts('a').filter((t) => t === 'APP' || t === 'AAPL');
    expect(r).toEqual(['APP', 'AAPL']);
  });
  it('지원 종목과 전체 목록의 같은 한국 종목(코드)은 하나만', () => {
    expect(ts('삼성전자')).toEqual(['SMSN']);
    expect(ts('005930')).toEqual(['SMSN']);
  });
  it('공백·대소문자 무시, 최대 8개', () => {
    expect(ts(' Nvda ')[0]).toBe('NVDA');
    expect(search(idx, 'a', 8).length).toBeLessThanOrEqual(8);
  });
});
