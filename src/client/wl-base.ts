// 목록 행 기준가 직접 계산(동적 import): 홈 지수 타일·관심종목 탭, 전체 목록(/stocks, 화면에 보이는 행만).
// 대상: 서버 기준가도, 이 브라우저 캐시도 없는 행(서버 대체 기준가뿐인 행 포함: 확정 전이라 계산·제출한다).
//  - 종목 페이지와 같은 계산(estimateBase → fetchBaseApprox): Binance는 klines(체결가) 1m·startTime 지정·limit 2(weight 1), HL은 candleSnapshot
//  - 순차 실행, 요청 사이 300ms 이상, 한 번에 최대 15개(전체 목록은 페이지 방문당 합계 최대 30개). 첫 실시간 가격 표시 뒤 유휴 시간에 시작(호출하는 쪽에서)
//  - 결과는 마감 시각 키로 localStorage(wg:b:<티커> = { ts: 마감 시각, px })에 캐시: 확정된 과거 기준가라 허용(실시간 가격 캐시 아님)
//  - Binance 방식 값은 서버에 제출(2곳 이상 일치 시 확정)하고, 확정 응답이 오면 그 값으로 조용히 교체
//  - 저장된 Binance 차단(418/429) 상태면 시도하지 않고, 도중에 받으면 exFetch가 차단 시각을 저장 → 즉시 중단
//  - 1분봉이 아직 없으면 남은 행 전체를 1분 간격으로 다시(최대 10회)
import { estimateBase, submitBase } from './base-est';
import { after } from './clock';
import { blockedUntil } from '../lib/exrest';
import type { HvRow } from './rows';
import type { BaseVenue } from '../lib/base';

interface Rows { base(t: string): number | null; needsEst?(t: string): boolean; setBase(t: string, px: number, own: boolean, fx?: number): void; closeFor(t: string): number; rate(): number }
interface Opts { maxTotal?: number }

const MAX_PER_PASS = 15, GAP_MS = 300, RETRY_MS = 60_000, MAX_ROUNDS = 10;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** hv 행에서 거래소 목록 복원(헤드라인 먼저, 나머지 거래대금 순 → vol은 순서대로 내림) */
function venuesOf(r: HvRow): BaseVenue[] {
  const xs = [r[5], ...r[6].split(',')].filter(Boolean);
  return xs.map((h, i) => {
    const k = h.indexOf(':');
    const ex = h.slice(0, k) as 'hl' | 'bn', sym = h.slice(k + 1);
    return { ex, sym, dex: ex === 'hl' ? sym.split(':')[0] : undefined, vol: xs.length - i };
  });
}

/** kick(): 화면에 새 행이 들어왔을 때 다시 훑는다(실행 중이면 끝난 뒤 한 번 더) */
export function startWlBase(q: Record<string, HvRow>, tickers: () => string[], rows: Rows, alive: () => boolean, opts: Opts = {}) {
  let round = 0, total = 0, running = false, again = false;
  const tried = new Set<string>(); // 이 마감에 이미 계산한 티커(성공·실패 모두, 재시도 라운드 제외)
  const needs = (t: string) => (rows.needsEst ? rows.needsEst(t) : rows.base(t) === null);
  const run = async () => {
    if (!alive()) return;
    if (running) { again = true; return; }
    running = true;
    try { await pass(); } finally { running = false; }
    if (again) { again = false; run(); }
  };
  const pass = async () => {
    const need = tickers().filter((t) => q[t] && needs(t) && rows.closeFor(t) > 0); // 지수 타일 포함(HL 1분봉)
    let missing = 0, done = 0;
    for (const t of need) {
      if (!alive()) return;
      const r = q[t];
      const bm = (r[9] || 'hl') as 'hl' | 'bn' | 'hlx';
      // 저장된 Binance 차단 상태면 Binance 방식은 건너뛴다
      if (bm === 'bn' && blockedUntil('bn') > Date.now()) return;
      if (done >= MAX_PER_PASS) { missing++; continue; }
      if (opts.maxTotal !== undefined && total >= opts.maxTotal) return; // 페이지 방문당 상한
      if (tried.has(`${t}:${rows.closeFor(t)}:${round}`)) continue;
      const closeTs = rows.closeFor(t);
      // 마감 직후 1분봉(마감 직전 분)이 확정되기 전이면 다음 라운드에
      if (Date.now() < closeTs + 30_000) { missing++; continue; }
      done++;
      total++;
      tried.add(`${t}:${closeTs}:${round}`);
      const e = await estimateBase(t, r[1], bm, venuesOf(r), closeTs, rows.rate());
      if (!alive()) return;
      if (rows.closeFor(t) !== closeTs) continue;
      if (e) {
        if (needs(t)) rows.setBase(t, e.px, true, e.fx);
        if (bm === 'bn' && e.src.startsWith('bn:')) submitBase(t, closeTs, e.px).then((px) => { if (px && alive() && rows.closeFor(t) === closeTs) rows.setBase(t, px, false); });
      } else {
        // 도중에 418/429를 받았으면(exFetch가 차단 시각 저장) 즉시 중단
        if (bm === 'bn' && blockedUntil('bn') > Date.now()) return;
        missing++;
      }
      await sleep(GAP_MS);
    }
    if (missing && ++round < MAX_ROUNDS) after(RETRY_MS, run); // 숨김 중이면 보일 때
  };
  run();
  return { kick: () => { if (alive()) run(); } };
}
