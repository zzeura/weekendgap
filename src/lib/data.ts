// 빌드 시점 데이터 로더: universe + 스냅샷 + 한글명을 페이지용 뷰 모델로 묶는다.
import universeJson from '../../data/universe.json';
import snapshotJson from '../../data/snapshot.json';
import namesKo from '../../data/names.ko.json';
import aliasesKo from '../../data/aliases.ko.json';
import retiredJson from '../../data/retired.json';
import { aggregate, change, liquidity, type Liquidity } from './price';
import { NEW_LISTING_DAYS, RETIRED_NOINDEX_DAYS, THIN_SPREAD } from '../config';
import type { Market } from './market';

export type Exchange = 'hl' | 'bn';
export interface Venue { ex: Exchange; dex?: string; sym: string; fi?: number }
export interface Stock {
  t: string; en: string; mkt: Market; lst?: Market; kind: 'stock' | 'etf' | 'index';
  theme: string; added: string; code?: string; venues: Venue[];
}
export interface VenueSnap { px: number; ox: number | null; f: number | null; sp: number | null; vol: number }
interface Quote { v: Record<string, VenueSnap>; base: number | null; baseTs: number; baseKind?: 'official' | 'provisional' | null; baseSrc: string | null }
export interface Fx { rate: number; src: 'interbank' | 'usdt'; date: string; ts: number }
interface Snapshot { ts: number; fx: Fx; q: Record<string, Quote> }

export interface VenueQuote extends Venue, VenueSnap {}
export interface StockVM extends Stock {
  ko: string; aliases: string[];
  quotes: VenueQuote[];
  rep: number | null; chg: number | null; vol: number;
  gap: number | null; funding: number | null; spread: number | null; thin: boolean;
  base: number | null; baseTs: number | null; baseSrc: string | null;
  /** 'official' = 공식 정규장 종가, 'provisional' = 임시 기준가(선물 기준) */
  baseKind: 'official' | 'provisional' | null;
  liq: Liquidity; diverge: boolean;
  isNew: boolean;
  retired: string | null; // YYYY-MM-DD
  retiredNoindex: boolean;
}

const universe = universeJson as unknown as { baseline?: string; stocks: Stock[] };
export const snapshot = snapshotJson as unknown as Snapshot;
const names = namesKo as Record<string, string>;
const aliases = aliasesKo as Record<string, string[]>;
const retired = retiredJson as Record<string, string>;

const DAY = 86_400_000;
const NOW = Date.now();

function vm(s: Stock): StockVM {
  const q = snapshot.q[s.t];
  const quotes: VenueQuote[] = s.venues.map((v) => ({
    ...v, ...(q?.v[v.sym] ?? { px: NaN, ox: null, f: null, sp: null, vol: 0 }),
  }));
  const a = aggregate(quotes, THIN_SPREAD);
  const ret = retired[s.t] ?? null;
  const base = q?.base ?? null;
  return {
    ...s,
    ko: names[s.t] ?? s.en,
    aliases: aliases[s.t] ?? [],
    quotes,
    rep: a.rep,
    chg: a.rep !== null && base !== null ? change(a.rep, base) : null,
    vol: a.vol, gap: a.gap, funding: a.funding, spread: a.spread, thin: a.thin,
    base, baseTs: q?.baseTs ?? null, baseSrc: q?.baseSrc ?? null,
    baseKind: q?.base == null ? null : q.baseKind === 'official' ? 'official' : 'provisional',
    liq: liquidity(a.vol),
    diverge: a.diverge,
    // 처음 universe를 만든 날(baseline)에 잡힌 종목은 신규가 아니다
    isNew: s.added > (universe.baseline ?? '') && NOW - Date.parse(s.added) < NEW_LISTING_DAYS * DAY,
    retired: ret,
    retiredNoindex: ret !== null && NOW - Date.parse(ret) > RETIRED_NOINDEX_DAYS * DAY,
  };
}

/** 상장 시장(기준가·거래 시간 기준). EWY·KORU·SKHY는 한국 섹션이지만 미국 상장 */
export const listing = (s: { mkt: Market; lst?: Market }): Market => s.lst ?? s.mkt;

export const stocks: StockVM[] = universe.stocks.map(vm);
export const byTicker = new Map(stocks.map((s) => [s.t, s]));
export const liveStocks = stocks.filter((s) => !s.retired);

const KR_ORDER = ['SMSN', 'SKHX', 'SKHY', 'HYUNDAI', 'KR200', 'EWY', 'KORU'];
export const krStocks = liveStocks
  .filter((s) => s.mkt === 'KR')
  .sort((a, b) => (KR_ORDER.indexOf(a.t) + 1 || 99) - (KR_ORDER.indexOf(b.t) + 1 || 99) || b.vol - a.vol);
export const usStocks = liveStocks.filter((s) => s.mkt === 'US').sort((a, b) => b.vol - a.vol);
export const newStocks = liveStocks.filter((s) => s.isNew).sort((a, b) => b.added.localeCompare(a.added));

/** 같은 테마 우선, 모자라면 같은 시장 거래대금 상위로 채운다 */
export function related(s: StockVM, n = 6): StockVM[] {
  const pool = liveStocks.filter((x) => x.t !== s.t);
  const same = pool.filter((x) => x.theme === s.theme).sort((a, b) => b.vol - a.vol);
  const rest = pool.filter((x) => x.theme !== s.theme && x.mkt === s.mkt).sort((a, b) => b.vol - a.vol);
  return [...same, ...rest].slice(0, n);
}

/** 클라이언트에 넘길 시세 정보(종목 페이지 하이드레이션용) */
export function clientQuote(s: StockVM) {
  return {
    t: s.t, mkt: s.mkt, lst: listing(s), kind: s.kind,
    venues: s.quotes.map(({ ex, dex, sym, fi, px, ox, f, sp, vol }) => ({ ex, dex, sym, fi, px, ox, f, sp, vol })),
    base: s.base, baseTs: s.baseTs, baseKind: s.baseKind, baseSrc: s.baseSrc, ts: snapshot.ts,
    fx: snapshot.fx,
  };
}
