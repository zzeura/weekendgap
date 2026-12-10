// POST /api/search-miss { q } (결과 0건 검색어, 별명 보강용) → D1 search_miss 일별 집계. 개인정보 없음(검색어만, 30자·영숫자·한글만)
import { internalReq } from '../_internal-req';
interface Env { DB: D1Database }
export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  if (internalReq(request)) return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } }); // 내부·미리보기 접속은 집계에서 뺀다
  let b: { q?: unknown };
  try { b = JSON.parse(await request.text()); } catch { return new Response(null, { status: 400 }); }
  const q = typeof b.q === 'string' ? b.q.toLowerCase().normalize('NFC').replace(/[^0-9a-z가-힣ㄱ-ㅎ .&-]/g, '').trim().slice(0, 30) : '';
  // 숫자만 긴 값(전화번호 등)은 기록하지 않는다
  if (q.length < 2 || /^\d{7,}$/.test(q.replace(/\D/g, ''))) return new Response(null, { status: 204 });
  waitUntil(env.DB.prepare('INSERT INTO search_miss (date, q, n) VALUES (?, ?, 1) ON CONFLICT (date, q) DO UPDATE SET n = n + 1')
    .bind(new Date().toISOString().slice(0, 10), q).run().catch(() => {}));
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
};
