// 종목 상세 전용 장 시간 문구(거래 시간 카드·주말 닫힘·한 줄 요약). 계산은 market-session.ts 함수만 쓴다(하드코딩된 KST 시각 금지).
// market-session.ts에서 내용 그대로 옮겨 온 것: 홈 첫 화면 JS 묶음에 들어가지 않게 따로 둔다(홈은 marketStatus·isWeekendGap·untilText만 쓴다)
import { localParts, type Market } from './market';
import { marketStatus, kstHM, sessionName, sessionShort, untilText, dayWord, TZ, MKT_KO, MKT_EN, type SessionName, type TradingDay, type Seg } from './market-session';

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

/** 미국 거래 시간 카드 작은 글씨: "10:00부터 증권사 앱에서 거래할 수 있어요"(주간거래 시작 시각, 서머타임 자동) */
export function usDayNote(td: TradingDay, lang: 'ko' | 'en' = 'ko'): string {
  const day = td.segs.find((s) => s.name === 'day');
  if (!day) return '';
  return lang === 'ko' ? `${kstHM(day.start)}부터 증권사 앱에서 거래할 수 있어요` : `Tradable in Korean brokerage apps from ${kstHM(day.start)} KST`;
}

/** 닫힌 구간에 토·일이 끼어 있는지(주말 닫힘). 종목 페이지 차트 기본 탭(주말이면 1주) 등 */
export function isWeekendClosure(mkt: Market, now: number): boolean {
  if (marketStatus(mkt, now).open) return false;
  const l = localParts(TZ[mkt], now), wd = l.wd;
  return wd === 0 || wd === 6 || (wd === 5 && l.h >= 20) || (wd === 1 && mkt === 'KR' && l.h < 8);
}

/**
 * 종목 페이지 24시간 범위 바 아래 한 줄 요약: "{국가} {지금 세션 또는 장 마감} · {다음 세션 시각 + 이름}"
 *  예: "한국 장 마감 · 내일 08:00 프리마켓", "미국 프리마켓 · 23:30 정규장". 다음 세션이 오늘(KST)이면 시각만, 아니면 "내일"·요일 + 시각
 */
export function sessionSummary(mkt: Market, now: number, lang: 'ko' | 'en' = 'ko'): string {
  const s = marketStatus(mkt, now, lang);
  const M = lang === 'ko' ? MKT_KO[mkt] : MKT_EN[mkt];
  const cur = s.current ? sessionName(s.current.name, lang) : s.holiday ? (lang === 'ko' ? '휴장' : 'Holiday') : (lang === 'ko' ? '장 마감' : 'Closed');
  const d = dayWord(now, s.next.start, lang);
  const when = d === (lang === 'ko' ? '오늘' : 'today') ? kstHM(s.next.start) : `${d} ${kstHM(s.next.start)}`;
  return `${M} ${cur} · ${when} ${sessionName(s.next.name, lang)}`;
}
