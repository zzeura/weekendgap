// 빌드 시점 데이터 로더: universe + 스냅샷 + 한글명을 페이지용 뷰 모델로 묶는다.
import universeJson from '../../data/universe.json';
import snapshotJson from '../../data/snapshot.json';
import namesKo from '../../data/names.ko.json';
import aliasesKo from '../../data/aliases.ko.json';
import retiredJson from '../../data/retired.json';
import { change, isDivergent, liquidity, weightedMedian, type Liquidity } from './price';
import { NEW_LISTING_DAYS, RETIRED_NOINDEX_DAYS } from '../config';
import type { Market } from './market';

export type Exchange = 'hl' | 'bn';
export interface Venue { ex: Exchange; dex?: string; sym: string }
export interface Stock {
  t: string; en: string; mkt: Market; kind: 'stock' | 'etf' | 'index';
  theme: string; added: string; venues: Venue[];
}
interface Quote {
  v: Record<string, { px: number; vol: number }>;
  base: number; baseTs: number;
  spark: { t0: number; step: number; px: number[] };
}
interface Snapshot { _mock?: boolean; ts: number; fx: { rate: number; src: 'interbank' | 'usdt'; ts: number }; q: Record<string, Quote> }

export interface VenueQuote extends Venue { px: number; vol: number }
export interface StockVM extends Stock {
  ko: string; aliases: string[];
  quotes: VenueQuote[];
  rep: number | null; chg: number | null; vol: number;
  base: number | null; baseTs: number | null;
  liq: Liquidity; diverge: boolean;
  spark: Quote['spark'] | null;
  isNew: boolean;
  retired: string | null; // YYYY-MM-DD
  retiredNoindex: boolean;
}

const universe = universeJson as unknown as { stocks: Stock[] };
export const snapshot = snapshotJson as unknown as Snapshot;
const names = namesKo as Record<string, string>;
const aliases = aliasesKo as Record<string, string[]>;
const retired = retiredJson as Record<string, string>;

const DAY = 86_400_000;
const NOW = Date.now();

function vm(s: Stock): StockVM {
  const q = snapshot.q[s.t];
  const quotes: VenueQuote[] = s.venues.map((v) => ({ ...v, px: q?.v[v.sym]?.px ?? NaN, vol: q?.v[v.sym]?.vol ?? 0 }));
  const live = quotes.filter((x) => x.px > 0);
  const rep = weightedMedian(live);
  const vol = live.reduce((a, b) => a + b.vol, 0);
  const ret = retired[s.t] ?? null;
  return {
    ...s,
    ko: names[s.t] ?? s.en,
    aliases: aliases[s.t] ?? [],
    quotes,
    rep,
    chg: rep !== null && q ? change(rep, q.base) : null,
    vol,
    base: q?.base ?? null,
    baseTs: q?.baseTs ?? null,
    liq: liquidity(vol),
    diverge: rep !== null && isDivergent(live, rep),
    spark: q?.spark ?? null,
    isNew: NOW - Date.parse(s.added) < NEW_LISTING_DAYS * DAY,
    retired: ret,
    retiredNoindex: ret !== null && NOW - Date.parse(ret) > RETIRED_NOINDEX_DAYS * DAY,
  };
}

export const stocks: StockVM[] = universe.stocks.map(vm);
export const byTicker = new Map(stocks.map((s) => [s.t, s]));

const KR_ORDER = ['SMSN', 'SKHX', 'SKHY', 'HYUNDAI', 'KR200', 'EWY', 'KORU'];
export const krStocks = stocks
  .filter((s) => s.mkt === 'KR')
  .sort((a, b) => (KR_ORDER.indexOf(a.t) + 1 || 99) - (KR_ORDER.indexOf(b.t) + 1 || 99));
export const usStocks = stocks.filter((s) => s.mkt === 'US').sort((a, b) => b.vol - a.vol);
export const newStocks = stocks.filter((s) => s.isNew && !s.retired);

/** 같은 테마 우선, 모자라면 같은 시장 거래대금 상위로 채운다 */
export function related(s: StockVM, n = 6): StockVM[] {
  const pool = stocks.filter((x) => x.t !== s.t && !x.retired);
  const same = pool.filter((x) => x.theme === s.theme).sort((a, b) => b.vol - a.vol);
  const rest = pool.filter((x) => x.theme !== s.theme && x.mkt === s.mkt).sort((a, b) => b.vol - a.vol);
  return [...same, ...rest].slice(0, n);
}

/** 클라이언트에 넘길 최소 시세 정보(종목 페이지 하이드레이션용) */
export function clientQuote(s: StockVM) {
  return {
    t: s.t, mkt: s.mkt, kind: s.kind,
    venues: s.quotes.map(({ ex, dex, sym, px, vol }) => ({ ex, dex, sym, px, vol })),
    base: s.base, baseTs: s.baseTs, ts: snapshot.ts,
    fx: snapshot.fx,
    spark: s.spark,
    mock: snapshot._mock === true,
  };
}
