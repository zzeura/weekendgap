// 빌드 스크립트용 HTTP 헬퍼: 타임아웃 + 재시도. 실패하면 예외를 던져 스크립트를 실패시킨다.
export const SEC_UA = process.env.SEC_USER_AGENT || 'WeekendGap admin@weekendgap.com';

export async function fetchRetry(url: string, init: RequestInit = {}, tries = 3): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
      if (r.ok) return r;
      last = new Error(`${r.status} ${r.statusText} ${url}`);
      if (r.status === 404) break;
    } catch (e) {
      last = e;
    }
    await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
  }
  throw last;
}

export const getJson = async <T>(url: string, init?: RequestInit): Promise<T> => (await fetchRetry(url, init)).json() as Promise<T>;

export const hlInfo = <T>(body: object): Promise<T> =>
  getJson<T>('https://api.hyperliquid.xyz/info', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Hyperliquid HIP-3 dex 목록. 첫 항목(null)은 기본 dex이므로 뺀다 */
export interface PerpDex { name: string; fullName: string }
export async function perpDexs(): Promise<PerpDex[]> {
  const xs = await hlInfo<(PerpDex | null)[]>({ type: 'perpDexs' });
  return xs.filter((x): x is PerpDex => !!x && !!x.name);
}

export interface HlAsset { name: string; isDelisted?: boolean }
export interface HlCtx {
  funding: string; openInterest: string; prevDayPx: string; dayNtlVlm: string;
  oraclePx: string; markPx: string; midPx: string | null; impactPxs: [string, string] | null;
}
export async function metaAndAssetCtxs(dex: string) {
  const [meta, ctxs] = await hlInfo<[{ universe: HlAsset[] }, HlCtx[]]>({ type: 'metaAndAssetCtxs', dex });
  return meta.universe.map((a, i) => ({ ...a, ctx: ctxs[i] }));
}

/**
 * Binance 주식 연동 계약 판별(2026-12 실제 /fapi/v1/exchangeInfo 응답으로 확인):
 *   contractType === 'TRADIFI_PERPETUAL' 이고 underlyingType이
 *   'EQUITY'(미국 상장 주식·ETF, 209개) 또는 'KR_EQUITY'(한국 상장, 8개)인 계약.
 *   같은 TRADIFI_PERPETUAL이라도 COMMODITY·FX·PREMARKET(비상장)·HK/TW/CN_EQUITY는 제외한다.
 *   underlyingSubType에 'Pre-IPO'가 있으면 상장 전 계약이라 제외한다. 다만 Binance는 SPCX·QNTX·BBX처럼 상장 전 계약도
 *   EQUITY/['TradFi']로 분류해 왔으므로 이것만으로는 거를 수 없다 → build-universe가 상장 여부를 따로 확인한다.
 * 시세 판단에는 quoteAsset === 'USDT', status === 'TRADING'만 쓴다(SPCXUSD1 같은 USD1 중복 계약 제외).
 */
export interface BnSymbol {
  symbol: string; baseAsset: string; quoteAsset: string; status: string;
  contractType: string; underlyingType: string; underlyingSubType?: string[];
}
export async function binanceStockContracts() {
  const ex = await getJson<{ symbols: BnSymbol[] }>('https://fapi.binance.com/fapi/v1/exchangeInfo');
  const fi = await getJson<{ symbol: string; fundingIntervalHours: number }[]>('https://fapi.binance.com/fapi/v1/fundingInfo');
  const interval = new Map(fi.map((x) => [x.symbol, x.fundingIntervalHours]));
  return ex.symbols
    .filter((s) => s.contractType === 'TRADIFI_PERPETUAL' && (s.underlyingType === 'EQUITY' || s.underlyingType === 'KR_EQUITY'))
    .filter((s) => s.quoteAsset === 'USDT' && s.status === 'TRADING' && !(s.underlyingSubType ?? []).includes('Pre-IPO'))
    .map((s) => ({ ...s, fi: interval.get(s.symbol) ?? 8 }));
}
