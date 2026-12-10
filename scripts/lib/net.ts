// 빌드 스크립트용 HTTP 헬퍼: 타임아웃 + 재시도. 실패하면 예외를 던져 스크립트를 실패시킨다.
export const SEC_UA = process.env.SEC_USER_AGENT || 'WeekendGap admin@weekendgap.com';

export async function fetchRetry(url: string, init: RequestInit = {}, tries = 3): Promise<Response> {
  return fetchRead(url, async (r) => r, init, { tries });
}

/**
 * 요청 + 본문 읽기까지 한 번의 시도로 묶어 재시도한다. 시간 제한(timeoutMs)도 본문을 다 받을 때까지 적용된다.
 * (2026-12-10: 헤더는 왔는데 큰 본문을 받는 중 30초 제한에 걸리면 재시도 밖에서 실패하던 문제 — GitHub Actions refresh-symbols)
 * 오류 메시지에는 주소의 쿼리(키 등)를 넣지 않는다.
 */
export async function fetchRead<T>(url: string, read: (r: Response) => Promise<T>, init: RequestInit = {}, o: { tries?: number; timeoutMs?: number } = {}): Promise<T> {
  const tries = o.tries ?? 3, timeoutMs = o.timeoutMs ?? 30_000;
  const where = url.split('?')[0];
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    const t0 = Date.now();
    try {
      const r = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (r.ok) return await read(r);
      last = new Error(`${r.status} ${r.statusText} ${where}`);
      if (r.status === 404) break;
    } catch (e) {
      last = new Error(`${(e as Error)?.message ?? e} (${where}, ${((Date.now() - t0) / 1000).toFixed(1)}초, ${i + 1}/${tries}회)`);
    }
    await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
  }
  throw last;
}

export const getJson = <T>(url: string, init?: RequestInit, o?: { tries?: number; timeoutMs?: number }): Promise<T> => fetchRead(url, (r) => r.json() as Promise<T>, init, o);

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
 *   'PREMARKET'(Pre-IPO 표시 계약)도 후보로 넘긴다. 거래소 표시는 상장 여부와 맞지 않는다(SPCX는 Pre-IPO로 시작해 상장 후에도
 *   EQUITY, QNTX·BBX는 미상장인데 EQUITY). 정식 상장 여부는 build-universe가 SEC·KRX 목록으로만 판정한다.
 *   COMMODITY·FX·HK/TW/CN_EQUITY는 제외한다.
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
    .filter((s) => s.contractType === 'TRADIFI_PERPETUAL' && ['EQUITY', 'KR_EQUITY', 'PREMARKET'].includes(s.underlyingType))
    .filter((s) => s.quoteAsset === 'USDT' && s.status === 'TRADING')
    .map((s) => ({ ...s, fi: interval.get(s.symbol) ?? 8 }));
}
