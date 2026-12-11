// 맥 기준가 계산의 본체(scripts/mac-base.ts가 부름, tests/mac-base.test.ts가 가짜 거래소로 검사).
// 거래소 호출은 넘겨받은 함수(base)만 쓴다: 실제 실행에선 브라우저와 같은 fetchBaseApprox(바이낸스 체결가 1분봉, klines limit 2 = weight 1).
import type { Market } from '../../src/lib/market.ts';
import type { BaseVenue } from '../../src/lib/base.ts';
import { lastClose } from '../../src/lib/market.ts';
import { macDue, hasServerBase, saneBase, MAC_AFTER_MS, type MacBase, type MacItem, type ServerBase } from '../../src/lib/mac-base.ts';

export interface MacStock { t: string; mkt: Market; lst?: Market; bm?: string; venues: BaseVenue[] }
export interface MacRunIn {
  now: number;
  stocks: MacStock[];
  retired: Record<string, string>;
  prev: MacBase;
  /** 시장별로 마지막으로 시도한 마감 시각(맥 상태 파일) */
  tried: Partial<Record<Market, number>>;
  /** 수동 실행(--now): 시도 기록은 무시. 마감 30분 전이면 그래도 부르지 않음 */
  force?: boolean;
  /** /api/base(서버 기준가·환율). 실패하면 예외 */
  server: () => Promise<{ fx?: { rate?: number } | null; base?: Record<string, ServerBase> }>;
  /** 거래소 1분봉 1회. 차단(418/429)이면 until(해제 시각)이 있는 예외(src/lib/exrest.ts ExBlocked) */
  base: (mkt: Market, venues: BaseVenue[], close: number) => Promise<{ px: number; src: string } | null>;
  /** 이전 스냅샷 기준가(범위 확인용, 없어도 됨) */
  snapBase?: (t: string) => number | null;
  sleep: (ms: number) => Promise<void>;
  gapMs: number;
  log: (s: string) => void;
}
export interface MacMarketLog { mkt: Market; close: number | null; targets: number; server: number; kept: number; done: number; nodata: number; failed: number; rejected: number; calls: number }
export interface MacRunOut { out: MacBase; changed: boolean; tried: Partial<Record<Market, number>>; logs: MacMarketLog[]; calls: number; blocked: boolean; /** 차단 해제 시각(거래소 응답, 없으면 0) */ until: number; unreachable: boolean }

const MKTS: Market[] = ['US', 'KR'];

/** 지금 계산할 시장이 있나(네트워크 없음: 예약 실행이 매시간 이것만 보고 조용히 끝낸다) */
export const macAnyDue = (now: number, tried: Partial<Record<Market, number>>) => MKTS.some((m) => macDue(m, now, tried[m]) !== null);

export async function runMacBase(o: MacRunIn): Promise<MacRunOut> {
  const out: MacBase = { ...o.prev };
  const tried = { ...o.tried };
  const logs: MacMarketLog[] = [];
  let calls = 0, blocked = false, unreachable = false, changed = false, until = 0;
  let srv: Awaited<ReturnType<MacRunIn['server']>> | null = null;

  for (const mkt of MKTS) {
    const c = lastClose(mkt, o.now);
    const close = o.force ? (o.now >= c.close + MAC_AFTER_MS ? c.close : null) : macDue(mkt, o.now, tried[mkt]);
    const lg: MacMarketLog = { mkt, close, targets: 0, server: 0, kept: 0, done: 0, nodata: 0, failed: 0, rejected: 0, calls: 0 };
    logs.push(lg);
    if (close === null) continue;
    const targets = o.stocks.filter((s) => !o.retired[s.t] && (s.bm ?? 'hl') === 'bn' && (s.lst ?? s.mkt) === mkt && s.venues.some((v) => v.ex === 'bn'));
    lg.targets = targets.length;
    if (blocked || unreachable) continue;
    if (!targets.length) { tried[mkt] = close; continue; }
    if (!srv) {
      try { srv = await o.server(); } catch (e) { o.log(`✗ /api/base 읽기 실패(${(e as Error).message}) → 계산하지 않음`); unreachable = true; continue; }
    }
    const sb = srv.base ?? {};
    const rate = srv.fx?.rate ?? null;
    const old = out[mkt]?.close === close ? out[mkt]!.items : {};
    const prevOld = out[mkt] && out[mkt]!.close !== close ? out[mkt]!.items : {};
    const items: Record<string, MacItem> = {};
    let netFail = 0, ok = 0;
    for (const s of targets) {
      const y = sb[s.t];
      if (hasServerBase(y, close)) { lg.server++; continue; } // 공식·군중 확정이 이미 있음 → 부르지 않음
      if (old[s.t]) { items[s.t] = old[s.t]; lg.kept++; continue; } // 같은 마감을 이미 계산함(수동 재실행)
      let r: { px: number; src: string } | null = null, err: unknown = null;
      for (let i = 0; i < 2; i++) { // 실패하면 1번만 다시, 그래도 실패하면 건너뜀
        if (calls > 0) await o.sleep(o.gapMs);
        calls++; lg.calls++;
        try { r = await o.base(mkt, s.venues, close); err = null; break; } catch (e) {
          err = e;
          if (typeof (e as { until?: unknown })?.until === 'number') { blocked = true; until = Number((e as { until?: number }).until) || 0; break; }
        }
      }
      if (blocked) { o.log(`✗ 바이낸스가 호출을 막음(${(err as Error).message}) → 오늘 계산 중단`); break; }
      if (err) { lg.failed++; netFail++; o.log(`· ${s.t} 실패: ${(err as Error)?.message ?? err}`); continue; }
      ok++;
      if (!r) { lg.nodata++; continue; }
      // 범위 확인: 같은 마감의 서버 대체값(하이퍼리퀴드 1분봉) → 직전 서버 값 → 직전 맥 값 → 이전 스냅샷
      const ref = y?.px ?? prevOld[s.t]?.px ?? o.snapBase?.(s.t) ?? null;
      if (!saneBase(r.px, ref)) { lg.rejected++; o.log(`! ${s.t} 범위 밖이라 기록 안 함: ${r.px} (비교값 ${ref})`); continue; }
      // 환율: 같은 마감의 대체값에 고정 환율이 있으면 그것(서버 크라우드 확정과 같은 규칙), 없으면 지금 환율
      const fx = (y && y.ts === close && y.fx) || rate || undefined;
      items[s.t] = { px: r.px, src: r.src, ...(fx ? { fx } : {}) };
      lg.done++;
    }
    if (!blocked && ok === 0 && netFail > 0) { unreachable = true; o.log(`✗ ${mkt}: 바이낸스에 닿지 못함 → 다음 실행에 다시`); continue; }
    const n = Object.keys(items).length;
    const before = JSON.stringify(out[mkt]?.close === close ? out[mkt]!.items : null);
    if (n && JSON.stringify(items) !== before) { out[mkt] = { close, date: c.date, at: o.now, n, items }; changed = true; }
    tried[mkt] = close; // 차단돼도 기록: 매시간 다시 두드리지 않는다(남은 종목은 브라우저가 계산)
  }
  return { out, changed, tried, logs, calls, blocked, until, unreachable };
}
