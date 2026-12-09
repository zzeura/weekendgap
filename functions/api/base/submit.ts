// POST /api/base/submit { symbol, closeTime, price, kind: 'last' }
//  - price는 Binance 체결가 1분봉(klines) 종가. kind가 'last'가 아니면(옛 인덱스 방식 스크립트) 400 — 종류가 다른 값끼리 일치시키지 않는다
// Binance 방식(bm='bn') 종목의 기준가를 방문자 브라우저가 계산해 보낸다(Binance는 서버에서 막혀 서버가 직접 못 구한다).
//  - symbol은 사이트 티커, closeTime은 현재 기준 직전 정규장 마감 시각(UTC ms, 휴장일 반영)과 같아야 한다(아니면 409)
//  - IP당 분당 20건까지(429). IP는 해시로만 저장
//  - 서로 다른 IP 2건 이상이 0.01% 이내로 일치하면 그 값(일치한 값들의 중앙값)을 closes에 저장(이미 있으면 덮어쓰지 않음)
//    → /api/base 응답(KV 'base')에도 바로 반영
//  - cron의 대체 기준가(kind='fallback', 하이퍼리퀴드 1분봉)는 확정값으로 치지 않는다: 크라우드 확정값이 조용히 덮어쓴다
import { lastClose, type Market } from '../../../src/lib/market';

interface Env { DB: D1Database; KV: KVNamespace; ASSETS: Fetcher }
interface Stock { t: string; mkt: Market; lst?: Market; bm?: string; venues: { ex: string; sym: string }[] }

const MAX_PER_MIN = 20;
const AGREE = 1e-4; // 0.01%
// 종목 목록은 번들에 넣지 않고(종목 수에 따라 커짐) 같은 배포의 정적 /venues.json을 읽는다(isolate당 1회 캐시)
let stocksP: Promise<Map<string, Stock>> | null = null;
function loadStocks(env: Env, origin: string) {
  return (stocksP ??= env.ASSETS.fetch(`${origin}/venues.json`)
    .then((r) => (r.ok ? (r.json() as Promise<Stock[]>) : Promise.reject(new Error(`venues ${r.status}`))))
    .then((xs) => new Map(xs.map((s) => [s.t, s])))
    .catch((e) => { stocksP = null; throw e; }));
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

async function ipHash(req: Request) {
  const ip = req.headers.get('cf-connecting-ip') ?? '';
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`wg-base:${ip}`));
  return [...new Uint8Array(h)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  let b: { symbol?: unknown; closeTime?: unknown; price?: unknown; kind?: unknown };
  try { b = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  const { symbol, closeTime, price, kind } = b ?? {};
  if (kind !== 'last') return json({ error: 'stale client' }, 400);
  let stocks: Map<string, Stock>;
  try { stocks = await loadStocks(env, new URL(request.url).origin); } catch { return json({ error: 'unavailable' }, 503); }
  const s = typeof symbol === 'string' ? stocks.get(symbol) : undefined;
  if (!s || s.bm !== 'bn') return json({ error: 'unsupported symbol' }, 400);
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return json({ error: 'bad price' }, 400);
  const now = Date.now();
  const lc = lastClose(s.lst ?? s.mkt, now);
  if (closeTime !== lc.close) return json({ error: 'closeTime is not the current close' }, 409);

  // 이미 확정(공식·추정·크라우드)된 값이 있으면 그대로. 대체 기준가(fallback)는 제외
  const have = await env.DB.prepare("SELECT px FROM closes WHERE t = ? AND date = ? AND kind != 'fallback'").bind(s.t, lc.date).first<{ px: number }>();
  if (have) return json({ status: 'confirmed', px: have.px });

  const ip = await ipHash(request);
  const recent = await env.DB.prepare('SELECT COUNT(*) n FROM base_submissions WHERE ip = ? AND ts > ?').bind(ip, now - 60_000).first<{ n: number }>();
  if ((recent?.n ?? 0) >= MAX_PER_MIN) return json({ error: 'rate limited' }, 429);

  await env.DB.prepare('INSERT INTO base_submissions (t, close_ts, ip, px, ts) VALUES (?, ?, ?, ?, ?) ON CONFLICT (t, close_ts, ip) DO UPDATE SET px = excluded.px, ts = excluded.ts')
    .bind(s.t, lc.close, ip, price, now).run();
  const { results } = await env.DB.prepare('SELECT ip, px FROM base_submissions WHERE t = ? AND close_ts = ?').bind(s.t, lc.close).all<{ ip: string; px: number }>();
  const agree = results.filter((r) => r.ip !== ip && Math.abs(r.px / price - 1) <= AGREE).map((r) => r.px);
  if (!agree.length) return json({ status: 'pending' }, 202);

  const xs = [price, ...agree].sort((a, z) => a - z);
  const px = xs[Math.floor((xs.length - 1) / 2)];
  const sym = s.venues.find((v) => v.ex === 'bn')?.sym ?? s.t;
  const src = `crowd:bn:last:${sym}`;
  // 대체 기준가 행만 덮어쓴다(공식·다른 확정값은 그대로)
  // fx: 확정 시점 환율을 기준가와 함께 고정(한국 상장 종목 FX 중립). 대체 기준가 행에 이미 있으면 그 값을 유지
  const fxr = (await env.KV.get<{ rate?: number }>('fx', 'json'))?.rate ?? null;
  const ins = await env.DB.prepare("INSERT INTO closes (t, mkt, date, ts, px, src, kind, fetched_ts, fx) VALUES (?, ?, ?, ?, ?, ?, 'provisional', ?, ?) "
    + "ON CONFLICT (t, date) DO UPDATE SET px = excluded.px, src = excluded.src, kind = 'provisional', fetched_ts = excluded.fetched_ts, fx = COALESCE(closes.fx, excluded.fx) WHERE closes.kind = 'fallback'")
    .bind(s.t, s.mkt, lc.date, lc.close, px, src, now, fxr).run();
  if (ins.meta.changes) {
    // /api/base 응답(KV)에 바로 합친다. cron의 다음 재구성(D1 기준)과 같은 값이다
    waitUntil((async () => {
      const cur = (await env.KV.get<{ fx: unknown; base: Record<string, unknown>; updated: number | null }>('base', 'json')) ?? { fx: await env.KV.get('fx', 'json'), base: {}, updated: null };
      const prevFx = (cur.base[s.t] as { ts?: number; fx?: number } | undefined);
      const bfx = prevFx?.ts === lc.close && prevFx.fx ? prevFx.fx : fxr;
      cur.base[s.t] = { px, ts: lc.close, kind: 'provisional', src, ...(bfx ? { fx: bfx } : {}) };
      cur.updated = now;
      await env.KV.put('base', JSON.stringify(cur));
    })());
  }
  return json({ status: 'confirmed', px });
};
