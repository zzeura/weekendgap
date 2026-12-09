// 스파크라인: 라이브러리 없이 canvas로 그린다.
// 기준가 점선 + 라벨, y축 최소·최대 라벨, 시간대 구간 배경(애프터 / 주말·야간), 터치·호버 툴팁.
// 선 색은 등락 숫자와 같은 move().dir(tone)만 쓴다(차트 값끼리 비교하지 않음). 0.00%면 중립.
import { toneVar, type Dir } from '../lib/format';
import { throttle } from '../lib/throttle';
export interface SparkData { t0: number; step: number; px: number[] }
export type Band = 'pre' | 'regular' | 'after' | 'night';

export interface SparkOpts {
  canvas: HTMLCanvasElement;
  tip: HTMLElement;
  base: () => number | null;
  baseLabel: () => string; // 예: "금 종가 $30.97"
  fmt: (p: number) => string; // 가격 표시
  tipLabel: (t: number, p: number) => string; // 툴팁: KST 시각 · 가격 · 기준가 대비
  band?: (t: number) => Band; // 해당 시각의 시간대(없으면 구간 배경 없음)
  bandText?: Partial<Record<Band, string>>;
}

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const TOP = 16; // 구간 라벨 자리
const BOTTOM = 4;

export function sparkline(o: SparkOpts) {
  const { canvas, tip } = o;
  const ctx = canvas.getContext('2d');
  let data: SparkData = { t0: 0, step: 1, px: [] };
  let x = (_i: number) => 0;
  let dir: Dir = 'flat', raf = 0;

  function draw(hover = -1) {
    cancelAnimationFrame(raf); raf = 0; // 예약된 색 전환 그리기는 이번 그리기로 대신한다
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return; // 레이아웃 확정 전(크기 0)에는 그리지 않는다. 크기가 생기면 ResizeObserver가 다시 그린다
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const px = data.px;
    if (px.length < 2) return;
    const base = o.base();
    const vals = base ? [...px, base] : px;
    const min = Math.min(...px), max = Math.max(...px);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = (hi - lo) * 0.1 || hi * 0.002;
    lo -= pad; hi += pad;
    const n = px.length - 1;
    x = (i: number) => (i / n) * (w - 2) + 1;
    const y = (p: number) => h - BOTTOM - ((p - lo) / (hi - lo)) * (h - TOP - BOTTOM);
    const mu = css('--mu'), fa = css('--lb'), sf2 = css('--line');
    ctx.font = `11px system-ui, -apple-system, "Apple SD Gothic Neo", sans-serif`;
    ctx.textBaseline = 'top';

    // 시간대 구간 배경(정규장은 배경 없음)
    let i0 = 0;
    if (o.band) for (let i = 1; i <= n + 1; i++) {
      const b0 = o.band!(data.t0 + i0 * data.step);
      if (i <= n && o.band!(data.t0 + i * data.step) === b0) continue;
      if (b0 !== 'regular') {
        ctx.globalAlpha = b0 === 'after' || b0 === 'pre' ? 0.9 : 0.5;
        ctx.fillStyle = sf2;
        ctx.fillRect(x(i0), 0, x(Math.min(i, n)) - x(i0), h);
        ctx.globalAlpha = 1;
        const label = o.bandText?.[b0];
        if (label && x(Math.min(i, n)) - x(i0) > ctx.measureText(label).width + 8) {
          ctx.fillStyle = fa;
          ctx.fillText(label, x(i0) + 4, 3);
        }
      }
      i0 = i;
    }

    const color = css(toneVar(base ? dir : 'flat'));

    // 기준가 점선 + 라벨
    if (base) {
      const by = Math.round(y(base)) + 0.5;
      ctx.save();
      ctx.strokeStyle = css('--dash') || fa;
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, by); ctx.lineTo(w, by); ctx.stroke();
      ctx.restore();
    }
    // 라벨 자리: 점선 아래(기본)·위 중 가격 선이 지나가지 않는 쪽. 둘 다 겹치면 카드 배경 띠를 깔고 선 위에 그린다
    let baseLbl: { text: string; x: number; y: number; tw: number; over: boolean } | null = null;
    if (base) {
      const by = Math.round(y(base)) + 0.5;
      const text = o.baseLabel();
      const tw = ctx.measureText(text).width;
      const lx = w - tw - 8, rx = w - 2;
      const hits = (top: number) => {
        if (top < 0 || top + 13 > h) return true;
        for (let i = 0; i <= n; i++) {
          const xi = x(i);
          if (xi < lx - 2) continue;
          if (xi > rx + 2) break;
          const yi = y(px[i]);
          if (yi >= top - 2 && yi <= top + 15) return true;
          // 이웃 점과의 선분이 라벨 상자를 가로지르는 경우
          if (i > 0) { const yp = y(px[i - 1]); if ((yp < top && yi > top + 13) || (yp > top + 13 && yi < top)) return true; }
        }
        return false;
      };
      const below = by + 3, above = by - 15;
      const pref = below + 13 > h ? [above, below] : [below, above];
      const free = pref.find((t) => !hits(t));
      baseLbl = { text, x: w - tw - 5, y: free ?? Math.max(0, Math.min(h - 13, pref[0])), tw, over: free === undefined };
    }

    ctx.beginPath();
    px.forEach((p, i) => (i ? ctx.lineTo(x(i), y(p)) : ctx.moveTo(x(i), y(p))));
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.stroke();

    if (baseLbl) {
      ctx.fillStyle = css('--card');
      ctx.fillRect(baseLbl.x - 3, baseLbl.y - 1, baseLbl.tw + 6, 14); // 배경 띠(카드 배경색): 겹칠 때 선을 가린다
      ctx.fillStyle = mu;
      ctx.fillText(baseLbl.text, baseLbl.x, baseLbl.y);
    }

    // y축 최대·최소 라벨(왼쪽, 실제 데이터 최고·최저)
    ctx.fillStyle = mu;
    ctx.fillText(o.fmt(max), 4, Math.max(TOP, y(max) - 13));
    ctx.textBaseline = 'bottom';
    ctx.fillText(o.fmt(min), 4, Math.min(h - 1, y(min) + 14));
    ctx.textBaseline = 'top';

    const i = hover >= 0 ? hover : n;
    ctx.beginPath();
    ctx.arc(x(i), y(px[i]), 3.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    if (hover >= 0) {
      ctx.strokeStyle = fa;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x(i)) + 0.5, TOP);
      ctx.lineTo(Math.round(x(i)) + 0.5, h);
      ctx.stroke();
    }
  }

  function pick(clientX: number) {
    const r = canvas.getBoundingClientRect();
    const n = data.px.length - 1;
    if (n < 1) return;
    const i = Math.max(0, Math.min(n, Math.round(((clientX - r.left) / r.width) * n)));
    draw(i);
    tip.textContent = o.tipLabel(data.t0 + i * data.step, data.px[i]);
    tip.hidden = false;
    const half = tip.offsetWidth / 2 + 2;
    tip.style.left = `${Math.max(half, Math.min(r.width - half, x(i)))}px`;
  }
  const leave = () => { tip.hidden = true; draw(); };
  canvas.addEventListener('pointermove', (e) => pick(e.clientX));
  canvas.addEventListener('pointerdown', (e) => pick(e.clientX));
  canvas.addEventListener('pointerleave', leave);
  canvas.addEventListener('pointercancel', leave);

  const ro = new ResizeObserver(() => draw());
  ro.observe(canvas);
  const mo = new MutationObserver(() => draw());
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-us', 'data-kr'] });

  const pushDraw = throttle(() => { if (tip.hidden) draw(); }, 250);
  return {
    set(d: SparkData) { data = { ...d, px: d.px.slice() }; draw(); },
    redraw: () => draw(),
    data: () => data,
    dispose: () => { ro.disconnect(); mo.disconnect(); cancelAnimationFrame(raf); pushDraw.cancel(); },
    /** 등락 방향(등락 숫자와 같은 move().dir). 바뀔 때만 다음 프레임에 한 번 그린다(같은 틱의 push가 먼저 그리면 생략) */
    tone(d: Dir) {
      if (d === dir) return;
      dir = d;
      if (!raf && data.px.length > 1) raf = requestAnimationFrame(() => { raf = 0; if (tip.hidden) draw(); });
    },
    has: () => data.px.length > 1,
    /** 최신 가격 반영: 마지막 구간이 지났으면 점을 추가하고, 아니면 마지막 점을 갱신 */
    push(t: number, p: number) {
      if (!data.px.length) return;
      const idx = Math.floor((t - data.t0) / data.step);
      // 캐시된 캔들 이후 비어 있는 구간은 마지막 값으로 채워 시간축을 유지한다(점이 너무 많아지지 않게 상한 1000)
      const last = data.px[data.px.length - 1];
      while (data.px.length - 1 < idx - 1 && data.px.length < 1000) data.px.push(last);
      if (idx > data.px.length - 1) data.px.push(p);
      else data.px[data.px.length - 1] = p;
      pushDraw(); // 차트는 체결마다가 아니라 최대 250ms에 한 번(숫자·등락은 rAF 즉시, stock.ts)
    },
  };
}
