// 빌드 시점 시세 스냅샷: 정적 HTML에 박아 둘 마지막 가격·기준가·환율.
//   node scripts/build-snapshot.ts
// 페이지는 로드 후 브라우저가 거래소 WS로 직접 갱신하므로, 이 값은 "첫 페인트용"이다.
// 실패해도 빌드는 계속된다(이전 스냅샷 유지). 시세 없는 HTML보다 오래된 시세+경과 시간 표시가 낫다.
import fs from 'node:fs';
import { getJson, hlInfo, metaAndAssetCtxs, sleep } from './lib/net.ts';
import { lastClose, type Market } from '../src/lib/market.ts';
import { SITE } from '../src/config.ts';

interface Venue { ex: 'hl' | 'bn'; dex?: string; sym: string; fi?: number }
interface Stock { t: string; mkt: Market; lst?: Market; venues: Venue[] }

const DATA = new URL('../data/', import.meta.url);
const universe = JSON.parse(fs.readFileSync(new URL('universe.json', DATA), 'utf8')) as { stocks: Stock[] };
const retired = JSON.parse(fs.readFileSync(new URL('retired.json', DATA), 'utf8')) as Record<string, string>;
const HOUR_PER_YEAR = 24 * 365;

/** 환율: 1순위 ECB 기준환율(Frankfurter, 은행간 기준) · 2순위 Upbit KRW-USDT(김프 포함) */
export async function fetchFx() {
  try {
    const r = await getJson<{ date: string; rates: { KRW: number } }>('https://api.frankfurter.dev/v1/latest?base=USD&symbols=KRW');
    if (r.rates?.KRW > 0) return { rate: r.rates.KRW, src: 'interbank' as const, date: r.date, ts: Date.now() };
  } catch { /* 대체 소스로 */ }
  const u = await getJson<{ trade_price: number; trade_timestamp: number }[]>('https://api.upbit.com/v1/ticker?markets=KRW-USDT');
  return { rate: u[0].trade_price, src: 'usdt' as const, date: new Date(u[0].trade_timestamp).toISOString().slice(0, 10), ts: Date.now() };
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
  const prevSnap = (() => { try { return JSON.parse(fs.readFileSync(new URL('snapshot.json', DATA), 'utf8')); } catch { return null; } })();

  // 기준가 1순위: D1에 기록된 마지막 정규장 종가(oraclePx)
  let d1: Record<string, { px: number; ts: number; kind?: string; src?: string }> = {};
  try {
    d1 = (await getJson<{ base: typeof d1 }>(`${process.env.BASE_API_URL || SITE + '/api/base'}`)).base ?? {};
  } catch { console.warn('· /api/base 없음 → 1분 캔들 종가로 대체'); }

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
    const close = lastClose(s.lst ?? s.mkt, now).close; // 상장 시장 기준
    // baseKind: 'official'(공식 종가) | 'provisional'(임시: 선물 오라클·인덱스·1분봉), baseSrc: D1 src 형식 문자열
    let base: number | null = null, baseKind: 'official' | 'provisional' | null = null, baseSrc: string | null = null;
    if (d1[s.t] && d1[s.t].ts === close) {
      base = d1[s.t].px; baseKind = d1[s.t].kind === 'official' ? 'official' : 'provisional'; baseSrc = d1[s.t].src ?? null;
    }
    else {
      // 2순위: 폐장 직전 1분 캔들 종가. Binance(가벼움) → HL 순
      const bn = s.venues.find((x) => x.ex === 'bn' && v[x.sym]);
      const h = s.venues.filter((x) => x.ex === 'hl' && v[x.sym]).sort((a, b) => v[b.sym].vol - v[a.sym].vol)[0];
      try {
        if (bn && binanceOk) {
          const k = await getJson<[number, string, string, string, string][]>(
            `https://fapi.binance.com/fapi/v1/klines?symbol=${bn.sym}&interval=1m&endTime=${close - 1}&limit=1`);
          if (k[0] && close - k[0][0] <= 10 * 60_000) { base = Number(k[0][4]); baseSrc = `bn:kline:${bn.sym}`; }
        }
        if (base === null && h) {
          const k = await hlCandle<{ t: number; c: string }[]>({ type: 'candleSnapshot', req: { coin: h.sym, interval: '1m', startTime: close - 10 * 60_000, endTime: close } });
          const last = k.filter((c) => c.t < close).at(-1);
          if (last) { base = Number(last.c); baseSrc = `hl:candle:${h.sym}`; }
        }
        if (base !== null) baseKind = 'provisional';
      } catch (e) { console.warn(`· ${s.t} 기준가 조회 실패: ${(e as Error).message}`); }
    }
    const prevQ = prevSnap?.q?.[s.t];
    // 임시 값끼리는 Binance 1분봉이 HL 1분봉보다 우선(2026-12-04 비교: 최대 오차 0.26% vs 1.10%). 빌드 서버가 Binance에 막혀도 이전 값 유지
    const prevBetter = prevQ?.baseKind !== 'official' && String(prevQ?.baseSrc ?? '').startsWith('bn:') && String(baseSrc ?? '').startsWith('hl:');
    if (prevQ?.baseTs === close && prevQ.base && (base === null || prevBetter || (prevQ.baseKind === 'official' && baseKind !== 'official'))) {
      // 같은 종가 시점이면 이전 값 재사용(공식 값은 임시 값보다 우선)
      base = prevQ.base; baseKind = prevQ.baseKind ?? 'provisional'; baseSrc = prevQ.baseSrc ?? null;
    }
    q[s.t] = { v, base, baseTs: close, baseKind, baseSrc };
  });

  const fx = await fetchFx();
  fs.writeFileSync(new URL('snapshot.json', DATA), JSON.stringify({ ts: now, fx, q }));
  const nb = Object.values(q).filter((x: any) => x.base === null).length;
  const no = Object.values(q).filter((x: any) => x.baseKind === 'official').length;
  console.log(`snapshot: ${stocks.length} stocks · fx ${fx.rate} (${fx.src}) · 공식 종가 ${no} · 임시 ${stocks.length - no - nb} · 기준가 없음 ${nb}`);
}

main().catch((e) => {
  console.error('! build-snapshot 실패, 이전 스냅샷을 유지합니다:', e?.message ?? e);
  process.exit(0);
});
