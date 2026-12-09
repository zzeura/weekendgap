// 종목 상세 첫 값 + 24h 거래대금: 전 종목 ticker/price 대신 그 심볼 하나의 REST /fapi/v1/ticker/24hr(weight 1)로 최근 체결가와 quoteVolume을 함께.
// @ticker(거래대금)는 체결이 있을 때만 오므로, 체결이 뜸한 종목은 이게 없으면 "거래소별 가격"의 거래대금이 "—"로 남는다.
// 페이지 진입·숨김 복귀(놓친 사이 맞추기, store.ts refresh) 때 1회, 같은 심볼은 탭당 60초에 1번(sessionStorage wg:t24:심볼), 418/429 차단 상태 준수. <head>에서 먼저 보낸 요청(window.__wgT24, EarlyWs.astro)을 넘겨받는다
import { BN_T24, BN_TRADES } from '../lib/feedplan';
import { restOnce, putRest, putLastTrade } from './store';
import { exFetch, noteBan, blockedUntil } from '../lib/exrest';

type T24 = { symbol: string; lastPrice: string; quoteVolume: string; closeTime: number };
const busy = new Map<string, Promise<void>>(); // 같은 심볼 동시 요청은 하나로
export function seed24(sym: string): Promise<void> {
  const p0 = busy.get(sym);
  if (p0) return p0;
  const w = window as any, pre = w.__wgT24 as { sym: string; p: Promise<Response | null> } | undefined;
  if (pre?.sym === sym) w.__wgT24 = undefined;
  const p = restOnce<T24>(`wg:t24:${sym}`, pre?.sym === sym ? pre.p : undefined, `${BN_T24}?symbol=${sym}`).then((d) => {
    if (d?.symbol === sym) putRest(sym, +d.lastPrice, +d.closeTime || 0, +d.quoteVolume);
  }).finally(() => busy.delete(sym));
  busy.set(sym, p);
  return p;
}

/**
 * 종목 상세 진입(직접·사이트 내 이동)마다 그 심볼의 최근 체결 1건: REST /fapi/v1/trades?symbol=&limit=1(weight 5).
 * 2026-12-09 실측(IONQ·NVDA·SKHX 각 10회): 웹소켓 aggTrade 대비 지연 trades·aggTrades 0ms, ticker/price 평균 2.8초·최대 7초 → trades(가벼운 쪽).
 * 응답의 id(체결 ID)를 aggTrade l과 같은 기준으로 비교한다. 캐시 없이 진입마다 1회(재진입 때 지난 응답을 쓰면 시각이 오래된다), 같은 심볼 5초 안 중복 호출만 하나로 합친다.
 * 418/429 차단 중이면 건너뛴다. <head>에서 먼저 보낸 요청(window.__wgLT, EarlyWs.astro)을 넘겨받는다
 */
type LT = { id: number; price: string; time: number }[];
export const LAST_DEDUPE_MS = 5_000;
const lastCall = new Map<string, { at: number; p: Promise<void> }>();
export function seedLast(sym: string): Promise<void> {
  const c = lastCall.get(sym);
  if (c && Date.now() - c.at < LAST_DEDUPE_MS) return c.p;
  const w = window as any, pre = w.__wgLT as { sym: string; p: Promise<Response | null> } | undefined;
  if (pre?.sym === sym) w.__wgLT = undefined;
  const req: Promise<Response | null> = pre?.sym === sym
    ? pre.p.then((x) => (x ? noteBan('bn', x) : null)).catch(() => null)
    : blockedUntil('bn') > Date.now() ? Promise.resolve(null) : exFetch('bn', `${BN_TRADES}?symbol=${sym}&limit=1`, { signal: AbortSignal.timeout(3000) }).catch(() => null);
  const p = req.then(async (r) => {
    const d = r?.ok ? ((await r.json().catch(() => null)) as LT | null) : null;
    const x = Array.isArray(d) ? d[d.length - 1] : null;
    if (x) putLastTrade(sym, +x.price, +x.time || 0, +x.id || 0);
  });
  lastCall.set(sym, { at: Date.now(), p });
  return p;
}
