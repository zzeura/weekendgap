// 종목 페이지 상태 줄 문구(따로 둔 이유: 홈 번들에 copy.ts가 딸려 들어가지 않게. 종목 페이지·선물 없는 종목 페이지만 쓴다)
import { marketStatus, sessionName, TZ } from './market-session';
import { localParts, type Market } from './market';
import { STATUS_COPY } from './copy';

/** 종목 페이지 상태 줄 "{장 상태} · 해외 선물가"(문구는 copy.ts STATUS_COPY): 열림 "정규장 · 해외 선물가", 닫힘 "주말 · 해외 선물가"·
 *  "휴장 · 해외 선물가"·"장 마감 · 해외 선물가", 구간 사이 틈은 그대로 "곧 정규장(09:00)" */
export function stockStatusText(mkt: Market, now: number, lang: 'ko' | 'en' = 'ko'): string {
  const s = marketStatus(mkt, now, lang), c = STATUS_COPY[lang];
  if (s.session === 'break') return s.label.split(' · ')[1];
  const w = s.current ? sessionName(s.current.name, lang) : s.holiday ? c.holiday : isWeekendClosure(mkt, now) ? c.weekend : c.closed;
  return `${w} · ${c.fut}`;
}
/** 닫힌 구간에 토·일이 끼어 있으면 주말(평일 밤 닫힘은 '장 마감') */
function isWeekendClosure(mkt: Market, now: number) {
  const l = localParts(TZ[mkt], now), wd = l.wd;
  return wd === 0 || wd === 6 || (wd === 5 && l.h >= 20) || (wd === 1 && mkt === 'KR' && l.h < 8);
}
