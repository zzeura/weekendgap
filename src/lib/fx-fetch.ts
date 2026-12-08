// 환율 원본 조회(서버 전용: cron Worker·빌드 스냅샷). 브라우저 번들에 넣지 않으려고 fx.ts와 분리
import type { FxInfo } from './fx';

/** 하이퍼리퀴드 xyz dex의 USD/KRW 상품 이름(trade[XYZ] FX 무기한선물). 상장폐지·미상장이면 쓰지 않는다 */
export const HL_KRW_COIN = 'xyz:KRW';
const HL_INFO = 'https://api.hyperliquid.xyz/info';

/**
 * 1순위: 하이퍼리퀴드 xyz:KRW 오라클 가격(원/달러). trade[XYZ] 한국 종목 오라클이 쓰는 "실시간 USD/KRW"와 같은 제공자 계열이라 가장 가깝다.
 * 공식 API(POST /info metaAndAssetCtxs, dex=xyz)로 그 시점에 상장(isDelisted 아님)되어 있고 값이 정상 범위(900~2,500원)일 때만 쓴다.
 */
export async function hlKrw(post: (body: object) => Promise<unknown> = defaultPost): Promise<FxInfo | null> {
  const [meta, ctxs] = (await post({ type: 'metaAndAssetCtxs', dex: 'xyz' })) as [{ universe: { name: string; isDelisted?: boolean }[] }, { oraclePx?: string }[]];
  const i = meta?.universe?.findIndex((a) => a.name === HL_KRW_COIN) ?? -1;
  if (i < 0 || meta.universe[i].isDelisted) return null;
  const px = Number(ctxs?.[i]?.oraclePx);
  if (!(px > 900 && px < 2500)) return null;
  const now = Date.now();
  return { rate: px, src: 'hl', date: new Date(now).toISOString().slice(0, 10), ts: now };
}
async function defaultPost(body: object) {
  const r = await fetch(HL_INFO, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`HL ${r.status}`);
  return r.json();
}

/** 2순위: ECB 기준환율(Frankfurter, 공식 공개 기준환율, 하루 1회) */
export async function ecbKrw(getJson: (url: string) => Promise<unknown>): Promise<FxInfo | null> {
  const j = (await getJson('https://api.frankfurter.dev/v1/latest?base=USD&symbols=KRW')) as { date: string; rates: { KRW: number } };
  return j?.rates?.KRW > 0 ? { rate: j.rates.KRW, src: 'interbank', date: j.date, ts: Date.now() } : null;
}

/** 마지막 대체: 업비트 KRW-USDT(김프 포함, 화면에 구분 표시) */
export async function upbitKrw(getJson: (url: string) => Promise<unknown>): Promise<FxInfo> {
  const u = (await getJson('https://api.upbit.com/v1/ticker?markets=KRW-USDT')) as { trade_price: number; trade_timestamp: number }[];
  return { rate: u[0].trade_price, src: 'usdt', date: new Date(u[0].trade_timestamp).toISOString().slice(0, 10), ts: u[0].trade_timestamp };
}

/** 순서대로 시도: HL xyz:KRW → ECB → 업비트 USDT */
export async function fetchKrw(getJson: (url: string) => Promise<unknown>, post?: (body: object) => Promise<unknown>): Promise<FxInfo> {
  try { const x = await hlKrw(post); if (x) return x; } catch { /* 다음 */ }
  try { const x = await ecbKrw(getJson); if (x) return x; } catch { /* 다음 */ }
  return upbitKrw(getJson);
}
