// 장 상태·다음 개장 계산. 홈·종목·지수·FAQ의 모든 시간 문구는 이 파일의 함수만 쓴다(하드코딩된 KST 시각 금지).
//
// 미국(ET로 정의 → KST는 Intl/IANA로 날짜별 변환, 서머타임 자동):
//   거래일 D의 구간 = 주간거래 (D-1) 20:00 ~ D 04:00 · 프리 04:00~09:30 · 정규 09:30~16:00 · 애프터 16:00~20:00
//   - 20:00 ET에 시작하는 구간은 "다음 거래일"에 속한다(일요일 20:00 ET~ = 월요일 거래일).
//   - 국내 증권사 주간거래(대체거래소)가 20:00 ET에 열고, 21:00 ET부터는 거래소 야간 세션이 같은 시간대에 이어진다.
//     화면에서는 둘 다 "주간거래"로 통일한다(별도 칸 없음). 거래소 정비 20:00~21:00 ET에도 주간거래는 열려 있다.
//   - 거래일 D가 휴장이면 D에 속한 전날 저녁부터의 구간 전체가 닫힌다.
//   - 조기 폐장일(13:00 ET) 애프터 종료는 holidays.ts의 afterEnd(거래소 공지로 확인한 값)만 쓴다.
// 한국(KST, 서머타임 없음):
//   NXT 프리 08:00~08:50 · 정규 09:00~15:30 · 애프터 15:40~20:00(NXT 15:40, KRX 16:00 시작 → 화면은 15:40~20:00로 통일)
//   08:50~09:00, 15:30~15:40 틈은 "곧 정규장(09:00)", "곧 애프터(15:40)". 예외(휴장·수능일·새해 지연 개장)는 holidays.ts 한 곳에서.
import holidays from './holidays.ts';
import { localParts, zonedToUtc, ymd, type Market } from './market';

export type SessionName = 'day' | 'pre' | 'regular' | 'after';
export interface Seg { name: SessionName; start: number; end: number }
export interface TradingDay { date: string; segs: Seg[] }
export interface MarketStatus {
  market: Market;
  open: boolean;
  /** 지금 구간. 'break' = 같은 거래일 구간 사이 틈(한국 08:50~09:00, 15:30~15:40), 'closed' = 마감·휴장 */
  session: SessionName | 'break' | 'closed';
  /** 닫힌 이유가 공휴일(평일 휴장)이면 true. 주말·평일 밤은 false */
  holiday: boolean;
  /** 화면 문구(ko). 예: "미국 · 정규장", "미국 · 마감 · 월 10:00 열림" */
  label: string;
  /** 지금 이후 처음 시작하는 구간의 시작 시각(닫혀 있으면 = 다시 열리는 시각) */
  nextOpen: Date;
  /** 다음에 시작할 구간 */
  next: Seg;
  /** 지금 열려 있는 구간 */
  current: Seg | null;
  /** 다음 거래 카드용: 지금(또는 다음) 거래일과 그 구간들 */
  day: TradingDay;
  /** day의 구간 중 아직 끝나지 않은 것(시작 순) */
  nextSessionStarts: Seg[];
}

interface Special { open?: string; close?: string; afterEnd?: string; noPre?: boolean; label?: string }
interface Def { tz: string; open: string; close: string; closed: Record<string, string>; special: Record<string, Special> }
const DEFS = holidays as unknown as Record<Market, Def>;
const DAY = 86_400_000;
const MIN = 60_000;
const TZ: Record<Market, string> = { US: 'America/New_York', KR: 'Asia/Seoul' };

const hm = (s: string) => s.split(':').map(Number) as [number, number];
const shift = (y: number, m: number, d: number, n: number) => {
  const t = new Date(Date.UTC(y, m - 1, d) + n * DAY);
  return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()] as const;
};
const weekdayOf = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** 정규장 거래일인지(주말·휴장 제외) */
export function isTradingDate(mkt: Market, y: number, m: number, d: number): boolean {
  const wd = weekdayOf(y, m, d);
  return wd !== 0 && wd !== 6 && !(ymd(y, m, d) in DEFS[mkt].closed);
}
/** 평일 공휴일(휴장)인지 */
export function isHolidayDate(mkt: Market, y: number, m: number, d: number): boolean {
  const wd = weekdayOf(y, m, d);
  return wd !== 0 && wd !== 6 && ymd(y, m, d) in DEFS[mkt].closed;
}

/** 거래일 D의 구간들(UTC ms). 휴장이면 null */
export function tradingDay(mkt: Market, y: number, m: number, d: number): TradingDay | null {
  if (!isTradingDate(mkt, y, m, d)) return null;
  const def = DEFS[mkt], tz = TZ[mkt], date = ymd(y, m, d);
  const sp = def.special[date] ?? {};
  const at = (s: string, dd = [y, m, d] as readonly [number, number, number]) => zonedToUtc(tz, dd[0], dd[1], dd[2], ...hm(s));
  const open = at(sp.open ?? def.open), close = at(sp.close ?? def.close);
  const segs: Seg[] = [];
  if (mkt === 'US') {
    segs.push({ name: 'day', start: at('20:00', shift(y, m, d, -1)), end: at('04:00') });
    segs.push({ name: 'pre', start: at('04:00'), end: open });
    segs.push({ name: 'regular', start: open, end: close });
    segs.push({ name: 'after', start: close, end: at(sp.afterEnd ?? '20:00') });
  } else {
    if (!sp.noPre) segs.push({ name: 'pre', start: at('08:00'), end: at('08:50') });
    segs.push({ name: 'regular', start: open, end: close });
    segs.push({ name: 'after', start: close + 10 * MIN, end: at('20:00') });
  }
  return { date, segs };
}

/** now 앞뒤의 거래일들(시장 현지 날짜 기준 -1일 ~ +14일) */
function* daysAround(mkt: Market, now: number) {
  const l = localParts(TZ[mkt], now);
  for (let i = -1; i <= 14; i++) {
    const [y, m, d] = shift(l.y, l.m, l.d, i);
    const td = tradingDay(mkt, y, m, d);
    if (td) yield td;
  }
}

const NAME_KO: Record<SessionName, string> = { day: '주간거래', pre: '프리마켓', regular: '정규장', after: '애프터마켓' };
const NAME_EN: Record<SessionName, string> = { day: 'Day session', pre: 'Pre-market', regular: 'Regular', after: 'After-hours' };
const SHORT_KO: Record<SessionName, string> = { day: '주간', pre: '프리', regular: '정규', after: '애프터' };
export const sessionName = (n: SessionName, lang: 'ko' | 'en' = 'ko') => (lang === 'ko' ? NAME_KO : NAME_EN)[n];
export const sessionShort = (n: SessionName) => SHORT_KO[n];
const MKT_KO: Record<Market, string> = { US: '미국', KR: '한국' };
const MKT_EN: Record<Market, string> = { US: 'US', KR: 'Korea' };
const WD_KO = ['일', '월', '화', '수', '목', '금', '토'];
const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** KST "HH:MM" */
export const kstHM = (t: number) => {
  const p = localParts('Asia/Seoul', t);
  return `${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`;
};
/** 남은 시간: "3시간 12분", "12분", "1일 3시간"(분 올림) */
export function untilText(ms: number, lang: 'ko' | 'en' = 'ko'): string {
  const m = Math.max(1, Math.ceil(ms / MIN));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60;
  if (lang === 'en') return d ? `${d}d ${h}h` : h ? `${h}h ${mi}m` : `${mi}m`;
  return d ? `${d}일 ${h}시간` : h ? (mi ? `${h}시간 ${mi}분` : `${h}시간`) : `${mi}분`;
}
/** 날짜 단어(KST): 같은 날 "오늘", 다음 날 "내일", 그 밖은 요일("월") */
export function dayWord(now: number, at: number, lang: 'ko' | 'en' = 'ko'): string {
  const a = localParts('Asia/Seoul', now), b = localParts('Asia/Seoul', at);
  const diff = Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / DAY);
  if (lang === 'en') return diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : WD_EN[b.wd];
  return diff === 0 ? '오늘' : diff === 1 ? '내일' : WD_KO[b.wd];
}
/** 다시 열리는 시각 문구: 1시간 이내면 "59분 뒤", 아니면 "오늘/내일/요일 HH:MM"(KST) */
export function whenText(now: number, at: number, lang: 'ko' | 'en' = 'ko'): string {
  if (at - now <= 3_600_000) return lang === 'ko' ? `${untilText(at - now)} 뒤` : `in ${untilText(at - now, 'en')}`;
  return `${dayWord(now, at, lang)} ${kstHM(at)}`;
}

export function marketStatus(mkt: Market, now: number, lang: 'ko' | 'en' = 'ko'): MarketStatus {
  const days = [...daysAround(mkt, now)];
  let current: Seg | null = null, next: Seg | null = null, curDay: TradingDay | null = null, nextDay: TradingDay | null = null, inBreak = false;
  for (const td of days) {
    for (const s of td.segs) {
      if (s.start <= now && now < s.end) { current = s; curDay = td; }
      if (s.start > now && (!next || s.start < next.start)) { next = s; nextDay = td; }
    }
  }
  if (!next || !nextDay) throw new Error(`no session within 14 days for ${mkt}`);
  // 같은 거래일 구간 사이의 틈(한국 08:50~09:00 · 15:30~15:40)
  if (!current && curDay === null) {
    const td = days.find((x) => x.segs[0].start <= now && now < x.segs[x.segs.length - 1].end);
    if (td) { inBreak = true; curDay = td; }
  }
  const day = curDay ?? nextDay;
  const M = lang === 'ko' ? MKT_KO[mkt] : MKT_EN[mkt];
  // 닫혀 있을 때 공휴일 여부: 지금 시각이 속할 거래일(미국은 20:00 ET 이후면 다음 날)이 평일 휴장인지
  let holiday = false;
  if (!current && !inBreak) {
    const l = localParts(TZ[mkt], now);
    const [y, m, d] = mkt === 'US' && l.h >= 20 ? shift(l.y, l.m, l.d, 1) : [l.y, l.m, l.d] as const;
    holiday = isHolidayDate(mkt, y, m, d);
  }
  let label: string;
  if (current) {
    const n = sessionName(current.name, lang);
    label = `${M} · ${current.name === 'day' ? (lang === 'ko' ? `${n} 중` : n) : n}`;
  } else if (inBreak) {
    label = `${M} · ${lang === 'ko' ? `곧 ${next.name === 'regular' ? '정규장' : '애프터'}(${kstHM(next.start)})` : `${sessionName(next.name, 'en')} at ${kstHM(next.start)}`}`;
  } else {
    const w = lang === 'ko' ? (holiday ? '휴장' : '마감') : (holiday ? 'Holiday' : 'Closed');
    label = `${M} · ${w} · ${whenText(now, next.start, lang)}${lang === 'ko' ? ' 열림' : ''}`;
  }
  return {
    market: mkt,
    open: !!current,
    session: current ? current.name : inBreak ? 'break' : 'closed',
    holiday,
    label,
    nextOpen: new Date(next.start),
    next,
    current,
    day,
    nextSessionStarts: day.segs.filter((s) => s.end > now),
  };
}

/** 종목 페이지 상태 줄: 열림 "정규장 선물가", 닫힘 "주말 선물가 · 월 10:00 개장", 틈 "곧 정규장(09:00)" */
export function stockStatusText(mkt: Market, now: number, lang: 'ko' | 'en' = 'ko'): string {
  const s = marketStatus(mkt, now, lang);
  if (s.current) return lang === 'ko' ? `${sessionName(s.current.name)} 선물가` : `${sessionName(s.current.name, 'en')} futures`;
  if (s.session === 'break') return s.label.split(' · ')[1];
  const w = s.holiday ? (lang === 'ko' ? '휴장' : 'Holiday') : closureWord(mkt, now, lang);
  const when = whenText(now, s.next.start, lang);
  return lang === 'ko' ? `${w} 선물가 · ${when} 개장` : `${w} futures · opens ${when}`;
}
/** 닫힌 구간에 토·일이 끼어 있으면 '주말', 아니면 '야간'(평일 밤에는 미국이 끊김 없으므로 주로 한국) */
function closureWord(mkt: Market, now: number, lang: 'ko' | 'en') {
  const wd = localParts(TZ[mkt], now).wd;
  const l = localParts(TZ[mkt], now);
  const weekend = wd === 0 || wd === 6 || (wd === 5 && (mkt === 'US' ? l.h >= 20 : l.h >= 20)) || (wd === 1 && mkt === 'KR' && l.h < 8);
  return lang === 'ko' ? (weekend ? '주말' : '야간') : (weekend ? 'Weekend' : 'Overnight');
}

/** 다음 거래 카드 카운트다운: "월요일 주간거래 개장까지 3시간 12분" (열려 있으면 다음 구간 기준) */
export function countdownText(mkt: Market, now: number, lang: 'ko' | 'en' = 'ko'): string {
  const s = marketStatus(mkt, now, lang);
  const wd = localParts('Asia/Seoul', s.next.start).wd;
  const today = localParts('Asia/Seoul', now);
  const nd = localParts('Asia/Seoul', s.next.start);
  const sameDay = today.y === nd.y && today.m === nd.m && today.d === nd.d;
  if (lang === 'en') return `${sessionName(s.next.name, 'en')} opens in ${untilText(s.next.start - now, 'en')}`;
  const dayWord = sameDay ? '오늘' : `${WD_KO[wd]}요일`;
  return `${dayWord} ${sessionName(s.next.name)} ${s.next.name === 'day' ? '개장' : '시작'}까지 ${untilText(s.next.start - now)}`;
}

/** 다음 거래 카드 막대 라벨: 미국 "주간 10:00 / 프리 18:00 / 정규 23:30 / 애프터 06:00", 한국 애프터는 "15:40~20:00" */
export function segLabels(mkt: Market, td: TradingDay): { name: SessionName; text: string; start: number; end: number }[] {
  // 한국: "프리(NXT) 08:00 / 정규 09:00 / 애프터 15:40"(마감 시각은 카드 아래 "20:00 마감"으로)
  return td.segs.map((s) => ({
    name: s.name, start: s.start, end: s.end,
    text: `${mkt === 'KR' && s.name === 'pre' ? '프리(NXT)' : sessionShort(s.name)} ${kstHM(s.start)}`,
  }));
}

/**
 * 거래 시간 카드: 강조 칸과 아래 한 줄.
 *  - 열림: 진행 중 구간 = 'now'. "지금 프리마켓 · 정규장까지 3시간 12분", 그날 마지막 구간이면 "지금 애프터마켓 · 10:00에 마감"
 *  - 닫힘(틈 포함): 다음 구간 = 'next'. "장 마감 · 내일 08:00 프리마켓 시작 (12시간 뒤)", 공휴일이면 "휴장 · …", 같은 날 틈이면 "곧 시작 · …"
 */
export function tradeCard(mkt: Market, now: number): { mode: 'now' | 'next'; seg: Seg; line: string; close: string } {
  const s = marketStatus(mkt, now);
  const last = s.day.segs[s.day.segs.length - 1];
  const close = `${kstHM(last.end)} 마감`;
  if (s.current) {
    const i = s.day.segs.findIndex((x) => x.start === s.current!.start && x.name === s.current!.name);
    const nx = s.day.segs[i + 1];
    // 다음 구간이 바로 이어지지 않거나(틈) 마지막이면 그 구간의 끝을 기준으로
    const line = nx && nx.start === s.current.end
      ? `지금 ${sessionName(s.current.name)} · ${sessionName(nx.name)}까지 ${untilText(nx.start - now)}`
      : `지금 ${sessionName(s.current.name)} · ${kstHM(s.current.end)}에 마감`;
    return { mode: 'now', seg: s.current, line, close };
  }
  const head = s.session === 'break' ? '곧 시작' : s.holiday ? '휴장' : '장 마감';
  const line = `${head} · ${dayWord(now, s.next.start)} ${kstHM(s.next.start)} ${sessionName(s.next.name)} 시작 (${untilText(s.next.start - now)} 뒤)`;
  return { mode: 'next', seg: s.next, line, close };
}

/** 미국 주간거래 안내 작은 글씨: "10:00 증권사 주간거래(대체거래소) · 11:00부터 거래소 야간 세션"(서머타임 자동) */
export function usDayNote(td: TradingDay): string {
  const day = td.segs.find((s) => s.name === 'day');
  if (!day) return '';
  return `${kstHM(day.start)} 증권사 주간거래(대체거래소) · ${kstHM(day.start + 3_600_000)}부터 거래소 야간 세션`;
}

/** FAQ·SEO용 일반 문구: 겨울·서머타임 대표 시각을 함수로 계산한다 */
export function mondayOpenSentence(mkt: Market): string {
  if (mkt === 'KR') {
    const w = tradingDay('KR', 2026, 12, 7)!;
    const pre = w.segs.find((s) => s.name === 'pre')!, reg = w.segs.find((s) => s.name === 'regular')!;
    return `한국 종목은 월요일 ${kstHM(pre.start)} 넥스트레이드 프리마켓, ${kstHM(reg.start)} 정규장으로 거래가 시작됩니다(휴장일·수능일 등은 시간이 달라집니다).`;
  }
  const w = tradingDay('US', 2026, 12, 7)!, s = tradingDay('US', 2027, 6, 7)!;
  const d = (td: TradingDay, n: SessionName) => kstHM(td.segs.find((x) => x.name === n)!.start);
  return `미국 종목은 한국 시간 월요일 ${d(w, 'day')}(서머타임 ${d(s, 'day')})부터 증권사 주간거래로 거래할 수 있습니다. 프리마켓은 ${d(w, 'pre')}(${d(s, 'pre')}), 정규장은 ${d(w, 'regular')}(${d(s, 'regular')})에 시작합니다. 미국 휴장일에는 다음 거래일로 미뤄집니다.`;
}

/**
 * 기준 문구: 기준 종가의 거래일(시장 현지)을 방문자 기준(KST) 오늘·어제와 비교.
 * 같으면 "오늘 종가", 하루 전이면 "어제 종가", 그보다 앞이면 "금요일 종가". 한국 상장은 '선물 마감'.
 */
export function basisWord(baseDate: string, now: number, lang: 'ko' | 'en', futuresClose = false): string {
  const kst = localParts('Asia/Seoul', now);
  const [cy, cm, cd] = baseDate.split('-').map(Number);
  const diff = Math.round((Date.UTC(kst.y, kst.m - 1, kst.d) - Date.UTC(cy, cm - 1, cd)) / DAY);
  const wd = weekdayOf(cy, cm, cd);
  const w = lang === 'ko' ? (futuresClose ? '선물 마감' : '종가') : (futuresClose ? 'futures close' : 'close');
  if (diff <= 0) return lang === 'ko' ? `오늘 ${w}` : `today's ${w}`;
  if (diff === 1) return lang === 'ko' ? `어제 ${w}` : `yesterday's ${w}`;
  return lang === 'ko' ? `${WD_KO[wd]}요일 ${w}` : `${WD_EN[wd]} ${w}`;
}

/** 지금이 "주말 갭" 구간인지(미국 기준 닫혀 있고 닫힌 구간에 주말이 포함): 홈 "주말에 많이 움직인 종목" 라벨 */
export function isWeekendGap(now: number): boolean {
  const s = marketStatus('US', now);
  if (s.open) return false;
  const l = localParts(TZ.US, now);
  return l.wd === 0 || l.wd === 6 || (l.wd === 5 && l.h >= 20) || s.holiday;
}
