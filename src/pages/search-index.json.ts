// 1단계 검색 인덱스: 주말 선물이 있는 종목(+지수). 검색창 포커스 때 로드(홈 초기 로드에 포함하지 않음)
import { liveStocks } from '../lib/data';
import type { SearchItem } from '../lib/search';
import { hasIcon } from '../lib/icons';

export function GET() {
  const items: SearchItem[] = liveStocks.map((s) => ({
    t: s.t, ko: s.ko, m: s.mkt, s: 1 as const,
    ...(s.en !== s.t ? { en: s.en.slice(0, 32) } : {}),
    v: Math.round(s.vol / 1000),
    ...(s.liq === 'low' ? { l: 1 as const } : {}),
    ...(s.aliases.length ? { a: s.aliases } : {}),
    ...(s.code ? { c: s.code } : {}),
    ...(hasIcon(s.t) ? { i: 1 as const } : {}),
    ...(s.headVenue ? { h: `${s.headVenue.ex}:${s.headVenue.sym}` } : {}),
  }));
  return new Response(JSON.stringify(items), { headers: { 'content-type': 'application/json' } });
}
