// "같이 보는 종목" 5개(빌드 때 정함).
// 1) data/related.json 사람이 정한 목록이 먼저(그대로, 순서 유지) — 화면에서 등락%를 보여 주는 칩(보일 때만 구독, 기존 방식)
// 2) 모자라면 자동으로 채움(auto) — 가격 구독 없는 글자 링크만(data-t·data-h 없음 → 거래소 호출·구독·미리 구독 0)
//    ① data/universe.json theme이 같은 종목(거래대금 순). theme "etc"(기타)는 공통점이 아니라서 쓰지 않음
//    ② 같은 기초자산의 레버리지·인버스 ETF와 본주: seo.ts etfLine이 이름에서 분명히 찾은 경우만(Daily·2X/3X·방향·사이트 종목 정확히 1개)
//    ③ 같은 시장(mkt)·같은 종류(kind)에서 거래대금 순
//    자기 자신·거래 중단 종목·중복 제외
import { etfLine } from './seo';
import type { StockVM } from './data';

export type RelWhy = 'manual' | 'theme' | 'etf' | 'market';
export interface Rel { s: StockVM; auto: boolean; why: RelWhy }
type R = Pick<StockVM, 't' | 'en' | 'ko' | 'kind' | 'mkt' | 'vol' | 'retired'> & { theme?: string };

/** 같은 기초자산 묶음: s가 ETF면 [본주, 같은 본주의 다른 ETF], 아니면 s를 따르는 ETF들 */
export function etfFamily<T extends R>(s: T, all: readonly T[]): T[] {
  const under = (x: T) => etfLine(x as unknown as StockVM, 'ko', all as unknown as StockVM[])?.under.t ?? null;
  const u = s.kind === 'etf' ? under(s) : s.t;
  if (!u) return [];
  const base = all.find((x) => x.t === u);
  const etfs = all.filter((x) => x.kind === 'etf' && x.t !== s.t && under(x) === u);
  return [...(base && base.t !== s.t ? [base] : []), ...etfs.sort((a, b) => b.vol - a.vol)];
}

export function pickRelated<T extends R>(s: T, all: readonly T[], manual: readonly string[] | undefined, n = 5): { s: T; auto: boolean; why: RelWhy }[] {
  const live = all.filter((x) => !x.retired && x.t !== s.t);
  const byT = new Map(live.map((x) => [x.t, x]));
  const out: { s: T; auto: boolean; why: RelWhy }[] = [];
  const seen = new Set<string>([s.t]);
  const add = (x: T | undefined, why: RelWhy) => {
    if (!x || seen.has(x.t) || out.length >= n) return;
    seen.add(x.t);
    out.push({ s: x, auto: why !== 'manual', why });
  };
  for (const t of manual ?? []) add(byT.get(t), 'manual');
  const vol = (a: T, b: T) => b.vol - a.vol;
  if (s.theme && s.theme !== 'etc') for (const x of live.filter((x) => x.theme === s.theme).sort(vol)) add(x, 'theme');
  for (const x of etfFamily(s, all).filter((x) => !x.retired)) add(x, 'etf');
  for (const x of live.filter((x) => x.mkt === s.mkt && x.kind === s.kind).sort(vol)) add(x, 'market');
  return out;
}
