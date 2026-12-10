// (옛 경로, 배포 직후 캐시된 스크립트용) POST /api/telemetry/fp (sendBeacon, 10% 샘플): { ex, kind, mode, ms } → D1 fp_daily 일별 합계·구간 수. 공개 페이지에 노출하지 않는다.
import { internalReq } from '../../_internal-req';
interface Env { DB: D1Database }
const EX = new Set(['hl', 'bn']), KIND = new Set(['mark', 'trade', 'ticker', 'mid', 'depth', 'memory']), MODE = new Set(['entry', 'nav']);
export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  if (internalReq(request)) return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } }); // 내부·미리보기 접속은 집계에서 뺀다
  let b: { ex?: string; kind?: string; mode?: string; ms?: number };
  try { b = JSON.parse(await request.text()); } catch { return new Response(null, { status: 400 }); }
  const ms = Number(b.ms);
  if (!EX.has(b.ex!) || !KIND.has(b.kind!) || !MODE.has(b.mode!) || !(ms >= 0 && ms <= 60_000)) return new Response(null, { status: 400 });
  const date = new Date().toISOString().slice(0, 10);
  const col = ms < 250 ? 'b250' : ms < 500 ? 'b500' : ms < 1000 ? 'b1000' : ms < 2000 ? 'b2000' : 'bmax';
  waitUntil(env.DB.prepare(`INSERT INTO fp_daily (date, ex, kind, mode, n, sum_ms, ${col}) VALUES (?, ?, ?, ?, 1, ?, 1) ON CONFLICT (date, ex, kind, mode) DO UPDATE SET n = n + 1, sum_ms = sum_ms + excluded.sum_ms, ${col} = ${col} + 1`)
      .bind(date, b.ex, b.kind, b.mode, Math.round(ms)).run().catch(() => {}));
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
};
