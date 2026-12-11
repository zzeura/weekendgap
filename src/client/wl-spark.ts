// 관심종목 미니 스파크라인(56px): 직전 정규장 마감 → 지금, 헤드라인 거래소 캔들 + 실시간 틱으로 끝점 연장.
//  - 봉 간격은 구간 길이에 맞춘다(candles.ts pickStep: ≈97분 미만 1분 · ≈8시간 미만 5분 · 그 뒤 15분…, 점 98개 이하).
//    캐시는 간격별 키·유효 시간(1m 2분 · 5m 5분 · 그 이상 15분). 종목 페이지 차트 탭(getRange)과는 키가 달라 섞이지 않는다
//  - 캔들 점이 MIN_PTS(5)개 미만이면 선 없이 기준선만. 마감 직후라 점이 모자라면 요청하지 않고 5개가 되는 시각에 다시 본다
//  - 페이지에 오래 머물러 틱으로 점이 120개를 넘으면 간격을 2배로 묶는다(끝점 = 각 구간 마지막 값)
//  - 캐시가 없으면 지금 화면에 보이는 행만 캔들 1회 요청(Binance limit ≤ 99 = weight 1 / HL 필요 구간). 보이는 행 먼저, 요청 사이 300ms,
//    페이지당 분당 최대 20건. 그 거래소 REST 차단 기록이 있으면 요청하지 않는다
//  - SVG(축·숫자 없음): 등락 색 선 + 기준가 위치의 아주 옅은 점선. 받기 전에는 같은 크기의 옅은 스켈레톤.
//    실패·차단·한도 대기면 빈 회색 박스 대신 기준선(점선)만 그리고, 차단이 풀리거나 다시 화면에 들어오면(1분 뒤) 다시 시도
//  - 화면에 보인 뒤 2초가 지나도 스켈레톤이면(정보 없음·대기·실패 등 어떤 경로든) 기준선만 그린다. 캔들이 오면 그때 선으로 바꾼다
//  - 보임 여부는 요소마다 센다(같은 종목이 숨은 목록에도 있으면 그 "안 보임"이 보이는 행을 지우지 않게)
//  - 색은 그 행 등락 숫자와 같은 move().dir(info.dir)만. 방향이 바뀌면 tone()으로 svg class만 바꾼다(다시 그리지 않음)
import { getCandles, cachedCandles, pickStep, MIN_PTS } from './candles';
import { blockedUntil } from '../lib/exrest';
import type { SparkData } from './spark';
import type { Dir } from '../lib/format';

/** 캔들이 없을 때(실패·차단·대기): 기준선만 */
export const BASE_ONLY = '<svg viewBox="0 0 100 28" preserveAspectRatio="none" class="flat"><line x1="0" x2="100" y1="14" y2="14" class="wsp-b" vector-effect="non-scaling-stroke"/></svg>';
const CAP = 20, GAP_MS = 300, RETRY_MS = 60_000, SK_MAX_MS = 2_000, MAX_DRAW = 120;

export interface WlInfo { v: { ex: 'hl' | 'bn'; sym: string } | null; baseTs: number | null; base: number | null; dir: Dir }

/** 홈 인기 탭은 8줄이지만 캔들 요청은 위 4줄만(8줄로 늘기 전과 같은 거래소 호출 상한).
 *  숨기지 않은 스파크라인 자리가 모두 인기 탭 5번째 줄부터면 true */
export function popTail(t: string) {
  const xs = [...document.querySelectorAll<HTMLElement>(`.wsp[data-t="${t}"]`)].filter((e) => !e.closest?.('[hidden]'));
  return xs.length > 0 && xs.every((e) => { const li = e.closest?.('#pop>li'); return !!li && [...li.parentElement!.children].indexOf(li) > 3; });
}

/** 간격 2배로 묶기: 새 k번 점 = 옛 2k+1번(구간 마지막 값), 0번(기준가 출발점)은 그대로 */
export function rebin(d: SparkData) {
  const px = [d.px[0]];
  for (let k = 1; 2 * k < d.px.length; k++) px.push(d.px[Math.min(2 * k + 1, d.px.length - 1)]);
  d.px = px; d.step *= 2;
}

export function startWlSpark(info: (t: string) => WlInfo | null) {
  const series = new Map<string, SparkData>();
  const queue: string[] = [];
  const sent: number[] = [];
  const asked = new Map<string, number>(); // 티커 → 요청(또는 실패) 시각. 실패한 것은 RETRY_MS 뒤 다시
  const visEl = new Set<HTMLElement>(); // 지금 화면에 보이는 자리(요소)
  const vis = { has: (t: string) => { for (const el of visEl) if (el.dataset.t === t) return true; return false; } };
  let running = false;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  function svg(t: string): string | null {
    const d = series.get(t), i = info(t);
    if (!d || d.px.length < MIN_PTS) return null;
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
  /** 캔들이 있으면 선, 점이 모자라면 기준선만 */
  function paint(t: string) {
    put(t, svg(t) ?? BASE_ONLY);
  }
  function put(t: string, h: string) {
    document.querySelectorAll(`.wsp[data-t="${t}"]`).forEach((el) => { if (el.innerHTML !== h) el.innerHTML = h; el.classList.remove('sk'); });
  }
  /** 캔들 없이 기준선만(이미 선이 있으면 그대로) */
  const flat = (t: string) => { if (!series.has(t)) put(t, BASE_ONLY); };
  const timers = new Set<number>();
  const waitPts = new Set<string>(); // 점이 모자라 기다리는 티커(타이머 중복 방지)
  /** 실패·차단: 기준선만 두고 1분 뒤(아직 보이면) 다시 */
  const later = (t: string) => {
    flat(t); asked.set(t, Date.now());
    const id = window.setTimeout(() => { timers.delete(id); if (vis.has(t)) want(t); }, RETRY_MS + 50);
    timers.add(id);
  };

  async function pump() {
    if (running) return;
    running = true;
    while (queue.length) {
      // 보이는 행 먼저. 화면을 벗어난 것은 빼 두었다가 다시 들어오면 요청
      const k = queue.findIndex((x) => vis.has(x));
      if (k < 0) { for (const x of queue) asked.delete(x); queue.length = 0; break; }
      const t = queue.splice(k, 1)[0];
      const i = info(t);
      if (!i?.v || !i.baseTs || series.has(t)) continue;
      if (blockedUntil(i.v.ex) > Date.now()) { later(t); continue; } // 차단 중: 요청하지 않음(기준선만, 1분 뒤 다시)
      const now = Date.now();
      while (sent.length && now - sent[0] > 60_000) sent.shift();
      if (sent.length >= CAP) { queue.unshift(t); for (const x of queue) flat(x); await sleep(60_000 - (now - sent[0]) + 50); continue; }
      sent.push(now);
      try {
        series.set(t, structuredClone(await getCandles(i.v, i.baseTs, i.base)));
        paint(t);
      } catch { later(t); } // 실패: 기준선만(1분 뒤 다시 보이면 재시도)
      await sleep(GAP_MS);
    }
    running = false;
  }

  function want(t: string) {
    if (series.has(t)) return paint(t);
    const i = info(t);
    if (!i?.v || !i.baseTs) return flat(t); // 그릴 데이터를 구할 수 없음: 기준선만
    const c = cachedCandles(i.v.sym, i.baseTs);
    if (c) { series.set(t, structuredClone(c)); return paint(t); }
    if (popTail(t)) return flat(t); // 홈 인기 탭 5번째 줄부터만 보이는 종목: 요청하지 않고 기준선만(캐시가 있으면 위에서 그림)
    // 마감 직후: 캔들 점이 5개가 안 되면 요청하지 않고 기준선만, 5개가 되는 시각에(아직 보이면) 다시
    const ps = pickStep(i.baseTs, Date.now());
    if (ps.n < MIN_PTS) {
      flat(t);
      if (!waitPts.has(t)) {
        const id = window.setTimeout(() => { timers.delete(id); waitPts.delete(t); if (vis.has(t)) want(t); }, ps.t0 + (MIN_PTS - 1) * ps.step - Date.now() + 50);
        timers.add(id); waitPts.add(t);
      }
      return;
    }
    const a = asked.get(t);
    if (a !== undefined && (queue.includes(t) || Date.now() - a < RETRY_MS)) return;
    asked.set(t, Date.now());
    queue.push(t);
    pump();
  }

  // 보이는 스파크라인 자리만(표·카드 중 숨겨진 보기는 교차하지 않는다)
  const io = new IntersectionObserver((es) => {
    for (const e of es) {
      const el = e.target as HTMLElement, t = el.dataset.t!;
      if (e.isIntersecting) { visEl.add(el); want(t); skGuard(el); } else visEl.delete(el);
    }
  });
  // 보인 뒤 2초 지나도 스켈레톤이면 기준선만(요청 대기·실패·정보 없음 모두)
  function skGuard(el: HTMLElement) {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (el.isConnected && el.classList.contains('sk')) { el.innerHTML = svg(el.dataset.t!) ?? BASE_ONLY; el.classList.remove('sk'); }
    }, SK_MAX_MS);
    timers.add(id);
  }
  const observe = () => {
    io.disconnect();
    visEl.clear();
    document.querySelectorAll<HTMLElement>('.wsp[data-t]').forEach((el) => {
      if (series.has(el.dataset.t!)) { const h = svg(el.dataset.t!); if (h) { el.innerHTML = h; el.classList.remove('sk'); } }
      io.observe(el);
    });
  };
  observe();

  return {
    observe,
    dispose: () => { io.disconnect(); for (const id of timers) clearTimeout(id); queue.length = 0; },
    /** 헤드라인 거래소 실시간 틱: 끝점을 이어 그린다(지난 구간은 마지막 값으로 채움) */
    tick(t: string, p: number) {
      const d = series.get(t);
      if (!d) return;
      const idx = Math.floor((Date.now() - d.t0) / d.step);
      const last = d.px[d.px.length - 1];
      while (d.px.length - 1 < idx - 1 && d.px.length < 1000) d.px.push(last);
      if (idx > d.px.length - 1) d.px.push(p); else d.px[d.px.length - 1] = p;
      if (d.px.length > MAX_DRAW) rebin(d);
      paint(t);
    },
    redraw: paint,
    /** 등락 방향 전환: 이미 그린 svg의 class만 바꾼다 */
    tone(t: string, d: Dir) {
      document.querySelectorAll(`.wsp[data-t="${t}"] svg`).forEach((el) => { if (el.getAttribute('class') !== d) el.setAttribute('class', d); });
    },
  };
}
