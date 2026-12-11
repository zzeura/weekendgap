// 목록형 화면(홈 관심종목·지수 타일·주말 움직임·전체 목록·선물 없는 종목 페이지) 공용 실시간 행 갱신.
// - 종목마다 헤드라인 거래소(24h 거래대금 1위) 한 곳만 구독(행 수준). 거래소를 섞지 않는다.
// - 화면에 보이는 행만 구독(위아래 한 화면 여유), 전체 상한 80. 화면 밖으로 나가면 소켓 구독만 해제(저장소 값은 남아 다시 보이면 즉시 그림).
// - 첫 실시간 값 전에는 스켈레톤. 메모리 값은 "같은 소켓에서 받은 실시간 값"(store.get)일 때만 즉시 표시.
// - 연결이 끊기면 마지막 값을 "오래된 값"(행에 .old: 가격·등락 글자색 --lb, global.css). 헤드라인 거래소를 쓸 수 없으면(Binance 접속 불가) 다음 거래대금 순위 거래소로.
import { pricePair, moveOf, rateFor, type Dir } from '../lib/format';
import { setDigits } from './flash';
import { watch, get, last, onState, isBinanceDown, isOld, type Ex } from './store';
import { fetchBase, cachedBase } from './base';
import { liveChg } from './state';
import { bag } from './page';
import { lastClose } from '../lib/market';
import * as clock from './clock';
import { liveSync } from '../lib/live-rows';

/** hv 행: [이름, 상장시장, 종류, 기준가, 기준시각, 헤드라인 "ex:sym", 다른 거래소 "ex:sym,…"(거래대금 순), 로고, 레버리지, 기준가방식, 펀딩주기] */
/** [이름, 상장, 종류, 기준가, 기준 시각, 헤드라인, 다른 거래소, 0, 레버리지, 기준가 방식, 펀딩 주기, 기준 시점 환율(0 = 없음)] */
export type HvRow = [string, 'US' | 'KR', 'stock' | 'etf' | 'index', number | null, number | null, string, string, 0 | 1, 0 | 1, string, number, number?];
export interface Hv { fx: number; q: Record<string, HvRow> }

const split = (h: string) => { const i = h.indexOf(':'); return { ex: h.slice(0, i) as Ex, sym: h.slice(i + 1) }; };

export function readHv(): Hv | null {
  const el = document.getElementById('hv');
  return el ? (JSON.parse(el.textContent!) as Hv) : null;
}

/** 표시 문자열: [USD, KRW] */
export function priceTexts(r: HvRow, px: number, rate: number): [string, string] {
  return pricePair(r[2], r[1], px, rate); // 다른 통화 = 본래 통화의 표시값에서 환산(src/lib/format.ts)
}

/** 그 종목이 지금 쓸 거래소(헤드라인, Binance 불가면 다음 순위) */
export function venueOf(r: HvRow) {
  if (!(isBinanceDown() && r[5].startsWith('bn:'))) return split(r[5]);
  const alt = r[6].split(',').filter(Boolean).find((x) => !x.startsWith('bn:'));
  return alt ? split(alt) : split(r[5]);
}

export function startRows(hv: Hv, scope: () => Iterable<HTMLElement>) {
  const dirs = new Map<string, Dir>(), toneCbs = new Set<(t: string, d: Dir) => void>(), baseCbs = new Set<() => void>();
  const b = bag();
  let rate = hv.fx;
  // 기준가는 "지금 기준 직전 정규장 마감"의 값만 쓴다(미국 16:00 ET, 한국 15:30 KST 선물 가격으로 추정한 종가). 빌드 때 값이 그 마감이 아니면 쓰지 않는다
  //  → 평일에도 매 거래일 바뀐다. 순서: /api/base(서버 기록·크라우드 확정) → 빌드 스냅샷(같은 마감일 때) → 이 브라우저가 구해 둔 값
  const close = { US: lastClose('US', Date.now()).close, KR: lastClose('KR', Date.now()).close };
  const closeOf = (r: HvRow) => close[r[1]];
  const base = new Map<string, number | null>(Object.entries(hv.q).map(([t, r]) => [t, r[4] === closeOf(r) ? r[3] : null]));
  const subs = new Map<string, () => void>(); // 티커 → 해제
  const own = new Set<string>(); // "추정" 표시: 이 브라우저가 계산한 기준가 + 서버 대체 기준가
  // 기준 시점 고정 환율(한국 상장 FX 중립): 원화 = 가격 × 이 환율. 없으면 지금 환율(rateFor)
  const bfx = new Map<string, number>(Object.entries(hv.q).filter(([, r]) => r[11] && r[4] === closeOf(r)).map(([t, r]) => [t, r[11]!]));
  const rt = (t: string) => rateFor(hv.q[t][1], rate, bfx.get(t));
  const setFx = (t: string, fx?: number) => { if (fx && fx > 0) bfx.set(t, fx); else bfx.delete(t); };
  const fb = new Set<string>(); // 서버 대체 기준가(kind='fallback'): 확정 아님 → 브라우저 계산·크라우드 제출 대상으로 남긴다
  let firstRes: () => void = () => {};
  /** 첫 실시간 가격이 화면에 그려진 뒤 풀린다(부가 작업은 그 뒤에) */
  const firstShown = new Promise<void>((r) => { firstRes = r; });
  const lastPx = new Map<string, number>();

  // ?debug=1: 행마다 가격 출처·받은 시각(debug.ts, 이때만 동적 import)
  let dbg: ((els: NodeListOf<HTMLElement>, v: { ex: Ex; sym: string }) => void) | null = null;
  if (new URLSearchParams(location.search).get('debug') === '1') import('./debug').then((m) => { dbg = m.dbgRow; for (const t of near.keys()) paint(t); });

  function paint(t: string) {
    const r = hv.q[t];
    if (!r || !near.has(t)) return; // 화면 밖(LRU로 구독만 유지 중인) 행은 갱신하지 않는다. 다시 보이면 즉시 그린다
    const v = venueOf(r);
    const val = get(v.sym);
    const els = document.querySelectorAll<HTMLElement>(`[data-t="${CSS.escape(t)}"]:not(button)`);
    dbg?.(els, v);
    if (!val) {
      // 끊김: 마지막 값이 있으면 "오래된 값"(행 .old)
      if (last(v.sym)?.at) els.forEach((e) => e.classList.add('old'));
      return;
    }
    const bs = base.get(t) ?? null;
    // 등락: 화면에 보이는 가격·기준가끼리(본래 통화, src/lib/format.ts move)
    const m = bs ? moveOf(r[2], r[1], val.px, bs, rt(t)) : null;
    if (m) liveChg.set(t, m.r);
    const dr = m ? m.dir : 'flat';
    if (dirs.get(t) !== dr) { dirs.set(t, dr); for (const f of toneCbs) f(t, dr); } // 스파크라인 색(같은 dir)
    const [u, k] = priceTexts(r, val.px, rt(t));
    firstRes();
    const prev = lastPx.get(t);
    const flash = prev !== undefined && prev !== val.px;
    lastPx.set(t, val.px);
    const old = isOld(val);
    els.forEach((row) => {
      if (row.classList.contains('old')) row.classList.remove('old');
      const px = row.querySelector('.px');
      if (px) {
        const [cu, ck] = px.querySelectorAll('.c-usd, .c-krw');
        const up = val.px > (prev ?? val.px);
        if (cu) { setDigits(cu, u, flash, up); setDigits(ck, k, flash, up); } else setDigits(px, u, flash, up);
        if (px.classList.contains('sk')) px.classList.remove('sk');
        if (px.classList.contains('old') !== old) px.classList.toggle('old', old);
      }
      const ch = row.querySelector('.chg');
      if (ch) {
        // 값이 같으면 DOM을 건드리지 않는다
        const txt = m ? m.pct : '—', cls = `chg num ${m ? m.dir : 'flat'}`;
        if (ch.textContent !== txt) ch.textContent = txt;
        if (ch.className !== cls) ch.className = cls;
      }
    });
  }

  /** 관심종목 "TICKER · 기준 $x": 지금 기준 마감의 기준가(없으면 —) */
  function paintBase(t: string) {
    const r = hv.q[t];
    if (!r) return;
    const bs = base.get(t) ?? null;
    const est = bs && own.has(t) ? ' 추정' : '';
    const [u, k] = bs ? priceTexts(r, bs, rt(t)).map((x) => x + est) : ['—', '—'];
    let ch = false;
    document.querySelectorAll(`.wr[data-t="${CSS.escape(t)}"] .wr-n small`).forEach((sm) => {
      const [a, c] = sm.querySelectorAll('.c-usd, .c-krw');
      if (a && a.textContent !== u) { a.textContent = u; ch = true; }
      if (c && c.textContent !== k) { c.textContent = k; ch = true; }
    });
    if (ch) baseCbs.forEach((f) => f()); // 글자가 바뀌면 홈 목록 폭 다시 맞춤(home.ts fitRows)
  }

  function sub(t: string) {
    if (subs.has(t) || !hv.q[t]) return;
    const v = venueOf(hv.q[t]);
    subs.set(t, watch({ ex: v.ex, sym: v.sym, fi: hv.q[t][10] || undefined }, 'row', () => paint(t)));
    paint(t); // 같은 소켓의 메모리 값이 있으면 즉시
  }
  function unsub(t: string) { subs.get(t)?.(); subs.delete(t); }

  // ── 보이는 행 구독: 화면(위아래 한 화면 여유) 근처 행만 <sym>@miniTicker. 화면 밖으로 나가면 해제(스토어가 10초 뒤 실제 해제),
  //    스크롤 중에는 250ms 디바운스로 묶는다(구독 요청은 스토어가 다시 묶어 초당 한도 안에서 보낸다)
  const KEEP = 0, MAX = 80;
  const seen = new Map<Element, string>();
  const near = new Map<string, number>();
  const recent = new Map<string, number>();
  let t0 = 0;
  function resync() {
    const lru = [...recent].sort((a, z) => z[1] - a[1]);
    for (const [t] of lru.slice(KEEP)) recent.delete(t);
    const want = new Set([...near.keys(), ...lru.slice(0, KEEP).map(([t]) => t)].slice(0, MAX));
    for (const t of [...subs.keys()]) if (!want.has(t)) unsub(t);
    for (const t of want) sub(t);
  }
  // 화면 근처 행: 요소별로 기록하고(같은 종목이 여러 곳에 있어도, 다시 그린 행이 들어와도 셈이 어긋나지 않게) 종목 단위로 모은다.
  // 요소가 화면 근처에 들어올 때마다(새로 그린 행 포함) 저장소 값으로 바로 그린다. 구독 해제는 소켓 구독만 끊고 저장소 값은 남는다
  const inView = new Set<Element>();
  function recount(t: string) {
    let n = 0;
    for (const [el, x] of seen) if (x === t && inView.has(el)) n++;
    if (n > 0) { near.set(t, n); recent.delete(t); } else if (near.delete(t)) recent.set(t, Date.now());
  }
  const io = new IntersectionObserver((es) => {
    const ts = new Set<string>(), show = new Set<string>();
    for (const e of es) {
      const t = seen.get(e.target);
      if (!t) continue;
      if (e.isIntersecting) { inView.add(e.target); show.add(t); } else inView.delete(e.target);
      ts.add(t);
    }
    for (const t of ts) recount(t);
    for (const t of show) paint(t);
    clearTimeout(t0);
    t0 = window.setTimeout(resync, subs.size ? 250 : 0); // 첫 구독은 바로(첫 가격 지연 없음)
  }, { rootMargin: `${innerHeight}px 0px` });
  // ── 지금 화면에 보이는 행(여유 없음)만 체결 스트림을 더한다(Binance aggTrade: 체결 즉시 가격). 화면 근처(위아래 한 화면)는 위 miniTicker 그대로.
  //    웹소켓 연결은 늘지 않는다(같은 /market 소켓에 구독만). 화면 그리기는 스토어가 프레임당 1회로 묶는다. src/lib/live-rows.ts
  const lives = new Map<string, () => void>();
  const live = liveSync({
    ok: (t) => !!hv.q[t] && venueOf(hv.q[t]).ex === 'bn',
    sub: (t) => { const v = venueOf(hv.q[t]); lives.set(t, watch({ ex: v.ex, sym: v.sym }, 'live')); },
    unsub: (t) => { lives.get(t)?.(); lives.delete(t); },
  });
  const visEl = new Set<Element>();
  const io2 = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) visEl.add(e.target); else visEl.delete(e.target);
    live.update(new Set([...visEl].map((e) => seen.get(e)!).filter(Boolean)));
  });
  b.add(() => { io.disconnect(); io2.disconnect(); clearTimeout(t0); live.dispose(); for (const t of [...subs.keys()]) unsub(t); });
  const scan = () => {
    const gone = new Set<string>();
    for (const [el, t] of seen) if (!el.isConnected) { io.unobserve(el); io2.unobserve(el); seen.delete(el); inView.delete(el); visEl.delete(el); gone.add(t); }
    if (gone.size) live.update(new Set([...visEl].map((e) => seen.get(e)!).filter(Boolean)));
    for (const t of gone) recount(t);
    if (gone.size) { clearTimeout(t0); t0 = window.setTimeout(resync, 250); }
    for (const el of scope()) {
      const t = el.dataset.t!;
      if (seen.has(el) || !hv.q[t]) continue;
      seen.set(el, t);
      io.observe(el);
      io2.observe(el);
      paintBase(t);
    }
  };
  scan();
  // 연결 상태가 바뀌면(끊김 → 흐리게, 다시 연결 → 정상) 다시 그린다. 주기 타이머 없음
  b.add(onState(() => { for (const t of subs.keys()) paint(t); }));

  // 기준가·환율 최신화(D1/KV). 이 브라우저가 계산해 둔 값도 사용
  const applyServer = () => fetchBase().then((x) => {
    if (x?.fx?.rate) rate = x.fx.rate;
    for (const [t, r] of Object.entries(hv.q)) {
      const y = x?.base[t], c = closeOf(r);
      if (y && y.ts === c && y.kind === 'fallback') {
        // 대체 기준가: 이 브라우저 값(캐시)이 있으면 그것을, 없으면 대체값을 "추정"으로
        if (base.get(t) == null || fb.has(t)) { const z = cachedBase(t, c); base.set(t, z ? z.px : y.px); setFx(t, z ? z.fx : y.fx); own.add(t); if (z) fb.delete(t); else fb.add(t); }
      } else if (y && y.ts === c) { base.set(t, y.px); setFx(t, y.fx); own.delete(t); fb.delete(t); }
      else if (base.get(t) == null) { const z = cachedBase(t, c); if (z) { base.set(t, z.px); setFx(t, z.fx); own.add(t); } }
    }
    for (const t of subs.keys()) paint(t);
    for (const t of new Set(seen.values())) paintBase(t);
  });
  const ready = applyServer();

  // 페이지를 연 채로 정규장이 마감되면(예: 06:00 KST 미국 마감) 그 시장 행의 기준가를 새 마감 기준으로 바꾼다.
  // 지난 마감 값은 쓰지 않고(—), 서버 값 → 이 브라우저 계산(onClose 구독자, 홈은 wl-base) 순으로 채운다
  const closeCbs = new Set<() => void>();
  b.add(clock.minute(() => {
    const now = Date.now();
    let changed = false;
    for (const m of ['US', 'KR'] as const) {
      const c = lastClose(m, now).close;
      if (c === close[m]) continue;
      close[m] = c;
      changed = true;
      for (const [t, r] of Object.entries(hv.q)) if (r[1] === m) { base.set(t, r[4] === c ? r[3] : null); setFx(t, r[4] === c ? r[11] : 0); own.delete(t); fb.delete(t); }
    }
    if (!changed) return;
    for (const t of subs.keys()) paint(t);
    for (const t of new Set(seen.values())) paintBase(t);
    applyServer().then(() => closeCbs.forEach((f) => f()));
  }));

  /** 기준가 주입: 이 브라우저가 계산한 값(own=true, "추정") 또는 서버 확정값 */
  function setBase(t: string, px: number, isOwn: boolean, fx?: number) {
    base.set(t, px);
    if (fx) setFx(t, fx); // 크라우드 확정값(fx 없음)은 이 브라우저 계산 때 고정한 환율을 그대로
    fb.delete(t);
    if (isOwn) own.add(t); else own.delete(t);
    paintBase(t);
    paint(t);
  }
  /** 이 마감의 기준가 시각(UTC ms) */
  const closeFor = (t: string) => (hv.q[t] ? closeOf(hv.q[t]) : 0);

  /** 브라우저 계산 대상: 기준가가 없거나 서버 대체 기준가뿐인 행 */
  const needsEst = (t: string) => base.get(t) == null || fb.has(t);
  /** 화면 범위(위아래 한 화면 여유 포함)에 있는 행 */
  const nearby = () => [...near.keys()];

  return { dir: (t: string): Dir => dirs.get(t) ?? 'flat', onTone: (f: (t: string, d: Dir) => void) => { toneCbs.add(f); return () => toneCbs.delete(f); }, needsEst, nearby, onClose: (f: () => void) => { closeCbs.add(f); return () => closeCbs.delete(f); }, onBase: (f: () => void) => { baseCbs.add(f); return () => baseCbs.delete(f); }, rescan: scan, base: (t: string) => base.get(t) ?? null, dirAt: (t: string, px: number): Dir | null => { const bs = base.get(t); return bs ? moveOf(hv.q[t][2], hv.q[t][1], px, bs, rt(t)).dir : null; }, rate: () => rate, paint, ready, firstShown, setBase, closeFor, dispose: () => b.dispose() };
}
