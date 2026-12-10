// POST /api/visit { t } — 종목 페이지 방문(홈 "인기" 순위용). 브라우저가 종목당 하루 1회만 보내고, 서버도 IP 해시 기준 종목당 하루 1회만 센다.
// D1 pop_seen(중복 방지, 14일 뒤 삭제) → 새 방문이면 pop_daily(date KST, t) +1. 개인정보 없음(IP는 날짜를 섞은 해시로만, 일부만 저장)
import { internalReq } from '../_internal-req';
import { kstDate } from '../../src/lib/popular';

interface Env { DB: D1Database; ASSETS: Fetcher }

let known: Promise<Set<string>> | null = null;
function tickers(env: Env, origin: string) {
  return (known ??= env.ASSETS.fetch(`${origin}/venues.json`)
    .then((r) => (r.ok ? (r.json() as Promise<{ t: string }[]>) : Promise.reject(new Error(`venues ${r.status}`))))
    .then((xs) => new Set(xs.map((x) => x.t)))
    .catch((e) => { known = null; throw e; }));
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  if (internalReq(request)) return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } }); // 내부·미리보기 접속은 집계에서 뺀다
  const done = new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  let b: { t?: unknown };
  try { b = JSON.parse(await request.text()); } catch { return new Response(null, { status: 400 }); }
  const t = typeof b.t === 'string' ? b.t.toUpperCase().slice(0, 12) : '';
  if (!/^[A-Z0-9.]{1,12}$/.test(t)) return new Response(null, { status: 400 });
  try { if (!(await tickers(env, new URL(request.url).origin)).has(t)) return done; } catch { return done; }
  const date = kstDate(Date.now());
  const ip = request.headers.get('cf-connecting-ip') ?? '';
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`wg-pop:${date}:${ip}`));
  const h = [...new Uint8Array(d)].slice(0, 10).map((x) => x.toString(16).padStart(2, '0')).join('');
  waitUntil((async () => {
    const r = await env.DB.prepare('INSERT OR IGNORE INTO pop_seen (date, t, h) VALUES (?, ?, ?)').bind(date, t, h).run();
    if (r.meta.changes) await env.DB.prepare('INSERT INTO pop_daily (date, t, n) VALUES (?, ?, 1) ON CONFLICT (date, t) DO UPDATE SET n = n + 1').bind(date, t).run();
  })().catch(() => {})); // 마이그레이션 전(테이블 없음)이면 조용히 무시
  return done;
};
