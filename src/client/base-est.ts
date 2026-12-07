// 브라우저 기준가 추정(Binance 인덱스 1분봉 등)과 크라우드 제출. 종목 페이지에서 기준가가 없을 때만 동적 import
import { fetchBaseApprox, type BaseMethod, type BaseVenue } from '../lib/base';
import type { Market } from '../lib/market';
import { get, set } from './prefs';
import { exFetch } from '../lib/exrest';
import { cachedBase } from './base';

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
