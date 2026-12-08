// 환율 원본 조회(서버 전용: cron Worker·빌드 스냅샷). 브라우저 번들에 넣지 않으려고 fx.ts와 분리
import type { FxInfo } from './fx';

/** 하나은행 USD/KRW(두나무 공개 시세) 응답 파싱 */
export function parseDunamu(j: unknown): FxInfo | null {
  const x = Array.isArray(j) ? (j[0] as { basePrice?: number; date?: string; timestamp?: number; currencyCode?: string }) : null;
  if (!x || x.currencyCode !== 'USD' || !(Number(x.basePrice) > 500) || !(Number(x.basePrice) < 5000)) return null;
  return { rate: Number(x.basePrice), src: 'realtime', date: x.date ?? new Date().toISOString().slice(0, 10), ts: x.timestamp ?? Date.now() };
}
export const DUNAMU_FX_URL = 'https://quotation-api-cdn.dunamu.com/v1/forex/recent?codes=FRX.KRWUSD';
