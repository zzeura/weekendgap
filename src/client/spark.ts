// 스파크라인: 라이브러리 없이 canvas로 그린다. 기준가는 점선, 터치/호버 시 해당 시점 가격 표시.
export interface SparkData { t0: number; step: number; px: number[] }

export interface SparkOpts {
  canvas: HTMLCanvasElement;
  tip: HTMLElement;
  base: number | null;
  label: (t: number, px: number) => string;
}

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function sparkline(o: SparkOpts) {
  const { canvas, tip } = o;
  const ctx = canvas.getContext('2d');
  let data: SparkData = { t0: 0, step: 1, px: [] };
  let geo = { w: 0, h: 0, x: (_i: number) => 0, y: (_p: number) => 0 };

  function draw(hover = -1) {
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const px = data.px;
    if (px.length < 2) return;
    const vals = o.base ? [...px, o.base] : px;
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = (hi - lo) * 0.12 || hi * 0.002;
    lo -= pad; hi += pad;
    const n = px.length - 1;
    const x = (i: number) => (i / n) * (w - 2) + 1;
    const y = (p: number) => h - 4 - ((p - lo) / (hi - lo)) * (h - 8);
    geo = { w, h, x, y };

    const last = px[px.length - 1];
    const color = o.base === null || last === o.base ? css('--mu') : last > o.base ? css('--up') : css('--down');

    if (o.base) {
      ctx.save();
      ctx.strokeStyle = css('--fa');
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(y(o.base)) + 0.5);
      ctx.lineTo(w, Math.round(y(o.base)) + 0.5);
      ctx.stroke();
      ctx.restore();
    }

    ctx.beginPath();
    px.forEach((p, i) => (i ? ctx.lineTo(x(i), y(p)) : ctx.moveTo(x(i), y(p))));
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.stroke();

    // 옅은 채우기
    ctx.lineTo(x(n), h);
    ctx.lineTo(x(0), h);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, color + '33');
    g.addColorStop(1, color + '00');
    ctx.fillStyle = g;
    ctx.fill();

    const i = hover >= 0 ? hover : n;
    ctx.beginPath();
    ctx.arc(x(i), y(px[i]), 3.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    if (hover >= 0) {
      ctx.strokeStyle = css('--fa');
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x(i)) + 0.5, 0);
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
    tip.textContent = o.label(data.t0 + i * data.step, data.px[i]);
    tip.hidden = false;
    const tx = geo.x(i) + 12; // 패딩 보정
    const half = tip.offsetWidth / 2 + 4;
    tip.style.left = `${Math.max(half, Math.min(r.width + 24 - half, tx))}px`;
  }
  const leave = () => { tip.hidden = true; draw(); };
  canvas.addEventListener('pointermove', (e) => pick(e.clientX));
  canvas.addEventListener('pointerdown', (e) => pick(e.clientX));
  canvas.addEventListener('pointerleave', leave);
  canvas.addEventListener('pointercancel', leave);

  new ResizeObserver(() => draw()).observe(canvas);
  new MutationObserver(() => draw()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-ud'] });

  return {
    set(d: SparkData) { data = { ...d, px: d.px.slice() }; draw(); },
    /** 최신 가격 반영: 마지막 구간이 지났으면 점을 추가하고, 아니면 마지막 점을 갱신 */
    push(t: number, p: number) {
      if (!data.px.length) return;
      const idx = Math.floor((t - data.t0) / data.step);
      if (idx > data.px.length - 1) data.px.push(p);
      else data.px[data.px.length - 1] = p;
      if (tip.hidden) draw();
    },
  };
}
