// 목록형 화면(홈·미지원 종목 페이지) 공용 실시간 갱신. 종목 페이지와 같은 헤드라인 단일 거래소 기준.
// 페이지의 <script id="hv"> JSON을 읽어 거래소 WS로 같은 data-t 요소들을 갱신한다.
// - Binance가 헤드라인인 행은 흐리게 시작하고, WebSocket 첫 메시지(markPrice@1s)로 채운다(첫 반영은 플래시 없음). 거래소 REST는 부르지 않는다.
import { usd, krw, pts, pctArrow, dir } from '../lib/format';
import { setDigits } from './flash';
import { change, headline, type HeadVenue } from '../lib/price';
import { STALE_MS, THIN_SPREAD } from '../config';
import type { Market } from '../lib/market';
import type { BaseMethod } from '../lib/base';
import { startFeed, type FeedVenue } from './feed';
import { liveChg, lang as getLang } from './state';
import { fetchBase, cachedBase, estimateBase, submitBase } from './base';
import { blockedUntil } from '../lib/exrest';

const lang = getLang();

/** hv 행: [종류, 기준가, 기준시각, [[거래소, 심볼, dex, 펀딩주기, 마크, 거래대금, 스프레드]...], 헤드라인, 상장시장, 기준가방식] */
type Row = [string, number | null, number | null, ['hl' | 'bn', string, string, number, number, number, number | null][], string | null, Market, BaseMethod];
interface Vs extends HeadVenue { ex: 'hl' | 'bn' }
interface S { kind: string; base: number | null; head: string | null; v: Map<string, Vs>; live: Set<string>; last: number; rep: number | null }

/** detailTickers: 마크·스프레드까지 받을 티커(관심종목 등) */
export function startLiveList(detailTickers: () => string[]) {
  const hv = JSON.parse(document.getElementById('hv')!.textContent!) as { ts: number; fx: number; q: Record<string, Row> };
  const WL = ((window as any).__wgWL ?? {}) as Record<string, any[]>;
  let rate = hv.fx;
  let binanceDown = false;
  const st = new Map<string, S>();
  const bySym = new Map<string, string>();
  const venues: FeedVenue[] = [];
  for (const [t, [kind, base, , vs, head]] of Object.entries(hv.q)) {
    const v = new Map(vs.map(([ex, sym, , , px, vol, sp]) => [sym, { ex, sym, px, vol, sp } as Vs]));
    st.set(t, { kind, base, head, v, live: new Set(), last: 0, rep: null });
    for (const [ex, sym, dex, fi] of vs) {
      bySym.set(sym, t);
      venues.push({ ex, sym, dex: dex || undefined, fi: fi || undefined });
    }
  }

  const sp2 = (r: number | null | undefined) => (r == null ? '—' : `${(r * 100).toFixed(r < 0.001 ? 3 : 2)}%`);
  const priceTexts = (s: S, v: number) => (s.kind === 'index' ? [pts(v), pts(v)] : [usd(v), krw(v * rate, lang)]);


  /** 헤드라인: 지정 거래소(연결 대기 중이면 그대로), 끊겼으면 살아 있는 다음 순위 */
  function pick(s: S) {
    const usable = [...s.v.values()].filter((v) => !(binanceDown && v.ex === 'bn'));
    if (s.head && !binanceDown && s.v.get(s.head)?.px) return s.v.get(s.head)!;
    const pool = s.live.size ? usable.filter((v) => s.live.has(v.sym)) : usable;
    return headline(pool.length ? pool : usable, s.head ?? undefined).v;
  }

  /** 한 종목의 화면 갱신: 목록 행·관심종목 표/카드·칩의 해당 셀만 바꾼다 */
  function paint(t: string) {
    const s = st.get(t)!;
    const h = pick(s);
    if (!h) return;
    const isLive = s.live.has(h.sym);
    // 플래시: 실시간 값이고, 이전 값이 있고, 바뀌었고, 첫 반영이 아닐 때만
    const flashOk = isLive && s.rep !== null && h.px !== s.rep && !firstPending.has(t);
    const prevRep = s.rep;
    s.rep = h.px;
    const c = s.base ? change(h.px, s.base) : null;
    if (c !== null) liveChg.set(t, c);
    const [u, k] = priceTexts(s, h.px);
    // 정렬용 데이터도 최신으로(사용자가 정렬을 바꿀 때 반영)
    const w = WL[t];
    if (w) { w[2] = u; w[3] = k; w[4] = c; w[5] = pctArrow(c); w[6] = dir(c); w[8] = sp2(h.sp); w[9] = h.sp != null && h.sp > THIN_SPREAD ? 1 : 0; w[13] = isLive ? 0 : w[13]; }
    document.querySelectorAll(`[data-t="${t}"]`).forEach((row) => {
      if (row.tagName === 'BUTTON') return;
      if (isLive) row.classList.remove('pending');
      if (row.classList.contains('chg')) { row.textContent = pctArrow(c); row.className = `chg num ${dir(c)}`; return; } // 칩
      const px = row.querySelector('.px');
      if (px) {
        const [cu, ck] = px.querySelectorAll('.c-usd, .c-krw');
        // 값이 실제로 바뀐 경우에만 바뀐 자릿수만 플래시
        const upd = h.px > (prevRep ?? h.px);
        if (cu) { setDigits(cu, u, flashOk, upd); setDigits(ck, k, flashOk, upd); } else setDigits(px, u, flashOk, upd);
      }
      const ch = row.querySelector('.chg');
      if (ch) { ch.textContent = pctArrow(c); ch.className = `${ch.className.includes('num') ? 'chg num' : 'chg'} ${dir(c)}`; }
      const sp = row.querySelector('.spd');
      if (sp && h.sp != null) { sp.textContent = sp2(h.sp); sp.classList.toggle('w', h.sp > THIN_SPREAD); }
    });
    if (isLive) firstPending.delete(t);
  }
  // 첫 실시간 반영은 플래시하지 않는다
  const firstPending = new Set(st.keys());

  // ── 경과 시간·신선도(1초마다). 경과 셀은 고정 폭이라 글자가 바뀌어도 레이아웃이 밀리지 않는다
  function ageText(ms: number) {
    const s = Math.round(ms / 1000);
    return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`;
  }
  function clock() {
    const now = Date.now();
    for (const [t, s] of st) {
      const stale = !s.last || now - s.last > STALE_MS;
      document.querySelectorAll(`.row[data-t="${t}"], .tr[data-t="${t}"]`).forEach((row) => {
        row.classList.toggle('stale', stale && !row.classList.contains('pending'));
        const ag = row.querySelector('.ag');
        if (ag) ag.textContent = s.last ? ageText(now - s.last) : '—';
      });
    }
  }
  setInterval(clock, 1000);

  function onPatch(sym: string, p: Partial<Vs>) {
    const t = bySym.get(sym);
    if (!t) return;
    const s = st.get(t)!;
    const v = s.v.get(sym)!;
    Object.assign(v, p);
    if (p.px !== undefined && p.px > 0) {
      s.live.add(sym);
      if (pick(s)?.sym === sym) s.last = Date.now();
    }
    paint(t);
  }

  // 가격은 WebSocket으로만 받는다(REST 0회). 그 전까지는 서버가 넣어 준 값을 흐리게 보여 준다

  // ── 실시간 연결: 전 종목은 중간가(allMids)·마크(markPrice), 관심종목은 스프레드까지
  startFeed({
    venues,
    detail: new Set(detailTickers().flatMap((t) => [...(st.get(t)?.v.keys() ?? [])])),
    onPatch: (sym, p) => onPatch(sym, p as Partial<Vs>),
    onBinanceDown() {
      binanceDown = true;
      for (const t of st.keys()) paint(t);
    },
  });

  // 기준가·환율 최신화(D1)
  fetchBase().then((b) => {
    if (b?.fx?.rate) rate = b.fx.rate;
    for (const [t, s] of st) {
      const x = b?.base[t];
      const ts = hv.q[t][2];
      if (x && ts !== null && x.ts === ts) s.base = x.px;
      paint(t);
    }
    // 기준가가 없는 종목(Binance 방식): 이 브라우저가 계산해 둔 값(다음 마감 전까지 유효) → 없으면 화면에 보이는 행만 보충
    for (const [t, s] of st) {
      const ts = hv.q[t][2];
      if (s.base !== null || ts === null) continue;
      const c = cachedBase(t, ts);
      if (c) { s.base = c.px; paint(t); }
    }
    fillVisibleBases();
  });

  // ── 기준가 보충: 화면에 보이는 Binance 방식 행만(IntersectionObserver), indexPriceKlines(weight 1).
  //    페이지당 분당 최대 10건·요청 간격 300ms 이상, 차단 기록이 있으면 하지 않는다. 구한 값은 서버에 제출(크라우드 확정).
  //    값을 구하기 전에는 등락률 자리에 회색 "—"(고정 폭, CLS 0)
  function fillVisibleBases() {
    const need = new Set([...st].filter(([t, s]) => s.base === null && hv.q[t][6] === 'bn' && hv.q[t][2] !== null).map(([t]) => t));
    if (!need.size || !('IntersectionObserver' in window)) return;
    const queue: string[] = [];
    const sent: number[] = [];
    let running = false;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const io = new IntersectionObserver((es) => {
      for (const e of es) {
        if (!e.isIntersecting) continue;
        const t = (e.target as HTMLElement).dataset.t!;
        io.unobserve(e.target);
        if (need.has(t) && !queue.includes(t)) queue.push(t);
      }
      pump();
    });
    document.querySelectorAll<HTMLElement>('.row[data-t], .tr[data-t]').forEach((r) => { if (need.has(r.dataset.t!)) io.observe(r); });
    async function pump() {
      if (running) return;
      running = true;
      while (queue.length && blockedUntil('bn') <= Date.now()) {
        const now = Date.now();
        while (sent.length && now - sent[0] > 60_000) sent.shift();
        if (sent.length >= 10) { await sleep(60_000 - (now - sent[0]) + 50); continue; }
        const t = queue.shift()!;
        const s = st.get(t)!;
        if (!need.delete(t) || s.base !== null) continue;
        const r = hv.q[t];
        sent.push(Date.now());
        const e = await estimateBase(t, r[5], 'bn', r[3].map(([ex, sym, dex, , , vol]) => ({ ex, sym, dex: dex || undefined, vol })), r[2]!);
        if (e) {
          s.base = e.px;
          paint(t);
          if (e.src.startsWith('bn:')) submitBase(t, r[2]!, e.px);
        }
        await sleep(300);
      }
      running = false;
    }
  }

  return { clock };
}
