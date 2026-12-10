// 종목 상세 탭 제목(브라우저 탭에 보이는 실시간 가격). 검색용 제목(빌드된 HTML의 <title>)은 바꾸지 않고, 실시간일 때만 덮어쓴다.
// 형식: "{가격} {등락률} {종목명} | 주말갭". 값이 실시간이 아니면(끊김·멈춤·오래 숨겨 구독을 내림·이전 방문 값) 원래 제목.
export interface TabLive {
  /** 화면에 쓰는 가격 글자(없으면 null) */
  px: string | null;
  /** 등락률 글자("+1.23%"), 기준가가 없으면 null */
  pct: string | null;
  /** 지금 실시간으로 받고 있는 값인지(소켓 연결 + 구독 중 + 이어진 값 + 오래되지 않음) */
  live: boolean;
}

/** 실시간 탭 제목. 원래 제목의 " | 브랜드" 꼬리를 그대로 쓴다 */
export function tabTitle(orig: string, name: string, s: TabLive): string {
  if (!s.live || !s.px) return orig;
  const i = orig.lastIndexOf(' | ');
  const brand = i >= 0 ? orig.slice(i + 3) : '';
  return [s.px, s.pct, name].filter(Boolean).join(' ') + (brand ? ` | ${brand}` : '');
}

/** 최대 1초에 한 번 갱신. 지금 값을 바로 쓸 수 없으면 남은 시간 뒤 마지막 요청 값으로 */
export const TAB_TITLE_MS = 1000;
export function nextTitleAt(lastAt: number, now: number): number {
  return Math.max(now, lastAt + TAB_TITLE_MS);
}
