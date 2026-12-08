// 관리 화면(/admin/live): /api/admin/live를 5초마다(탭이 보일 때만) 받아 그린다. 종목 경로는 종목명으로(/search-index.json).
interface Live {
  ready: boolean; now?: number; top?: [string, number][]; peak?: { n: number; ts: number };
  refs?: Record<string, number>; hist: [number, number][];
}
const root = document.getElementById('ad')!;
const D = root.dataset;
const C = JSON.parse(document.getElementById('ac')!.textContent!) as { ref: Record<string, string>; page: Record<string, string> };
const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const hm = (ts: number) => { const d = new Date(ts + 9 * 3_600_000); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };

let names = new Map<string, string>();
fetch('/search-index.json').then((r) => r.json()).then((xs: { t: string; ko?: string; en?: string }[]) => { names = new Map(xs.map((x) => [x.t, x.ko || x.en || x.t])); }).catch(() => {});
function pageName(p: string) {
  if (C.page[p]) return C.page[p];
  const m = p.match(/^\/(ko|en)\/stock\/([A-Za-z0-9.]+)$/);
  if (m) return `${names.get(m[2].toUpperCase()) ?? m[2]}${m[1] === 'en' ? ' (영문)' : ''}`;
  return p;
}

function draw(x: Live) {
  const msg = $('msg');
  if (!x.ready) { msg.textContent = D.wait!; msg.hidden = false; $('dot').classList.add('off'); }
  else { msg.hidden = true; $('dot').classList.remove('off'); }
  $('n').textContent = x.ready ? String(x.now ?? 0) : '—';
  $('pk').textContent = x.ready ? `${x.peak?.n ?? 0}${D.unit}` : '—';
  $('pkt').textContent = x.ready && x.peak?.n ? hm(x.peak.ts) : '';
  const top = x.top ?? [];
  $('top').innerHTML = top.length ? top.map(([p, n]) => `<li><b>${esc(pageName(p))}</b><span class="num">${n}${D.unit}</span></li>`).join('') : `<li><span>${D.none}</span></li>`;
  const refs = Object.entries(x.refs ?? {}).filter(([, n]) => n > 0).sort((a, z) => z[1] - a[1]);
  const tot = refs.reduce((s, [, n]) => s + n, 0);
  $('refs').innerHTML = tot ? refs.map(([k, n]) => {
    const pc = Math.round((n / tot) * 100);
    return `<li><div class="row2"><b>${esc(C.ref[k] ?? k)}</b><span class="num">${pc}% · ${n}</span></div><div class="bar"><i style="width:${pc}%"></i></div></li>`;
  }).join('') : `<li><span>${D.none}</span></li>`;
  // 최근 24시간(5분 단위 288칸). 빈 칸은 0이 아니라 끊김으로 둔다
  const now = Date.now(), t0 = now - 86_400_000;
  const max = Math.max(1, ...x.hist.map((h) => h[1]));
  let d = '', pen = false, last = -1;
  for (const [ts, n] of x.hist) {
    const i = Math.round((ts - t0) / 300_000);
    if (i < 0 || i > 288) continue;
    const y = (96 - (n / max) * 88 - 4).toFixed(1);
    d += `${pen && i - last <= 2 ? 'L' : 'M'}${i} ${y}`;
    pen = true; last = i;
  }
  $('g').innerHTML = d ? `<path d="${d}" fill="none" stroke="var(--live)" stroke-width="2" vector-effect="non-scaling-stroke"/>` : '';
  $('gmax').textContent = x.hist.length ? `최고 ${max}${D.unit}` : '';
}

let t = 0;
async function tick() {
  clearTimeout(t);
  if (document.hidden) return;
  try {
    const r = await fetch('/api/admin/live', { cache: 'no-store', credentials: 'same-origin' });
    if (!r.ok) throw new Error(String(r.status));
    draw((await r.json()) as Live);
  } catch {
    const msg = $('msg'); msg.textContent = D.err!; msg.hidden = false; $('dot').classList.add('off');
  }
  t = window.setTimeout(tick, 5000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
tick();
