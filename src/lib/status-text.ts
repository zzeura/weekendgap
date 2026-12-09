// 종목 페이지 상태 줄 문구(따로 둔 이유: 홈 번들에 copy.ts가 딸려 들어가지 않게. 종목 페이지·선물 없는 종목 페이지만 쓴다)
import { marketStatus, sessionName, whenText, kstHM, TZ } from './market-session';
import { localParts, type Market } from './market';
import { STATUS_COPY } from './copy';

/** 종목 페이지 상태 줄(문구 copy.ts STATUS_COPY)
 *  - 열림: "{세션}"(정규장·주간거래·프리마켓·애프터마켓). 가격 출처(거래소 선물)는 오른쪽(client/stl.ts)
 *  - 닫힘(평일 밤·구간 사이 틈·주말·휴장): "{장 마감|주말|휴장} · {다음 개장} 개장". 다음 개장 = 다음에 열리는 구간(미국은 주간거래 포함), KST.
 *    1시간 미만 "32분 뒤", 휴장은 날짜 "12/26 09:00", 그 밖엔 "내일 09:00"·"월 09:00"(market-session whenText) */
export function stockStatusText(mkt: Market, now: number, lang: 'ko' | 'en' = 'ko'): string {
  const s = marketStatus(mkt, now, lang), c = STATUS_COPY[lang];
  if (s.current) return sessionName(s.current.name, lang);
  const at = s.next.start;
  const w = s.session === 'break' ? c.closed : s.holiday ? c.holiday : isWeekendClosure(mkt, now) ? c.weekend : c.closed;
  const k = localParts('Asia/Seoul', at);
  const when = s.holiday && at - now > 3_600_000 ? `${k.m}/${k.d} ${kstHM(at)}` : whenText(now, at, lang);
  return `${w} · ${c.opens(when)}`;
}
/** 닫힌 구간에 토·일이 끼어 있으면 주말(평일 밤 닫힘은 '장 마감') */
function isWeekendClosure(mkt: Market, now: number) {
  const l = localParts(TZ[mkt], now), wd = l.wd;
  return wd === 0 || wd === 6 || (wd === 5 && l.h >= 20) || (wd === 1 && mkt === 'KR' && l.h < 8);
}
