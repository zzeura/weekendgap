// 검색창(빈 검색어)의 "인기 종목": 순수 함수(검색 묶음·서버·테스트가 같이 쓴다). 가격 없음(이름·로고만), 거래소 호출 없음.
//  순위 = 홈 인기 탭과 같은 순서(src/lib/popular.ts popLists: KV 'popular' 순위 + 한국 묶음 + 거래대금 순 채움, 한국 정규장 여부로 순서만 바뀜)
//  v = 1이면 실제 방문 집계로 만든 순위(KV 'popular'가 기본 목록과 다름), 0이면 기본 목록("많이 찾는 종목")
import type { SearchItem } from './search';

export const POP_SHOW = 6; // 2열 3줄
export const POP_LONG = 14; // 최근 검색(최대 5)·지금 보는 종목을 빼고도 6개를 채울 만큼
export interface PopData { v: 0 | 1; items: SearchItem[] }

/** 최근 검색·지금 보는 종목을 빼고 다음 순위로 채운 n개(중복 제거) */
export function pickPopular(items: SearchItem[], exclude: Iterable<string>, n = POP_SHOW): SearchItem[] {
  const ex = new Set(exclude), out: SearchItem[] = [];
  for (const x of items) {
    if (!x?.t || ex.has(x.t)) continue;
    ex.add(x.t);
    out.push(x);
    if (out.length >= n) break;
  }
  return out;
}

/** 지금 보는 종목 페이지의 티커(아니면 null) */
export const curTicker = (path: string): string | null => decodeURIComponent(path.match(/^\/(?:ko|en)\/stock\/([^/?#]+)/)?.[1] ?? '').toUpperCase() || null;
