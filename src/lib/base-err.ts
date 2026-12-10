// 기준가(지금 방식) 실측 오차: npm run check:close가 만든 data/close-check.json(공식 종가 대비 평균 |오차|%)을 읽는다.
// 검증한 종목은 그 종목 값, 아니면 같은 묶음(미국 바이낸스 방식 / 미국 하이퍼리퀴드 방식 / 한국)의 평균.
// hlx(xyz 외 HL dex)는 재지 않았으므로 null.
import closeCheck from '../../data/close-check.json';
import type { BaseMethod } from './base';
import type { Market } from './market';

export interface BaseErr { mean: number; days: number; scope: 'ticker' | 'group' }
interface Agg { n: number; days: number; mean: number }
interface CloseCheck { groups: Record<string, Agg>; tickers: Record<string, Agg> }

/** 종목 값으로 쓰는 최소 표본(거래일) 수. 그보다 적으면 묶음 평균 */
export const MIN_TICKER_DAYS = 3;

export function baseErrOf(t: string, lst: Market, bm: BaseMethod, data: CloseCheck = closeCheck as CloseCheck): BaseErr | null {
  if (lst === 'US' && bm === 'hlx') return null;
  const tk = data.tickers[t];
  if (tk && tk.days >= MIN_TICKER_DAYS) return { mean: tk.mean, days: tk.days, scope: 'ticker' };
  const g = data.groups[lst === 'KR' ? 'KR' : `US:${bm}`];
  return g ? { mean: g.mean, days: g.days, scope: 'group' } : null;
}

/** 묶음별 실측 평균(가격 안내 페이지): 미국 바이낸스 방식 / 미국 하이퍼리퀴드 방식 / 한국. 기간 = 검증 날짜·거래일 수 */
export function baseErrGroups(data: CloseCheck & { date?: string } = closeCheck as CloseCheck & { date?: string }) {
  const g = (k: string) => data.groups[k] ?? null;
  return { date: data.date ?? '', usBn: g('US:bn'), usHl: g('US:hl'), kr: g('KR') };
}
