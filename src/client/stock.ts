// 종목 페이지: 빌드 시점 스냅샷으로 그린 화면을 실시간 틱으로 갱신한다.
import { weightedMedian, change, isDivergent } from '../lib/price';
import { usd as usdF, krw as krwF, pts, pct, dir, ago, compactUsd, weekday, type Lang } from '../lib/format';
import { localParts, marketTz, type Market } from '../lib/market';
import { STALE_MS } from '../config';
import { sparkline, type SparkData } from './spark';
import { set } from './prefs';
import { liveChg, lang as getLang } from './state';
import { startFeed } from './feed';

interface Q {
  t: string; mkt: Market; kind: 'stock' | 'etf' | 'index'; ts: number; base: number | null; baseTs: number | null;
  venues: { ex: 'hl' | 'bn'; dex?: string; sym: string; px: number; vol: number }[];
  fx: { rate: number; src: string };
  spark: SparkData | null;
  mock?: boolean;
}

const el = (id: string) => document.getElementById(id);
const q = JSON.parse(el('qd')!.textContent!) as Q;
const lang = getLang();
const isIdx = q.kind === 'index';
const usd = (v: number) => (isIdx ? pts(v) : usdF(v));
const krw = (v: number, l: Lang) => (isIdx ? pts(v / q.fx.rate) : krwF(v, l));
const root = el('stock')!;
const pb = root.querySelector('.pb')!;
const tz = marketTz(q.mkt);
const venues = new Map(q.venues.map((v) => [v.sym, { ...v }]));
let lastTick = q.ts;
let lastRep: number | null = null;

// 통화 토글 (US: wg:us, KR: wg:kr)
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

// 스파크라인
const spark = sparkline({
  canvas: el('spark') as HTMLCanvasElement,
  tip: el('sptip')!,
  base: q.base,
  label: (t, p) => {
    const l = localParts(tz, t);
    const wd = weekday(l.wd, lang).slice(0, lang === 'ko' ? 1 : 3);
    const price = q.mkt === 'KR' && document.documentElement.dataset.kr === 'krw' ? krw(p * q.fx.rate, lang) : usd(p);
    return `${wd} ${String(l.h).padStart(2, '0')}:${String(l.mi).padStart(2, '0')} · ${price}`;
  },
});
if (q.spark) spark.set(q.spark);

const sign = (x: number) => (x > 0 ? '+' : x < 0 ? '−' : '');
function setPair(node: Element | null, v: number, prefix = '') {
  if (!node) return;
  const [u, k] = node.querySelectorAll('.c-usd, .c-krw');
  if (u) u.textContent = prefix + usd(v);
  if (k) k.textContent = prefix + krw(v * q.fx.rate, lang);
}

function render() {
  const live = [...venues.values()].filter((v) => v.px > 0);
  const rep = weightedMedian(live);
  if (rep === null) return;
  const pxEl = el('px');
  if (lastRep !== null && rep !== lastRep && pxEl) {
    pxEl.classList.remove('fl-up', 'fl-down');
    void pxEl.offsetWidth; // 애니메이션 재시작
    pxEl.classList.add(rep > lastRep ? 'fl-up' : 'fl-down');
  }
  lastRep = rep;
  setPair(pxEl, rep);
  const sub = el('pxs');
  if (sub && !isIdx) {
    const [u, k] = sub.querySelectorAll('.c-usd, .c-krw');
    u.textContent = `≈ ${krw(rep * q.fx.rate, lang)}`;
    k.textContent = `≈ ${usd(rep)}`;
  }
  if (q.base) {
    const c = change(rep, q.base);
    liveChg.set(q.t, c ?? 0);
    el('chg')!.textContent = pct(c);
    el('chgw')!.className = `pb-c ${dir(c)}`;
    const a = rep - q.base;
    const ca = el('chga');
    if (ca) {
      const [u, k] = ca.querySelectorAll('.c-usd, .c-krw');
      u.textContent = sign(a) + usd(Math.abs(a));
      k.textContent = sign(a) + krw(Math.abs(a) * q.fx.rate, lang);
    }
  }
  // 괴리 배지: 줄이 이미 있을 때만 켜고 끈다(새 줄을 끼우면 레이아웃이 밀린다)
  const div = el('badges')?.querySelector<HTMLElement>('[data-b=div]');
  if (div) div.hidden = !isDivergent(live, rep);
  for (const v of venues.values()) {
    const tr = root.querySelector(`tr[data-sym="${CSS.escape(v.sym)}"]`);
    if (!tr) continue;
    tr.querySelector('[data-f=px]')!.textContent = v.px > 0 ? usd(v.px) : '—';
    tr.querySelector('[data-f=vol]')!.textContent = compactUsd(v.vol);
  }
}

function tickClock() {
  const age = Date.now() - lastTick;
  const stale = age > STALE_MS;
  pb.classList.toggle('stale', stale);
  const txt = el('updt');
  if (txt) txt.textContent = stale
    ? (lang === 'ko' ? `${ago(age, lang)} 가격` : `price from ${ago(age, lang)}`)
    : (lang === 'ko' ? `${ago(age, lang)} 갱신` : `updated ${ago(age, lang)}`);
}
setInterval(tickClock, 1000);
tickClock();

startFeed(q.venues, q.mock === true, (sym, px, vol) => {
  const v = venues.get(sym);
  if (!v || !(px > 0)) return;
  v.px = px;
  if (vol !== undefined) v.vol = vol;
  lastTick = Date.now();
  render();
  spark.push(lastTick, weightedMedian([...venues.values()])!);
  tickClock();
});
