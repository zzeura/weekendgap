// 맥 예약 작업(scripts/mac-base.ts)이 계산한 바이낸스 방식 종목의 기준가(data/mac-base.json, 커밋).
//  - 계산은 브라우저와 같은 함수(src/lib/base.ts fetchBaseApprox, 체결가 1분봉)를 그대로 쓴다. 다른 점은 맥이 하루 1번 미리 해 둔다는 것뿐
//  - Pages 빌드(scripts/build-snapshot.ts)가 스냅샷에 넣는다. 우선순위: 공식 종가 > 군중 확정(크라우드) > 맥 > 그 밖(이번 계산·이전 스냅샷·서버 대체값)
//  - 맥이 돌지 않은 날엔 이 파일에 그 마감 값이 없어 지금처럼 방문자 브라우저가 계산·제출한다(그 경로는 그대로 둔다)
import { lastClose, nextSession, type Market } from './market.ts';

export interface MacItem { px: number; src: string; fx?: number }
export interface MacMarket { close: number; date: string; at: number; n: number; items: Record<string, MacItem> }
export type MacBase = Partial<Record<Market, MacMarket>>;
/** /api/base 한 줄(KV 'base') */
export interface ServerBase { px: number; ts: number; kind?: string; src?: string; fx?: number }

/** 마감 뒤 이만큼 지나야 계산한다(미국 16:00 ET 마감 → 맥 07:30 KST 실행, 한국 15:30 마감 → 16:00 KST 이후) */
export const MAC_AFTER_MS = 30 * 60_000;
/** 직전 기준가와 이 비율 넘게 다르면 기록하지 않는다(로그만, 그 종목은 브라우저 계산으로) */
export const MAC_MAX_JUMP = 0.3;
/** 바이낸스 호출 간격: 분당 가중치 한도 2400의 5% 미만(klines limit 2 = weight 1 → 분당 100회) */
export const MAC_GAP_MS = 600;

/** 이 시장의 직전 마감을 지금 계산할 차례인가: 마감 30분 뒤이고 그 마감을 아직 시도하지 않았으면 그 마감 시각, 아니면 null */
export function macDue(mkt: Market, now: number, tried?: number | null): number | null {
  const c = lastClose(mkt, now).close;
  return now >= c + MAC_AFTER_MS && tried !== c ? c : null;
}

/** 서버에 이미 그 마감의 기준가가 있나(공식·군중 확정 등). 대체값(fallback)은 없는 것으로 본다(맥 값이 대신한다) */
export const hasServerBase = (y: ServerBase | undefined, close: number) => !!y && y.ts === close && y.kind !== 'fallback';

/** 값이 터무니없지 않은가: 비교할 값(직전 기준가 등)이 없으면 통과 */
export const saneBase = (px: number, ref: number | null | undefined) =>
  Number.isFinite(px) && px > 0 && (!ref || !(ref > 0) || Math.abs(px / ref - 1) <= MAC_MAX_JUMP);

/** 스냅샷용: 그 종목·그 마감의 맥 값(없으면 null) */
export function macItem(mac: MacBase | null | undefined, t: string, mkt: Market, close: number): MacItem | null {
  const m = mac?.[mkt];
  return m && m.close === close ? m.items[t] ?? null : null;
}

/**
 * 스냅샷 기준가 선택(공식·군중 확정 > 맥). 맥 값이 없으면 null → 호출자가 원래 순서(이번 계산 > 이전 스냅샷 > 서버 대체값)로.
 * d = 같은 마감의 /api/base 값(없으면 null)
 */
export function pickMac(d: ServerBase | null, mi: MacItem | null): { px: number; kind: 'official' | 'provisional' | 'mac'; src: string | null; fx: number | null } | null {
  if (!mi) return null;
  if (d && d.kind !== 'fallback') return { px: d.px, kind: d.kind === 'official' ? 'official' : 'provisional', src: d.src ?? null, fx: d.fx ?? null };
  return { px: mi.px, kind: 'mac', src: `mac:${mi.src}`, fx: mi.fx ?? null };
}

/** 관리 화면 경고용: 빌드 시각 3일 전부터 40일 뒤까지 그 시장의 정규장 마감 시각(관리 화면 스크립트가 market.ts를 싣지 않게 빌드가 미리 계산) */
export function closesAround(mkt: Market, now: number): number[] {
  const out: number[] = [];
  for (let t = now - 3 * 86_400_000; t < now + 40 * 86_400_000;) {
    const s = nextSession(mkt, t);
    out.push(s.close);
    t = s.close + 1;
  }
  return out;
}
