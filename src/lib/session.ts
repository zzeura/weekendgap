// 시간대 라벨: 지금 이 종목 가격이 어떤 시간대의 값인지.
//  미국: pre(프리마켓 04:00~) / regular(정규장) / after(애프터마켓 ~20:00, 조기 폐장일은 폐장+4시간) / night(야간) / closed(주말·휴장)
//  한국: regular(정규장) / nxt(NXT 애프터 ~20:00) / night(야간) / closed(주말·휴장)
import { localParts, marketTz, sessionOn, isTradingDay, zonedToUtc, lastClose, nextSession, type Market } from './market';

export type SessionKind = 'pre' | 'regular' | 'after' | 'nxt' | 'night' | 'closed';

const DAY = 86_400_000;
function shift(y: number, m: number, d: number, n: number) {
  const t = new Date(Date.UTC(y, m - 1, d) + n * DAY);
  return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()] as const;
}

export function sessionKind(mkt: Market, now: number): SessionKind {
  const tz = marketTz(mkt);
  const l = localParts(tz, now);
  const today = sessionOn(mkt, l.y, l.m, l.d);
  const prevTrading = isTradingDay(mkt, ...shift(l.y, l.m, l.d, -1));
  const nextTrading = isTradingDay(mkt, ...shift(l.y, l.m, l.d, 1));
  if (!today) return 'closed';
  const at = (h: number, mi: number) => zonedToUtc(tz, l.y, l.m, l.d, h, mi);
  if (now >= today.open && now < today.close) return 'regular';
  if (now >= today.close) {
    // 미국 애프터는 폐장+4시간(조기 폐장일 17:00, 평소 20:00), 한국 NXT 애프터는 항상 20:00까지
    const afterEnd = mkt === 'US' ? Math.min(at(20, 0), today.close + 4 * 3_600_000) : at(20, 0);
    if (now < afterEnd) return mkt === 'US' ? 'after' : 'nxt';
    return nextTrading ? 'night' : 'closed';
  }
  // 개장 전
  if (mkt === 'US' && now >= at(4, 0)) return 'pre';
  return prevTrading ? 'night' : 'closed';
}

export function sessionLabel(k: SessionKind, lang: 'ko' | 'en'): string {
  const ko: Record<SessionKind, string> = { pre: '프리마켓', regular: '정규장(선물 기준)', after: '애프터마켓', nxt: 'NXT 애프터', night: '야간 참고가', closed: '주말·휴장 참고가' };
  const en: Record<SessionKind, string> = { pre: 'Pre-market', regular: 'Regular (futures)', after: 'After-hours', nxt: 'NXT after-hours', night: 'Overnight ref.', closed: 'Weekend/holiday ref.' };
  return (lang === 'ko' ? ko : en)[k];
}

/**
 * 기준 문구: 기준 종가의 거래일(시장 현지)을 방문자 기준(KST) 오늘·어제와 비교한다.
 * 같으면 "오늘 종가", 하루 전이면 "어제 종가", 그보다 앞이면(휴장 사이) "금요일 종가"처럼 요일.
 */
export function basisWord(mkt: Market, now: number, lang: 'ko' | 'en', futuresClose = false): string {
  const close = lastClose(mkt, now);
  const kst = localParts('Asia/Seoul', now);
  const [cy, cm, cd] = close.date.split('-').map(Number);
  const diff = Math.round((Date.UTC(kst.y, kst.m - 1, kst.d) - Date.UTC(cy, cm - 1, cd)) / DAY);
  const wd = new Date(Date.UTC(cy, cm - 1, cd)).getUTCDay();
  const ko = ['일', '월', '화', '수', '목', '금', '토'][wd] + '요일';
  const en = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][wd];
  // KRX 상장 종목은 기준가가 공식 종가가 아니라 선물 마감 가격이므로 "선물 마감"이라 부른다
  const w = lang === 'ko' ? (futuresClose ? '선물 마감' : '종가') : (futuresClose ? 'futures close' : 'close');
  if (diff <= 0) return lang === 'ko' ? `오늘 ${w}` : `today's ${w}`;
  if (diff === 1) return lang === 'ko' ? `어제 ${w}` : `yesterday's ${w}`;
  return lang === 'ko' ? `${ko} ${w}` : `${en} ${w}`;
}

// ── 상태 라벨 "● {시간대} 선물가 · {다음 개장}" (방문자 KST 기준) ─────────────────────
/** 시간대 단어. 휴장 중인데 주말이 끼지 않은 평일 휴장일은 '휴장' */
export function sessionWord(mkt: Market, now: number, lang: 'ko' | 'en'): string {
  const k = sessionKind(mkt, now);
  const ko: Record<SessionKind, string> = { pre: '프리마켓', regular: '장중', after: '애프터', nxt: 'NXT 애프터', night: '야간', closed: '주말' };
  const en: Record<SessionKind, string> = { pre: 'Pre-market', regular: 'Regular', after: 'After-hours', nxt: 'NXT after-hours', night: 'Overnight', closed: 'Weekend' };
  if (k === 'closed' && !closureHasWeekend(mkt, now)) return lang === 'ko' ? '휴장' : 'Holiday';
  return (lang === 'ko' ? ko : en)[k];
}

/** 지금 휴장 구간(직전 종가 ~ 다음 개장) 안에 토·일이 있는지 */
function closureHasWeekend(mkt: Market, now: number): boolean {
  const from = lastClose(mkt, now).close, to = nextSession(mkt, now).open;
  for (let t = from; t <= to; t += 6 * 3_600_000) {
    const wd = localParts(marketTz(mkt), t).wd;
    if (wd === 0 || wd === 6) return true;
  }
  return false;
}

/** 다음 개장(장중이면 빈 문자열): "오늘 23:30 개장" / "내일 09:00 개장" / "월 23:30 개장" (KST) */
export function nextOpenText(mkt: Market, now: number, lang: 'ko' | 'en'): string {
  if (sessionKind(mkt, now) === 'regular') return '';
  const open = nextSession(mkt, now).open;
  const a = localParts('Asia/Seoul', now), b = localParts('Asia/Seoul', open);
  const days = Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
  const hm = `${String(b.h).padStart(2, '0')}:${String(b.mi).padStart(2, '0')}`;
  const wdKo = ['일', '월', '화', '수', '목', '금', '토'][b.wd], wdEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][b.wd];
  if (lang === 'ko') return `${days === 0 ? '오늘' : days === 1 ? '내일' : wdKo} ${hm} 개장`;
  return `opens ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : wdEn} ${hm}`;
}

/** 상태 라벨 본문(점 제외): "주말 선물가 · 월 23:30 개장" + 경과("· 12초 전") */
export function statusText(mkt: Market, now: number, lang: 'ko' | 'en', ageSec: number | null): string {
  const parts = [`${sessionWord(mkt, now, lang)} ${lang === 'ko' ? '선물가' : 'futures'}`];
  const no = nextOpenText(mkt, now, lang);
  if (no) parts.push(no);
  if (ageSec !== null && ageSec > 5) {
    parts.push(lang === 'ko'
      ? ageSec <= 60 ? `${ageSec}초 전` : ageSec < 3600 ? `${Math.floor(ageSec / 60)}분 전` : `${Math.floor(ageSec / 3600)}시간 전`
      : ageSec <= 60 ? `${ageSec}s ago` : ageSec < 3600 ? `${Math.floor(ageSec / 60)}m ago` : `${Math.floor(ageSec / 3600)}h ago`);
  }
  return parts.join(' · ');
}
