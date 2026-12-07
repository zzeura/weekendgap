// 홈 관심종목 행 기준가 직접 계산(동적 import). 대상: 관심종목 카드 행 중 서버 기준가도, 이 브라우저 캐시도 없는 행만.
//  - 종목 페이지와 같은 계산(estimateBase → fetchBaseApprox): Binance는 indexPriceKlines 1m·startTime 지정·limit 2(weight 1), HL은 candleSnapshot
//  - 순차 실행, 요청 사이 300ms 이상, 한 번에 최대 15개. 첫 실시간 가격 표시 뒤 유휴 시간에 시작(호출하는 쪽에서)
//  - 결과는 마감 시각 키로 localStorage(wg:b:<티커> = { ts: 마감 시각, px })에 캐시: 확정된 과거 기준가라 허용(실시간 가격 캐시 아님)
//  - Binance 방식 값은 서버에 제출(2곳 이상 일치 시 확정)하고, 확정 응답이 오면 그 값으로 조용히 교체
//  - 저장된 Binance 차단(418/429) 상태면 시도하지 않고, 도중에 받으면 exFetch가 차단 시각을 저장 → 즉시 중단
//  - 1분봉이 아직 없으면 남은 행 전체를 1분 간격으로 다시(최대 10회)
import { estimateBase, submitBase } from './base-est';
import { after } from './clock';
import { blockedUntil } from '../lib/exrest';
import type { HvRow } from './rows';
import type { BaseVenue } from '../lib/base';

interface Rows { base(t: string): number | null; setBase(t: string, px: number, own: boolean): void; closeFor(t: string): number }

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

export function startWlBase(q: Record<string, HvRow>, tickers: () => string[], rows: Rows, alive: () => boolean) {
  let round = 0;
  const run = async () => {
    if (!alive()) return;
    const need = tickers().filter((t) => q[t] && q[t][2] !== 'index' && rows.base(t) === null && rows.closeFor(t) > 0);
    let missing = 0, done = 0;
    for (const t of need) {
      if (!alive()) return;
      const r = q[t];
      const bm = (r[9] || 'hl') as 'hl' | 'bn' | 'hlx';
      // 저장된 Binance 차단 상태면 Binance 방식은 건너뛴다
      if (bm === 'bn' && blockedUntil('bn') > Date.now()) return;
      if (done >= MAX_PER_PASS) { missing++; continue; }
      const closeTs = rows.closeFor(t);
      done++;
      const e = await estimateBase(t, r[1], bm, venuesOf(r), closeTs);
      if (!alive() || rows.closeFor(t) !== closeTs) return;
      if (e) {
        if (rows.base(t) === null) rows.setBase(t, e.px, true);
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
}
