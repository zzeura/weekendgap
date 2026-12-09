// 관리 화면(/admin/live): /api/admin/live를 5초마다(탭이 보일 때만) 받아 그린다. 종목 경로는 종목명으로(/search-index.json).
// 상태: 첫 응답 전 스켈레톤 → 숫자(0이면 "0명") / 실패면 숫자 자리에 "불러오지 못했어요 (원인)".
// 최근 5분 추이: 이 화면이 받은 '지금 접속' 값(5초 간격, 최대 60개)을 메모리에만 둔다(저장 안 함).
interface Live {
  ready: boolean; now?: number; top?: [string, number][]; peak?: { n: number; ts: number };
  refs?: Record<string, number>; hist: [number, number][]; reason?: string; status?: number;
}
const root = document.getElementById('adm')!;
const D = root.dataset;
const C = JSON.parse(document.getElementById('ac')!.textContent!) as { ref: Record<string, string>; page: Record<string, string>; why: Record<string, string> };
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
const why = (k: string, status?: number) => (k === 'http' && status ? `${C.why.http} ${status}` : C.why[k] ?? k);

const recent: [number, number][] = [];
function drawRecent() {
  const t0 = Date.now() - 300_000;
  while (recent.length && recent[0][0] < t0) recent.shift();
  const max = Math.max(1, ...recent.map((r) => r[1]));
  const d = recent.map(([ts, n], i) => `${i ? 'L' : 'M'}${((ts - t0) / 5000).toFixed(1)} ${(38 - (n / max) * 34).toFixed(1)}`).join('');
  $('g5').innerHTML = recent.length > 1 ? `<path d="${d}" fill="none" stroke="var(--live)" stroke-width="2" vector-effect="non-scaling-stroke"/>` : '';
  $('l5').textContent = recent.length ? `${D.recent} · 최고 ${Math.max(...recent.map((r) => r[1]))}${D.unit}` : D.recent!;
}

function fail(reason: string) {
  const nw = $('nw');
  nw.classList.remove('sk'); nw.classList.add('adm-e');
  $('dot').classList.add('off');
  $('n').textContent = `${D.err} (${reason})`;
}

function draw(x: Live) {
  if (!x.ready) fail(why(x.reason ?? 'do', x.status));
  else {
    const nw = $('nw'); nw.classList.remove('sk', 'adm-e');
    $('dot').classList.remove('off');
    $('n').textContent = `${x.now ?? 0}${D.unit}`;
    recent.push([Date.now(), x.now ?? 0]);
  }
  drawRecent();
  $('pk').textContent = x.ready ? `${x.peak?.n ?? 0}${D.unit}` : '—';
  $('pkt').textContent = x.ready && x.peak?.n ? hm(x.peak.ts) : '';
  const top = x.top ?? [];
  $('top').innerHTML = top.length ? top.map(([p, n]) => `<li><b>${esc(pageName(p))}</b><span class="num">${n}${D.unit}</span></li>`).join('') : `<li><span>${D.none}</span></li>`;
  const refs = Object.entries(x.refs ?? {}).filter(([, n]) => n > 0).sort((a, z) => z[1] - a[1]);
  const tot = refs.reduce((s, [, n]) => s + n, 0);
  $('refs').innerHTML = tot ? refs.map(([k, n]) => {
    const pc = Math.round((n / tot) * 100);
    return `<li><div class="adm-row"><b>${esc(C.ref[k] ?? k)}</b><span class="num">${pc}% · ${n}</span></div><div class="adm-bar"><i style="width:${pc}%"></i></div></li>`;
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
  let r: Response | null = null;
  try { r = await fetch('/api/admin/live', { cache: 'no-store', credentials: 'same-origin' }); } catch { fail(C.why.net); }
  if (r) {
    if (!r.ok) fail(why('http', r.status));
    else {
      let x: Live | null = null;
      try { x = (await r.json()) as Live; } catch { fail(C.why.json); }
      if (x) draw(x);
    }
  }
  t = window.setTimeout(tick, 5000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
tick();
