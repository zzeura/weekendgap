// 가격 계산: 대표가(거래대금 가중 중앙값), 거래소 간 괴리, 유동성 등급, 등락률.
import { DIVERGENCE_THRESHOLD, LIQ_LOW_USD, LIQ_MID_USD } from '../config';

export interface VenuePx { px: number; vol: number }

/**
 * 거래대금(24h) 가중 중앙값.
 * 가격 오름차순으로 누적 가중치가 전체의 절반에 처음 도달하는 가격. 정확히 절반에서 끊기면
 * 그 가격과 다음 가격의 평균을 쓴다(가중치가 같은 2개 거래소 → 단순 평균).
 * 거래대금이 모두 0이면 단순 중앙값으로 대체한다.
 */
export function weightedMedian(items: VenuePx[]): number | null {
  const xs = items.filter((x) => Number.isFinite(x.px) && x.px > 0).sort((a, b) => a.px - b.px);
  if (xs.length === 0) return null;
  const w = xs.map((x) => (Number.isFinite(x.vol) && x.vol > 0 ? x.vol : 0));
  const total = w.reduce((a, b) => a + b, 0);
  if (total === 0) {
    const mid = (xs.length - 1) / 2;
    return (xs[Math.floor(mid)].px + xs[Math.ceil(mid)].px) / 2;
  }
  const half = total / 2;
  let acc = 0;
  for (let i = 0; i < xs.length; i++) {
    acc += w[i];
    if (Math.abs(acc - half) <= total * 1e-12) {
      // 정확히 절반: 다음으로 가중치가 있는 가격과 평균
      for (let j = i + 1; j < xs.length; j++) if (w[j] > 0) return (xs[i].px + xs[j].px) / 2;
      return xs[i].px;
    }
    if (acc > half) return xs[i].px;
  }
  return xs[xs.length - 1].px;
}

/** 거래소 간 괴리율 = (최고가 - 최저가) / 대표가. 거래소가 1개면 0 */
export function divergence(items: VenuePx[], rep: number): number {
  const ps = items.map((x) => x.px).filter((p) => Number.isFinite(p) && p > 0);
  if (ps.length < 2 || !(rep > 0)) return 0;
  return (Math.max(...ps) - Math.min(...ps)) / rep;
}

/** 경계값(정확히 0.7%)은 배지 없음. 부동소수점 오차(100.7/100 → 0.00700000000000003)를 허용오차로 흡수한다 */
export const isDivergent = (items: VenuePx[], rep: number) =>
  divergence(items, rep) > DIVERGENCE_THRESHOLD + 1e-12;

export type Liquidity = 'low' | 'mid' | null;

/** 24h 거래대금 합계(USD) 기준 유동성 등급. 충분하면 null(배지 없음) */
export function liquidity(totalVolUsd: number): Liquidity {
  if (!(totalVolUsd >= LIQ_LOW_USD)) return 'low';
  if (totalVolUsd < LIQ_MID_USD) return 'mid';
  return null;
}

/** 등락률 = 대표가/기준가 - 1 */
export const change = (rep: number, base: number): number | null =>
  rep > 0 && base > 0 ? rep / base - 1 : null;

/** 거래소 한 곳의 시세. ox=오라클(HL)·인덱스(Binance), f=연환산 펀딩, sp=매수-매도 스프레드 비율 */
export interface VenueState { px: number; vol: number; ox?: number | null; f?: number | null; sp?: number | null }

export interface Aggregate {
  rep: number | null; vol: number;
  gap: number | null; // 마크/오라클 - 1 (거래대금 가중 평균)
  funding: number | null; // 연환산 펀딩(거래대금 가중 평균)
  spread: number | null; // 스프레드(거래대금 가중 평균)
  diverge: boolean; thin: boolean;
}

function wavg(xs: { v: number; w: number }[]): number | null {
  const ok = xs.filter((x) => Number.isFinite(x.v));
  if (!ok.length) return null;
  const tw = ok.reduce((a, b) => a + b.w, 0);
  return tw > 0 ? ok.reduce((a, b) => a + b.v * b.w, 0) / tw : ok.reduce((a, b) => a + b.v, 0) / ok.length;
}

/** 여러 거래소 시세 → 대표가와 보조 지표 */
export function aggregate(venues: VenueState[], thinSpread: number): Aggregate {
  const live = venues.filter((v) => v.px > 0);
  const rep = weightedMedian(live);
  const vol = live.reduce((a, b) => a + (b.vol > 0 ? b.vol : 0), 0);
  const w = (v: VenueState) => (v.vol > 0 ? v.vol : 0);
  const gap = wavg(live.filter((v) => v.ox && v.ox > 0).map((v) => ({ v: v.px / v.ox! - 1, w: w(v) })));
  const funding = wavg(live.filter((v) => v.f != null).map((v) => ({ v: v.f!, w: w(v) })));
  const spread = wavg(live.filter((v) => v.sp != null && v.sp >= 0).map((v) => ({ v: v.sp!, w: w(v) })));
  return {
    rep, vol, gap, funding, spread,
    diverge: rep !== null && isDivergent(live, rep),
    thin: spread !== null && spread > thinSpread,
  };
}

// ── 헤드라인 단일 거래소 기준 ──────────────────────────────────────────
// 대표가 = universe 빌드 시점 24h 거래대금 1위 거래소의 마크가(가공 없음).
// 그 거래소 가격이 없으면(연결 끊김 등) 다음 순위(거래대금 순)로 임시 전환하고 provisional=true.
export interface HeadVenue extends VenueState { sym: string; ex: string }

export function headline<T extends HeadVenue>(venues: T[], head: string | undefined): { v: T | null; provisional: boolean } {
  const live = venues.filter((v) => v.px > 0);
  const h = live.find((v) => v.sym === head);
  if (h) return { v: h, provisional: false };
  const next = [...live].sort((a, b) => (b.vol || 0) - (a.vol || 0))[0] ?? null;
  return { v: next, provisional: next !== null };
}

/** 헤드라인 대비 % (다른 거래소 가격 / 헤드라인 − 1) */
export const vsHead = (px: number, headPx: number): number | null => (px > 0 && headPx > 0 ? px / headPx - 1 : null);

/** 다른 거래소 중 하나라도 헤드라인과 0.7% 넘게 차이 나면 true */
export function divergentFromHead(venues: VenueState[], headPx: number): boolean {
  return venues.some((v) => v.px > 0 && headPx > 0 && Math.abs(v.px / headPx - 1) > DIVERGENCE_THRESHOLD + 1e-12);
}
