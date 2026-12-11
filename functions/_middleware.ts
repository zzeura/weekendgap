// Pages 미들웨어
//  1) 정식 주소 301: www.weekendgap.com · weekendgap.pages.dev → https://weekendgap.com(미리보기 배포는 그대로)
//  2) 옛 주소 301: /ko/unsupported?s=RXRX → /ko/stock/RXRX
//  3) 동적 라우트 하나: /ko/stock/<정적 페이지가 없는 종목>을 템플릿(/ko/nofutures)으로 서버 렌더링(짧은 엣지 캐시).
//     - 전체 종목 목록(SEC·KIND)에 있는 티커/종목코드만. 한국 종목코드가 지원 종목이면 그 페이지로 301(005930 → SMSN)
//     - 기본 noindex, data/nofut-index.json에 있는 종목만 색인 허용. 방문 수는 D1 일별 집계
//     - 신규 상장: 하이퍼리퀴드(cron이 KV 'hl:new'에 기록) 또는 바이낸스(크라우드 확인 listings_confirmed)면 실시간 모드
//  4) 홈(/ko, /en) "인기" 탭: cron이 계산한 KV 'popular' 순위로 <ul id="pop"> 내용을 바꾼다(진짜 링크 → 검색엔진도 따라감).
//     행 HTML은 빌드 산출물 /pop-rows.json(src/lib/home-row.ts). KV가 없거나 기본 목록과 같으면 정적 HTML 그대로.
//     바꿨을 때(실제 방문 순위) data-v="1": 검색창 인기 목록 제목("지금 많이 보는 종목")이 읽는다(src/client/search-ui.ts)
//  5) 관리 화면 잠금(fail closed): /admin/*(화면·/admin/api/*), 옛 /api/admin/*는 Cloudflare Access JWT가 검증될 때만(functions/_access.ts). 아니면 404
//     (Access 앱 보호 경로는 /admin/*뿐 → 관리 API도 /admin/api/ 아래. API 인증 실패는 본문 없는 404)
// 가격은 넣지 않는다(가격은 브라우저가 거래소 WebSocket으로만 받는다).
import { BUILD_ID } from './_build';
import { INTERNAL_SET_COOKIE, INTERNAL_CLEAR_COOKIE } from '../src/lib/internal';
import allowIndex from '../data/nofut-index.json';
import { accessOk, type AccessEnv } from './_access';
import { popLists } from '../src/lib/popular';

interface Env extends AccessEnv { DB: D1Database; KV: KVNamespace; ASSETS: Fetcher }
type Ctx = Parameters<PagesFunction<Env>>[0];

const CANONICAL = 'weekendgap.com';
const ALIASES = new Set(['www.weekendgap.com', 'weekendgap.pages.dev']);
const STOCK = /^\/(ko|en)\/stock\/([A-Za-z0-9.]{1,12})$/;
const SITE = 'https://weekendgap.com';

export const onRequest: PagesFunction<Env> = async (ctx) => {
  // 배포 확인용: 모든 응답에 빌드 ID(커밋 SHA 앞 12자리-시각) 헤더. scripts/wait-deploy.sh가 커밋과 비교한다
  const r = await handle(ctx);
  if (r.status === 101 || r.webSocket) return r; // WebSocket 업그레이드(/api/presence)는 그대로(감싸면 소켓이 사라진다)
  const out = new Response(r.body, r);
  out.headers.set('x-wg-build', BUILD_ID);
  // 내부 접속 표시(?wg_internal=1/0): 서버 쿠키로도 심는다(Safari는 스크립트로 만든 쿠키를 7일로 줄인다). src/lib/internal.ts
  const wi = new URL(ctx.request.url).searchParams.get('wg_internal');
  if (wi === '1' || wi === '0') { out.headers.append('set-cookie', wi === '1' ? INTERNAL_SET_COOKIE : INTERNAL_CLEAR_COOKIE); out.headers.set('cache-control', 'no-store'); }
  return out;
};

const handle: PagesFunction<Env> = async (ctx) => {
  const url = new URL(ctx.request.url);
  if (ALIASES.has(url.hostname)) {
    return new Response(null, { status: 301, headers: { location: `https://${CANONICAL}${url.pathname}${url.search}`, 'cache-control': 'public, max-age=86400' } });
  }
  if (/^\/(admin|api\/admin)(\/|$)/.test(url.pathname)) {
    if (!(await accessOk(ctx.request, ctx.env))) {
      if (/^\/(admin\/api|api\/admin)(\/|$)/.test(url.pathname)) return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
      return notFound(ctx, url, 'ko');
    }
    const r = await ctx.next();
    const out = new Response(r.body, r);
    out.headers.set('x-robots-tag', 'noindex, nofollow');
    out.headers.set('cache-control', 'no-store');
    return out;
  }
  const un = url.pathname.match(/^\/(ko|en)\/unsupported$/);
  if (un) {
    const s = (url.searchParams.get('s') ?? '').toUpperCase().replace(/[^A-Z0-9.]/g, '').slice(0, 12);
    return new Response(null, { status: 301, headers: { location: s ? `/${un[1]}/stock/${s}` : `/${un[1]}/stocks`, 'cache-control': 'public, max-age=86400' } });
  }
  const home = ctx.request.method === 'GET' ? url.pathname.match(/^\/(ko|en)\/?$/) : null;
  if (home) return homeWithPopular(ctx, url, home[1] as 'ko' | 'en');
  const m = ctx.request.method === 'GET' ? url.pathname.match(STOCK) : null;
  if (!m) return ctx.next();
  const res = await ctx.next();
  if (res.status !== 404) return res;
  return dynamicStock(ctx, url, m[1] as 'ko' | 'en', m[2].toUpperCase());
};

const DEFAULT_POP = 'SMSN,SKHX,NVDA,TSLA'; // src/lib/watchlist.ts DEFAULT_WATCH와 같아야 한다
type PopRows = Record<'ko' | 'en', Record<string, string>> & { kr?: string[]; fill?: string[] };
let popRows: Promise<PopRows> | null = null;
async function homeWithPopular(ctx: Ctx, url: URL, lang: 'ko' | 'en'): Promise<Response> {
  const res = await ctx.next();
  if (res.status !== 200 || !(res.headers.get('content-type') ?? '').includes('text/html')) return res;
  let top: string[] | null = null;
  try { top = await ctx.env.KV.get<string[]>('popular', { type: 'json', cacheTtl: 300 }); } catch { /* 정적 그대로 */ }
  if (!top?.length || top.join(',') === DEFAULT_POP) return res;
  let all: PopRows;
  try {
    all = await (popRows ??= ctx.env.ASSETS.fetch(`${url.origin}/pop-rows.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .catch((e) => { popRows = null; throw e; }) as Promise<PopRows>);
  } catch { return res; }
  const rows = all[lang];
  // 8줄(src/lib/popular.ts popLists): 그리는 순서 = 미국 먼저(인기 → 한국 묶음), data-kr = 한국 먼저. 고르는 것은 홈 인라인 스크립트(첫 그리기 전)
  const pl = popLists(top, all.kr ?? [], all.fill ?? [], (t) => !!rows[t]);
  const html = pl.us.map((t) => rows[t]).join('');
  if (!html) return res;
  const out = new HTMLRewriter().on('ul#pop', { element(el) { el.setInnerContent(html, { html: true }); el.setAttribute('data-kr', pl.kr.join(',')); el.setAttribute('data-v', '1'); } }).transform(res);
  const r = new Response(out.body, out);
  r.headers.delete('etag');
  r.headers.set('cache-control', 'public, max-age=0, must-revalidate');
  return r;
}

let symbols: Promise<{ all: Map<string, [string, string, string, string]>; codes: Map<string, string>; sup: Set<string> }> | null = null;
function lists(ctx: Ctx, origin: string) {
  return (symbols ??= Promise.all([
    ctx.env.ASSETS.fetch(`${origin}/all-symbols.json`).then((r) => r.json() as Promise<[string, string, string, string][]>),
    ctx.env.ASSETS.fetch(`${origin}/search-index.json`).then((r) => r.json() as Promise<{ t: string; c?: string }[]>),
  ]).then(([all, sup]) => ({
    all: new Map(all.map((r) => [r[0], r])),
    codes: new Map(sup.filter((x) => x.c).map((x) => [x.c!, x.t])),
    sup: new Set(sup.map((x) => x.t)),
  })).catch((e) => { symbols = null; throw e; }));
}

async function dynamicStock(ctx: Ctx, url: URL, lang: 'ko' | 'en', t: string): Promise<Response> {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(`${url.origin}/__nf/${lang}/${t}?v=${BUILD_ID}`);
  const L = await lists(ctx, url.origin);
  const code = L.codes.get(t);
  if (code) return new Response(null, { status: 301, headers: { location: `/${lang}/stock/${code}`, 'cache-control': 'public, max-age=86400' } });
  if (url.pathname !== `/${lang}/stock/${t}`) return new Response(null, { status: 301, headers: { location: `/${lang}/stock/${t}` } });
  const row = L.all.get(t);
  // 방문 수(일별, 개인정보 없음). 캐시 적중이어도 센다
  if (row) ctx.waitUntil(ctx.env.DB.prepare('INSERT INTO nofut_visits (date, t, n) VALUES (?, ?, 1) ON CONFLICT (date, t) DO UPDATE SET n = n + 1')
    .bind(new Date().toISOString().slice(0, 10), t).run().catch(() => {}));
  const hit = await cache.match(key);
  if (hit) return hit;
  if (!row) return notFound(ctx, url, lang);

  const [ticker, ko, en, mkt] = row;
  const name = (lang === 'ko' ? ko || en : en || ko) || ticker;
  // 신규 상장(실시간 모드)
  let live: { ex: string; sym: string; dex?: string }[] | null = null;
  try {
    const hn = await ctx.env.KV.get<Record<string, { dex: string; sym: string }[]>>('hl:new', 'json');
    if (hn?.[t]?.length) live = hn[t].map((x) => ({ ex: 'hl', sym: x.sym, dex: x.dex }));
    if (!live) {
      const c = await ctx.env.DB.prepare('SELECT ex, sym FROM listings_confirmed WHERE t = ?').bind(t).first<{ ex: string; sym: string }>();
      if (c) live = [{ ex: c.ex, sym: c.sym }];
    }
  } catch { /* 저장소 오류: 선물 없음 화면 */ }
  const indexable = live !== null || (allowIndex as string[]).includes(t);
  const ko2 = lang === 'ko';
  const title = live
    ? (ko2 ? `${name}(${ticker}) 주말 시세 · 야간 24시간 실시간 | 주말갭` : `${name} (${ticker}) weekend & overnight price, live | WeekendGap`)
    : (ko2 ? `${name}(${ticker}) 주말 가격 | 주말갭` : `${name} (${ticker}) weekend price | WeekendGap`);
  const desc = live
    ? (ko2 ? `${name}(${ticker})의 해외 주식 선물이 새로 상장됐어요. 주말·야간 24시간 선물 가격을 체결되는 순간 보여줘요.` : `New offshore futures for ${name} (${ticker}), live.`)
    : (ko2 ? `${name}(${ticker})은 아직 해외 거래소에 24시간 선물이 없어 장이 닫힌 시간의 가격을 보여 드릴 수 없어요. 시장 지수 선물과 선물 있는 종목을 대신 보여 주고, 선물이 상장되면 자동으로 실시간 페이지로 바뀝니다.` : `No 24-hour futures for ${name} (${ticker}) yet.`);
  const sub = `${/^\d{6}$/.test(ticker) ? ticker : ticker} · ${mkt === 'KR' ? (ko2 ? '한국 상장' : 'Korea') : (ko2 ? '미국 상장' : 'US')}`;
  const data = JSON.stringify({ t: ticker, name, m: mkt, live }).replace(/</g, '\\u003c');

  const tpl = await ctx.env.ASSETS.fetch(`${url.origin}/${lang}/nofutures`);
  if (!tpl.ok) return notFound(ctx, url, lang);
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const letter = (ticker.match(/[A-Z]/)?.[0] ?? ticker[0]);
  const out = new HTMLRewriter()
    .on('title', { element(e) { e.setInnerContent(title); } })
    .on('meta[name="description"], meta[property="og:description"]', { element(e) { e.setAttribute('content', desc); } })
    .on('meta[property="og:title"]', { element(e) { e.setAttribute('content', title); } })
    .on('meta[name="robots"]', { element(e) { if (indexable) e.remove(); } })
    .on('head', { element(e) { if (indexable) e.append(`<link rel="canonical" href="${SITE}/${lang}/stock/${esc(ticker)}">`, { html: true }); } })
    .on('#nf-name', { element(e) { e.setInnerContent(name); } })
    .on('#nf-sub', { element(e) { e.setInnerContent(sub); } })
    .on('#nf-ic', { element(e) { e.setInnerContent(letter); } })
    .on('.hd .star', { element(e) { e.setAttribute('data-t', ticker); } })
    .on('script#nfd', { element(e) { e.setInnerContent(data, { html: true }); } })
    .transform(tpl);
  const r = new Response(out.body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=300' } });
  ctx.waitUntil(cache.put(key, r.clone()));
  return r;
}

async function notFound(ctx: Ctx, url: URL, lang: string) {
  const r = await ctx.env.ASSETS.fetch(`${url.origin}/404`).catch(() => null);
  return new Response(r?.ok ? r.body : `<p>Not found</p><a href="/${lang}">WeekendGap</a>`, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
}
