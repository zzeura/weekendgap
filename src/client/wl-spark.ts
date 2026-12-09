// 관심종목 미니 스파크라인(56px): 직전 정규장 마감 → 지금, 헤드라인 거래소 캔들(종목 페이지 차트와 같은 캐시 15분) + 실시간 틱으로 끝점 연장.
//  - 캐시가 없으면 화면에 보이는 행만 캔들 1회 요청(Binance limit ≤ 99 / HL 필요 구간). 요청 사이 300ms, 페이지당 분당 최대 10건,
//    그 거래소 REST 차단 기록이 있으면 요청하지 않는다(스켈레톤 유지)
//  - SVG(축·숫자 없음): 등락 색 선 + 기준가 위치의 아주 옅은 점선. 받기 전에는 같은 크기의 옅은 스켈레톤
//  - 색은 그 행 등락 숫자와 같은 move().dir(info.dir)만. 방향이 바뀌면 tone()으로 svg class만 바꾼다(다시 그리지 않음)
import { getCandles, cachedCandles } from './candles';
import { blockedUntil } from '../lib/exrest';
import type { SparkData } from './spark';
import type { Dir } from '../lib/format';

export interface WlInfo { v: { ex: 'hl' | 'bn'; sym: string } | null; baseTs: number | null; base: number | null; dir: Dir }

export function startWlSpark(info: (t: string) => WlInfo | null) {
  const series = new Map<string, SparkData>();
  const queue: string[] = [];
  const sent: number[] = [];
  const asked = new Set<string>();
  let running = false;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  function svg(t: string): string | null {
    const d = series.get(t), i = info(t);
    if (!d || d.px.length < 2) return null;
    const base = i?.base ?? null;
    const vals = base ? [...d.px, base] : d.px;
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = (hi - lo) * 0.08 || hi * 0.001;
    lo -= pad; hi += pad;
    const n = d.px.length - 1;
    const y = (p: number) => (28 - ((p - lo) / (hi - lo)) * 28).toFixed(2);
    const pts = d.px.map((p, k) => `${((k / n) * 100).toFixed(2)},${y(p)}`).join(' ');
    const cls = i?.dir ?? 'flat';
    const bl = base ? `<line x1="0" x2="100" y1="${y(base)}" y2="${y(base)}" class="wsp-b" vector-effect="non-scaling-stroke"/>` : '';
    return `<svg viewBox="0 0 100 28" preserveAspectRatio="none" class="${cls}">${bl}<polyline points="${pts}" vector-effect="non-scaling-stroke"/></svg>`;
  }
  function paint(t: string) {
    const h = svg(t);
    if (!h) return;
    document.querySelectorAll(`.wsp[data-t="${t}"]`).forEach((el) => { el.innerHTML = h; el.classList.remove('sk'); });
  }

  async function pump() {
    if (running) return;
    running = true;
    while (queue.length) {
      const t = queue.shift()!;
      const i = info(t);
      if (!i?.v || !i.baseTs || series.has(t)) continue;
      if (blockedUntil(i.v.ex) > Date.now()) continue; // 차단 중: 요청하지 않음(스켈레톤 유지)
      const now = Date.now();
      while (sent.length && now - sent[0] > 60_000) sent.shift();
      if (sent.length >= 10) { queue.unshift(t); await sleep(60_000 - (now - sent[0]) + 50); continue; }
      sent.push(now);
      try {
        series.set(t, structuredClone(await getCandles(i.v, i.baseTs, i.base)));
        paint(t);
      } catch { /* 실패: 스켈레톤 유지 */ }
      await sleep(300);
    }
    running = false;
  }

  function want(t: string) {
    if (series.has(t)) return paint(t);
    const i = info(t);
    if (!i?.v || !i.baseTs) return;
    const c = cachedCandles(i.v.sym, i.baseTs);
    if (c) { series.set(t, structuredClone(c)); return paint(t); }
    if (asked.has(t)) return;
    asked.add(t);
    queue.push(t);
    pump();
  }

  // 보이는 스파크라인 자리만(표·카드 중 숨겨진 보기는 교차하지 않는다)
  const io = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) want((e.target as HTMLElement).dataset.t!);
  });
  const observe = () => {
    io.disconnect();
    document.querySelectorAll<HTMLElement>('.wsp[data-t]').forEach((el) => {
      if (series.has(el.dataset.t!)) { const h = svg(el.dataset.t!); if (h) { el.innerHTML = h; el.classList.remove('sk'); } }
      io.observe(el);
    });
  };
  observe();

  return {
    observe,
    dispose: () => io.disconnect(),
    /** 헤드라인 거래소 실시간 틱: 끝점을 이어 그린다(지난 구간은 마지막 값으로 채움) */
    tick(t: string, p: number) {
      const d = series.get(t);
      if (!d) return;
      const idx = Math.floor((Date.now() - d.t0) / d.step);
      const last = d.px[d.px.length - 1];
      while (d.px.length - 1 < idx - 1 && d.px.length < 1000) d.px.push(last);
      if (idx > d.px.length - 1) d.px.push(p); else d.px[d.px.length - 1] = p;
      paint(t);
    },
    redraw: paint,
    /** 등락 방향 전환: 이미 그린 svg의 class만 바꾼다 */
    tone(t: string, d: Dir) {
      document.querySelectorAll(`.wsp[data-t="${t}"] svg`).forEach((el) => { if (el.getAttribute('class') !== d) el.setAttribute('class', d); });
    },
  };
}
