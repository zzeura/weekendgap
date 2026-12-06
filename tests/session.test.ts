import { describe, expect, it } from 'vitest';
import { sessionKind, basisWord } from '../src/lib/session';

const k = (mkt: 'US' | 'KR', iso: string) => sessionKind(mkt, Date.parse(iso));

describe('미국 시간대 라벨: 경계', () => {
  it('프리마켓 04:00 시작, 정규장 09:30 시작(EST)', () => {
    expect(k('US', '2026-12-07T08:59:00Z')).toBe('closed'); // 월 03:59 ET, 전날 일요일 → 주말·휴장
    expect(k('US', '2026-12-07T09:00:00Z')).toBe('pre'); // 월 04:00 ET
    expect(k('US', '2026-12-07T14:29:00Z')).toBe('pre');
    expect(k('US', '2026-12-07T14:30:00Z')).toBe('regular');
  });
  it('16:00 애프터, 20:00 야간(다음 날 거래일)', () => {
    expect(k('US', '2026-12-07T20:59:00Z')).toBe('regular');
    expect(k('US', '2026-12-07T21:00:00Z')).toBe('after');
    expect(k('US', '2026-12-08T00:59:00Z')).toBe('after');
    expect(k('US', '2026-12-08T01:00:00Z')).toBe('night');
    expect(k('US', '2026-12-08T08:00:00Z')).toBe('night'); // 화 03:00 ET, 전날 월요일 거래일
  });
  it('금요일 20:00 이후는 주말·휴장', () => {
    expect(k('US', '2026-12-05T00:59:00Z')).toBe('after'); // 금 19:59 ET
    expect(k('US', '2026-12-05T01:00:00Z')).toBe('closed');
    expect(k('US', '2026-12-06T12:00:00Z')).toBe('closed');
  });
});

describe('미국 시간대 라벨: 서머타임 전환일', () => {
  it('3/8 시작 직후 월요일은 13:30Z 개장(EDT)', () => {
    expect(k('US', '2026-03-09T13:29:00Z')).toBe('pre');
    expect(k('US', '2026-03-09T13:30:00Z')).toBe('regular');
    expect(k('US', '2026-03-09T20:00:00Z')).toBe('after');
  });
  it('직전 금요일은 14:30Z 개장(EST)', () => {
    expect(k('US', '2026-03-06T14:29:00Z')).toBe('pre');
    expect(k('US', '2026-03-06T14:30:00Z')).toBe('regular');
  });
  it('11/1 종료 직후 월요일은 다시 14:30Z', () => {
    expect(k('US', '2026-11-02T14:29:00Z')).toBe('pre');
    expect(k('US', '2026-11-02T14:30:00Z')).toBe('regular');
  });
});

describe('미국 시간대 라벨: 휴장일', () => {
  it('월요일 휴장(MLK)은 하루 종일 주말·휴장, 화요일 04:00 전도 주말·휴장', () => {
    expect(k('US', '2026-01-19T15:00:00Z')).toBe('closed');
    expect(k('US', '2026-01-20T08:59:00Z')).toBe('closed');
    expect(k('US', '2026-01-20T09:00:00Z')).toBe('pre');
  });
  it('추수감사절 전날 20:00 이후는 주말·휴장', () => {
    expect(k('US', '2026-11-26T01:00:00Z')).toBe('closed');
  });
  it('조기 폐장일(13:00)은 애프터가 17:00까지', () => {
    expect(k('US', '2026-11-27T18:00:00Z')).toBe('after');
    expect(k('US', '2026-11-27T21:59:00Z')).toBe('after');
    expect(k('US', '2026-11-27T22:00:00Z')).toBe('closed'); // 다음 날 토요일
  });
});

describe('한국 시간대 라벨', () => {
  it('정규장 → NXT 애프터 → 야간', () => {
    expect(k('KR', '2026-12-07T00:00:00Z')).toBe('regular'); // 09:00 KST
    expect(k('KR', '2026-12-07T06:29:00Z')).toBe('regular');
    expect(k('KR', '2026-12-07T06:30:00Z')).toBe('nxt');
    expect(k('KR', '2026-12-07T10:59:00Z')).toBe('nxt');
    expect(k('KR', '2026-12-07T11:00:00Z')).toBe('night');
    expect(k('KR', '2026-12-07T23:59:00Z')).toBe('night'); // 화 08:59 KST
  });
  it('금요일 20:00 이후·주말·휴장일', () => {
    expect(k('KR', '2026-12-04T11:00:00Z')).toBe('closed');
    expect(k('KR', '2026-12-06T03:00:00Z')).toBe('closed');
    expect(k('KR', '2026-09-24T03:00:00Z')).toBe('closed'); // 추석 연휴
    expect(k('KR', '2026-12-06T23:59:00Z')).toBe('closed'); // 월 08:59 KST, 전날 일요일
  });
  it('수능일은 10:00 개장·16:30 폐장', () => {
    expect(k('KR', '2026-11-19T00:30:00Z')).toBe('night'); // 09:30 KST, 10:00 개장 전(전날 거래일)
    expect(k('KR', '2026-11-19T07:00:00Z')).toBe('regular'); // 16:00 KST
    expect(k('KR', '2026-11-19T07:30:00Z')).toBe('nxt'); // 16:30 KST
  });
});

describe('기준 문구(방문자 KST 기준)', () => {
  it('휴장 다음 거래일 개장 전은 요일', () => {
    expect(basisWord('US', Date.parse('2026-12-06T20:00:00Z'), 'ko')).toBe('금요일 종가'); // 월 05:00 KST
    expect(basisWord('KR', Date.parse('2026-12-06T23:00:00Z'), 'ko')).toBe('금요일 종가'); // 월 08:00 KST
  });
  it('평일은 어제/오늘', () => {
    expect(basisWord('US', Date.parse('2026-12-08T22:00:00Z'), 'ko')).toBe('어제 종가'); // 수 07:00 KST, 화 종가
    expect(basisWord('KR', Date.parse('2026-12-08T09:00:00Z'), 'ko')).toBe('오늘 종가'); // 화 18:00 KST
  });
});
