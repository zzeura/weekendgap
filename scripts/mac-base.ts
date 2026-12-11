// 맥 예약 작업의 기준가 계산: 바이낸스 방식(bm=bn) 종목의 직전 정규장 마감 기준가를 미리 계산해 data/mac-base.json에 쓴다.
//   node scripts/mac-base.ts          계산할 차례인 시장만(마감 30분 뒤 · 그 마감을 아직 시도 안 함). scripts/mac-refresh.sh가 부른다
//   node scripts/mac-base.ts --now    수동: 시도 기록은 무시(마감 30분 전이면 그래도 안 부름, 이미 계산한 종목은 다시 안 부름)
//   node scripts/mac-base.ts --due    네트워크 없이 "계산할 차례인가"만(종료 0 = 차례, 1 = 아님)
// 계산은 브라우저와 같은 함수(src/lib/base.ts fetchBaseApprox: 바이낸스 체결가 1분봉 klines limit 2 = weight 1).
//  - 종목당 하루(마감당) 1회, 실패하면 1번만 다시. 0.6초 간격으로 차례로(분당 가중치 한도 2400의 5% 미만)
//  - 서버(/api/base)에 그 마감의 공식·군중 확정 값이 있는 종목은 부르지 않는다. 운영 사이트 요청엔 wg_internal=1 쿠키
//  - 418/429면 즉시 멈추고 해제 시각까지 다시 부르지 않는다(상태 파일)
// 종료 코드: 0 = 끝(바뀐 게 없을 수도), 1 = (--due) 차례 아님, 3 = 바이낸스·사이트에 닿지 못함(다음 실행에 다시), 4 = 바이낸스 차단
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fetchBaseApprox } from '../src/lib/base.ts';
import { SITE } from '../src/config.ts';
import { MAC_GAP_MS, type MacBase } from '../src/lib/mac-base.ts';
import type { Market } from '../src/lib/market.ts';
import { runMacBase, macAnyDue, type MacStock } from './lib/mac-base-run.ts';
import { INTERNAL_COOKIE_HEADER } from './lib/internal.ts';

const DATA = new URL('../data/', import.meta.url);
const OUT = new URL('mac-base.json', DATA);
const STATE = process.env.WG_MAC_BASE_STATE || path.join(os.homedir(), 'Library/Application Support/weekendgap-refresh/base-state.json');
const rd = <T>(u: URL | string, d: T): T => { try { return JSON.parse(fs.readFileSync(u, 'utf8')) as T; } catch { return d; } };
const args = new Set(process.argv.slice(2));

interface State { tried?: Partial<Record<Market, number>>; until?: number }
const st = rd<State>(STATE, {});
const now = Date.now();
const banned = (st.until ?? 0) > now;

if (args.has('--due')) process.exit(!banned && macAnyDue(now, st.tried ?? {}) ? 0 : 1);
if (banned) { console.log(`— 기준가 계산 건너뜀: 바이낸스 차단 해제(${new Date(st.until!).toISOString()}) 전`); process.exit(4); }

const universe = rd<{ stocks: MacStock[] }>(new URL('universe.json', DATA), { stocks: [] });
const retired = rd<Record<string, string>>(new URL('retired.json', DATA), {});
const snap = rd<{ q?: Record<string, { base?: number | null }> }>(new URL('snapshot.json', DATA), {});
const t0 = Date.now();
const r = await runMacBase({
  now, stocks: universe.stocks, retired, prev: rd<MacBase>(OUT, {}), tried: st.tried ?? {}, force: args.has('--now'),
  server: async () => {
    const res = await fetch(process.env.BASE_API_URL || `${SITE}/api/base`, { headers: { cookie: INTERNAL_COOKIE_HEADER }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`/api/base ${res.status}`);
    return res.json();
  },
  base: (mkt, venues, close) => fetchBaseApprox(mkt, 'bn', venues, close),
  snapBase: (t) => snap.q?.[t]?.base ?? null,
  sleep: (ms) => new Promise((res) => setTimeout(res, ms)),
  gapMs: MAC_GAP_MS,
  log: (s) => console.log(s),
});
const sec = ((Date.now() - t0) / 1000).toFixed(1);
for (const l of r.logs) {
  if (l.close === null) { console.log(`기준가(${l.mkt}): 계산할 차례 아님(마감 30분 전이거나 그 마감은 이미 시도)`); continue; }
  console.log(`기준가(${l.mkt}, ${new Date(l.close).toISOString()} 마감): 대상 ${l.targets} · 서버 값 있음 ${l.server} · 이미 계산 ${l.kept} · 계산 ${l.done} · 1분봉 없음 ${l.nodata} · 실패 ${l.failed} · 범위 밖 ${l.rejected} · 바이낸스 호출 ${l.calls}`);
}
console.log(`기준가 계산: 바이낸스 호출 ${r.calls}회(weight ${r.calls}) · ${sec}초${r.changed ? ' · data/mac-base.json 갱신' : ' · 바뀐 값 없음'}`);
if (r.changed) fs.writeFileSync(OUT, JSON.stringify(r.out, null, 1) + '\n');
fs.mkdirSync(path.dirname(STATE), { recursive: true });
fs.writeFileSync(STATE, JSON.stringify({ tried: r.tried, until: r.blocked ? r.until || now + 600_000 : 0 }));
process.exit(r.blocked ? 4 : r.unreachable ? 3 : 0);
