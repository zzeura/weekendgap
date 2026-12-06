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

export const isDivergent = (items: VenuePx[], rep: number) =>
  divergence(items, rep) > DIVERGENCE_THRESHOLD;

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
