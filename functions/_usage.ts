// 서버(Pages Functions) 전용: POST /api/usage 본체(테스트용으로 분리, Cloudflare 타입 없음). functions/api/usage.ts 설명 참고.
// 요청당 본문 2KB 상한, 값은 src/lib/usage.ts cleanU(구간·종류 허용 목록, 이동 30종·검색 종목 10개·횟수 상한). 통과한 숫자만 서비스 바인딩으로 넘긴다
import { internalReq } from './_internal-req';
import { isBotUA } from './_bot';
import { cleanU } from '../src/lib/usage';

export interface UsageEnv {
  CRON?: { fetch(url: string, init?: RequestInit): Promise<Response> };
  ASSETS?: { fetch(url: string): Promise<Response> };
}
const MAX = 2048;
const done = () => new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });

// 종목 목록: 선물 있는 종목(venues.json) + 전체 상장 종목(all-symbols.json, 선물 없는 종목 코드 포함). 인스턴스마다 한 번
let known: Promise<Set<string>> | null = null;
function tickers(env: UsageEnv, origin: string): Promise<Set<string>> {
  const get = (p: string) => env.ASSETS!.fetch(`${origin}${p}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${p} ${r.status}`))));
  return (known ??= Promise.all([get('/venues.json'), get('/all-symbols.json')])
    .then(([v, a]) => new Set([...(v as { t: string }[]).map((x) => x.t), ...(a as string[][]).map((x) => x[0])]))
    .catch((e) => { known = null; throw e; }));
}

export async function handleUsage(request: Request, env: UsageEnv, waitUntil: (p: Promise<unknown>) => void): Promise<Response> {
  // 내부(쿠키 wg_internal·미리보기·로컬)·알려진 로봇은 세지 않는다
  if (internalReq(request) || isBotUA(request.headers.get('user-agent'))) return done();
  const o = request.headers.get('origin');
  if (o && new URL(o).hostname !== new URL(request.url).hostname) return new Response(null, { status: 403 });
  const body = await request.text().catch(() => '');
  if (!body || body.length > MAX) return new Response(null, { status: 400 });
  let x: unknown;
  try { x = JSON.parse(body); } catch { return new Response(null, { status: 400 }); }
  let ok: Set<string> | null = null;
  try { if (env.ASSETS) ok = await tickers(env, new URL(request.url).origin); } catch { /* 목록을 못 받으면 종목 항목만 버린다 */ }
  const u = cleanU(x, (t) => !!ok?.has(t));
  if (!u) return new Response(null, { status: 400 });
  if (!env.CRON) return done();
  waitUntil(env.CRON.fetch('https://cron/usage', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(u) }).catch(() => {}));
  return done();
}
