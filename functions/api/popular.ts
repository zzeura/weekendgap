// GET /api/popular → 검색창(빈 검색어) "인기 종목" 후보 { v, items }(src/lib/search-pop.ts). 홈 인기 탭과 같은 순위·같은 캐시:
//   KV 'popular'(cron이 1시간마다 계산, cacheTtl 300) + 빌드 산출물 /pop-rows.json(한국 묶음·거래대금 순 채움) + /search-index.json(이름·로고·헤드라인).
//   v = 1: KV 순위가 기본 목록과 다름(실제 방문 집계), 0: 기본 목록. 순서는 홈 인라인 스크립트와 같은 규칙(한국 정규장이 아니면 한국 먼저, src/lib/popular.ts krFirst).
//   엣지 캐시 60초(한국 정규장 시작·끝에서 순서가 바뀌므로 짧게), 브라우저는 세션 동안 한 번만 받는다(src/client/search-ui.ts). 가격·거래소 호출 없음
import { searchPopList, krFirst } from '../../src/lib/popular';
import { krRegularWindows } from '../../src/lib/market-session';
import { DEFAULT_WATCH } from '../../src/lib/watchlist';
import { POP_LONG } from '../../src/lib/search-pop';
import type { SearchItem } from '../../src/lib/search';

interface Env { KV: KVNamespace; ASSETS: Fetcher }
type PopRows = { ko: Record<string, string>; kr?: string[]; fill?: string[] };
let assets: Promise<[PopRows, SearchItem[]]> | null = null;

export const onRequestGet: PagesFunction<Env> = async (ctx) => {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(ctx.request.url.split('?')[0]);
  const hit = await cache.match(key);
  if (hit) return hit;
  const origin = new URL(ctx.request.url).origin;
  let rows: PopRows, sup: SearchItem[];
  try {
    [rows, sup] = await (assets ??= Promise.all([
      ctx.env.ASSETS.fetch(`${origin}/pop-rows.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))),
      ctx.env.ASSETS.fetch(`${origin}/search-index.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))),
    ]).catch((e) => { assets = null; throw e; }) as Promise<[PopRows, SearchItem[]]>);
  } catch { return new Response(null, { status: 503, headers: { 'cache-control': 'no-store' } }); }
  let top: string[] | null = null;
  try { top = await ctx.env.KV.get<string[]>('popular', { type: 'json', cacheTtl: 300 }); } catch { /* 기본 목록 */ }
  const real = !!top?.length && top.join(',') !== DEFAULT_WATCH.join(',');
  const now = Date.now();
  const kf = krFirst(now, krRegularWindows(now - 86_400_000, 2), Infinity);
  const by = new Map(sup.map((x) => [x.t, x]));
  const list = searchPopList(real ? top! : DEFAULT_WATCH, rows.kr ?? [], rows.fill ?? [], (t) => !!rows.ko[t] && by.has(t), kf, POP_LONG);
  // 검색 결과 한 줄과 같은 값만(별칭·종목코드·거래대금 없음)
  const items = list.map((t) => { const x = by.get(t)!; return { t: x.t, ko: x.ko, en: x.en, m: x.m, s: 1, ...(x.i ? { i: 1 } : {}), ...(x.h ? { h: x.h } : {}) }; });
  const res = new Response(JSON.stringify({ v: real ? 1 : 0, items }), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=60' } });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
};
