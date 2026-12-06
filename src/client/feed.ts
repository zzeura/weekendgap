// 실시간 가격 공급. 지금은 목업(랜덤 워크)만 있다 — 데이터 연결 단계에서 거래소 WS로 교체한다.
export type Tick = (sym: string, px: number, vol?: number) => void;
export interface FeedVenue { ex: 'hl' | 'bn'; dex?: string; sym: string; px: number; vol: number }

export function startFeed(venues: FeedVenue[], mock: boolean, onTick: Tick) {
  if (!mock) return;
  const cur = new Map(venues.map((v) => [v.sym, v.px]));
  setInterval(() => {
    const drift = (Math.random() - 0.5) * 0.0016;
    for (const v of venues) {
      const p = cur.get(v.sym)! * (1 + drift + (Math.random() - 0.5) * 0.0004);
      cur.set(v.sym, p);
      onTick(v.sym, p);
    }
  }, 2500);
}
