// 종목·지수 페이지: 대표 가격 = 메인 거래소(24h 거래대금 1위)의 마지막 체결가(체결 시각과 같은 체결 한 쌍, Hyperliquid는 아직 마크가: src/lib/feedplan.ts).
// 하나만 크게. 차트·"실시간 거래" 카드도 항상 같은 거래소(섞지 않음).
// - 첫 가격: 스토어 메모리 값(같은 소켓의 실시간 값)이 있으면 즉시, 없으면 <head>에서 미리 연 연결의 첫 메시지.
//   다른 거래소는 첫 가격 표시 뒤 유휴 시간에 구독한다.
// - 연결 끊김: 점 회색 + "재연결 중", 마지막 값은 "오래된 값"(.old, 글자색 --lb), 10초 넘으면 스켈레톤.
// - 메인 거래소 값 없음·점검: 다음 거래대금 순위 거래소로 헤드라인 전환(상태 줄 거래소명·차트도 전환).
// - 접근성: 가격 요소에 aria-live 없음. aria-label 최신 값은 5초에 한 번.
import { pricePair, moveOf, rateFor, compactUsd, type Lang, type Dir } from '../lib/format';
import type { FxInfo } from '../lib/fx';
import { STOCK_COPY } from '../lib/copy';
import { pushRecent } from '../lib/watchlist';
import { get as pget, set as pset } from './prefs';
import { marketStatus, segLabels, usDayNote, basisWord, tradeCard, isWeekendClosure, sessionSummary } from '../lib/market-session';
import { lastClose, type Market } from '../lib/market';
import { venueShort, dupEx } from '../lib/venues';
import { API_BASE } from '../config';
import type { BaseMethod } from '../lib/base';
import type { Tab } from './candles';
import { watch, get, last, onState, connected, isBinanceDown, reportFirstPrice, onDetailRefresh, isOld, isFresh, receiving, type Val } from './store';
import { tabTitle, nextTitleAt } from '../lib/tab-title';
import { headDead } from '../lib/feedplan';
import { tradeClock, stlFit } from './stl';
import { seed24, seedLast, restDiag } from './seed24';
import { fetchBase } from './base';
import { setDigits } from './flash';
import { onPage, bag, entryMode, pageStart } from './page';
import * as clock from './clock';
import { liveChg, lang as getLang } from './state';

interface V { ex: 'hl' | 'bn'; dex?: string; sym: string; fi?: number; vol: number }
interface Q {
  t: string; mkt: Market; lst: Market; kind: 'stock' | 'etf' | 'index'; head: string | null; bm: BaseMethod;
  base: number | null; baseTs: number | null; baseKind: 'official' | 'provisional' | 'fallback' | null; baseFx?: number | null;
  venues: V[]; fx: FxInfo; name: string; baseDate: string | null;
}

onPage('stock', (root) => {
  const b = bag();
  const el = (id: string) => document.getElementById(id);
  const q = JSON.parse(el('qd')!.textContent!) as Q;
  const lang: Lang = getLang();
  const ko = lang === 'ko';
  const C = STOCK_COPY[lang];
  const isIdx = q.kind === 'index', isKR = q.lst === 'KR';
  let rate = q.fx.rate;
  let fx: FxInfo = q.fx;
  // 기준가 = 지금 기준 직전 정규장 마감(미국 16:00 ET, 한국 15:30 KST 선물 가격으로 추정한 종가). 빌드 때 값이 다른 마감이면 쓰지 않는다.
  // 장이 새로 마감되면(평일 매일) 1분 안에 새 마감 기준으로 바꾼다
  let lc = lastClose(q.lst, Date.now());
  let base = q.baseTs === lc.close ? q.base : null;
  // 기준 시점 고정 환율(한국 상장 FX 중립: 원화 = 가격 × 이 환율, 지금 환율이 바뀌어도 원화가·등락률 그대로). 없으면 지금 환율
  let baseFx: number | null = base !== null ? q.baseFx ?? null : null;
  const rt = () => rateFor(q.lst, rate, baseFx);
  const html = document.documentElement;
  const krwMode = () => !isIdx && (isKR ? html.dataset.kr !== 'usd' : html.dataset.us === 'krw');
  // 두 통화 표시는 공용 함수(src/lib/format.ts pricePair): 다른 통화 = 본래 통화의 표시값에서 환산
  const fmtU = (v: number) => pricePair(q.kind, q.lst, v, rt())[0];
  const fmtK = (v: number) => pricePair(q.kind, q.lst, v, rt())[1];
  const fmt = (v: number) => (krwMode() ? fmtK(v) : fmtU(v));
  /** 등락(기준가가 있을 때만 부른다) */
  const mv = (px: number) => moveOf(q.kind, q.lst, px, base!, rt());
  const pairSet = (node: Element | null, u: string, k: string, flash = false, up = false) => {
    if (!node) return;
    const [a, c] = node.querySelectorAll('.c-usd, .c-krw');
    if (a) { setDigits(a, u, flash, up); setDigits(c, k, flash, up); } else setDigits(node, u, flash, up);
  };

  // 홈 "최근" 탭: 최근 본 종목 페이지(최대 5개)
  // 최근 본 종목(홈 '최근' 탭). 검색창의 최근 검색('wg:recent')과 다른 키
  pset('wg:seen', pushRecent(pget<string[]>('wg:seen', []).filter((x) => typeof x === 'string'), q.t));
  // 홈 "인기" 순위: 이 브라우저에서 종목당 하루(KST) 1회만 서버에 알린다(서버도 IP 해시로 하루 1회만 센다). 첫 가격과 무관하므로 나중에
  window.setTimeout(() => {
    const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
    const pv = pget<{ d: string; t: string[] }>('wg:pv', { d: '', t: [] });
    const seen = pv.d === day && Array.isArray(pv.t) ? pv.t : [];
    if (seen.includes(q.t)) return;
    pset('wg:pv', { d: day, t: [...seen, q.t].slice(-200) });
    navigator.sendBeacon?.('/api/visit', JSON.stringify({ t: q.t }));
  }, 3000);

  if (!q.venues.length || root.querySelector('.retired')) {
    relRows();
    return () => b.dispose();
  }

  // ── 거래소: 헤드라인 먼저, 나머지는 거래대금 순
  const byVol = [...q.venues].sort((a, z) => (a.sym === q.head ? -1 : z.sym === q.head ? 1 : z.vol - a.vol));
  let headSym = q.head ?? byVol[0].sym;
  const vOf = (sym: string) => q.venues.find((v) => v.sym === sym)!;
  const releases = new Map<string, () => void>();
  // Binance 종목: 첫 값 + 24h 거래대금은 그 심볼 ticker/24hr 1회(seed24.ts)
  // 값이 없거나·거래대금이 없거나·놓친 사이가 있으면(숨김 복귀 등) 스토어가 부른다: 거래대금(ticker/24hr) + 가격·시각 한 쌍(ticker/price)
  // 메인이 아닌 Binance 거래소(venue)는 ticker/24hr만(첫 값 = lastPrice, 체결 시각 없음)
  onDetailRefresh((s, m) => { if (m < 2) seed24(s); if (m) seedLast(s); });
  // 진입(직접·사이트 내 이동) 때마다 최근 체결 1건: 첫 줄에 실제 마지막 체결 시각·가격을 바로(seed24.ts seedLast)
  for (const x of q.venues) if (x.ex === 'bn' && x.sym === (q.head ?? '')) seedLast(x.sym);
  // 메인 = detail(체결·티커·최근 체결 REST·카드), 나머지 = venue(체결·티커만: 메인 대비 %·거래대금)
  const sub = (v: V) => { if (!releases.has(v.sym)) releases.set(v.sym, watch(v, v.sym === headSym ? 'detail' : 'venue', onTick)); };
  b.add(() => { for (const r of releases.values()) r(); });

  let shown = false, lastRep: number | null = null, lostAt = 0;
  const startedWithMemory = !!get(headSym);

  function onTick(sym: string) {
    if (sym === headSym) paint();
    paintVenue(sym);
    if (sym === headSym) {
      const v = get(sym);
      if (v) { spark?.push(Date.now(), v.px); range24(); }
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
      idle(() => { for (const x of byVol) sub(x); loadChart(); loadTape(); if (q.venues.some((x) => x.ex === 'bn')) import('./gap-watch').then((m) => m.startGapWatch({ main: seedLast, venue: seed24 })); });
    }
    lastRep = v.px;
    lostAt = 0;
    if (pxEl?.classList.contains('sk')) pxEl.classList.remove('sk');
    // 오래된 값(.old): 숨김 복귀 등 놓친 사이가 있고 60초 넘은 값, 또는 이전 방문의 값(진입 REST 응답 전). 끊김도 같은 표시(status)
    const fresh = isFresh(v);
    pxEl?.classList.toggle('old', isOld(v) || !fresh);
    pairSet(pxEl, fmtU(v.px), fmtK(v.px), flash, up);
    // 다른 통화 병기(작게): 원화 모드면 달러, 달러 모드면 원화
    const p2 = el('px2');
    if (p2) { const [a, k] = p2.querySelectorAll('.c-usd, .c-krw'); setDigits(a, fmtK(v.px), false, false); setDigits(k, fmtU(v.px), false, false); }
    trade.set(fresh ? v.tt : 0); // 응답 전 이전 값이면 첫 줄 체결 시각 숨김
    if (chg && base) {
      // 등락: 화면에 보이는 가격·기준가끼리(본래 통화, src/lib/format.ts move). 본래 통화가 아닌 쪽으로 볼 때는 금액 없이 %만
      const m = mv(v.px);
      liveChg.set(q.t, m.r);
      const amt = m.amt ? `${m.sign}${m.amt}` : '';
      const html = `${m.pct} <span class="c-usd">${isIdx || !isKR ? amt : ''}</span><span class="c-krw">${isIdx || isKR ? amt : ''}</span>`;
      if (chg.dataset.v !== html) { chg.dataset.v = html; chg.innerHTML = html; } // 값이 같으면 DOM을 건드리지 않는다
      curDir = m.dir; spark?.tone(curDir); // 차트 선 색 = 등락 숫자 색
      const cls = `pchg num ${m.dir}`;
      if (chg.className !== cls) chg.className = cls;
    } else if (chg && chg.textContent !== '—') { chg.textContent = '—'; chg.className = 'pchg flat'; delete chg.dataset.v; }
    mini(v.px);
    status();
    title();
  }

  // ── 탭 제목 실시간: "{가격} {등락률} {종목명} | 주말갭"(src/lib/tab-title.ts), 최대 1초에 한 번.
  //    실시간이 아니면(끊김·이전 방문 값·60초 넘게 놓친 값·오래 숨겨 구독을 내림) 원래 제목. 숨김 중엔 화면 갱신이 멈추므로 1초 타이머로 읽는다
  const origTitle = document.title;
  let ttAt = 0, ttT = 0, hidT = 0, mine = '';
  function title() {
    const v = get(headSym);
    const live = !!v && isFresh(v) && !isOld(v) && connected(vOf(headSym).ex) && receiving();
    if (!live) { clearTimeout(ttT); ttT = 0; setTitle(origTitle); return; } // 되돌리기는 바로
    if (ttT) return; // 이미 예약됨: 그때 최신 값으로
    const now = Date.now(), at = nextTitleAt(ttAt, now);
    if (at > now) { ttT = window.setTimeout(() => { ttT = 0; title(); }, at - now); return; }
    ttAt = now;
    setTitle(tabTitle(origTitle, q.name, { live, px: fmt(v!.px), pct: base ? mv(v!.px).pct : null }));
  }
  function setTitle(t: string) { if (document.title !== t) document.title = t; mine = t; }
  const onVis = () => { clearInterval(hidT); hidT = document.hidden ? window.setInterval(title, 1000) : 0; title(); };
  b.on(document, 'visibilitychange', onVis);
  b.add(() => { clearTimeout(ttT); clearInterval(hidT); if (document.title === mine) document.title = origTitle; });

  // ── 첫 줄 실시간 출처: 메인 거래소 이름 + 마지막 체결(client/stl.ts). 끊기면 점 회색 + "다시 연결하는 중"(.off)
  function status() {
    const ok = connected(vOf(headSym).ex) && !!get(headSym);
    const stl = el('stl');
    const off = !ok && shown;
    if (stl && stl.classList.contains('off') !== off) { stl.classList.toggle('off', off); fitStl(); }
    const svn = el('svn');
    const vn = venueShort(vOf(headSym), lang, dupEx(q.venues, vOf(headSym).ex));
    if (svn && svn.textContent !== vn) { svn.textContent = vn; fitStl(); }
    if (!ok && shown) {
      title(); // 끊김: 탭 제목도 원래대로
      // 마지막 값은 "오래된 값"(.old), 10초 넘게 끊기면 스켈레톤
      if (!lostAt) { lostAt = Date.now(); b.add(clock.after(10_500, status)); }
      const px = el('px');
      if (px && !px.classList.contains('old')) px.classList.add('old');
      if (Date.now() - lostAt > 10_000) { px?.classList.add('sk'); el('chg')?.classList.add('sk'); }
    }
  }
  b.add(clock.minute(() => { status(); trade.age(); }));
  b.on(window, 'resize', () => stlFit());

  const trade = tradeClock(lang);
  const fitStl = stlFit;
  b.add(onState(() => { status(); failover(); }));
  b.add(clock.after(12_500, failover)); // 메인 거래소에서 12초 동안 값이 하나도 없으면 다음 순위로

  // ── 메인 거래소 값 없음·점검(또는 Binance 접속 불가): 다음 거래대금 순위 거래소로
  const pageAt = Date.now();
  function failover() {
    const h = vOf(headSym);
    const dead = headDead(h.ex, { binanceDown: isBinanceDown(), hasVal: !!get(headSym) || !!last(headSym)?.at, connected: connected(h.ex), waitedMs: Date.now() - pageAt });
    if (!dead) return;
    const alt = byVol.find((x) => x.sym !== headSym && get(x.sym) && !(x.ex === 'bn' && isBinanceDown()));
    if (!alt) { for (const x of byVol) sub(x); return; }
    headSym = alt.sym;
    // 새 메인으로 올림: detail 구독(최근 체결 REST·카드 체결)으로 바꾸고 그 다음 이전 단계 해제(스트림은 끊기지 않는다)
    if (alt.ex === 'bn') { const r = releases.get(alt.sym); releases.set(alt.sym, watch(alt, 'detail', onTick)); r?.(); seedLast(alt.sym); }
    for (const li of root.querySelectorAll<HTMLElement>('.exl li')) li.querySelector('.mainb')?.remove();
    const li = root.querySelector(`.exl li[data-sym="${CSS.escape(alt.sym)}"] b`);
    li?.insertAdjacentHTML('afterend', `<span class="mainb">${C.main}</span>`);
    paint();
    for (const x of q.venues) paintVenue(x.sym);
    loadChart(true);
    if (tapeOn) { tapeOff(); tapeOn = false; loadTape(); }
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
    const vh = li.querySelector<HTMLElement>('[data-f=vh]');
    const h = get(headSym);
    if (vh) {
      vh.hidden = sym === headSym;
      if (sym !== headSym && h) { const r = v.px / h.px - 1; vh.textContent = `${C.vsMain} ${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r * 100).toFixed(2)}%`; }
    }
  }

  // ── 스크롤로 큰 가격이 가려지면 상단 바에 작은 가격 + 등락%
  const hdpx = el('hdpx');
  function mini(px: number) {
    if (!hdpx) return;
    if (!html.dataset.mini) return; // 작은 가격이 안 보일 때는 갱신하지 않는다
    const t = fmt(px);
    if (hdpx.firstElementChild!.textContent !== t) hdpx.firstElementChild!.textContent = t;
    const m = base ? mv(px) : null;
    const ch = hdpx.lastElementChild!;
    const a = m ? m.pct : '—', cls = `chg ${m ? m.dir : 'flat'}`;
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
  b.on(document, 'wg:cur', () => { spark?.redraw(); range24(); const v = get(headSym); if (v) mini(v.px); });

  // ── aria-label: 5초에 한 번 최신 값
  b.add(clock.every(5000, () => {
    const v = get(headSym);
    if (!v || !pxEl) return;
    const lb = `${q.name} ${fmt(v.px)}${base ? `, ${mv(v.px).pct}` : ''}`;
    if (pxEl.getAttribute('aria-label') !== lb) pxEl.setAttribute('aria-label', lb);
  }));

  // ── 차트: 1일/1주/1개월 탭, 기준가 점선 + 라벨. 첫 가격 표시 후 로드. 주말엔 1주가 기본(주말 전체가 보이게)
  const ch = el('ch');
  // 차트 코드(canvas·캔들)는 첫 가격 뒤에 불러온다(동적 import)
  let spark: ReturnType<typeof import('./spark').sparkline> | null = null;
  let curDir: Dir = 'flat';
  const chartMods = () => Promise.all([import('./spark'), import('./candles'), import('../lib/exrest')]);
  const makeSpark = (m: typeof import('./spark')) => (spark ??= m.sparkline({
    canvas: el('spark') as HTMLCanvasElement,
    tip: el('sptip')!,
    base: () => base,
    baseLabel: () => (base ? `${basisWord(lc.date, Date.now(), lang)} ${fmt(base)}` : ''),
    fmt,
    tipLabel: (t, p) => {
      const d = new Date(t + 9 * 3_600_000);
      return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} · ${fmt(p)}${base ? ` · ${mv(p).pct}` : ''}`;
    },
  }));
  b.add(() => spark?.dispose());
  const weekend = isWeekendClosure(q.lst, Date.now());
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
      sp.tone(curDir);
      return cm.getRange(v, tab).then((c) => {
        if (vOf(headSym).sym !== v.sym) return;
        sp.set(c);
        const lv = get(v.sym);
        if (lv) sp.push(Date.now(), lv.px);
        ch?.classList.remove('wait');
        if (cap) cap.textContent = `${v.ex === 'bn' ? (ko ? '바이낸스 선물' : 'Binance futures') : `${ko ? '하이퍼리퀴드' : 'Hyperliquid'} ${v.dex ?? ''}`.trim()} · ${ko ? IVK[c.src] ?? c.src : c.src}`;
        range24();
      });
    }).catch(() => { ch?.classList.add('wait'); if (cap) cap.textContent = ' '; });
  }
  // 첫 틱이 늦으면 4초 뒤에라도
  const lateT = window.setTimeout(() => loadChart(), 4000);
  b.add(() => clearTimeout(lateT));

  // ── 실시간 거래 카드(메인 거래소 한 곳, 첫 가격과 무관해 동적 import: client/tape.ts). 메인 거래소가 바뀌면 다시 시작
  let tapeOn = false, alive = true, tapeOff: () => void = () => {}, tapeRe = () => {};
  // 페이지 정리 뒤에는 늦게 끝난 import가 카드를 시작하지 않게(다음 페이지의 카드·sink를 덮어쓰지 않음)
  b.add(() => { alive = false; tapeOn = false; tapeOff(); });
  function loadTape() {
    if (tapeOn || !alive || !el('tc')) return;
    tapeOn = true;
    const v = vOf(headSym);
    const src = root.querySelector('.tc-src');
    if (src) src.textContent = `${venueShort(v, lang, dupEx(q.venues, v.ex))} ${C.fut}`;
    import('./tape').then((m) => {
      if (!alive || !tapeOn || vOf(headSym).sym !== v.sym || !root.isConnected) return;
      tapeOff = m.startTape({
        venue: v, lang,
        fmt: (px) => fmt(px).replace(/^[$₩]/, ''), // 머리 줄이 "가격($)"/"가격(원)"이라 기호 없이
        stale: () => { const x = get(v.sym); return !x || isOld(x) || !isFresh(x); },
        dir: (px) => (base === null ? null : mv(px).dir), // 체결 줄 가격 색 = 큰 가격과 같은 판정
        re: (f) => { tapeRe = f; },
      });
    }).catch(() => { tapeOn = false; });
  }

  // ── 최근 24시간 범위 막대 "최근 24시간 저 ₩178,900 — 고 ₩189,800" + 현재 위치 점.
  //    이미 받은 헤드라인 캔들(차트 탭 데이터) + 실시간 값으로 계산(추가 요청 없음). 차트 데이터가 24시간을 덮지 못하면(1일 탭 전 등) 있는 만큼
  function range24() {
    const w = el('rg');
    if (!w) return;
    const d = spark?.data();
    const v = get(headSym);
    if (!d || d.px.length < 2) { w.hidden = true; return; }
    const from = Math.max(0, Math.ceil((Date.now() - 86_400_000 - d.t0) / d.step));
    const xs = d.px.slice(from);
    if (v) xs.push(v.px);
    if (xs.length < 2) { w.hidden = true; return; }
    let lo = Infinity, hi = -Infinity;
    for (const x of xs) { if (x < lo) lo = x; if (x > hi) hi = x; }
    const cur = v?.px ?? xs[xs.length - 1];
    const t = C.range(fmt(lo), fmt(hi));
    const tt = el('rgt');
    if (tt && tt.textContent !== t) tt.textContent = t;
    const dot = el('rgd');
    const pos = `${(hi > lo ? Math.min(1, Math.max(0, (cur - lo) / (hi - lo))) : 0.5) * 100}%`;
    if (dot && dot.style.left !== pos) dot.style.left = pos;
    if (w.hidden) w.hidden = false;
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
        const tag = hot ? (tc.mode === 'now' ? C.now : C.next) : '&nbsp;';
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
    const sm = el('nxs'), smt = sessionSummary(q.lst, now, lang);
    if (sm && sm.textContent !== smt) sm.textContent = smt;
    const n = el('nxn');
    if (n) n.textContent = usDayNote(st.day, lang);
    const k = el('nxk');
    if (k) k.textContent = tc.close;
    const nl = lastClose(q.lst, now);
    if (nl.close !== lc.close) { lc = nl; base = null; baseFx = null; tapeRe(); loadBase(); }
    const bt = el('basis-t');
    if (bt) bt.textContent = basisWord(lc.date, now, lang);
  }
  nextCard();
  b.add(clock.minute(nextCard)); // 카운트다운: 분 경계에 맞춘 공용 타이머

  // ── 기준가: D1 공식/추정 → 없으면(Binance 방식) 브라우저가 추정해 크라우드 제출
  function showBase(px: number, bfx?: number | null) {
    base = px;
    if (bfx !== undefined) baseFx = bfx ?? null;
    pairSet(el('basis-v'), fmtU(px), fmtK(px));
    spark?.redraw();
    paint();
    tapeRe();
  }
  // 기준가 출처: 'server' = /api/base(서버 기록·크라우드 확정), 'own' = 이 브라우저가 같은 방식으로 계산한 추정값
  //  - 서버 값이 아직 없으면(마감 직후, 바이낸스 전용 종목의 크라우드 확정 전 등) 이 브라우저 값을 바로 기준가로 쓰고 "추정"으로 둔다
  //  - 1분봉이 아직 안 나왔으면 1분 간격으로 다시 계산(최대 10회). 계산할 수 없을 때만 "—"
  //  - 서버 확정값이 오면(제출 응답 또는 2분마다 /api/base 재확인) 조용히 교체
  //  - 'fb' = 서버의 대체 기준가(kind='fallback', 바이낸스 방식 종목의 하이퍼리퀴드 1분봉): 바로 쓰되("추정") 확정으로 치지 않는다.
  //    이 브라우저 계산값이 나오면 그 값으로 바꾸고 크라우드 제출도 계속한다
  let baseSrc: 'server' | 'own' | 'fb' | null = base !== null ? (q.baseKind === 'fallback' ? 'fb' : 'server') : null;
  let ownTry = 0;
  let serverKind: string | null = q.baseKind;
  let ownT: () => void = () => {}, recheckT: () => void = () => {};
  b.add(() => { ownT(); recheckT(); });
  function useServer(x: Awaited<ReturnType<typeof fetchBase>>, closeTs: number) {
    const y = x?.base[q.t];
    if (!y || y.ts !== closeTs || closeTs !== lc.close) return false;
    serverKind = y.kind ?? null;
    if (y.kind === 'fallback') {
      if (baseSrc === null || (baseSrc === 'fb' && base !== y.px)) { baseSrc = 'fb'; showBase(y.px, y.fx ?? null); }
      return false; // 확정 아님: 브라우저 계산·제출·재확인 계속
    }
    if (baseSrc !== 'server' || base !== y.px || (y.fx && y.fx !== baseFx)) { baseSrc = 'server'; showBase(y.px, y.fx ?? null); }
    recheckT();
    return true;
  }
  const isServer = () => baseSrc === 'server';
  async function own(closeTs: number) {
    if (closeTs !== lc.close || baseSrc === 'server') return;
    // 마감 직후: 마감 직전 1분봉이 확정되기 전에 읽으면 그 순간 값(≈현재가)이 기준가로 굳을 수 있어 30초 뒤에
    const wait = closeTs + 30_000 - Date.now();
    if (wait > 0) { ownT(); ownT = clock.after(wait, () => own(closeTs)); return; }
    const m = await import('./base-est');
    const e = await m.estimateBase(q.t, q.lst, q.bm, q.venues, closeTs, rate);
    if (closeTs !== lc.close || isServer()) return; // 계산하는 사이 서버 값이 왔으면 그대로
    if (e) {
      if (base === null || baseSrc === 'fb') { baseSrc = 'own'; showBase(e.px, e.fx ?? null); }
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
      if (x?.fx?.rate) {
        rate = x.fx.rate; fx = x.fx;
        const f = el('fx'), cur = fx;
        if (f) import('../lib/fx').then((m) => { const ft = m.fxText(cur, lang); if (f.textContent !== ft) f.textContent = ft; }); // 문구 코드는 지연 로드
        const v = get(headSym); if (v) paint();
      }
      if (useServer(x, closeTs)) return;
      if (base === null || baseSrc !== 'server') own(closeTs);
      // 서버 확정 전이면 2분마다 다시 확인(엣지 캐시 60초)
      recheckT();
      recheckT = clock.every(120_000, () => fetchBase().then((y) => useServer(y, closeTs)));
    });
  }
  loadBase();

  // ── 진단 모드(?debug=1): 평소 번들에 넣지 않고 이때만 동적 import
  if (new URLSearchParams(location.search).get('debug') === '1') {
    import('./debug').then((m) => b.add(m.startDebug(() => ({
      fx,
      base: base === null ? null : { px: base, src: baseSrc === 'own' ? 'own' : serverKind === 'official' ? 'official' : 'server', closeTs: lc.close },
      lastAt: trade.at,
      head: `${vOf(headSym).ex}:${headSym}`,
      rest: vOf(headSym).ex === 'bn' ? restDiag : undefined,
    }))));
  }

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
      t.textContent = C.acc((s.mae * 100).toFixed(2), !d?.summary?.n);
      a.hidden = false;
    })
    .catch(() => {});

  // ── 같이 보는 종목 칩(등락%만, 보일 때만 구독)
  //    목록 행 코드(rows)는 첫 가격 경로가 아니므로 지연 로드
  function relRows() {
    if (!document.querySelector('#rel .chip[data-t]')) return;
    let alive = true;
    b.add(() => { alive = false; });
    import('./rows').then((m) => {
      const hv = m.readHv();
      if (!hv || !alive) return;
      const r = m.startRows(hv, () => document.querySelectorAll<HTMLElement>('#rel .chip[data-t]'));
      b.add(r.dispose);
    });
  }
  relRows();

  // 헤드라인 거래소만 먼저 구독(첫 가격 최단). 메모리에 같은 소켓 값이 있으면 즉시 그린다
  sub(vOf(headSym));
  paint();
  return () => b.dispose();
});
