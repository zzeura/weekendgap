// 빌드 시점 시세 스냅샷: 정적 HTML에 박아 둘 마지막 가격·기준가·환율.
//   node scripts/build-snapshot.ts
// 페이지는 로드 후 브라우저가 거래소 WS로 직접 갱신하므로, 이 값은 "첫 페인트용"이다.
// 실패해도 빌드는 계속된다(이전 스냅샷 유지). 시세 없는 HTML보다 오래된 시세+경과 시간 표시가 낫다.
import fs from 'node:fs';
import { getJson, hlInfo, metaAndAssetCtxs, sleep } from './lib/net.ts';
import { lastClose, type Market } from '../src/lib/market.ts';
import { fetchBaseApprox, type BaseMethod } from '../src/lib/base.ts';
import { SITE } from '../src/config.ts';
import { fetchKrw } from '../src/lib/fx-fetch.ts';
import { macItem, pickMac, type MacBase } from '../src/lib/mac-base.ts';

interface Venue { ex: 'hl' | 'bn'; dex?: string; sym: string; fi?: number }
interface Stock { t: string; mkt: Market; lst?: Market; bm?: BaseMethod; venues: Venue[] }

const DATA = new URL('../data/', import.meta.url);
const universe = JSON.parse(fs.readFileSync(new URL('universe.json', DATA), 'utf8')) as { stocks: Stock[] };
const retired = JSON.parse(fs.readFileSync(new URL('retired.json', DATA), 'utf8')) as Record<string, string>;
const HOUR_PER_YEAR = 24 * 365;

/** 환율(src/lib/fx.ts): 하이퍼리퀴드 xyz:KRW 오라클(상장 시) → ECB 기준환율(Frankfurter) → Upbit KRW-USDT(김프 포함) */
export async function fetchFx() {
  const fx = await fetchKrw((u) => getJson<unknown>(u), (body) => hlInfo<unknown>(body));
  return { ...fx, ts: fx.ts ?? Date.now() };
}

/** 동시 실행 수를 제한해 배열을 처리한다 */
async function pool<T>(xs: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < xs.length) await fn(xs[i++]); }));
}

async function main() {
  const now = Date.now();
  const stocks = universe.stocks.filter((s) => !retired[s.t]);
  const dexes = [...new Set(stocks.flatMap((s) => s.venues.filter((v) => v.ex === 'hl').map((v) => v.dex!)))];

  // HL: dex별 metaAndAssetCtxs(weight 20씩)
  const hl = new Map<string, { px: number; ox: number; f: number; vol: number }>();
  for (const dex of dexes) {
    for (const a of await metaAndAssetCtxs(dex)) {
      if (!a.ctx) continue;
      hl.set(a.name, {
        px: Number(a.ctx.markPx), ox: Number(a.ctx.oraclePx),
        f: Number(a.ctx.funding) * HOUR_PER_YEAR, // HL 펀딩은 1시간 단위
        vol: Number(a.ctx.dayNtlVlm),
      });
    }
  }
  // Binance: 전 종목 일괄 조회(premiumIndex·24hr·bookTicker)
  // Binance는 미국 IP에서 막힐 수 있다 → 실패하면 이전 스냅샷의 Binance 값을 유지(브라우저가 곧 실시간으로 덮어쓴다)
  type Prem = { symbol: string; markPrice: string; indexPrice: string; lastFundingRate: string };
  let prem = new Map<string, Prem>(), t24 = new Map<string, number>(), book = new Map<string, { bidPrice: string; askPrice: string }>();
  let binanceOk = true;
  try {
    prem = new Map((await getJson<Prem[]>('https://fapi.binance.com/fapi/v1/premiumIndex')).map((x) => [x.symbol, x]));
    t24 = new Map((await getJson<{ symbol: string; quoteVolume: string }[]>(
      'https://fapi.binance.com/fapi/v1/ticker/24hr')).map((x) => [x.symbol, Number(x.quoteVolume)]));
    book = new Map((await getJson<{ symbol: string; bidPrice: string; askPrice: string }[]>(
      'https://fapi.binance.com/fapi/v1/ticker/bookTicker')).map((x) => [x.symbol, x]));
  } catch (e) {
    binanceOk = false;
    console.warn(`! Binance 접근 불가(${(e as Error).message}) → 이전 스냅샷 값 유지`);
  }
  // 맥 예약 작업이 계산해 커밋한 바이낸스 방식 기준가(scripts/mac-base.ts, src/lib/mac-base.ts). 없거나 지난 마감이면 안 씀
  const mac = (() => { try { return JSON.parse(fs.readFileSync(new URL('mac-base.json', DATA), 'utf8')) as MacBase; } catch { return null; } })();
  const prevSnap = (() => { try { return JSON.parse(fs.readFileSync(new URL('snapshot.json', DATA), 'utf8')); } catch { return null; } })();

  // 기준가 1순위: D1에 기록된 마지막 정규장 종가(oraclePx)
  let d1: Record<string, { px: number; ts: number; kind?: string; src?: string; fx?: number }> = {};
  try {
    d1 = (await getJson<{ base: typeof d1 }>(`${process.env.BASE_API_URL || SITE + '/api/base'}`)).base ?? {};
  } catch { console.warn('· /api/base 없음 → 선물 기준 추정(1분봉)으로 계산'); }

  const q: Record<string, unknown> = {};
  // HL candleSnapshot은 weight 20 → 직렬 큐로 1.1초 간격(분당 1200 한도 내)
  let hlQueue: Promise<unknown> = Promise.resolve();
  const hlCandle = <T>(body: object) => {
    const run = hlQueue.then(() => sleep(1100)).then(() => hlInfo<T>(body));
    hlQueue = run.catch(() => undefined);
    return run;
  };
  await pool(stocks, 8, async (s) => {
    const v: Record<string, { px: number; ox: number | null; f: number | null; sp: number | null; vol: number }> = {};
    for (const x of s.venues) {
      if (x.ex === 'hl') {
        const c = hl.get(x.sym);
        if (c) v[x.sym] = { px: c.px, ox: c.ox, f: c.f, sp: null, vol: c.vol };
      } else {
        const p = prem.get(x.sym), b = book.get(x.sym);
        if (!p) {
          const old = prevSnap?.q?.[s.t]?.v?.[x.sym];
          if (!binanceOk && old && typeof old.px === 'number') v[x.sym] = old;
          continue;
        }
        const bid = Number(b?.bidPrice), ask = Number(b?.askPrice);
        v[x.sym] = {
          px: Number(p.markPrice), ox: Number(p.indexPrice),
          f: Number(p.lastFundingRate) * (24 / (x.fi ?? 8)) * 365,
          sp: bid > 0 && ask > 0 ? (ask - bid) / ((ask + bid) / 2) : null,
          vol: t24.get(x.sym) ?? 0,
        };
      }
    }
    const lst = s.lst ?? s.mkt;
    const close = lastClose(lst, now).close; // 상장 시장 기준
    // baseKind: 'official'(공식 종가, EOD 공급자) | 'provisional'(선물 기준 추정: 실험으로 채택한 1분봉) | 'mac'(맥 예약 작업이 같은 방식으로 계산) | 'fallback', baseSrc: D1 src 형식(맥은 mac: 접두)
    // 우선순위: D1 공식 > (맥 값이 있으면) D1 군중 확정 > 맥 > 이번에 계산한 추정(방식 bm) > 같은 종가 시점의 이전 스냅샷 > D1 추정·대체값
    let base: number | null = null, baseKind: 'official' | 'provisional' | 'mac' | 'fallback' | null = null, baseSrc: string | null = null;
    const d = d1[s.t]?.ts === close ? d1[s.t] : null;
    const pm = d?.kind === 'official' ? null : pickMac(d, macItem(mac, s.t, lst, close));
    if (d?.kind === 'official') { base = d.px; baseKind = 'official'; baseSrc = d.src ?? null; }
    else if (pm) { base = pm.px; baseKind = pm.kind; baseSrc = pm.src; }
    else {
      const bm = s.bm ?? 'hl';
      // 마감 1분 안에는 마감 직전 1분봉이 확정되지 않았을 수 있다(그 순간 값 ≈ 현재가가 기준가로 굳는 것 방지) → 브라우저·Worker가 채운다
      if ((bm !== 'bn' || binanceOk) && now - close >= 60_000) { // Binance 1분봉은 빌드 서버에서 막힌다(로컬 빌드만 가능)
        try {
          const vs = s.venues.map((x) => ({ ...x, vol: v[x.sym]?.vol ?? 0 }));
          const r = await fetchBaseApprox(lst, bm, vs, close, bm === 'bn' ? undefined : (body) => hlCandle(body));
          if (r) { base = r.px; baseKind = 'provisional'; baseSrc = r.src; }
        } catch (e) { console.warn(`· ${s.t} 기준가 조회 실패: ${(e as Error).message}`); }
      }
      const prevQ = prevSnap?.q?.[s.t];
      if (base === null && prevQ?.baseTs === close && prevQ.base) { base = prevQ.base; baseKind = prevQ.baseKind ?? 'provisional'; baseSrc = prevQ.baseSrc ?? null; }
      if (base === null && d) { base = d.px; baseKind = d.kind === 'fallback' ? 'fallback' : 'provisional'; baseSrc = d.src ?? null; }
    }
    // 기준 시점 고정 환율(한국 상장 FX 중립): 서버 기록 → 같은 마감의 이전 스냅샷. 없으면 null(화면은 지금 환율, 서버 값이 오면 교체)
    const baseFx = base === null ? null : pm ? pm.fx : d?.fx ?? (prevSnap?.q?.[s.t]?.baseTs === close ? prevSnap.q[s.t].baseFx ?? null : null);
    q[s.t] = { v, base, baseTs: close, baseKind, baseSrc, baseFx };
  });

  const fx = await fetchFx();
  fs.writeFileSync(new URL('snapshot.json', DATA), JSON.stringify({ ts: now, fx, q }));
  const nb = Object.values(q).filter((x: any) => x.base === null).length;
  const no = Object.values(q).filter((x: any) => x.baseKind === 'official').length;
  const nm = Object.values(q).filter((x: any) => x.baseKind === 'mac').length;
  console.log(`snapshot: ${stocks.length} stocks · fx ${fx.rate} (${fx.src}) · 공식 종가 ${no} · 임시 ${stocks.length - no - nb}(맥 계산 ${nm}) · 기준가 없음 ${nb}`);
}

// 실패하면 종료 코드 1: 배포 빌드(scripts/pages-build.mjs)가 옛 스냅샷으로 넘어가지 않고 실패로 끝난다(2026-12-11, 이전엔 0으로 이전 값 유지)
main().catch((e) => {
  console.error('✗ build-snapshot 실패:', e?.message ?? e);
  process.exit(1);
});
