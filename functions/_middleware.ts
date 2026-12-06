// 첫 화면 가격 깜빡임 줄이기: Hyperliquid가 헤드라인인 종목은 cron Worker가 1분마다 D1 live에 쓴 최신 마크가로
// 정적 HTML의 가격 텍스트와 페이지 JSON을 바꿔 보낸다(HTMLRewriter). 엣지 캐시 60초.
// Binance가 헤드라인인 종목은 서버가 Binance에 막혀(403/451) 값을 쓰지 않는다(브라우저가 로드 즉시 채움).
// D1 조회가 실패하거나 값이 5분보다 오래되면 정적 HTML을 그대로 보낸다.
import { usd, usdLike, krw, pts, pctArrow, dir } from '../src/lib/format';
import { BUILD_ID } from './_build';

interface Env { DB: D1Database }
type Live = Record<string, [number, number | null]>;

const PAGE = /^\/(ko|en)(\/stock\/[A-Z0-9.]+)?$/;
const sign = (x: number) => (x > 0 ? '+' : x < 0 ? '−' : '');

function texts(px: number, kind: string, rate: number, lang: 'ko' | 'en') {
  const idx = kind === 'index';
  return { u: idx ? pts(px) : usd(px), k: idx ? pts(px) : krw(px * rate, lang) };
}

// 정식 주소는 https://weekendgap.com 하나. www와 pages.dev 기본 주소는 같은 경로로 301(미리보기 배포 <hash>.weekendgap.pages.dev는 그대로)
const CANONICAL = 'weekendgap.com';
const ALIASES = new Set(['www.weekendgap.com', 'weekendgap.pages.dev']);

export const onRequest: PagesFunction<Env> = async (ctx) => {
  const url = new URL(ctx.request.url);
  if (ALIASES.has(url.hostname)) {
    return new Response(null, { status: 301, headers: { location: `https://${CANONICAL}${url.pathname}${url.search}`, 'cache-control': 'public, max-age=86400' } });
  }
  return ctx.request.method === 'GET' ? rewrite(ctx, url) : ctx.next();
};

async function rewrite(ctx: Parameters<PagesFunction<Env>>[0], url: URL): Promise<Response> {
  const m = url.pathname.match(PAGE);
  if (!m) return ctx.next();
  const lang = m[1] as 'ko' | 'en';
  const res = await ctx.next();
  if (!res.ok || !(res.headers.get('content-type') ?? '').includes('text/html')) return res;
  // 캐시 키에 빌드 ID를 넣는다: 새로 배포되면 이전 HTML(이전 JS를 가리킴)이 캐시에서 나가지 않는다
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(`${url.origin}${url.pathname}?__v=${BUILD_ID}`, { method: 'GET' });
  const hit = await cache.match(key);
  if (hit) { await res.body?.cancel(); return hit; }
  let live: Live | null = null;
  try {
    const row = await ctx.env.DB.prepare('SELECT ts, json FROM live WHERE id = 1').first<{ ts: number; json: string }>();
    // 확실히 신선할 때만(30초 이내) 숫자로 보낸다. 엣지 캐시 30초와 합쳐 화면에 보이는 값은 최대 60초 전 값.
    // 그 밖(오래됐거나 Binance 헤드라인)은 스켈레톤 그대로 → 브라우저가 WebSocket 첫 값으로 채운다
    if (row && Date.now() - row.ts < 30_000) live = JSON.parse(row.json) as Live;
  } catch { /* 정적 값 유지 */ }
  if (!live || !Object.keys(live).length) return res;

  // 문서 순서대로 호출되므로 상위 요소에서 읽은 값(티커·기준가·환율)을 이어 쓴다
  let rate = 0, t = '', base = 0, kind = 'stock';
  const cur = () => (t && live![t] ? live![t][0] : null);
  // plain: 목록의 지수 행처럼 span 없이 숫자만 있는 요소. 그 외에는 클라이언트가 쓰는 USD/KRW span 구조를 유지한다
  const pair = (el: Element, pre = '', plain = false) => {
    const p = cur(); if (p === null) return;
    const x = texts(p, kind, rate, lang);
    el.setInnerContent(plain ? x.u : `<span class="c-usd">${pre}${pre ? x.k : x.u}</span><span class="c-krw">${pre}${pre ? x.u : x.k}</span>`, { html: true });
    unSk(el);
  };
  const unSk = (el: Element) => { const c = el.getAttribute('class'); if (c) el.setAttribute('class', c.replace(/\s*\bsk\b/g, '')); };
  const rewritten = new HTMLRewriter()
    .on('#stock', { element(el) { t = el.getAttribute('data-t') ?? ''; base = Number(el.getAttribute('data-base')) || 0; rate = Number(el.getAttribute('data-rate')) || 0; kind = el.getAttribute('data-kind') ?? 'stock'; } })
    .on('.home', { element(el) { rate = Number(el.getAttribute('data-rate')) || 0; } })
    .on('[data-lp$="|px"]', { element(el) { pair(el); } })
    .on('[data-lp$="|sub"]', { element(el) { pair(el, '≈ '); } })
    .on('[data-lp$="|chg"]', { element(el) { const p = cur(); if (p !== null && base) { el.setInnerContent(pctArrow(p / base - 1)); el.setAttribute('class', `pchg ${dir(p / base - 1)}`); } } })
    .on('[data-lp$="|chgw"]', { element(el) { const p = cur(); if (p !== null && base) el.setAttribute('class', `pb-c ${dir(p / base - 1)}`); } })
    .on('[data-lp$="|chga"]', { element(el) {
      const p = cur(); if (p === null || !base) return;
      const d = p - base; const x = texts(Math.abs(d), kind, rate, lang);
      if (kind !== 'index') x.u = usdLike(Math.abs(d), base);
      el.setInnerContent(`<span class="c-usd">${sign(d)}${x.u}</span><span class="c-krw">${sign(d)}${x.k}</span>`, { html: true });
      el.setAttribute('class', `bvc num ${dir(p / base - 1)}`);
    } })
    // 목록 행: <li data-lp="T|row" data-base data-kind> 안의 .px·.chg
    .on('li.row', { element(el) {
      const lp = el.getAttribute('data-lp');
      t = lp ? lp.split('|')[0] : ''; // HL 헤드라인 행만 data-lp가 있다
      base = Number(el.getAttribute('data-base')) || 0; kind = el.getAttribute('data-kind') ?? 'stock';
    } })
    .on('li.row .px', { element(el) { if (cur() !== null && t) pair(el, '', kind === 'index'); } })
    .on('li.row .chg', { element(el) { const p = cur(); if (p !== null && base) { el.setInnerContent(pctArrow(p / base - 1)); el.setAttribute('class', `chg num ${dir(p / base - 1)}`); } } })
    // 종목 페이지 JSON: 헤드라인 거래소 마크·오라클을 최신으로(클라이언트가 첫 렌더에 그대로 쓴다)
    .on('script#qd', { text: jsonPatch((q: any) => {
      const p = live![q.t]; if (!p) return q;
      for (const v of q.venues) if (v.sym === q.head) { v.px = p[0]; if (p[1]) v.ox = p[1]; }
      return q;
    }) })
    .on('script#hv', { text: jsonPatch((h: any) => {
      for (const [tk, r] of Object.entries<any>(h.q)) { const p = live![tk]; if (p) for (const v of r[3]) if (v[1] === r[4]) v[4] = p[0]; }
      return h;
    }) })
    .transform(res);

  const out = new Response(rewritten.body, rewritten);
  out.headers.set('cache-control', 'public, max-age=0, s-maxage=30');
  ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}

/** <script type="application/json"> 본문을 모아 JSON으로 고쳐 다시 쓴다 */
function jsonPatch(fn: (x: unknown) => unknown) {
  let buf = '';
  return (text: Text) => {
    buf += text.text;
    if (!text.lastInTextNode) { text.remove(); return; }
    try { text.replace(JSON.stringify(fn(JSON.parse(buf))).replace(/</g, '\\u003c')); } catch { text.replace(buf); }
    buf = '';
  };
}
