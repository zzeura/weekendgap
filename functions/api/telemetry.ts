// POST /api/telemetry (sendBeacon, 방문의 10% 표본만, 페이지를 떠날 때 1회)
// 본문 v2: { v: 2, ws: { hl: {attempt, fail, reconnect}, bn: {...} }, fp: [{ ex, kind, mode, ms }] } — 개인정보 없음
// D1: ws_daily 하루 1행 UPSERT 1건 + fp_daily(같은 종류는 합쳐서) UPSERT. 한 batch로. 응답은 즉시(204), 기록은 waitUntil에서 조용히
// (옛 형식 { hl, bn }도 받는다: 배포 직후 캐시된 옛 스크립트)
import { internalReq } from '../_internal-req';
interface Env { DB: D1Database }
const n = (v: unknown) => { const x = Math.floor(Number(v)); return Number.isFinite(x) && x > 0 ? Math.min(100, x) : 0; };
const EX = new Set(['hl', 'bn']), KIND = new Set(['mark', 'trade', 'ticker', 'mid', 'depth', 'memory']), MODE = new Set(['entry', 'nav']);

export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  if (internalReq(request)) return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } }); // 내부·미리보기 접속은 집계에서 뺀다
  let b: any;
  try { b = JSON.parse(await request.text()); } catch { return new Response(null, { status: 204 }); }
  const ws = b?.v === 2 ? b.ws : b;
  const fp: any[] = b?.v === 2 && Array.isArray(b.fp) ? b.fp.slice(0, 20) : [];
  const date = new Date().toISOString().slice(0, 10);
  const stmts: D1PreparedStatement[] = [];
  const m = ['hl', 'bn'].flatMap((ex) => ['attempt', 'fail', 'reconnect'].map((k) => n(ws?.[ex]?.[k])));
  if (m.some((x) => x > 0)) {
    stmts.push(env.DB.prepare(`INSERT INTO ws_daily (date, visits, hl_attempt, hl_fail, hl_reconnect, bn_attempt, bn_fail, bn_reconnect) VALUES (?, 1, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (date) DO UPDATE SET visits = visits + 1, hl_attempt = hl_attempt + excluded.hl_attempt, hl_fail = hl_fail + excluded.hl_fail, hl_reconnect = hl_reconnect + excluded.hl_reconnect,
      bn_attempt = bn_attempt + excluded.bn_attempt, bn_fail = bn_fail + excluded.bn_fail, bn_reconnect = bn_reconnect + excluded.bn_reconnect`).bind(date, ...m));
  }
  // 첫 가격: 같은 (거래소, 종류, 진입) 끼리 합쳐 키당 1행
  const g = new Map<string, { n: number; sum: number; b: number[] }>();
  for (const x of fp) {
    const ms = Number(x?.ms);
    if (!EX.has(x?.ex) || !KIND.has(x?.kind) || !MODE.has(x?.mode) || !(ms >= 0 && ms <= 60_000)) continue;
    const k = `${x.ex}|${x.kind}|${x.mode}`;
    const e = g.get(k) ?? { n: 0, sum: 0, b: [0, 0, 0, 0, 0] };
    e.n++; e.sum += Math.round(ms); e.b[ms < 250 ? 0 : ms < 500 ? 1 : ms < 1000 ? 2 : ms < 2000 ? 3 : 4]++;
    g.set(k, e);
  }
  for (const [k, e] of g) {
    const [ex, kind, mode] = k.split('|');
    stmts.push(env.DB.prepare(`INSERT INTO fp_daily (date, ex, kind, mode, n, sum_ms, b250, b500, b1000, b2000, bmax) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (date, ex, kind, mode) DO UPDATE SET n = n + excluded.n, sum_ms = sum_ms + excluded.sum_ms, b250 = b250 + excluded.b250, b500 = b500 + excluded.b500,
      b1000 = b1000 + excluded.b1000, b2000 = b2000 + excluded.b2000, bmax = bmax + excluded.bmax`).bind(date, ex, kind, mode, e.n, e.sum, ...e.b));
  }
  if (stmts.length) waitUntil(env.DB.batch(stmts).catch(() => {}));
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
};
