// 종목 페이지: 헤드라인 거래소(24h 거래대금 1위) 마크가 하나를 가공 없이 보여 주고 실시간으로 갱신한다.
// - 헤드라인이 Binance면 HTML 가격은 흐리게("갱신 중") 오고, 로드 즉시 REST(premiumIndex) 1회로 채운 뒤 WS로 이어 간다.
// - 첫 반영은 플래시 없이, 그 뒤 틱부터 글자색 플래시(300ms).
// - 헤드라인 연결이 끊기면 다음 순위 거래소로 임시 전환하고 "(임시)"를 붙인다.
import { change, headline, vsHead, divergentFromHead, type HeadVenue } from '../lib/price';
import { usd as usdF, krw as krwF, pts, pct, pctArrow, dir, compactUsd, weekday, type Lang } from '../lib/format';
import { localParts, marketTz, lastClose, type Market } from '../lib/market';
import { sessionKind, sessionLabel, basisWord } from '../lib/session';
import { API_BASE, STALE_MS, THIN_SPREAD } from '../config';
import { sourceLabel } from '../lib/eod';
import type { BaseMethod } from '../lib/base';
import { sparkline, type Band } from './spark';
import { loadCandles } from './candles';
import { startFeed } from './feed';
import { fetchBase, estimateBase } from './base';
import { setDigits } from './flash';
import { liveChg, lang as getLang } from './state';

interface V extends HeadVenue { ex: 'hl' | 'bn'; dex?: string; sym: string; fi?: number; px: number; ox: number | null; f: number | null; sp: number | null; vol: number }
interface Q {
  t: string; mkt: Market; lst: Market; kind: 'stock' | 'etf' | 'index'; head: string | null; bm: BaseMethod; ts: number;
  base: number | null; baseTs: number | null; baseKind: 'official' | 'provisional' | null; baseSrc: string | null; baseErr: number | null;
  venues: V[];
  fx: { rate: number; src: string; date: string };
}

const el = (id: string) => document.getElementById(id);
const q = JSON.parse(el('qd')!.textContent!) as Q;
const lang = getLang();
const ko = lang === 'ko';
const root = el('stock')!;
const pb = root.querySelector('.pb')!;
const tz = marketTz(q.lst);
const isIdx = q.kind === 'index';
let rate = q.fx.rate;
let base = q.base;
const usd = (v: number) => (isIdx ? pts(v) : usdF(v));
const krw = (v: number, l: Lang) => (isIdx ? pts(v / rate) : krwF(v, l));
const sp2 = (r: number | null | undefined) => (r == null ? '—' : `${(r * 100).toFixed(r < 0.001 ? 3 : 2)}%`);
const pct1 = (r: number | null | undefined) => (r == null ? '—' : pct(r, 1));
const sign = (x: number) => (x > 0 ? '+' : x < 0 ? '−' : '');
const isKrw = () => !isIdx && document.documentElement.dataset[q.mkt === 'US' ? 'us' : 'kr'] === 'krw';

const venues = new Map<string, V>(q.venues.map((v) => [v.sym, { ...v }]));
const live = new Set<string>(); // 이번 방문에서 실시간 값을 받은 거래소
let binanceDown = false;
let lastTick = 0; // 아직 실시간 값 없음
let lastRep: number | null = null;
let filled = false; // 첫 반영 여부(첫 반영은 플래시 없음)

// 통화 설정은 푸터(공통)에서 바꾼다. 바뀌면 차트 라벨만 다시 그린다
document.addEventListener('wg:cur', () => spark.redraw());

// ── 헤드라인 선택: 지정 거래소가 살아 있으면 그것, 아니면 다음 순위(임시)
function pick() {
  const usable = [...venues.values()].filter((v) => !(binanceDown && v.ex === 'bn'));
  // 실시간 값을 받기 전에는 HTML(스냅샷) 값으로, 받은 뒤에는 살아 있는 거래소 중에서 고른다
  const pool = live.size ? usable.filter((v) => live.has(v.sym)) : usable;
  const head = q.head ?? undefined;
  // 지정 헤드라인이 아직 실시간 값이 없더라도 살아날 수 있으면(연결 대기 중) 임시 전환하지 않는다
  if (head && !binanceDown && !live.has(head) && venues.get(head)?.px) return { v: venues.get(head)!, provisional: false };
  return headline(pool.length ? pool : usable, head);
}

// ── 스파크라인
const fmtFor = (p: number) => (isKrw() ? krw(p * rate, lang) : usd(p));
const band = (t: number): Band => {
  const k = sessionKind(q.lst, t);
  return k === 'regular' ? 'regular' : k === 'pre' ? 'pre' : k === 'after' || k === 'nxt' ? 'after' : 'night';
};
const spark = sparkline({
  canvas: el('spark') as HTMLCanvasElement,
  tip: el('sptip')!,
  base: () => base,
  baseLabel: () => {
    if (!base || !q.baseTs) return '';
    const l = localParts(tz, q.baseTs);
    return `${weekday(l.wd, lang).slice(0, ko ? 1 : 3)} ${ko ? '종가' : 'close'} ${fmtFor(base)}`;
  },
  fmt: fmtFor,
  tipLabel: (t, p) => {
    const l = localParts('Asia/Seoul', t);
    const c = base ? change(p, base) : null;
    return `${l.m}/${l.d} ${String(l.h).padStart(2, '0')}:${String(l.mi).padStart(2, '0')} KST · ${fmtFor(p)}${c !== null ? ` · ${pct(c)}` : ''}`;
  },
  band,
  bandText: ko ? { after: '애프터', night: '주말/야간', pre: '프리' } : { after: 'After', night: 'Weekend/Night', pre: 'Pre' },
});
let sparkVenue = '';
function loadSpark(v: V | null) {
  if (!v || !q.baseTs || v.sym === sparkVenue) return;
  sparkVenue = v.sym;
  loadCandles(v, q.baseTs, base).then((c) => {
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

/** 셀 갱신: 값이 바뀐 셀만 글자색 플래시(배경 없음) */
function cell(scope: Element, f: string, text: string, flash: boolean) {
  scope.querySelectorAll(`[data-f=${f}]`).forEach((td) => {
    if (td.textContent === text) return;
    td.textContent = text;
    if (!flash) return;
    td.classList.remove('fl');
    void (td as HTMLElement).offsetWidth;
    td.classList.add('fl');
  });
}

function render() {
  const { v, provisional } = pick();
  if (!v) return;
  const rep = v.px;
  const isLive = live.has(v.sym);
  const pxEl = el('px');
  if (isLive) document.querySelectorAll('.pending').forEach((x) => x.classList.remove('pending'));
  // 값이 실제로 바뀐 경우에만, 바뀐 자릿수만 플래시(첫 반영은 플래시 없음)
  const flash = filled && lastRep !== null && rep !== lastRep;
  const up = lastRep !== null && rep > lastRep;
  if (isLive) filled = true;
  lastRep = rep;
  if (pxEl) {
    const [u, k] = pxEl.querySelectorAll('.c-usd, .c-krw');
    setDigits(u, usd(rep), flash, up);
    setDigits(k, krw(rep * rate, lang), flash, up);
  }
  setPair(el('pxs'), `≈ ${krw(rep * rate, lang)}`, `≈ ${usd(rep)}`);
  if (base) {
    const c = change(rep, base);
    liveChg.set(q.t, c ?? 0);
    const ce = el('chg')!;
    ce.textContent = pctArrow(c);
    ce.className = `pchg ${dir(c)}`;
    const d = rep - base;
    const ca = el('chga');
    setPair(ca, sign(d) + usd(Math.abs(d)), sign(d) + krw(Math.abs(d) * rate, lang));
    if (ca) ca.className = `bvc ${dir(c)}`;
  }
  // 지표 줄: 헤드라인 거래소 값 + 끝에 출처
  const g = el('mx-gap');
  const gap = v.ox ? rep / v.ox - 1 : null;
  if (g) { g.textContent = pct(gap); g.className = dir(gap); }
  const f = el('mx-f');
  if (f) f.textContent = pct1(v.f);
  const sp = el('mx-sp');
  if (sp) sp.textContent = sp2(v.sp);
  const thin = el('thin');
  if (thin) thin.dataset.on = v.sp != null && v.sp > THIN_SPREAD ? '1' : '0'; // visibility만 바뀐다(자리 고정)
  const hn = v.ex === 'bn' ? (ko ? '바이낸스' : 'Binance') : `Hyperliquid ${v.dex}`;
  const ms = el('mx-s');
  if (ms) ms.textContent = provisional ? `${hn}${ko ? '(임시)' : ' (temp)'}` : hn;
  venueText = provisional ? `${hn}${ko ? '(임시)' : ' (temp)'}` : hn;
  writeStatus();
  const divb = el('divb');
  if (divb) divb.hidden = !divergentFromHead([...venues.values()].filter((x) => x.sym !== v.sym && !(binanceDown && x.ex === 'bn')), rep);
  // 거래소 표·카드
  for (const x of venues.values()) {
    root.querySelectorAll(`[data-sym="${CSS.escape(x.sym)}"]`).forEach((row) => {
      const fl = filled && live.has(x.sym);
      cell(row, 'px', x.px > 0 ? usd(x.px) : '—', fl);
      cell(row, 'vh', x.sym === v.sym ? (ko ? '기준' : 'base') : pct(vsHead(x.px, rep), 2), fl);
      cell(row, 'ox', x.ox ? usd(x.ox) : '—', fl);
      cell(row, 'sp', sp2(x.sp), fl);
      cell(row, 'f', pct1(x.f), fl);
      cell(row, 'vol', compactUsd(x.vol), fl);
      row.classList.toggle('head', x.sym === v.sym);
    });
  }
  loadSpark(v);
}

// ── 상태 줄: "● 실시간 · 주말·휴장 참고가 · 바이낸스"를 한 텍스트 노드로 쓴다(앞 문구 폭이 바뀌어도 뒤 문구가 '이동'하지 않음 → CLS 0)
let stateText = ko ? '갱신 중' : 'updating';
let sessText = sessionLabel(sessionKind(q.lst, Date.now()), lang);
let venueText = '';
function writeStatus() {
  const x = el('stx');
  const t = `${stateText} · ${sessText}${venueText ? ` · ${venueText}` : ''}`;
  if (x && x.textContent !== t) x.textContent = t;
}
/** 틱 5초 이내 "실시간", 5초 초과 "12초 전", 60초 초과 회색 점 + "n분 전" (1초 타이머) */
function tickClock() {
  if (lastTick) {
    const s = Math.floor((Date.now() - lastTick) / 1000);
    pb.classList.toggle('stale', s * 1000 > STALE_MS);
    stateText = s <= 5 ? (ko ? '실시간' : 'live')
      : s <= 60 ? (ko ? `${s}초 전` : `${s}s ago`)
      : s < 3600 ? (ko ? `${Math.floor(s / 60)}분 전` : `${Math.floor(s / 60)}m ago`)
      : (ko ? `${Math.floor(s / 3600)}시간 전` : `${Math.floor(s / 3600)}h ago`);
  }
  writeStatus();
}
function tickSession() {
  sessText = sessionLabel(sessionKind(q.lst, Date.now()), lang);
  writeStatus();
  const bt = el('basis-t');
  if (bt) bt.textContent = basisWord(q.lst, Date.now(), lang);
}
setInterval(tickClock, 1000);
setInterval(tickSession, 30_000);
tickSession();

function patch(sym: string, p: Partial<V>) {
  const v = venues.get(sym);
  if (!v) return;
  Object.assign(v, p);
  if (p.px !== undefined && p.px > 0) {
    live.add(sym);
    lastTick = Date.now();
  }
  render();
  tickClock();
  if (p.px !== undefined && lastRep !== null && pick().v?.sym === sym) spark.push(Date.now(), lastRep);
}

// 헤드라인이 Binance면 WS를 기다리지 않고 REST 1회로 바로 채운다(첫 반영은 플래시 없음)
const headV = q.head ? venues.get(q.head) : undefined;
if (headV?.ex === 'bn') {
  fetch(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${headV.sym}`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((d: { markPrice: string; indexPrice: string; lastFundingRate: string }) => {
      if (!live.has(headV.sym)) patch(headV.sym, { px: Number(d.markPrice), ox: Number(d.indexPrice), f: Number(d.lastFundingRate) * (24 / (headV.fi || 8)) * 365 });
    })
    .catch(() => {});
}

startFeed({
  venues: q.venues,
  detail: new Set(q.venues.map((v) => v.sym)),
  onPatch: (sym, p) => patch(sym, p as Partial<V>),
  onBinanceDown() {
    // Binance 접속 불가: 해당 행을 숨기고, 헤드라인이었다면 다음 순위로 임시 전환
    binanceDown = true;
    for (const v of venues.values()) if (v.ex === 'bn') root.querySelectorAll(`[data-sym="${CSS.escape(v.sym)}"]`).forEach((r) => r.classList.add('off'));
    render();
  },
});

// ── 기준가 ⓘ 팝오버(절대 위치라 레이아웃을 밀지 않는다)
const binfo = el('binfo'), bpop = el('bpop');
function setPop(open: boolean) {
  if (!binfo || !bpop) return;
  bpop.hidden = !open;
  binfo.setAttribute('aria-expanded', String(open));
}
binfo?.addEventListener('click', (e) => { e.stopPropagation(); setPop(bpop!.hidden); });
document.addEventListener('click', (e) => { if (bpop && !bpop.hidden && !bpop.contains(e.target as Node)) setPop(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setPop(false); });

// ── 기준가: D1 공식/추정 → 없으면(Binance 방식) 브라우저가 직접 추정
const krNote = q.mkt === 'KR' && !isIdx ? (ko ? ' (달러 기준 오차. 원화 환산 시 환율 차이가 더해질 수 있어요)' : ' (USD-based; KRW conversion may add an FX difference)') : '';
function showBase(px: number, kind: 'official' | 'provisional', src: string | null) {
  base = px;
  const u = el('basis-u'), k = el('basis-k');
  if (u) u.textContent = usd(px);
  if (k) k.textContent = krw(px * rate, lang);
  setPair(el('basis-s2'), krw(px * rate, lang), usd(px)); // 한국 종목 보조 통화(회색)
  const k2 = el('basis-k2');
  if (k2) k2.textContent = kind === 'official' ? (ko ? '공식' : 'official') : (ko ? '추정' : 'estimate');
  const s = el('bpop-t');
  if (s) {
    const err = q.baseErr;
    s.textContent = kind === 'official'
      ? (ko ? `공식 정규장 종가 · 출처 ${sourceLabel(src, lang)}` : `official close · source ${sourceLabel(src, lang)}`)
      : err !== null
        ? (ko ? `선물 기준 추정으로 공식 종가와 ±${err.toFixed(2)}% 이내${krNote}` : `Futures-based estimate, within ±${err.toFixed(2)}% of the official close${krNote}`)
        : (ko ? '선물 기준 추정(오차 미측정)' : 'futures-based estimate (error not measured)');
  }
  spark.redraw();
  render();
}
fetchBase().then(async (b) => {
  if (b?.fx?.rate) {
    rate = b.fx.rate;
    const fx = el('fx');
    if (fx) fx.textContent = b.fx.src === 'usdt'
      ? (ko ? 'USDT 기준(김프 포함)' : 'USDT-based (incl. kimchi premium)')
      : `${ko ? '환율' : 'FX'} ${rate.toLocaleString('en-US', { maximumFractionDigits: 2 })} (${b.fx.date.slice(5).replace('-', '/')} ECB)`;
  }
  const closeTs = q.baseTs ?? lastClose(q.lst, Date.now()).close;
  const x = b?.base[q.t];
  if (x && x.ts === closeTs && (x.kind === 'official' || q.baseKind !== 'official')) return showBase(x.px, x.kind === 'official' ? 'official' : 'provisional', x.src ?? null);
  if (base === null) {
    const e = await estimateBase(q.t, q.lst, q.bm, q.venues, closeTs);
    if (e) showBase(e.px, 'provisional', e.src);
  }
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
tickClock();
