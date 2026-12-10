// 브라우저 기준가 추정(정규장이 끝난 순간의 Binance 체결가 1분봉 등)과 크라우드 제출. 종목 페이지에서 기준가가 없을 때만 동적 import
import { fetchBaseApprox, type BaseMethod, type BaseVenue } from '../lib/base';
import type { Market } from '../lib/market';
import { get, set } from './prefs';
import { exFetch } from '../lib/exrest';
import { cachedBase } from './base';

const hlPost = async (body: object) => (await exFetch('hl', 'https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const inflight = new Map<string, Promise<{ px: number; src: string; fx?: number } | null>>();

/** 기준가 1회 추정(Binance weight 1, 차단 중이면 건너뜀). 같은 탭의 중복 요청은 공유. fx = 계산 시점 환율(기준가와 함께 고정) */
export function estimateBase(t: string, mkt: Market, bm: BaseMethod, venues: BaseVenue[], closeTs: number, fx?: number): Promise<{ px: number; src: string; fx?: number } | null> {
  const c = cachedBase(t, closeTs);
  if (c) return Promise.resolve(c);
  const k = `${t}:${closeTs}`;
  let p = inflight.get(k);
  if (!p) {
    p = fetchBaseApprox(mkt, bm, venues, closeTs, hlPost)
      .then((r) => { const x = r && fx ? { ...r, fx } : r; if (x) set(`wg:b:${t}`, { ts: closeTs, ...x }); return x; })
      .catch(() => null)
      .finally(() => inflight.delete(k));
    inflight.set(k, p);
  }
  return p;
}

/**
 * Binance 방식 기준가(체결가 1분봉 종가)를 서버에 제출(크라우드). 서로 다른 IP 2건 이상이 0.01% 이내로 일치하면 서버가 확정해 모두에게 준다.
 * 같은 종목·마감 시각은 이 브라우저에서 1회만 보낸다.
 */
export function submitBase(t: string, closeTs: number, px: number): Promise<number | null> {
  const k = `wg:bs:${t}`;
  if (get<number>(k, 0) === closeTs) return Promise.resolve(null);
  // fire-and-forget: 화면은 응답을 기다리지 않는다. 확정(2곳 이상 일치)되면 그 값을 돌려준다
  return fetch('/api/base/submit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ symbol: t, closeTime: closeTs, price: px, kind: 'last' }), keepalive: true, signal: AbortSignal.timeout(5000) })
    .then(async (r) => {
      if (r.status !== 409) set(k, closeTs); // 서버가 아직 이 마감을 모르면(409) 다음에 다시
      const j = (await r.json().catch(() => null)) as { status?: string; px?: number } | null;
      return j?.status === 'confirmed' && j.px ? j.px : null;
    })
    .catch(() => null);
}
