// 목록형 화면(홈·미지원 종목 페이지) 공용 실시간 갱신.
// 페이지의 <script id="hv"> JSON(티커별 기준가·거래소)을 읽어 거래소 WS로 같은 data-t 요소들을 갱신한다.
import { usd, krw, pts, pct, dir } from '../lib/format';
import { aggregate, change, type VenueState } from '../lib/price';
import { STALE_MS, THIN_SPREAD } from '../config';
import { startFeed, type FeedVenue } from './feed';
import { liveChg, lang as getLang } from './state';
import { fetchBase } from './base';
import { fallbackBase } from './candles';

const lang = getLang();

/** detailTickers: 마크·스프레드까지 받을 티커(관심종목 등) */
export function startLiveList(detailTickers: () => string[]) {
  // ── 시세 상태
  type Row = [string, number | null, number | null, [ 'hl' | 'bn', string, string, number, number, number, number | null][]];
  const hv = JSON.parse(document.getElementById('hv')!.textContent!) as { ts: number; fx: number; q: Record<string, Row> };
  const WL = ((window as any).__wgWL ?? {}) as Record<string, any[]>;
  let rate = hv.fx;
  interface S { kind: string; base: number | null; v: Map<string, VenueState & { ex: string }>; last: number; rep: number | null }
  const st = new Map<string, S>();
  const bySym = new Map<string, string>();
  const venues: FeedVenue[] = [];
  for (const [t, [kind, base, , vs]] of Object.entries(hv.q)) {
    const v = new Map(vs.map(([ex, sym, , , px, vol, sp]) => [sym, { ex, px, vol, sp }]));
    st.set(t, { kind, base, v, last: 0, rep: null });
    for (const [ex, sym, dex, fi] of vs) {
      bySym.set(sym, t);
      venues.push({ ex, sym, dex: dex || undefined, fi: fi || undefined });
    }
  }

  const sp2 = (r: number | null) => (r === null ? '—' : `${(r * 100).toFixed(r < 0.001 ? 3 : 2)}%`);
  const priceTexts = (s: S, v: number) => (s.kind === 'index' ? [pts(v), pts(v)] : [usd(v), krw(v * rate, lang)]);

  function flash(el: Element) {
    el.classList.remove('fl');
    void (el as HTMLElement).offsetWidth;
    el.classList.add('fl');
  }

  /** 한 종목의 화면 갱신: 목록 행·관심종목 표/카드·칩의 해당 셀만 바꾼다 */
  function paint(t: string) {
    const s = st.get(t)!;
    const a = aggregate([...s.v.values()], THIN_SPREAD);
    if (a.rep === null) return;
    const moved = s.rep !== null && a.rep !== s.rep;
    s.rep = a.rep;
    const c = s.base ? change(a.rep, s.base) : null;
    if (c !== null) liveChg.set(t, c);
    const [u, k] = priceTexts(s, a.rep);
    // 정렬용 데이터도 최신으로(사용자가 정렬을 바꿀 때 반영)
    const w = WL[t];
    if (w) { w[2] = u; w[3] = k; w[4] = c; w[5] = pct(c); w[6] = dir(c); w[7] = Math.round(a.vol); w[8] = sp2(a.spread); w[9] = a.thin ? 1 : 0; }
    document.querySelectorAll(`[data-t="${t}"]`).forEach((row) => {
      if (row.tagName === 'BUTTON') return;
      if (row.classList.contains('chg')) { row.textContent = pct(c); row.className = `chg num ${dir(c)}`; return; } // 칩
      const px = row.querySelector('.px');
      if (px) {
        const [cu, ck] = px.querySelectorAll('.c-usd, .c-krw');
        if (cu) { cu.textContent = u; ck.textContent = k; } else px.textContent = u;
        if (moved) flash(px);
      }
      const ch = row.querySelector('.chg');
      if (ch) { ch.textContent = pct(c); ch.className = `${ch.className.includes('num') ? 'chg num' : 'chg'} ${dir(c)}`; }
      const sp = row.querySelector('.spd');
      if (sp && a.spread !== null) { sp.textContent = sp2(a.spread); sp.classList.toggle('w', a.thin); }
    });
  }

  // ── 경과 시간·신선도(1초마다). 경과 셀은 고정 폭이라 글자가 바뀌어도 레이아웃이 밀리지 않는다
  function ageText(ms: number) {
    const s = Math.round(ms / 1000);
    return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`;
  }
  function clock() {
    const now = Date.now();
    for (const [t, s] of st) {
      const last = s.last || hv.ts;
      const stale = now - last > STALE_MS;
      document.querySelectorAll(`.row[data-t="${t}"], .tr[data-t="${t}"]`).forEach((row) => {
        row.classList.toggle('stale', stale);
        const ag = row.querySelector('.ag');
        if (ag) ag.textContent = ageText(now - last);
      });
    }
  }
  setInterval(clock, 1000);

  // ── 실시간 연결: 전 종목은 중간가(allMids·markPrice), 관심종목은 마크·스프레드까지
  startFeed({
    venues,
    detail: new Set(detailTickers().flatMap((t) => [...(st.get(t)?.v.keys() ?? [])])),
    onPatch(sym, p) {
      const t = bySym.get(sym);
      if (!t) return;
      const s = st.get(t)!;
      const v = s.v.get(sym)!;
      Object.assign(v, p);
      if (p.px !== undefined) s.last = Date.now();
      paint(t);
    },
    onBinanceDown() {
      for (const [t, s] of st) {
        for (const [sym, v] of s.v) if (v.ex === 'bn') s.v.delete(sym);
        paint(t);
      }
    },
  });

  // 기준가·환율 최신화(D1). 실패하면 빌드 시점 값 유지
  fetchBase().then((b) => {
    if (!b) return;
    if (b.fx?.rate) rate = b.fx.rate;
    for (const [t, s] of st) {
      const x = b.base[t];
      const prevTs = hv.q[t][2];
      if (x && prevTs !== null && x.ts >= prevTs) s.base = x.px;
      paint(t);
    }
  }).then(async () => {
    // 기준가가 끝내 없는 종목만 브라우저가 직접 채운다(동시 4개)
    const missing = [...st].filter(([t, s]) => s.base === null && hv.q[t][2] !== null);
    let i = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (i < missing.length) {
        const [t, s] = missing[i++];
        const vs = hv.q[t][3].map(([ex, sym]) => ({ ex, sym }));
        s.base = await fallbackBase(vs, hv.q[t][2]!);
        paint(t);
      }
    }));
  });

  return { clock };
}
