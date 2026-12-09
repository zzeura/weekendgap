// 종목 상세·선물 없는 종목 페이지 상단 첫 줄 왼쪽 = 실시간 출처 "● {거래소} 선물 · HH:MM:SS 체결" (순수 함수: 화면 코드와 테스트가 같이 쓴다)
//  - 체결 시각은 실제 체결을 받았을 때만. 받기 전에는 "● {거래소} 선물"까지
//  - 점: 새 체결마다 0.4초 반짝(화면 코드), 체결 전·마지막 체결 10분 경과면 회색
//  - 한 줄에 안 들어가면(375px 등) 1) "체결" 2) "선물" 순서로 숨긴다. 오른쪽 $/원 토글은 항상 보인다
import { kstHMS } from './bn-trade';

export const TRADE_OLD_MS = 600_000;

export interface FeedLine { venue: string; fut: string; time: string | null; traded: string; live: boolean; old: boolean }

/** at = 마지막 실제 체결 시각(UTC ms, 0 = 아직 없음) */
export function feedLine(venue: string, at: number, now: number, lang: 'ko' | 'en' = 'ko'): FeedLine {
  const time = at ? kstHMS(at) : null; // KST HH:MM:SS, 초 단위 내림
  const old = !!at && now - at >= TRADE_OLD_MS;
  return { venue, fut: lang === 'ko' ? '선물' : 'futures', time, traded: lang === 'ko' ? '체결' : 'trade', live: !!at && !old, old };
}

/** 첫 줄 문구(숨김 상태 반영). 테스트·접근성 라벨용 */
export function feedText(l: FeedLine, hide: { traded: boolean; fut: boolean } = { traded: false, fut: false }): string {
  let s = l.venue;
  if (!hide.fut) s += ` ${l.fut}`;
  if (l.time) s += ` · ${l.time}${hide.traded ? '' : ` ${l.traded}`}`;
  return s;
}

/** 넘침 시 숨김 순서: over(hide)가 true인 동안 "체결" → "선물" 순서로 숨긴다 */
export function fitHide(hasTime: boolean, over: (hide: { traded: boolean; fut: boolean }) => boolean): { traded: boolean; fut: boolean } {
  const hide = { traded: false, fut: false };
  if (hasTime && over(hide)) hide.traded = true;
  if (over(hide)) hide.fut = true;
  return hide;
}
