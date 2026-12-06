// 종목 페이지: 빌드 시점 스냅샷으로 그린 화면을 거래소 실시간 틱으로 갱신한다.
import { aggregate, change, type VenueState } from '../lib/price';
import { usd as usdF, krw as krwF, pts, pct, dir, ago, compactUsd, weekday, type Lang } from '../lib/format';
import { localParts, marketTz, type Market } from '../lib/market';
import { API_BASE, STALE_MS, THIN_SPREAD } from '../config';
import { sparkline } from './spark';
import { loadCandles, fallbackBase } from './candles';
import { startFeed } from './feed';
import { fetchBase } from './base';
import { sourceLabel } from '../lib/eod';
import { set } from './prefs';
import { liveChg, lang as getLang } from './state';

interface V { ex: 'hl' | 'bn'; dex?: string; sym: string; fi?: number; px: number; ox: number | null; f: number | null; sp: number | null; vol: number }
interface Q {
  t: string; mkt: Market; lst: Market; kind: 'stock' | 'etf' | 'index'; ts: number;
  base: number | null; baseTs: number | null; baseKind: 'official' | 'provisional' | null; baseSrc: string | null;
  venues: V[];
  fx: { rate: number; src: string; date: string };
}

const el = (id: string) => document.getElementById(id);
const q = JSON.parse(el('qd')!.textContent!) as Q;
const lang = getLang();
const ko = lang === 'ko';
const root = el('stock')!;
const pb = root.querySelector('.pb')!;
const tz = marketTz(q.lst); // 상장 시장 시간대
const isIdx = q.kind === 'index';
let rate = q.fx.rate;
let base = q.base;
const usd = (v: number) => (isIdx ? pts(v) : usdF(v));
const krw = (v: number, l: Lang) => (isIdx ? pts(v / rate) : krwF(v, l));
const sp2 = (r: number | null | undefined) => (r == null ? '—' : `${(r * 100).toFixed(r < 0.001 ? 3 : 2)}%`);
const pct1 = (r: number | null | undefined) => (r == null ? '—' : pct(r, 1));
const sign = (x: number) => (x > 0 ? '+' : x < 0 ? '−' : '');

const venues = new Map<string, VenueState & V>(q.venues.map((v) => [v.sym, { ...v }]));
let lastTick = q.ts;
let lastRep: number | null = null;

// ── 통화 토글 (US: wg:us, KR: wg:kr)
const curKey = q.mkt === 'US' ? 'us' : 'kr';
function syncCur() {
  const cur = document.documentElement.dataset[curKey];
  root.querySelectorAll<HTMLButtonElement>('button[data-cur]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cur === cur)));
}
root.addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('button[data-cur]');
  if (!b) return;
  document.documentElement.dataset[curKey] = b.dataset.cur!;
  set(`wg:${curKey}`, b.dataset.cur!);
  syncCur();
});
syncCur();

// ── 스파크라인
const spark = sparkline({
  canvas: el('spark') as HTMLCanvasElement,
  tip: el('sptip')!,
  base,
  label: (t, p) => {
    const l = localParts(tz, t);
    const wd = weekday(l.wd, lang).slice(0, ko ? 1 : 3);
    const price = !isIdx && document.documentElement.dataset[curKey] === 'krw' ? krw(p * rate, lang) : usd(p);
    return `${wd} ${String(l.h).padStart(2, '0')}:${String(l.mi).padStart(2, '0')} · ${price}`;
  },
});
if (q.baseTs) {
  loadCandles(q.venues, q.baseTs, base).then((c) => {
    if (!c) return;
    spark.set(c);
    const s = el('spsrc');
    if (s) s.textContent = c.src;
  });
}

function setPair(node: Element | null, a: string, b: string) {
  if (!node) return;
  const [u, k] = node.querySelectorAll('.c-usd, .c-krw');
  if (u) u.textContent = a;
  if (k) k.textContent = b;
}

function cell(tr: Element, f: string, text: string) {
  const td = tr.querySelector(`[data-f=${f}]`);
  if (!td || td.textContent === text) return;
  td.textContent = text;
  td.classList.remove('fl');
  void (td as HTMLElement).offsetWidth;
  td.classList.add('fl');
}

function render() {
  const a = aggregate([...venues.values()], THIN_SPREAD);
  if (a.rep === null) return;
  const rep = a.rep;
  const pxEl = el('px');
  if (lastRep !== null && rep !== lastRep && pxEl) {
    pxEl.classList.remove('fl-up', 'fl-down');
    void pxEl.offsetWidth; // 애니메이션 재시작
    pxEl.classList.add(rep > lastRep ? 'fl-up' : 'fl-down');
  }
  lastRep = rep;
  setPair(pxEl, usd(rep), krw(rep * rate, lang));
  setPair(el('pxs'), `≈ ${krw(rep * rate, lang)}`, `≈ ${usd(rep)}`);
  if (base) {
    const c = change(rep, base);
    liveChg.set(q.t, c ?? 0);
    el('chg')!.textContent = pct(c);
    el('chgw')!.className = `pb-c ${dir(c)}`;
    const d = rep - base;
    setPair(el('chga'), sign(d) + usd(Math.abs(d)), sign(d) + krw(Math.abs(d) * rate, lang));
  }
  // 지표 줄
  const g = el('mx-gap');
  if (g) { g.textContent = pct(a.gap); g.className = dir(a.gap); }
  const f = el('mx-f');
  if (f) f.textContent = pct1(a.funding);
  const sp = el('mx-sp');
  if (sp) sp.textContent = sp2(a.spread);
  const thin = el('thin');
  if (thin) thin.dataset.on = a.thin ? '1' : '0'; // visibility만 바뀐다(자리 고정)
  // 괴리 배지: 줄이 이미 있을 때만 켜고 끈다(새 줄을 끼우면 레이아웃이 밀린다)
  const div = el('badges')?.querySelector<HTMLElement>('[data-b=div]');
  if (div) div.hidden = !a.diverge;
  // 거래소별 표: 바뀐 셀만 플래시
  for (const v of venues.values()) {
    const tr = root.querySelector(`tr[data-sym="${CSS.escape(v.sym)}"]`);
    if (!tr) continue;
    cell(tr, 'px', v.px > 0 ? usd(v.px) : '—');
    cell(tr, 'ox', v.ox ? usd(v.ox) : '—');
    cell(tr, 'sp', sp2(v.sp));
    cell(tr, 'f', pct1(v.f));
    cell(tr, 'vol', compactUsd(v.vol));
  }
}

function tickClock() {
  const age = Date.now() - lastTick;
  const stale = age > STALE_MS;
  pb.classList.toggle('stale', stale);
  const txt = el('updt');
  if (txt) txt.textContent = stale
    ? (ko ? `${ago(age, lang)} 가격` : `price from ${ago(age, lang)}`)
    : (ko ? `${ago(age, lang)} 갱신` : `updated ${ago(age, lang)}`);
}
setInterval(tickClock, 1000);
tickClock();

startFeed({
  venues: q.venues,
  detail: new Set(q.venues.map((v) => v.sym)),
  onPatch(sym, p) {
    const v = venues.get(sym);
    if (!v) return;
    Object.assign(v, p);
    if (p.px !== undefined) {
      lastTick = Date.now();
      tickClock();
    }
    render();
    if (p.px !== undefined && lastRep !== null) spark.push(lastTick, lastRep);
  },
  onBinanceDown() {
    // Binance 접속 불가(예: 미국 IP): 해당 열을 조용히 숨기고 대표가에서 뺀다
    for (const [sym, v] of venues) {
      if (v.ex !== 'bn') continue;
      venues.delete(sym);
      root.querySelector(`tr[data-sym="${CSS.escape(sym)}"]`)?.classList.add('off');
    }
    render();
  },
});

// ── 기준가·환율 최신화(D1/KV)
fetchBase().then((b) => {
  if (!b) return;
  if (b.fx?.rate) {
    rate = b.fx.rate;
    const fx = el('fx');
    if (fx) fx.textContent = b.fx.src === 'usdt'
      ? (ko ? 'USDT 기준(김프 포함)' : 'USDT-based (incl. kimchi premium)')
      : `${ko ? '환율' : 'FX'} ${rate.toLocaleString('en-US', { maximumFractionDigits: 2 })} (${b.fx.date.slice(5).replace('-', '/')} ECB)`;
  }
  const x = b.base[q.t];
  // 더 새 종가이거나, 같은 시점이면 공식 값이 임시 값을 대체한다(임시가 공식을 덮어쓰지는 않음)
  if (x && q.baseTs !== null && (x.ts > q.baseTs || (x.ts === q.baseTs && (x.kind === 'official' || q.baseKind !== 'official')))) {
    base = x.px;
    if (x.ts > q.baseTs) {
      const l = localParts(tz, x.ts);
      el('basis-t')!.textContent = ko ? `${weekday(l.wd, lang)} 종가` : `${weekday(l.wd, lang)} close`;
    }
    setPair(el('basis'), usd(x.px), krw(x.px * rate, lang));
    const src = el('basis-s');
    if (src) {
      const official = x.kind === 'official';
      src.textContent = official
        ? `${ko ? '출처' : 'source'} ${sourceLabel(x.src, lang)}`
        : (ko ? '임시 기준가(선물 기준)' : 'provisional (futures-based)');
      src.classList.toggle('prov', !official);
    }
  }
  render();
}).then(async () => {
  if (base !== null || q.baseTs === null) return;
  base = await fallbackBase(q.venues, q.baseTs);
  if (base === null) return;
  setPair(el('basis'), usd(base), krw(base * rate, lang));
  render();
});

// ── 적중률 한 줄 요약
fetch(`${API_BASE}/accuracy?t=${encodeURIComponent(q.t)}`, { signal: AbortSignal.timeout(4000) })
  .then((r) => (r.ok ? r.json() : null))
  .then((d: { summary?: { n: number; mae: number; hit: number; nDir?: number } } | null) => {
    const s = d?.summary;
    if (!s || !s.n) return;
    el('acc-t')!.textContent = ko
      ? `지난 ${s.n}주 평균 오차 ±${(s.mae * 100).toFixed(2)}% · 방향 적중 ${s.hit}/${s.nDir ?? s.n}`
      : `Last ${s.n} wks avg error ±${(s.mae * 100).toFixed(2)}% · direction ${s.hit}/${s.nDir ?? s.n}`;
  })
  .catch(() => {});

render();
