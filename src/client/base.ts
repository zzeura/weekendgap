// 기준가·환율 조회(Worker가 D1/KV에 기록한 값, 같은 도메인 Pages Function) + 브라우저 기준가 추정(Binance 방식)
import { API_BASE } from '../config';
import { fetchBaseApprox, type BaseMethod, type BaseVenue } from '../lib/base';
import type { Market } from '../lib/market';
import { get, set } from './prefs';

export interface BaseResp {
  fx: { rate: number; src: 'interbank' | 'usdt'; date: string } | null;
  base: Record<string, { px: number; ts: number; kind?: 'official' | 'provisional'; src?: string }>;
}

export async function fetchBase(): Promise<BaseResp | null> {
  try {
    const r = await fetch(`${API_BASE}/base`, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    return (await r.json()) as BaseResp;
  } catch {
    return null;
  }
}

/**
 * 브라우저 기준가 추정: Binance 인덱스 방식(bm='bn')은 서버가 Binance에 막혀 여기서만 계산할 수 있다.
 * 같은 종가 시점 값은 바뀌지 않으므로 localStorage에 캐시한다.
 */
export async function estimateBase(t: string, mkt: Market, bm: BaseMethod, venues: BaseVenue[], closeTs: number): Promise<{ px: number; src: string } | null> {
  const key = `wg:b:${t}`;
  const c = get<{ ts: number; px: number; src: string } | null>(key, null);
  if (c && c.ts === closeTs) return c;
  try {
    const r = await fetchBaseApprox(mkt, bm, venues, closeTs);
    if (r) set(key, { ts: closeTs, ...r });
    return r;
  } catch {
    return null;
  }
}
