// [필수 테스트] 장 상태·다음 개장 계산(src/lib/market-session.ts). 시각은 KST로 적고 UTC로 바꿔 넣는다.
import { describe, expect, it } from 'vitest';
import { marketStatus, countdownText } from '../src/lib/market-session';
import { sessionSummary, segLabels, tradeCard, isWeekendClosure } from '../src/lib/market-session-stock';

/** 'YYYY-MM-DD HH:MM' (KST) → UTC ms */
const kst = (s: string) => Date.parse(s.replace(' ', 'T') + ':00+09:00');
const iso = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 16).replace('T', ' '); // KST 표기
const st = (m: 'US' | 'KR', s: string) => marketStatus(m, kst(s));

describe('미국 · 겨울(EST) 주말 경계', () => {
  it('토 09:59 KST = 금 애프터, 10:00 KST = 마감 · 월 10:00 열림', () => {
    const a = st('US', '2026-12-05 09:59');
    expect(a.open).toBe(true);
    expect(a.session).toBe('after');
    expect(a.label).toBe('미국 · 애프터마켓');
    const b = st('US', '2026-12-05 10:00');
    expect(b.open).toBe(false);
    expect(b.session).toBe('closed');
    expect(iso(b.nextOpen)).toBe('2026-12-07 10:00');
    expect(b.label).toBe('미국 · 마감 · 월 10:00 열림');
  });
  it('일 23:59 KST: 1시간 넘게 남으면 "내일 HH:MM"', () => {
    const s = st('US', '2026-12-06 23:59');
    expect(s.open).toBe(false);
    expect(iso(s.nextOpen)).toBe('2026-12-07 10:00');
    expect(s.label).toBe('미국 · 마감 · 내일 10:00 열림');
  });
  it('월 09:59 KST 마감, 10:00 KST 주간거래(= 일 20:00 ET, 월요일 거래일)', () => {
    const a = st('US', '2026-12-07 09:59');
    expect(a.open).toBe(false);
    expect(a.label).toBe('미국 · 마감 · 1분 뒤 열림');
    const b = st('US', '2026-12-07 10:00');
    expect(b.open).toBe(true);
    expect(b.session).toBe('day');
    expect(b.label).toBe('미국 · 주간거래 중');
    expect(b.day.date).toBe('2026-12-07');
    expect(iso(b.nextOpen)).toBe('2026-12-07 18:00'); // 다음 구간: 프리
  });
  it('평일은 끊김 없음: 월 프리 18:00 · 정규 23:30 · 애프터 06:00 · 화 주간 10:00', () => {
    expect(st('US', '2026-12-07 18:00').session).toBe('pre');
    expect(st('US', '2026-12-07 23:30').session).toBe('regular');
    expect(st('US', '2026-12-08 06:00').session).toBe('after');
    expect(st('US', '2026-12-08 09:59').session).toBe('after');
    const t = st('US', '2026-12-08 10:00');
    expect(t.session).toBe('day');
    expect(t.day.date).toBe('2026-12-08');
    expect(st('US', '2026-12-08 10:30').open).toBe(true); // 거래소 정비 20~21시 ET에도 주간거래 열림
  });
  it('다음 거래 카드 라벨(겨울)', () => {
    const s = st('US', '2026-12-05 12:00');
    expect(segLabels('US', s.day).map((x) => x.text)).toEqual(['주간 10:00', '프리 18:00', '정규 23:30', '애프터 06:00']);
    expect(countdownText('US', kst('2026-12-06 23:59'))).toBe('월요일 주간거래 개장까지 10시간 1분');
  });
  it('주말 닫힘 판단(차트 기본 탭): 토·금 밤 주말, 평일 밤 아님', () => {
    expect(isWeekendClosure('US', kst('2026-12-05 12:00'))).toBe(true);
    expect(isWeekendClosure('KR', kst('2026-12-08 22:00'))).toBe(false);
    expect(isWeekendClosure('KR', kst('2026-12-05 12:00'))).toBe(true);
  });
});

describe('미국 · 서머타임', () => {
  it('시작 주(2027-03-14 일): 직전 금 애프터는 EST로 토 10:00 KST 종료, 월 주간은 EDT로 09:00 KST', () => {
    expect(st('US', '2027-03-13 09:59').session).toBe('after');
    expect(st('US', '2027-03-13 10:00').open).toBe(false);
    const s = st('US', '2027-03-13 10:00');
    expect(iso(s.nextOpen)).toBe('2027-03-15 09:00');
    expect(s.label).toBe('미국 · 마감 · 월 09:00 열림');
    expect(st('US', '2027-03-15 08:59').open).toBe(false);
    expect(st('US', '2027-03-15 09:00').session).toBe('day');
    expect(st('US', '2027-03-15 22:30').session).toBe('regular');
    expect(segLabels('US', st('US', '2027-03-15 09:00').day).map((x) => x.text)).toEqual(['주간 09:00', '프리 17:00', '정규 22:30', '애프터 05:00']);
  });
  it('종료 주(2026-11-01 일): 금 애프터는 EDT로 토 09:00 KST 종료, 월 주간은 EST로 10:00 KST', () => {
    expect(st('US', '2026-10-31 08:59').session).toBe('after');
    const s = st('US', '2026-10-31 09:00');
    expect(s.open).toBe(false);
    expect(iso(s.nextOpen)).toBe('2026-11-02 10:00');
    expect(st('US', '2026-11-02 09:59').open).toBe(false);
    expect(st('US', '2026-11-02 10:00').session).toBe('day');
    expect(st('US', '2026-11-02 23:30').session).toBe('regular');
  });
  it('종료 주(2027-11-07 일)', () => {
    expect(st('US', '2027-11-06 08:59').session).toBe('after');
    expect(st('US', '2027-11-06 09:00').open).toBe(false);
    expect(iso(st('US', '2027-11-06 09:00').nextOpen)).toBe('2027-11-08 10:00');
    expect(st('US', '2027-11-08 10:00').session).toBe('day');
  });
});

describe('미국 · 휴장', () => {
  it('월요일 휴장(2027-01-18 MLK): 일 20:00 ET부터의 월요일 구간 전체가 닫히고 화 10:00 KST에 열림', () => {
    const sat = st('US', '2027-01-16 12:00');
    expect(sat.label).toBe('미국 · 마감 · 화 10:00 열림');
    expect(st('US', '2027-01-18 10:00').open).toBe(false);
    const mon = st('US', '2027-01-18 12:00');
    expect(mon.holiday).toBe(true);
    expect(mon.label).toBe('미국 · 휴장 · 내일 10:00 열림');
    expect(iso(mon.nextOpen)).toBe('2027-01-19 10:00');
    const tue = st('US', '2027-01-19 10:00');
    expect(tue.session).toBe('day');
    expect(tue.day.date).toBe('2027-01-19');
  });
  it('추수감사절(2026-11-26): 전날 20:00 ET부터 닫힘, 휴장 표시', () => {
    const s = st('US', '2026-11-26 11:00');
    expect(s.open).toBe(false);
    expect(s.holiday).toBe(true);
    expect(iso(s.nextOpen)).toBe('2026-11-27 10:00');
  });
  it('추수감사절 다음 날 조기 폐장(2026-11-27): 정규 13:00 ET, 애프터 17:00 ET(NYSE Arca 공지)까지', () => {
    expect(st('US', '2026-11-27 10:00').session).toBe('day');
    expect(st('US', '2026-11-28 02:59').session).toBe('regular');
    expect(st('US', '2026-11-28 03:00').session).toBe('after');
    expect(st('US', '2026-11-28 06:59').session).toBe('after');
    const c = st('US', '2026-11-28 07:00');
    expect(c.open).toBe(false);
    expect(c.holiday).toBe(false);
    expect(iso(c.nextOpen)).toBe('2026-11-30 10:00');
  });
});

describe('한국 · 평일', () => {
  const d = '2026-12-08';
  it('07:59 마감 → 08:00 프리 → 08:55 곧 정규장 → 09:00 정규장', () => {
    const a = st('KR', `${d} 07:59`);
    expect(a.open).toBe(false);
    expect(a.label).toBe('한국 · 마감 · 1분 뒤 열림');
    expect(st('KR', `${d} 08:00`).session).toBe('pre');
    expect(st('KR', `${d} 08:00`).label).toBe('한국 · 프리마켓');
    const b = st('KR', `${d} 08:55`);
    expect(b.session).toBe('break');
    expect(b.label).toBe('한국 · 곧 정규장(09:00)');
    expect(st('KR', `${d} 09:00`).label).toBe('한국 · 정규장');
  });
  it('15:35 곧 애프터 → 19:59 애프터 → 20:00 마감, 다음 날 08:00', () => {
    expect(st('KR', `${d} 15:35`).label).toBe('한국 · 곧 애프터(15:40)');
    expect(st('KR', `${d} 19:59`).label).toBe('한국 · 애프터마켓');
    const c = st('KR', `${d} 20:00`);
    expect(c.open).toBe(false);
    expect(iso(c.nextOpen)).toBe('2026-12-09 08:00');
    expect(c.label).toBe('한국 · 마감 · 내일 08:00 열림');
  });
  it('다음 거래 카드 라벨', () => {
    expect(segLabels('KR', st('KR', `${d} 07:00`).day).map((x) => x.text)).toEqual(['프리(NXT) 08:00', '정규 09:00', '애프터 15:40']);
    expect(tradeCard('KR', kst(`${d} 07:00`)).close).toBe('20:00 마감');
  });
});

describe('한국 · 연휴·수능일', () => {
  it('추석(2026-09-24·25 목·금): 휴장, 다음은 월 08:00', () => {
    const s = st('KR', '2026-09-24 12:00');
    expect(s.holiday).toBe(true);
    expect(s.label).toBe('한국 · 휴장 · 월 08:00 열림');
    expect(iso(s.nextOpen)).toBe('2026-09-28 08:00');
  });
  it('설(2027-02-08·09 월·화): 토요일은 마감, 월요일은 휴장, 수 08:00 열림', () => {
    expect(st('KR', '2027-02-06 12:00').label).toBe('한국 · 마감 · 수 08:00 열림');
    expect(st('KR', '2027-02-08 12:00').label).toBe('한국 · 휴장 · 수 08:00 열림');
  });
  it('수능일(2026-11-19): 프리 없음, 정규 10:00~16:30, 애프터 16:40부터', () => {
    const a = st('KR', '2026-11-19 08:00');
    expect(a.open).toBe(false);
    expect(iso(a.nextOpen)).toBe('2026-11-19 10:00');
    expect(a.label).toBe('한국 · 마감 · 오늘 10:00 열림');
    expect(st('KR', '2026-11-19 10:00').session).toBe('regular');
    expect(st('KR', '2026-11-19 16:29').session).toBe('regular');
    expect(st('KR', '2026-11-19 16:30').label).toBe('한국 · 곧 애프터(16:40)');
    expect(st('KR', '2026-11-19 16:40').session).toBe('after');
  });
});

describe('미국 · 크리스마스이브 조기 폐장(2026-12-24 목)', () => {
  // 정규 13:00 ET 종료(NYSE·Nasdaq), 애프터 17:00 ET 종료(NYSE Arca·Nasdaq Extended Session 공지)
  it('정규장은 13:00 ET(= 12/25 03:00 KST)에 끝나고 애프터로', () => {
    expect(st('US', '2026-12-25 02:59').session).toBe('regular');
    expect(st('US', '2026-12-25 03:00').session).toBe('after');
  });
  it('애프터는 17:00 ET(= 12/25 07:00 KST)에 끝남', () => {
    expect(st('US', '2026-12-25 06:59').session).toBe('after');
    expect(st('US', '2026-12-25 07:00').open).toBe(false);
  });
  it('같은 날 20:00 ET 이후 구간은 12/25 휴장 거래일 소속이라 닫힘(휴장 표시)', () => {
    const s = st('US', '2026-12-25 10:30'); // 12/24 20:30 ET
    expect(s.open).toBe(false);
    expect(s.holiday).toBe(true);
    expect(s.label.startsWith('미국 · 휴장')).toBe(true);
  });
  it('12/25 20:00 ET(금 밤)는 토요일 소속이라 닫힘. 다음 개장은 12/27 일 20:00 ET = 12/28 월 10:00 KST(12/28 거래일 주간거래)', () => {
    const fri = st('US', '2026-12-26 10:30'); // 12/25 20:30 ET
    expect(fri.open).toBe(false);
    for (const s of [st('US', '2026-12-25 07:00'), fri]) {
      expect(iso(s.nextOpen)).toBe('2026-12-28 10:00');
      expect(s.next.name).toBe('day');
    }
    const mon = st('US', '2026-12-28 10:00');
    expect(mon.session).toBe('day');
    expect(mon.day.date).toBe('2026-12-28');
  });
});

describe('홈 장 상태 문구(1시간 이내만 상대 시간)', () => {
  it('개장 59분 전 "59분 뒤 열림", 61분 전 "오늘 HH:MM 열림"', () => {
    expect(st('KR', '2026-12-08 07:01').label).toBe('한국 · 마감 · 59분 뒤 열림');
    expect(st('KR', '2026-12-08 06:59').label).toBe('한국 · 마감 · 오늘 08:00 열림');
    expect(st('US', '2026-12-07 09:01').label).toBe('미국 · 마감 · 59분 뒤 열림');
    expect(st('US', '2026-12-07 08:59').label).toBe('미국 · 마감 · 오늘 10:00 열림');
  });
  it('자정 넘김: 23:30에는 "내일 08:00", 00:30에는 "오늘 08:00"', () => {
    expect(st('KR', '2026-12-08 23:30').label).toBe('한국 · 마감 · 내일 08:00 열림');
    expect(st('KR', '2026-12-09 00:30').label).toBe('한국 · 마감 · 오늘 08:00 열림');
  });
  it('주말: 요일로', () => {
    expect(st('KR', '2026-12-05 12:00').label).toBe('한국 · 마감 · 월 08:00 열림');
    expect(st('US', '2026-12-05 12:00').label).toBe('미국 · 마감 · 월 10:00 열림');
  });
});

describe('거래 시간 카드', () => {
  it('미국 프리 진행 중: "지금" 프리, 정규장까지 남은 시간', () => {
    const c = tradeCard('US', kst('2026-12-07 20:00'));
    expect(c.mode).toBe('now');
    expect(c.seg.name).toBe('pre');
    expect(c.line).toBe('지금 프리마켓 · 정규장까지 3시간 30분');
  });
  it('미국 애프터(그날 마지막 구간): "HH:MM에 마감"', () => {
    const c = tradeCard('US', kst('2026-12-08 07:00'));
    expect(c.mode).toBe('now');
    expect(c.seg.name).toBe('after');
    expect(c.line).toBe('지금 애프터마켓 · 10:00에 마감');
  });
  it('한국 마감 후: "다음" 프리, 내일 08:00', () => {
    const c = tradeCard('KR', kst('2026-12-08 20:30'));
    expect(c.mode).toBe('next');
    expect(c.seg.name).toBe('pre');
    expect(c.line).toBe('장 마감 · 내일 08:00 프리마켓 시작 (11시간 30분 뒤)');
  });
  it('한국 휴장 전날 밤(추석 전 2026-09-23 21:00): 다음은 월 08:00', () => {
    const c = tradeCard('KR', kst('2026-09-23 21:00'));
    expect(c.mode).toBe('next');
    expect(c.line).toBe('장 마감 · 월 08:00 프리마켓 시작 (4일 11시간 뒤)');
  });
  it('한국 휴장일 당일은 "휴장 · …"', () => {
    expect(tradeCard('KR', kst('2026-09-24 12:00')).line.startsWith('휴장 · 월 08:00 프리마켓 시작')).toBe(true);
  });
  it('주말: 미국 다음은 월 10:00 주간거래', () => {
    const c = tradeCard('US', kst('2026-12-05 12:00'));
    expect(c.mode).toBe('next');
    expect(c.seg.name).toBe('day');
    expect(c.line).toBe('장 마감 · 월 10:00 주간거래 시작 (1일 22시간 뒤)');
  });
});

describe('범위 바 아래 한 줄 요약', () => {
  it('한국 장 마감 · 내일 08:00 프리마켓', () => expect(sessionSummary('KR', kst('2026-12-08 21:00'))).toBe('한국 장 마감 · 내일 08:00 프리마켓'));
  it('미국 프리마켓 · 23:30 정규장', () => expect(sessionSummary('US', kst('2026-12-07 20:00'))).toBe('미국 프리마켓 · 23:30 정규장'));
  it('주말: 요일', () => expect(sessionSummary('US', kst('2026-12-05 12:00'))).toBe('미국 장 마감 · 월 10:00 주간거래'));
  it('휴장일', () => expect(sessionSummary('KR', kst('2026-09-24 12:00'))).toBe('한국 휴장 · 월 08:00 프리마켓'));
});
