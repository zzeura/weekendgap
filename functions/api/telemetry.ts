// POST /api/telemetry (navigator.sendBeacon, 페이지를 떠날 때 1회)
// 본문: { hl?: { attempt, fail, reconnect }, bn?: {...} } — 거래소명·결과·횟수만(개인정보 없음). 일별 합계만 D1에 더한다.
interface Env { DB: D1Database }
const EXS = ['hl', 'bn'] as const;
const METRICS = ['attempt', 'fail', 'reconnect'] as const;

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  let b: Record<string, Record<string, unknown>>;
  try { b = JSON.parse(await request.text()); } catch { return new Response(null, { status: 400 }); }
  const date = new Date().toISOString().slice(0, 10);
  const stmt = env.DB.prepare('INSERT INTO telemetry_daily (date, ex, metric, n) VALUES (?, ?, ?, ?) ON CONFLICT (date, ex, metric) DO UPDATE SET n = n + excluded.n');
  const batch: D1PreparedStatement[] = [];
  for (const ex of EXS) for (const m of METRICS) {
    const v = Number(b?.[ex]?.[m]);
    // 한 페이지에서 비정상적으로 큰 값은 상한(100)으로 자른다
    if (Number.isFinite(v) && v > 0) batch.push(stmt.bind(date, ex, m, Math.min(100, Math.floor(v))));
  }
  if (batch.length) await env.DB.batch(batch);
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
};
