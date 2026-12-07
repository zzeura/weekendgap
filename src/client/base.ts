// 기준가·환율 조회(Worker가 D1/KV에 기록한 값, 같은 도메인 Pages Function) + 브라우저 기준가 추정(Binance 방식)
import { API_BASE } from '../config';
import { fetchBaseApprox, type BaseMethod, type BaseVenue } from '../lib/base';
import type { Market } from '../lib/market';
import { get, set } from './prefs';
import { exFetch } from '../lib/exrest';

export interface BaseResp {
  fx: { rate: number; src: 'interbank' | 'usdt'; date: string } | null;
  base: Record<string, { px: number; ts: number; kind?: 'official' | 'provisional'; src?: string }>;
}

let baseP: Promise<BaseResp | null> | null = null, baseAt = 0;
/** /api/base(엣지 캐시 60초). 같은 페이지·사이트 내 이동에서 60초 동안은 한 번만 받는다 */
export function fetchBase(): Promise<BaseResp | null> {
  if (!baseP || Date.now() - baseAt > 60_000) { baseAt = Date.now(); baseP = fetchBase0(); }
  return baseP;
}
async function fetchBase0(): Promise<BaseResp | null> {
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
/** 이 브라우저가 이미 계산해 둔 기준가(요청 없음). 홈·목록은 이것만 쓴다 */
export function cachedBase(t: string, closeTs: number): { px: number; src: string } | null {
  const c = get<{ ts: number; px: number; src: string } | null>(`wg:b:${t}`, null);
  return c && c.ts === closeTs ? c : null;
}

const hlPost = async (body: object) => (await exFetch('hl', 'https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const inflight = new Map<string, Promise<{ px: number; src: string } | null>>();

/** 종목 페이지 전용: 기준가 1회 추정(Binance weight 1, 차단 중이면 건너뜀). 같은 탭의 중복 요청은 공유 */
export function estimateBase(t: string, mkt: Market, bm: BaseMethod, venues: BaseVenue[], closeTs: number): Promise<{ px: number; src: string } | null> {
  const c = cachedBase(t, closeTs);
  if (c) return Promise.resolve(c);
  const k = `${t}:${closeTs}`;
  let p = inflight.get(k);
  if (!p) {
    p = fetchBaseApprox(mkt, bm, venues, closeTs, hlPost)
      .then((r) => { if (r) set(`wg:b:${t}`, { ts: closeTs, ...r }); return r; })
      .catch(() => null)
      .finally(() => inflight.delete(k));
    inflight.set(k, p);
  }
  return p;
}

/**
 * Binance 방식 기준가를 서버에 제출(크라우드). 서로 다른 IP 2건 이상이 0.01% 이내로 일치하면 서버가 확정해 모두에게 준다.
 * 같은 종목·마감 시각은 이 브라우저에서 1회만 보낸다.
 */
export function submitBase(t: string, closeTs: number, px: number) {
  const k = `wg:bs:${t}`;
  if (get<number>(k, 0) === closeTs) return;
  fetch('/api/base/submit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ symbol: t, closeTime: closeTs, price: px }), keepalive: true })
    // 서버가 아직 이 마감을 모르면(409) 다음 방문에 다시 보낸다
    .then((r) => { if (r.status !== 409) set(k, closeTs); })
    .catch(() => {});
}
