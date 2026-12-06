// 1단계 검색 인덱스: 주말 시세 지원 종목만(즉시 로드, 5KB 내외)
import { liveStocks } from '../lib/data';
import type { SearchItem } from '../lib/search';
import { hasIcon } from '../lib/icons';


export function GET() {
  const items: SearchItem[] = liveStocks
    .map((s) => ({
      t: s.t, ko: s.ko, m: s.mkt, s: 1 as const,
      // 영문명이 티커와 같으면 생략, 길면 앞 24자만(검색은 접두어·포함이라 충분)
      ...(s.en !== s.t ? { en: s.en.slice(0, 24) } : {}),
      v: Math.round(s.vol / 1000), // 정렬용 상대 크기(천 달러 단위)
      ...(s.liq === 'low' ? { l: 1 as const } : {}),
      ...(s.aliases.length ? { a: s.aliases } : {}),
      ...(s.code ? { c: s.code } : {}),
      ...(hasIcon(s.t) ? { i: 1 as const } : {}),
    }));
  return new Response(JSON.stringify(items), { headers: { 'content-type': 'application/json' } });
}
