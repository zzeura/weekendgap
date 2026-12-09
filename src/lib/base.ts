// 기준가(정규장 종가) 근사: 실험(data/base-experiment.json)으로 채택한 "소스 + 시각"의 1분봉 값.
//   hl/hlx: Hyperliquid candleSnapshot(서버·브라우저 모두 가능)
//   bn:     Binance klines(체결가 1분봉, Binance가 서버를 막아 브라우저에서만)
// 모두 체결가 기반 1분봉 종가(화면 대표가와 같은 종류: Binance 최근 체결가, HL 체결 캔들)
// 공식 종가(EOD 공급자)가 있으면 그것이 항상 우선한다.
import { BASE_OFFSET_MIN } from '../config.ts';
import { exFetch } from './exrest.ts';
import type { Market } from './market';

export type BaseMethod = 'hl' | 'bn' | 'hlx';
export interface BaseVenue { ex: 'hl' | 'bn'; dex?: string; sym: string; vol?: number }

/** 근사 시각(UTC ms). 이 시각에 끝나는 1분봉의 종가를 쓴다 */
export const baseAt = (mkt: Market, m: BaseMethod, closeTs: number) => closeTs + BASE_OFFSET_MIN[mkt][m] * 60_000;

/** 방식에 맞는 거래소 심볼 */
export function baseVenue(m: BaseMethod, venues: BaseVenue[]): BaseVenue | undefined {
  if (m === 'bn') return venues.find((v) => v.ex === 'bn');
  const hl = venues.filter((v) => v.ex === 'hl');
  return m === 'hl' ? hl.find((v) => v.dex === 'xyz') : [...hl].sort((a, b) => (b.vol ?? 0) - (a.vol ?? 0))[0];
}

/** 1분봉 근사 기준가. 데이터가 없으면 null */
export async function fetchBaseApprox(mkt: Market, m: BaseMethod, venues: BaseVenue[], closeTs: number,
  post: (body: object) => Promise<unknown> = hlPost): Promise<{ px: number; src: string } | null> {
  const v = baseVenue(m, venues);
  if (!v) return null;
  const at = baseAt(mkt, m, closeTs);
  if (v.ex === 'bn') {
    // weight 1(limit 2). 차단 중이면 ExBlocked → 호출자가 추정을 건너뛴다
    // 체결가 1분봉(klines, 화면 대표가 = 최근 체결가와 같은 종류). 예전 indexPriceKlines(인덱스)에서 2026-12 변경
    const r = await exFetch('bn', `https://fapi.binance.com/fapi/v1/klines?symbol=${v.sym}&interval=1m&startTime=${at - 60_000}&endTime=${at - 1}&limit=2`);
    const k = (await r.json()) as [number, string, string, string, string][];
    return k.length ? { px: Number(k[k.length - 1][4]), src: `bn:last:${v.sym}` } : null;
  }
  // HL: 마지막 거래가 그 분보다 앞설 수 있어 10분 범위에서 at 이전 마지막 봉을 쓴다
  const k = (await post({ type: 'candleSnapshot', req: { coin: v.sym, interval: '1m', startTime: at - 600_000, endTime: at - 1 } })) as { t: number; c: string }[];
  const last = k.filter((c) => c.t < at).at(-1);
  return last ? { px: Number(last.c), src: `hl:candle:${v.sym}` } : null;
}

async function hlPost(body: object) {
  const r = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`HL ${r.status}`);
  return r.json();
}
