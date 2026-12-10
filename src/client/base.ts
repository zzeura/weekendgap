// 기준가·환율 조회(Worker가 D1/KV에 기록한 값, 같은 도메인 Pages Function) + 브라우저 기준가 추정(Binance 방식)
import { API_BASE } from '../config';
import { get } from './prefs';

export interface BaseResp {
  fx: import('../lib/fx').FxInfo | null;
  /** fx: 기준 시점에 고정한 환율(한국 상장 종목 원화 = px × fx, src/lib/format.ts rateFor). 없으면 지금 환율 */
  base: Record<string, { px: number; ts: number; kind?: 'official' | 'provisional' | 'fallback'; src?: string; fx?: number }>;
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
 * 브라우저 기준가 추정: Binance 체결가 1분봉 방식(bm='bn')은 서버가 Binance에 막혀 여기서만 계산할 수 있다.
 * 같은 종가 시점 값은 바뀌지 않으므로 localStorage에 캐시한다.
 */
/** 이 브라우저가 이미 계산해 둔 기준가(요청 없음). 홈·목록은 이것만 쓴다 */
export function cachedBase(t: string, closeTs: number): { px: number; src: string; fx?: number } | null {
  const c = get<{ ts: number; px: number; src: string; fx?: number } | null>(`wg:b:${t}`, null);
  return c && c.ts === closeTs && !c.src?.startsWith('bn:index') ? c : null; // 옛 인덱스 방식 캐시는 버린다(체결가 1분봉으로 다시)
}

