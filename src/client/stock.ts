// 종목·지수 페이지: 헤드라인 거래소(24h 거래대금 1위) 마크가 하나만 크게. 차트도 항상 같은 거래소(섞지 않음).
// - 첫 가격: 스토어 메모리 값(같은 소켓의 실시간 값)이 있으면 즉시, 없으면 <head>에서 미리 연 연결의 첫 메시지.
//   다른 거래소는 첫 가격 표시 뒤 유휴 시간에 구독한다.
// - 연결 끊김: 점 회색 + "재연결 중", 마지막 값 흐리게, 10초 넘으면 스켈레톤.
// - 메인 거래소 값 없음·점검: 다음 거래대금 순위 거래소로 헤드라인 전환(상태 줄 거래소명·차트도 전환).
// - 접근성: 가격 요소에 aria-live 없음. aria-label 최신 값은 5초에 한 번.
import { usd as usdF, krw as krwF, krwTick, krxRound, pts, pctArrow, dir, compactUsd, type Lang } from '../lib/format';
import { stockStatusText, marketStatus, segLabels, usDayNote, basisWord, tradeCard } from '../lib/market-session';
import { lastClose, type Market } from '../lib/market';
import { venueShort } from '../lib/venues';
import { API_BASE } from '../config';
import type { BaseMethod } from '../lib/base';
import type { Tab } from './candles';
import { watch, get, last, onState, connected, isBinanceDown, reportFirstPrice, type Val } from './store';
import { fetchBase } from './base';
import { setDigits } from './flash';
import { onPage, bag, entryMode, pageStart } from './page';
import * as clock from './clock';
import { readHv, startRows } from './rows';
import { liveChg, lang as getLang } from './state';

interface V { ex: 'hl' | 'bn'; dex?: string; sym: string; fi?: number; vol: number }
interface Q {
  t: string; mkt: Market; lst: Market; kind: 'stock' | 'etf' | 'index'; head: string | null; bm: BaseMethod;
  base: number | null; baseTs: number | null; baseKind: 'official' | 'provisional' | null; baseErr: number | null;
  venues: V[]; fx: { rate: number; src: string; date: string }; name: string; baseDate: string | null;
}

onPage('stock', (root) => {
  const b = bag();
  const el = (id: string) => document.getElementById(id);
  const q = JSON.parse(el('qd')!.textContent!) as Q;
  const lang: Lang = getLang();
  const ko = lang === 'ko';
  const isIdx = q.kind === 'index', isKR = q.lst === 'KR';
  let rate = q.fx.rate;
  // 기준가 = 지금 기준 직전 정규장 마감(미국 16:00 ET 종가 추정, 한국 15:30 선물 마감). 빌드 때 값이 다른 마감이면 쓰지 않는다.
  // 장이 새로 마감되면(평일 매일) 1분 안에 새 마감 기준으로 바꾼다
  let lc = lastClose(q.lst, Date.now());
  let base = q.baseTs === lc.close ? q.base : null;
  const html = document.documentElement;
  const krwMode = () => !isIdx && (isKR ? html.dataset.kr !== 'usd' : html.dataset.us === 'krw');
  const fmtU = (v: number) => (isIdx ? pts(v) : usdF(v));
  const fmtK = (v: number) => (isIdx ? pts(v) : isKR ? krwTick(v * rate) : krwF(v * rate));
  const fmt = (v: number) => (krwMode() ? fmtK(v) : fmtU(v));
  const sign = (x: number) => (x > 0 ? '+' : x < 0 ? '−' : '');
  const pairSet = (node: Element | null, u: string, k: string, flash = false, up = false) => {
    if (!node) return;
    const [a, c] = node.querySelectorAll('.c-usd, .c-krw');
    if (a) { setDigits(a, u, flash, up); setDigits(c, k, flash, up); } else setDigits(node, u, flash, up);
  };

  if (!q.venues.length || root.querySelector('.retired')) {
    relRows();
    return () => b.dispose();
  }

  // ── 거래소: 헤드라인 먼저, 나머지는 거래대금 순
  const byVol = [...q.venues].sort((a, z) => (a.sym === q.head ? -1 : z.sym === q.head ? 1 : z.vol - a.vol));
  let headSym = q.head ?? byVol[0].sym;
  const vOf = (sym: string) => q.venues.find((v) => v.sym === sym)!;
  const releases = new Map<string, () => void>();
  const sub = (v: V) => { if (!releases.has(v.sym)) releases.set(v.sym, watch(v, 'detail', onTick)); };
  b.add(() => { for (const r of releases.values()) r(); });

  let shown = false, lastRep: number | null = null, lostAt = 0;
  const startedWithMemory = !!get(headSym);

  function onTick(sym: string) {
    if (sym === headSym) paint();
    paintVenue(sym);
    if (sym === headSym) {
      const v = get(sym);
      if (v) { spark?.push(Date.now(), v.px); weekRange(); }
    }
  }

  // ── 큰 가격·등락·변화액
  function paint() {
    const v = get(headSym);
    const pxEl = el('px'), chg = el('chg');
    if (!v) return status();
    const flash = shown && lastRep !== null && v.px !== lastRep;
    const up = lastRep !== null && v.px > lastRep;
    if (!shown) {
      shown = true;
      reportFirstPrice(performance.now() - pageStart(), vOf(headSym).ex, startedWithMemory ? 'memory' : v.kind, entryMode());
      // 첫 가격을 보인 뒤 유휴 시간에: 다른 거래소 구독 + 차트
      const idle = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 1500 }) : setTimeout(f, 200));
      idle(() => { for (const x of byVol) sub(x); loadChart(); });
    }
    lastRep = v.px;
    lostAt = 0;
    if (pxEl && (pxEl.classList.contains('sk') || pxEl.classList.contains('dim'))) pxEl.classList.remove('sk', 'dim');
    pairSet(pxEl, fmtU(v.px), fmtK(v.px), flash, up);
    if (chg && base) {
      const c = v.px / base - 1; // 등락률은 달러끼리
      liveChg.set(q.t, c);
      // 변화액: 화면에 보이는 숫자끼리(원화는 호가 단위로 반올림된 값끼리)
      const du = v.px - base;
      const dk = isKR ? krxRound(v.px * rate) - krxRound(base * rate) : (v.px - base) * rate;
      const amtU = isIdx ? pts(Math.abs(du)) : usdF(Math.abs(du)), amtK = isIdx ? amtU : krwF(Math.abs(dk));
      const html = `${pctArrow(c)} <span class="c-usd">${sign(du)}${amtU}</span><span class="c-krw">${sign(dk)}${amtK}</span>`;
      if (chg.dataset.v !== html) { chg.dataset.v = html; chg.innerHTML = html; } // 값이 같으면 DOM을 건드리지 않는다
      const cls = `pchg num ${dir(c)}`;
      if (chg.className !== cls) chg.className = cls;
    } else if (chg && chg.textContent !== '—') { chg.textContent = '—'; chg.className = 'pchg flat'; delete chg.dataset.v; }
    mini(v.px);
    status();
  }

  // ── 상태 줄: 점(펄스) + 장 상태 문구 + 메인 거래소 이름. 끊기면 회색 + "재연결 중"
  // 장 상태 문구는 분 단위로만 바뀌므로 분 경계에서 한 번 계산해 둔다(틱마다 계산하지 않음)
  let stText = stockStatusText(q.lst, Date.now(), lang);
  function status() {
    const ok = connected(vOf(headSym).ex) && !!get(headSym);
    const stl = el('stl'), stx = el('stx');
    const off = !ok && shown;
    if (stl && stl.classList.contains('off') !== off) stl.classList.toggle('off', off);
    const text = off ? (ko ? '재연결 중' : 'Reconnecting') : stText;
    if (stx && stx.textContent !== text) stx.textContent = text;
    const svn = el('svn');
    const vn = venueShort(vOf(headSym), lang);
    if (svn && svn.textContent !== vn) svn.textContent = vn;
    if (!ok && shown) {
      // 마지막 값은 흐리게, 10초 넘게 끊기면 스켈레톤
      if (!lostAt) { lostAt = Date.now(); b.add(clock.after(10_500, status)); } // 10초 넘게 끊기면 스켈레톤
      const px = el('px');
      if (px && !px.classList.contains('dim')) px.classList.add('dim');
      if (Date.now() - lostAt > 10_000) { px?.classList.add('sk'); el('chg')?.classList.add('sk'); }
    }
  }
  b.add(clock.minute(() => { stText = stockStatusText(q.lst, Date.now(), lang); status(); }));
  b.add(onState(() => { status(); failover(); }));
  b.add(clock.after(12_500, failover)); // 메인 거래소에서 12초 동안 값이 하나도 없으면 다음 순위로

  // ── 메인 거래소 값 없음·점검(또는 Binance 접속 불가): 다음 거래대금 순위 거래소로
  const pageAt = Date.now();
  function failover() {
    const h = vOf(headSym);
    const dead = (h.ex === 'bn' && isBinanceDown()) || (!get(headSym) && !last(headSym)?.at && Date.now() - pageAt > 12_000);
    if (!dead) return;
    const alt = byVol.find((x) => x.sym !== headSym && get(x.sym) && !(x.ex === 'bn' && isBinanceDown()));
    if (!alt) { for (const x of byVol) sub(x); return; }
    headSym = alt.sym;
    for (const li of root.querySelectorAll<HTMLElement>('.exl li')) li.querySelector('.mainb')?.remove();
    const li = root.querySelector(`.exl li[data-sym="${CSS.escape(alt.sym)}"] b`);
    li?.insertAdjacentHTML('afterend', `<span class="mainb">${ko ? '메인' : 'Main'}</span>`);
    paint();
    for (const x of q.venues) paintVenue(x.sym);
    loadChart(true);
  }

  // ── 거래소별 가격 카드
  function paintVenue(sym: string) {
    const v = get(sym);
    const li = root.querySelector<HTMLElement>(`.exl li[data-sym="${CSS.escape(sym)}"]`);
    if (!li || !v) return;
    li.classList.remove('skr');
    const set = (f: string, t: string) => { const n = li.querySelector(`[data-f=${f}]`); if (n && n.textContent !== t) n.textContent = t; };
    pairSet(li.querySelector('[data-f=px]'), fmtU(v.px), fmtK(v.px));
    set('vol', v.vol ? compactUsd(v.vol) : '—');
    set('f', v.f === null ? '—' : `${v.f > 0 ? '+' : v.f < 0 ? '−' : ''}${Math.abs(v.f * 100).toFixed(3)}%`);
    const vh = li.querySelector<HTMLElement>('[data-f=vh]');
    const h = get(headSym);
    if (vh) {
      vh.hidden = sym === headSym;
      if (sym !== headSym && h) { const r = v.px / h.px - 1; vh.textContent = `${ko ? '메인 대비' : 'vs main'} ${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r * 100).toFixed(2)}%`; }
    }
  }

  // ── 스크롤로 큰 가격이 가려지면 상단 바에 작은 가격 + 등락%
  const hdpx = el('hdpx');
  function mini(px: number) {
    if (!hdpx) return;
    if (!html.dataset.mini) return; // 작은 가격이 안 보일 때는 갱신하지 않는다
    const t = fmt(px);
    if (hdpx.firstElementChild!.textContent !== t) hdpx.firstElementChild!.textContent = t;
    const c = base ? px / base - 1 : null;
    const ch = hdpx.lastElementChild!;
    const a = pctArrow(c), cls = `chg ${dir(c)}`;
    if (ch.textContent !== a) ch.textContent = a;
    if (ch.className !== cls) ch.className = cls;
  }
  const pxEl = el('px');
  if (pxEl) {
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) delete html.dataset.mini; else if (shown) { html.dataset.mini = '1'; const v = get(headSym); if (v) mini(v.px); } }, { rootMargin: '-56px 0px 0px 0px' });
    io.observe(pxEl);
    b.add(() => { io.disconnect(); delete html.dataset.mini; });
    // 가격 누르면 $↔원
    b.on(pxEl, 'click', () => {
      if (isIdx) return;
      const btn = root.querySelector<HTMLButtonElement>(`button[data-curset="${krwMode() ? 'usd' : 'krw'}"]`);
      btn?.click();
    });
  }
  b.on(document, 'wg:cur', () => { spark?.redraw(); weekRange(); const v = get(headSym); if (v) mini(v.px); });

  // ── aria-label: 5초에 한 번 최신 값
  b.add(clock.every(5000, () => {
    const v = get(headSym);
    if (!v || !pxEl) return;
    const c = base ? v.px / base - 1 : null;
    const lb = `${q.name} ${fmt(v.px)}${c !== null ? `, ${pctArrow(c)}` : ''}`;
    if (pxEl.getAttribute('aria-label') !== lb) pxEl.setAttribute('aria-label', lb);
  }));

  // ── 차트: 1일/1주/1개월 탭, 기준가 점선 + 라벨. 첫 가격 표시 후 로드. 주말엔 1주가 기본(주말 전체가 보이게)
  const ch = el('ch');
  // 차트 코드(canvas·캔들)는 첫 가격 뒤에 불러온다(동적 import)
  let spark: ReturnType<typeof import('./spark').sparkline> | null = null;
  const chartMods = () => Promise.all([import('./spark'), import('./candles'), import('../lib/exrest')]);
  const makeSpark = (m: typeof import('./spark')) => (spark ??= m.sparkline({
    canvas: el('spark') as HTMLCanvasElement,
    tip: el('sptip')!,
    base: () => base,
    baseLabel: () => (base ? `${basisWord(lc.date, Date.now(), lang, isKR)} ${fmt(base)}` : ''),
    fmt,
    tipLabel: (t, p) => {
      const d = new Date(t + 9 * 3_600_000);
      const c = base ? p / base - 1 : null;
      return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} · ${fmt(p)}${c !== null ? ` · ${pctArrow(c)}` : ''}`;
    },
  }));
  b.add(() => spark?.dispose());
  const weekend = stockStatusText(q.lst, Date.now(), 'ko').startsWith('주말');
  let tab: Tab = weekend ? '1w' : '1d';
  const tabs = root.querySelectorAll<HTMLButtonElement>('button[data-iv]');
  const syncTabs = () => tabs.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.iv === tab)));
  syncTabs();
  tabs.forEach((x) => b.on(x, 'click', () => { tab = x.dataset.iv as Tab; syncTabs(); loadChart(true); }));
  let chartOn = false;
  const IVK: Record<string, string> = { '5m': '5분봉', '1h': '1시간봉', '4h': '4시간봉' };
  function loadChart(force = false) {
    if (chartOn && !force) return;
    chartOn = true;
    const v = vOf(headSym);
    const cap = el('spsrc');
    chartMods().then(([sm, cm, ex]) => {
      if (ex.blockedUntil(v.ex) > Date.now()) { ch?.classList.add('wait'); return; }
      const sp = makeSpark(sm);
      return cm.getRange(v, tab).then((c) => {
        if (vOf(headSym).sym !== v.sym) return;
        sp.set(c);
        const lv = get(v.sym);
        if (lv) sp.push(Date.now(), lv.px);
        ch?.classList.remove('wait');
        if (cap) cap.textContent = `${v.ex === 'bn' ? (ko ? '바이낸스 선물' : 'Binance futures') : `${ko ? '하이퍼리퀴드' : 'Hyperliquid'} ${v.dex ?? ''}`.trim()} · ${ko ? IVK[c.src] ?? c.src : c.src}`;
        weekRange();
      });
    }).catch(() => { ch?.classList.add('wait'); if (cap) cap.textContent = ' '; });
  }
  // 첫 틱이 늦으면 4초 뒤에라도
  const lateT = window.setTimeout(() => loadChart(), 4000);
  b.add(() => clearTimeout(lateT));

  // ── "주말 동안 $30.10 ~ $33.80": 이미 받은 헤드라인 캔들 + 실시간 값(추가 REST 없음). 평일·차트 전에는 숨김
  function weekRange() {
    const w = el('wrg');
    if (!w) return;
    const d = spark?.data();
    const bt = lc.close;
    if (!d) { w.hidden = true; return; }
    if (!weekend || !d.px.length || !bt || d.t0 > bt) { w.hidden = true; return; }
    const from = Math.max(0, Math.ceil((bt - d.t0) / d.step));
    const xs = d.px.slice(from);
    if (xs.length < 2) { w.hidden = true; return; }
    const lo = Math.min(...xs), hi = Math.max(...xs);
    w.textContent = `${ko ? '주말 동안' : 'This weekend'} ${fmt(lo)} ~ ${fmt(hi)}`;
    w.hidden = false;
  }

  // ── 거래 시간 카드(분 경계마다): 진행 중 구간 = 앰버 채움 + "지금", 닫혀 있으면 다음 구간 = 앰버 테두리 + "다음"(동시에 나오지 않음)
  function nextCard() {
    const now = Date.now();
    const st = marketStatus(q.lst, now, lang);
    const tc = tradeCard(q.lst, now);
    const nb = el('nxb');
    if (nb) {
      const ls = segLabels(q.lst, st.day);
      const html2 = ls.map((x) => {
        const hot = x.start === tc.seg.start && x.name === tc.seg.name;
        const cls = hot ? (tc.mode === 'now' ? ' class="cur"' : ' class="nxt"') : '';
        const tag = hot ? (tc.mode === 'now' ? (ko ? '지금' : 'Now') : (ko ? '다음' : 'Next')) : '&nbsp;';
        return `<span${cls}><i>${tag}</i><b>${x.text}</b></span>`;
      }).join('');
      if (nb.dataset.v !== html2) {
        nb.dataset.v = html2;
        nb.innerHTML = html2;
        nb.classList.remove('tight');
        nb.style.gridTemplateColumns = `repeat(${ls.length},minmax(0,1fr))`;
        // 칸 안 글자 잘림 방지: 넘치면 글자 한 단계 축소, 그래도 넘치면 글자 길이에 맞춰 칸 폭 재분배
        const bs = [...nb.querySelectorAll('b')];
        const over = () => bs.some((x) => x.scrollWidth > (x.parentElement as HTMLElement).clientWidth - 2);
        if (over()) {
          nb.classList.add('tight');
          // 실제 글자 폭 + 여유 4px를 최소로 두고 남는 폭은 고르게
          if (over()) nb.style.gridTemplateColumns = bs.map((x) => `minmax(${x.scrollWidth + 4}px,1fr)`).join(' ');
        }
      }
    }
    const c = el('nxc');
    if (c && c.textContent !== tc.line) c.textContent = tc.line;
    const n = el('nxn');
    if (n) n.textContent = usDayNote(st.day);
    const k = el('nxk');
    if (k) k.textContent = tc.close;
    const nl = lastClose(q.lst, now);
    if (nl.close !== lc.close) { lc = nl; base = null; loadBase(); }
    const bt = el('basis-t');
    if (bt) bt.textContent = basisWord(lc.date, now, lang, isKR);
  }
  nextCard();
  b.add(clock.minute(nextCard)); // 카운트다운: 분 경계에 맞춘 공용 타이머

  // ── 기준가: D1 공식/추정 → 없으면(Binance 방식) 브라우저가 추정해 크라우드 제출
  function showBase(px: number) {
    base = px;
    pairSet(el('basis-v'), fmtU(px), fmtK(px));
    spark?.redraw();
    paint();
  }
  // 기준가 출처: 'server' = /api/base(서버 기록·크라우드 확정), 'own' = 이 브라우저가 같은 방식으로 계산한 추정값
  //  - 서버 값이 아직 없으면(마감 직후, 바이낸스 전용 종목의 크라우드 확정 전 등) 이 브라우저 값을 바로 기준가로 쓰고 "추정"으로 둔다
  //  - 1분봉이 아직 안 나왔으면 1분 간격으로 다시 계산(최대 10회). 계산할 수 없을 때만 "—"
  //  - 서버 확정값이 오면(제출 응답 또는 2분마다 /api/base 재확인) 조용히 교체
  let baseSrc: 'server' | 'own' | null = base !== null ? 'server' : null;
  let ownTry = 0;
  let ownT: () => void = () => {}, recheckT: () => void = () => {};
  b.add(() => { ownT(); recheckT(); });
  function useServer(x: Awaited<ReturnType<typeof fetchBase>>, closeTs: number) {
    const y = x?.base[q.t];
    if (!y || y.ts !== closeTs || closeTs !== lc.close) return false;
    if (baseSrc !== 'server' || base !== y.px) { baseSrc = 'server'; showBase(y.px); }
    recheckT();
    return true;
  }
  const isServer = () => baseSrc === 'server';
  async function own(closeTs: number) {
    if (closeTs !== lc.close || baseSrc === 'server') return;
    const m = await import('./base-est');
    const e = await m.estimateBase(q.t, q.lst, q.bm, q.venues, closeTs);
    if (closeTs !== lc.close || isServer()) return; // 계산하는 사이 서버 값이 왔으면 그대로
    if (e) {
      if (base === null) { baseSrc = 'own'; showBase(e.px); }
      if (q.bm === 'bn' && e.src.startsWith('bn:')) m.submitBase(q.t, closeTs, e.px).then((px) => { if (px && closeTs === lc.close) { baseSrc = 'server'; showBase(px); } });
    } else if (++ownTry < 10) ownT = clock.after(60_000, () => own(closeTs)); // 숨김 중이면 보일 때
  }
  function loadBase() {
    const closeTs = lc.close;
    if (base === null) {
      // 값이 정해지기 전(서버 확인·브라우저 계산 중)에만 비워 둔다. 지난 마감 값은 보여 주지 않는다
      pairSet(el('basis-v'), '—', '—');
      const c = el('chg'); if (c && shown) { c.textContent = '—'; c.className = 'pchg flat'; }
    }
    baseSrc = base !== null ? baseSrc : null;
    ownTry = 0;
    fetchBase().then((x) => {
      if (x?.fx?.rate) rate = x.fx.rate;
      if (useServer(x, closeTs)) return;
      if (base === null || baseSrc !== 'server') own(closeTs);
      // 서버 확정 전이면 2분마다 다시 확인(엣지 캐시 60초)
      recheckT();
      recheckT = clock.every(120_000, () => fetchBase().then((y) => useServer(y, closeTs)));
    });
  }
  loadBase();

  // ── ⓘ 기준가 팝오버
  const binfo = el('binfo'), bpop = el('bpop');
  const setPop = (open: boolean) => { if (binfo && bpop) { bpop.hidden = !open; binfo.setAttribute('aria-expanded', String(open)); } };
  if (binfo) b.on(binfo, 'click', (e) => { e.stopPropagation(); setPop(bpop!.hidden); });
  b.on(document, 'click', (e) => { if (bpop && !bpop.hidden && !bpop.contains(e.target as Node)) setPop(false); });

  // ── 공유: navigator.share, 미지원이면 링크 복사(가격 파라미터 없음)
  const share = el('share');
  if (share) b.on(share, 'click', () => { import('./share').then((m) => m.share(q.name, ko)); });

  // ── 정확도 한 줄: 종목 기록 → 없으면 전체 평균 → 없으면 숨김
  fetch(`${API_BASE}/accuracy?t=${encodeURIComponent(q.t)}`, { signal: AbortSignal.timeout(4000) })
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { summary?: { n: number; mae: number }; overall?: { n: number; mae: number } } | null) => {
      const s = d?.summary?.n ? d.summary : d?.overall?.n ? d.overall : null;
      const a = el('accl'), t = el('acct');
      if (!s || !a || !t) return;
      t.textContent = ko
        ? `지난 주말 선물가는 월요일 정규장 개장 직후 대비 평균 ${(s.mae * 100).toFixed(2)}% 차이났어요${d?.summary?.n ? '' : '(전체 평균)'}`
        : `Weekend futures differed from Monday's regular open by ${(s.mae * 100).toFixed(2)}% on average`;
      a.hidden = false;
    })
    .catch(() => {});

  // ── 같이 보는 종목 칩(등락%만, 보일 때만 구독)
  function relRows() {
    const hv = readHv();
    if (!hv) return;
    const r = startRows(hv, () => document.querySelectorAll<HTMLElement>('#rel .chip[data-t]'));
    b.add(r.dispose);
  }
  relRows();

  // 헤드라인 거래소만 먼저 구독(첫 가격 최단). 메모리에 같은 소켓 값이 있으면 즉시 그린다
  sub(vOf(headSym));
  paint();
  return () => b.dispose();
});
