// 빌드 시점 데이터 로더: universe + 스냅샷 + 한글명을 페이지용 뷰 모델로 묶는다.
import universeJson from '../../data/universe.json';
import snapshotJson from '../../data/snapshot.json';
import namesKo from '../../data/names.ko.json';
import aliasesKo from '../../data/aliases.ko.json';
import retiredJson from '../../data/retired.json';
import exchangesJson from '../../data/exchanges.json';
import relatedJson from '../../data/related.json';
import { change, liquidity, headline, divergentFromHead, type Liquidity } from './price';
import type { BaseMethod } from './base';
import { NEW_LISTING_DAYS, RETIRED_NOINDEX_DAYS, THIN_SPREAD, LEVERAGED_RE, LEVERAGED_EXTRA } from '../config';
import { baseErrOf, type BaseErr } from './base-err';
import { pickRelated, type Rel } from './related';
import type { Market } from './market';

export type Exchange = 'hl' | 'bn';
export interface Venue { ex: Exchange; dex?: string; sym: string; fi?: number }
export interface Stock {
  t: string; en: string; mkt: Market; lst?: Market; kind: 'stock' | 'etf' | 'index';
  theme: string; added: string; code?: string; head?: string; bm?: BaseMethod; venues: Venue[];
}
export interface VenueSnap { px: number; ox: number | null; f: number | null; sp: number | null; vol: number }
interface Quote { v: Record<string, VenueSnap>; base: number | null; baseTs: number; baseKind?: 'official' | 'provisional' | 'mac' | 'fallback' | null; baseSrc: string | null; baseFx?: number | null }
export interface Fx { rate: number; src: import('./fx').FxSrc; date: string; ts: number }
interface Snapshot { ts: number; fx: Fx; q: Record<string, Quote> }

export interface VenueQuote extends Venue, VenueSnap {}
export interface StockVM extends Stock {
  ko: string; aliases: string[];
  quotes: VenueQuote[];
  /** 헤드라인(메인) 거래소(거래대금으로 정하고 3일 연속 30% 이상 앞설 때만 교체, scripts/lib/head-pick.ts)와 그 마크가 */
  headSym: string | null; headVenue: VenueQuote | null;
  rep: number | null; chg: number | null; vol: number;
  /** 기준가 근사 방식과 표시용 실측 평균 오차(data/close-check.json, src/lib/base-err.ts). hlx는 미측정(null) */
  bm: BaseMethod; baseErr: BaseErr | null;
  spread: number | null; thin: boolean;
  base: number | null; baseTs: number | null; baseSrc: string | null;
  /** 기준 시점 고정 환율(한국 상장 FX 중립, src/lib/format.ts rateFor). 없으면 null → 지금 환율 */
  baseFx: number | null;
  /** 'official' = 공식 정규장 종가, 'provisional' = 임시 기준가(선물 기준, 군중 확정·서버 계산·맥 계산(스냅샷 'mac') 모두 화면엔 같은 "추정") */
  baseKind: 'official' | 'provisional' | 'fallback' | null;
  liq: Liquidity; diverge: boolean;
  isNew: boolean;
  retired: string | null; // YYYY-MM-DD
  retiredNoindex: boolean;
  /** 상장 거래소 표시(나스닥/NYSE/코스피/코스닥). 확인 못 한 종목은 null */
  exch: string | null;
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
  const h = headline(quotes, s.head).v;
  const rep = h?.px ?? null;
  const vol = quotes.reduce((a, b) => a + (b.vol > 0 ? b.vol : 0), 0);
  const ret = retired[s.t] ?? null;
  const base = q?.base ?? null;
  const bm: BaseMethod = s.bm ?? 'hl';
  const lst = s.lst ?? s.mkt;
  return {
    ...s,
    ko: names[s.t] ?? s.en,
    aliases: aliases[s.t] ?? [],
    quotes,
    headSym: h?.sym ?? null, headVenue: h ?? null,
    rep,
    chg: rep !== null && base !== null ? change(rep, base) : null,
    vol,
    spread: h?.sp ?? null,
    thin: h?.sp != null && h.sp > THIN_SPREAD,
    bm, baseErr: baseErrOf(s.t, lst, bm),
    base, baseTs: q?.baseTs ?? null, baseSrc: q?.baseSrc ?? null, baseFx: q?.baseFx ?? null,
    baseKind: q?.base == null ? null : q.baseKind === 'official' || q.baseKind === 'fallback' ? q.baseKind : 'provisional',
    liq: liquidity(vol),
    diverge: rep !== null && divergentFromHead(quotes.filter((x) => x.sym !== h?.sym), rep),
    // 처음 universe를 만든 날(baseline)에 잡힌 종목은 신규가 아니다
    isNew: s.added > (universe.baseline ?? '') && NOW - Date.parse(s.added) < NEW_LISTING_DAYS * DAY,
    retired: ret,
    retiredNoindex: ret !== null && NOW - Date.parse(ret) > RETIRED_NOINDEX_DAYS * DAY,
    exch: (exchangesJson as Record<string, string>)[s.t] ?? null,
  };
}

/** 상장 시장(기준가·거래 시간 기준). EWY·KORU·SKHY는 한국 섹션이지만 미국 상장 */
export const listing = (s: { mkt: Market; lst?: Market }): Market => s.lst ?? s.mkt;

export const stocks: StockVM[] = universe.stocks.map(vm);
export const byTicker = new Map(stocks.map((s) => [s.t, s]));
export const liveStocks = stocks.filter((s) => !s.retired);
/** 레버리지·인버스 ETF */
export const isLev = (s: Stock) => LEVERAGED_EXTRA.includes(s.t) || LEVERAGED_RE.test(s.en);

const KR_ORDER = ['SMSN', 'SKHX', 'SKHY', 'HYUNDAI', 'KR200', 'EWY', 'KORU'];
export const krStocks = liveStocks
  .filter((s) => s.mkt === 'KR')
  .sort((a, b) => (KR_ORDER.indexOf(a.t) + 1 || 99) - (KR_ORDER.indexOf(b.t) + 1 || 99) || b.vol - a.vol);
export const usStocks = liveStocks.filter((s) => s.mkt === 'US').sort((a, b) => b.vol - a.vol);
export const newStocks = liveStocks.filter((s) => s.isNew).sort((a, b) => b.added.localeCompare(a.added));

/** 같이 보는 종목 5개: data/related.json 수동 매핑(auto=false, 등락% 칩) 먼저, 모자라면 빌드 때 자동 선택(auto=true, 글자 링크만). 규칙은 src/lib/related.ts */
export function related(s: StockVM, n = 5): Rel[] {
  const xs = (relatedJson as Record<string, string[] | string>)[s.t];
  return pickRelated(s, stocks, Array.isArray(xs) ? xs : undefined, n);
}

/** 홈 지수 타일(가격 + 등락%) */
export const INDEX_TILES = ['SPX', 'NDX', 'KR200'];
/** 홈 "인기" 탭 기본 목록(방문 기록이 적을 때, 삼성전자·SK하이닉스 먼저) */
export { DEFAULT_WATCH } from './watchlist';

/** 클라이언트에 넘길 시세 정보(종목 페이지 하이드레이션용) */
export function clientQuote(s: StockVM) {
  return {
    t: s.t, mkt: s.mkt, lst: listing(s), kind: s.kind, head: s.head ?? s.headSym, bm: s.bm,
    venues: s.quotes.map(({ ex, dex, sym, fi, px, ox, f, sp, vol }) => ({ ex, dex, sym, fi, px, ox, f, sp, vol })),
    base: s.base, baseTs: s.baseTs, baseKind: s.baseKind, baseSrc: s.baseSrc, baseFx: s.baseFx, ts: snapshot.ts,
    fx: snapshot.fx,
  };
}

/** 목록 행 실시간 갱신용(client/rows.ts HvRow와 같은 순서) */
export function hvRow(s: StockVM, lang: 'ko' | 'en' = 'ko') {
  const head = s.headVenue;
  const alts = [...s.quotes].filter((q) => q.sym !== head?.sym).sort((a, b) => b.vol - a.vol).map((q) => `${q.ex}:${q.sym}`).join(',');
  const lev = LEVERAGED_EXTRA.includes(s.t) || LEVERAGED_RE.test(s.en) ? 1 : 0;
  return [lang === 'ko' ? s.ko : s.en, listing(s), s.kind, s.base, s.baseTs, head ? `${head.ex}:${head.sym}` : '', alts, 0, lev, s.bm, head?.fi ?? 0, s.baseFx ?? 0] as const;
}
export const headOf = (s: StockVM) => (s.headVenue ? `${s.headVenue.ex}:${s.headVenue.sym}` : undefined);
