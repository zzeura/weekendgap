// 시간대 라벨: 지금 이 종목 가격이 어떤 시간대의 값인지.
//  미국: pre(프리마켓 04:00~) / regular(정규장) / after(애프터마켓 ~20:00, 조기 폐장일은 폐장+4시간) / night(야간) / closed(주말·휴장)
//  한국: regular(정규장) / nxt(NXT 애프터 ~20:00) / night(야간) / closed(주말·휴장)
import { localParts, marketTz, sessionOn, isTradingDay, zonedToUtc, lastClose, type Market } from './market';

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
export function basisWord(mkt: Market, now: number, lang: 'ko' | 'en'): string {
  const close = lastClose(mkt, now);
  const kst = localParts('Asia/Seoul', now);
  const [cy, cm, cd] = close.date.split('-').map(Number);
  const diff = Math.round((Date.UTC(kst.y, kst.m - 1, kst.d) - Date.UTC(cy, cm - 1, cd)) / DAY);
  const wd = new Date(Date.UTC(cy, cm - 1, cd)).getUTCDay();
  const ko = ['일', '월', '화', '수', '목', '금', '토'][wd] + '요일';
  const en = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][wd];
  if (diff <= 0) return lang === 'ko' ? '오늘 종가' : "today's close";
  if (diff === 1) return lang === 'ko' ? '어제 종가' : "yesterday's close";
  return lang === 'ko' ? `${ko} 종가` : `${en} close`;
}
