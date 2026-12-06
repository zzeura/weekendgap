// 종목 페이지: 헤드라인 거래소(24h 거래대금 1위) 마크가 하나를 가공 없이 보여 주고 실시간으로 갱신한다.
// - 헤드라인이 Binance면 HTML 가격은 흐리게("갱신 중") 오고, 로드 즉시 REST(premiumIndex) 1회로 채운 뒤 WS로 이어 간다.
// - 첫 반영은 플래시 없이, 그 뒤 틱부터 글자색 플래시(300ms).
// - 헤드라인 연결이 끊기면 다음 순위 거래소로 임시 전환하고 "(임시)"를 붙인다.
import { change, headline, vsHead, divergentFromHead, type HeadVenue } from '../lib/price';
import { usd as usdF, usdLike, krw as krwF, pts, pct, pctArrow, dir, compactUsd, weekday, type Lang } from '../lib/format';
import { localParts, marketTz, lastClose, type Market } from '../lib/market';
import { sessionKind, basisWord, statusText } from '../lib/session';
import { venueShort } from '../lib/venues';
import { API_BASE, THIN_SPREAD } from '../config';
import { sourceLabel } from '../lib/eod';
import type { BaseMethod } from '../lib/base';
import { sparkline, type Band } from './spark';
import { getCandles } from './candles';
import { startFeed } from './feed';
import { fetchBase, estimateBase, submitBase } from './base';
import { setDigits } from './flash';
import { blockedUntil } from '../lib/exrest';
import { set } from './prefs';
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
const pc = root.querySelector('.pc')!;
const stEl = el('st');
const tz = marketTz(q.lst);
const isIdx = q.kind === 'index';
let rate = q.fx.rate;
let base = q.base;
const usd = (v: number) => (isIdx ? pts(v) : usdF(v));
const krw = (v: number, l: Lang) => (isIdx ? pts(v / rate) : krwF(v, l));
const sp2 = (r: number | null | undefined) => (r == null ? '—' : `${(r * 100).toFixed(r < 0.001 ? 3 : 2)}%`);
const pct1 = (r: number | null | undefined) => (r == null ? '—' : pct(r, 1));
const sign = (x: number) => (x > 0 ? '+' : x < 0 ? '−' : '');
const isKrw = () => !isIdx && (q.lst === 'KR' || document.documentElement.dataset.us === 'krw');
const isKRX = q.lst === 'KR'; // KRX 상장: 원화만, 기준가는 '선물 마감'

const venues = new Map<string, V>(q.venues.map((v) => [v.sym, { ...v }]));
const live = new Set<string>(); // 이번 방문에서 실시간 값을 받은 거래소
let binanceDown = false;
let lastTick = 0; // 아직 실시간 값 없음
let lastRep: number | null = null;
let filled = false; // 첫 반영 여부(첫 반영은 플래시 없음)
let noFlash = false; // 다음 반영 1회 플래시 생략(중간값 → 마크 전환)
const markGot = new Set<string>(); // 마크가를 받은 거래소(Binance는 그 전엔 bookTicker 중간값)

// 미국 상장 종목: 가격 탭 또는 "$ | 원" 세그먼트로 USD ↔ KRW 전환(선택은 저장되어 사이트 전체에 적용). KRX 상장 종목은 원화만
function setCur(c: 'usd' | 'krw') {
  document.documentElement.dataset.us = c;
  set('wg:us', c);
  syncSeg();
  spark.redraw();
}
function syncSeg() {
  const c = document.documentElement.dataset.us === 'krw' ? 'krw' : 'usd';
  root.querySelectorAll<HTMLButtonElement>('button[data-curset]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.curset === c)));
}
el('px')?.addEventListener('click', () => { if (!isKRX && !isIdx) setCur(document.documentElement.dataset.us === 'krw' ? 'usd' : 'krw'); });
root.addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('button[data-curset]');
  if (b) setCur(b.dataset.curset as 'usd' | 'krw');
});
syncSeg();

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
    return `${weekday(l.wd, lang).slice(0, ko ? 1 : 3)} ${ko ? (isKRX ? '선물 마감' : '종가') : (isKRX ? 'futures close' : 'close')} ${fmtFor(base)}`;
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
// ── 차트(부가 정보, 실시간 가격이 최우선): 헤드라인 거래소 캔들만 그린다(거래소 섞지 않음).
//    요청은 첫 실시간 가격 표시 뒤(또는 4초 뒤 유휴 시간)에 1회. 캐시가 있으면 요청 없이 그리고, 이후는 같은 거래소 WS 틱으로 이어 그린다.
//    실패하면 "차트 준비 중"(카드 높이는 그대로 → CLS 0). 탭 복귀 시 차트가 없으면 1회만 다시 시도.
//    페이지를 열 때 이미 거래소 REST가 차단 중(또는 오프라인)이면 HTML의 인라인 스크립트가 차트 자리를 처음부터 줄여 둔다.
const chartV = q.head ? venues.get(q.head) ?? null : null;
let sparkStarted = false, sparkRetried = false;
const spw = el('spw');
function sparkFail() {
  spw?.classList.add('wait');
  ivText = '';
  writeCaption();
}
function loadSpark() {
  if (!chartV || !q.baseTs) return sparkFail();
  getCandles(chartV, q.baseTs, base).then((c) => {
    spark.set(c);
    if (lastHeadPx !== null) spark.push(Date.now(), lastHeadPx);
    spw?.classList.remove('wait');
    const m = c.step / 60_000;
    ivText = m < 60 ? (ko ? `${m}분` : `${m}m`) : (ko ? `${m / 60}시간` : `${m / 60}h`);
    writeCaption();
  }).catch(sparkFail);
}
function startSpark() {
  if (sparkStarted) return;
  sparkStarted = true;
  if (spw?.classList.contains('off')) return; // 차단 중으로 시작: 요청하지 않는다
  loadSpark();
}
// 첫 틱이 늦으면 4초 뒤 유휴 시간에
setTimeout(() => ('requestIdleCallback' in window ? requestIdleCallback(startSpark, { timeout: 2000 }) : startSpark()), 4000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !sparkStarted || spark.has() || sparkRetried || spw?.classList.contains('off')) return;
  sparkRetried = true;
  if (!(chartV && blockedUntil(chartV.ex) > Date.now())) loadSpark();
});
let lastHeadPx: number | null = null;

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
  // 가격·등락%·변화액은 실시간 값으로만 쓴다(그 전에는 스켈레톤). 첫 반영과 중간값→마크 전환은 플래시 없음
  if (isLive) {
    const flash = filled && !noFlash && lastRep !== null && rep !== lastRep;
    const up = lastRep !== null && rep > lastRep;
    noFlash = false;
    if (!filled) (window as any).__wgFirstPx = performance.now(); // 첫 가격 표시 시각(측정용)
    filled = true;
    lastRep = rep;
    if (pxEl) {
      const [u, k] = pxEl.querySelectorAll('.c-usd, .c-krw');
      setDigits(u, usd(rep), flash, up);
      setDigits(k, krw(rep * rate, lang), flash, up);
      pxEl.classList.remove('sk');
    }
    const c = base ? change(rep, base) : null;
    if (c !== null) liveChg.set(q.t, c);
    const ce = el('chg');
    if (ce) { ce.textContent = pctArrow(c); ce.className = `pchg ${dir(c)}`; }
    const ca = el('chga');
    if (ca && base) {
      const d = rep - base;
      setPair(ca, sign(d) + (isIdx ? pts(Math.abs(d)) : usdLike(Math.abs(d), base)), sign(d) + krw(Math.abs(d) * rate, lang));
      ca.className = `bvc num ${dir(c)}`;
    }
  }
  venueText = `${venueShort(v, lang)}${provisional ? (ko ? '(임시)' : ' (temp)') : ''}`;
  writeCaption();
  const divb = el('divb');
  if (divb) divb.hidden = !divergentFromHead([...venues.values()].filter((x) => x.sym !== v.sym && !(binanceDown && x.ex === 'bn')), rep);
  // 거래소 표·카드
  for (const x of venues.values()) {
    // 그 거래소의 실시간 값이 오기 전에는 행을 스켈레톤으로 둔다(오래된 값을 쓰지 않음)
    if (!live.has(x.sym)) continue;
    root.querySelectorAll(`[data-sym="${CSS.escape(x.sym)}"]`).forEach((row) => {
      const fl = !row.classList.contains('skr');
      row.classList.remove('skr');
      // KRX 상장: 원화(같은 환율) + 원래 USD 가격을 작게
      cell(row, 'px', x.px > 0 ? (isKRX ? krw(x.px * rate, lang) : usd(x.px)) : '—', fl);
      if (isKRX) cell(row, 'pxu', x.px > 0 ? usd(x.px) : '', false);
      cell(row, 'vh', x.sym === v.sym ? (ko ? '메인' : 'main') : isLive ? pct(vsHead(x.px, rep), 2) : '—', fl);
      cell(row, 'ox', x.ox ? (isKRX ? krw(x.ox * rate, lang) : usd(x.ox)) : '—', fl);
      cell(row, 'sp', sp2(x.sp), fl);
      row.querySelector('[data-f=sp]')?.classList.toggle('w', x.sp != null && x.sp > THIN_SPREAD);
      cell(row, 'gap', x.ox && x.px > 0 ? pct(x.px / x.ox - 1) : '—', fl);
      cell(row, 'f', pct1(x.f), fl);
      cell(row, 'vol', compactUsd(x.vol), fl);
      row.classList.toggle('head', x.sym === v.sym);
    });
  }
}

// ── 상태 라벨 "● 주말 선물가 · 월 23:30 개장 · 12초 전": 한 텍스트 노드로 써서 문구가 바뀌어도 밀리지 않는다
let venueText = '';
let ivText = '';
function writeCaption() {
  const c = el('spsrc');
  const t = `${venueText}${ivText ? ` · ${ivText}` : ''}`;
  if (c && t && c.textContent !== t) c.textContent = t;
}
/** 점: 틱 5초 이내 초록, 넘으면 회색 + "· 12초 전"(60초 넘으면 "· n분 전") */
function tickClock() {
  const age = lastTick ? Math.floor((Date.now() - lastTick) / 1000) : null;
  const offline = !navigator.onLine;
  stEl?.classList.toggle('stale', offline || age === null || age > 5);
  const x = el('stx');
  // 오프라인: 점 회색 + "연결 끊김"(온라인이 되면 피드가 즉시 다시 연결한다)
  const t = offline ? (ko ? '연결 끊김' : 'Disconnected') : statusText(q.lst, Date.now(), lang, age);
  if (x && x.textContent !== t) x.textContent = t;
}
function tickSession() {
  const bt = el('basis-t');
  if (bt) bt.textContent = basisWord(q.lst, Date.now(), lang, isKRX);
}
setInterval(tickClock, 1000);
addEventListener('offline', tickClock);
addEventListener('online', tickClock);
setInterval(tickSession, 30_000);
tickSession();

function patch(sym: string, p: Partial<V> & { mid?: boolean }) {
  const v = venues.get(sym);
  if (!v) return;
  // Binance: bookTicker 중간값은 markPrice가 오기 전까지만 쓰고, 마크로 바뀌는 순간은 플래시하지 않는다
  if (p.mid) { if (markGot.has(sym)) delete p.px; }
  else if (p.px !== undefined) { if (!markGot.has(sym) && live.has(sym)) noFlash = true; markGot.add(sym); }
  delete p.mid;
  Object.assign(v, p);
  if (p.px !== undefined && p.px > 0) {
    live.add(sym);
    lastTick = Date.now();
  }
  render();
  tickClock();
  if (p.px !== undefined && p.px > 0 && sym === q.head) {
    lastHeadPx = p.px;
    spark.push(Date.now(), p.px);
    // 첫 실시간 가격이 화면에 반영된 다음 프레임 이후에 차트를 요청한다
    if (!sparkStarted) requestAnimationFrame(() => setTimeout(startSpark, 0));
  }
}

// 가격은 WebSocket으로만 받는다(REST 0회). 첫 메시지 전까지는 서버가 넣어 준 값(Binance 헤드라인은 흐리게)을 보여 준다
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
function showBase(px: number, kind: 'official' | 'provisional', src: string | null) {
  base = px;
  const u = el('basis-u'), k = el('basis-k');
  if (u) u.textContent = usd(px);
  if (k) k.textContent = krw(px * rate, lang);
  const k2 = el('basis-k2');
  if (k2) k2.textContent = kind === 'official' ? (ko ? '· 공식' : '· official') : (ko ? '· 추정' : '· est.');
  const s = el('bpop-t');
  if (s) {
    const err = q.baseErr;
    const wd = q.baseTs ? weekday(localParts(tz, q.baseTs).wd, lang) : '';
    s.textContent = isKRX && kind !== 'official' && err !== null
      ? (ko ? `선물의 ${wd} 마감 가격입니다. 장 마감 동시호가가 반영되지 않아 KRX 공식 종가와 최대 ${err.toFixed(1)}% 다를 수 있어요(실측).`
            : `The futures close on ${wd}. The closing auction is not reflected, so it can differ from the KRX official close by up to ${err.toFixed(1)}% (measured).`)
      : kind === 'official'
      ? (ko ? `공식 정규장 종가 · 출처 ${sourceLabel(src, lang)}` : `official close · source ${sourceLabel(src, lang)}`)
      : err !== null
        ? (ko ? `선물 기준 추정으로 공식 종가와 ±${err.toFixed(2)}% 이내` : `Futures-based estimate, within ±${err.toFixed(2)}% of the official close`)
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
    if (e) {
      showBase(e.px, 'provisional', e.src);
      if (q.bm === 'bn' && e.src.startsWith('bn:')) submitBase(q.t, closeTs, e.px); // 다른 방문자와 일치하면 서버가 확정
    }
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
