// POST /api/listing/report { t, sym }: 선물 없는 종목 페이지를 연 브라우저가 Binance exchangeInfo에서 그 종목의 주식 선물을 찾았을 때 보고.
//  - t: 미국 상장 티커(SEC 전체 목록에 있고 아직 지원 목록에 없는 것), sym = 티커+USDT만 인정
//  - IP당 분당 5건(429), IP는 해시로만 저장(14일 뒤 cron이 삭제)
//  - 서로 다른 IP 2곳 이상이 같은 (t, sym)을 보고하면 listings_confirmed에 확정 → 동적 라우트가 바이낸스 실시간 모드로 기본 동작
//    (정식 정적 페이지·홈·검색 반영은 주간 수동 갱신 때. README 참고)
interface Env { DB: D1Database; ASSETS: Fetcher }
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
async function ipHash(req: Request) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`wg-listing:${req.headers.get('cf-connecting-ip') ?? ''}`));
  return [...new Uint8Array(h)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  let b: { t?: unknown; sym?: unknown };
  try { b = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  const t = typeof b.t === 'string' ? b.t : '';
  if (!/^[A-Z]{1,5}(\.[A-Z])?$/.test(t) || b.sym !== `${t.replace('.', '')}USDT`) return json({ error: 'bad symbol' }, 400);
  const origin = new URL(request.url).origin;
  const [all, sup] = await Promise.all([
    env.ASSETS.fetch(`${origin}/all-symbols.json`).then((r) => r.json() as Promise<[string, string, string, string][]>),
    env.ASSETS.fetch(`${origin}/search-index.json`).then((r) => r.json() as Promise<{ t: string }[]>),
  ]);
  if (!all.some((r) => r[0] === t && r[3] === 'US') || sup.some((x) => x.t === t)) return json({ error: 'not a candidate' }, 400);
  const ip = await ipHash(request), now = Date.now();
  const recent = await env.DB.prepare('SELECT COUNT(*) n FROM listing_reports WHERE ip = ? AND ts > ?').bind(ip, now - 60_000).first<{ n: number }>();
  if ((recent?.n ?? 0) >= 5) return json({ error: 'rate limited' }, 429);
  await env.DB.prepare('INSERT INTO listing_reports (t, sym, ip, ts) VALUES (?, ?, ?, ?) ON CONFLICT (t, sym, ip) DO UPDATE SET ts = excluded.ts').bind(t, b.sym, ip, now).run();
  const n = await env.DB.prepare('SELECT COUNT(DISTINCT ip) n FROM listing_reports WHERE t = ? AND sym = ?').bind(t, b.sym).first<{ n: number }>();
  if ((n?.n ?? 0) < 2) return json({ status: 'pending' }, 202);
  await env.DB.prepare('INSERT OR IGNORE INTO listings_confirmed (t, ex, sym, ts) VALUES (?, ?, ?, ?)').bind(t, 'bn', b.sym, now).run();
  return json({ status: 'confirmed' });
};
