// 관리 화면 방문 카드(/admin/live 전용). 오늘 합계 = /admin/api/live의 visits(admin-live.ts가 'wg:live' 이벤트로 넘김, 5초마다),
// 지난 날짜 = /admin/api/visits(D1 visit_daily, 1분마다), 데이터 상태 = /admin/build-status.json(빌드 때 생성, 한 번).
// "이 기기 집계 제외" 스위치(기본 켬): 켜면 이 브라우저를 내부로 표시(쿠키 + localStorage, ?wg_internal=1과 같음), 끄면 해제.
// 켜져 있으면 소급 제외: 이 브라우저가 오늘 내부가 아닌 상태로 보낸 방문 요약(localStorage wg:vlog, src/client/presence.ts가 남김)을
// /admin/api/retract(Access 인증)로 한 번 보내 오늘 합계에서 빼고 기록을 비운다(그날은 다시 보내지 않음). ?wg_internal=1만으로는 소급하지 않는다(누구나 쓸 수 있는 주소)
// 맨 위 한 줄: 이 기기가 지금 집계에서 빠지는지(쿠키·localStorage 기준), 방금 소급했으면 뺀 방문 수
import { macStale } from '../lib/mac-stale';
import { todayCard, freqBands, returnBands, topN, weekday, ratio, type Agg } from '../lib/visit-view';
import { tickName, namesReady } from './admin-names';

const V = JSON.parse(document.getElementById('avc')!.textContent!) as {
  unit: string; none: string; vsY: string; freqBands: string[]; retBands: string[]; kindName: Record<string, string>; ref: Record<string, string>;
  th30: string[]; defFreq: string; exToday: string; exBot: string; devOn: string; devOff: string; retracted: string; vlog: string; ils: string; ion: string; ioff: string; dataUniverse: string; dataSnap: string; dataRefresh: string; dataBn: string; dataMacUs: string; dataMacKr: string; dataMacFmt: string; dataPartial: string; dataNone: string;
};
const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
const sign = (n: number | null) => (n === null ? '' : `${n >= 0 ? '+' : ''}${n}`);
const kstNow = () => new Date(Date.now() + 9 * 3_600_000);
const WD = ['일', '월', '화', '수', '목', '금', '토'];

// ── 이 기기 집계 제외(기본 켬). 끈 상태만 기억(wg:adm-excl = '0')
const SW = 'wg:adm-excl';
const sw = $('exsw') as HTMLInputElement;
function applySw(on: boolean) {
  try {
    // 값은 src/lib/internal.ts(페이지 JSON으로 받음: 공개 페이지 번들과 청크를 나누지 않게)
    if (on) { localStorage.setItem(V.ils, '1'); localStorage.removeItem(SW); document.cookie = V.ion; }
    else { localStorage.removeItem(V.ils); localStorage.setItem(SW, '0'); document.cookie = V.ioff; }
  } catch { /* 저장소 불가 */ }
}
/** 지금 이 기기가 집계에서 빠지는지(src/lib/internal.ts isInternal과 같은 규칙) */
function devState() {
  let ls: string | null = null;
  try { ls = localStorage.getItem(V.ils); } catch { /* 저장소 불가 */ }
  const on = ls === '1' || /(?:^|;\s*)wg_internal=1(?:;|$)/.test(document.cookie);
  const el = $('devst');
  el.textContent = on ? V.devOn : V.devOff;
  el.classList.toggle('inc', !on);
}
/** 소급 제외(스위치가 켜져 있을 때, 하루 한 번). 실패(인증·네트워크·서버)면 기록을 남겨 다음에 다시 */
let retrying = false;
function retractToday() {
  if (retrying) return;
  const kd = kstNow().toISOString().slice(0, 10);
  let log: { d?: string; id?: string; v?: unknown[]; pr?: unknown[]; u?: unknown[]; x?: 1 } | null = null;
  try { log = JSON.parse(localStorage.getItem(V.vlog) ?? 'null'); } catch { /* 깨진 값 */ }
  if (!log || log.d !== kd || log.x || typeof log.id !== 'string' || !(log.v?.length || log.pr?.length || log.u?.length)) return;
  retrying = true;
  const done = () => { try { localStorage.setItem(V.vlog, JSON.stringify({ d: log!.d, id: log!.id, v: [], pr: [], x: 1 })); } catch { /* 저장소 불가 */ } };
  fetch('/admin/api/retract', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: log.id, d: log.d, v: log.v ?? [], pr: log.pr ?? [], u: log.u ?? [] }) })
    .then(async (r) => {
      const j = (await r.json().catch(() => null)) as { ok?: boolean; n?: number } | null;
      // 409 = 이미 뺌, 400 = 날짜가 바뀌었거나 값이 틀림(다시 보내도 같음) → 기록을 비운다. 404(인증)·5xx는 남겨 둔다
      if (r.ok || r.status === 409 || r.status === 400) done();
      if (r.ok && j?.ok) { const m = $('retr'); m.textContent = V.retracted.replace('{n}', String(j.n ?? 0)); m.hidden = false; }
    })
    .catch(() => { /* 다음에 */ })
    .finally(() => { retrying = false; });
}
let swOn = true;
try { swOn = localStorage.getItem(SW) !== '0'; } catch { /* 기본 켬 */ }
sw.checked = swOn;
applySw(swOn);
devState();
if (swOn) retractToday();
sw.addEventListener('change', () => { applySw(sw.checked); devState(); if (sw.checked) retractToday(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) devState(); });

// ── 그리기
let days: Agg[] = [];
let today: Agg | null = null;
const li = (k: string, v: string) => `<li><b>${esc(k)}</b><span class="num">${esc(v)}</span></li>`;
const bandList = (names: string[], ns: number[]) => { const tot = ns.reduce((a, b) => a + b, 0); return tot ? names.map((n, i) => li(n, `${ns[i]}${V.unit} · ${pct(ratio(ns[i], tot))}`)).join('') : li(V.none, ''); };

function draw() {
  const t = today;
  if (!t) return;
  const h = kstNow().getUTCHours();
  const yDay = new Date(Date.parse(`${t.day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const y = days.find((d) => d.day === yDay) ?? null;
  const c = todayCard(t, y, h);
  const kp = $('vkp').querySelectorAll('b');
  const vals = [`${c.visitors}`, `${c.visits}`, c.avg === null ? '—' : c.avg.toFixed(1), pct(c.newRate)];
  const ds = [c.dVisitors, c.dVisits, null, null];
  kp.forEach((b, i) => { b.classList.remove('sk'); b.innerHTML = `${vals[i]}${ds[i] !== null ? `<i>${esc(V.vsY)} ${sign(ds[i])}</i>` : ''}`; });
  $('vex').textContent = [t.ex ? V.exToday.replace('{n}', String(t.ex)) : '', t.bot ? V.exBot.replace('{n}', String(t.bot)) : ''].filter(Boolean).join(' · ');
  $('vfq').innerHTML = bandList(V.freqBands, freqBands(t));
  $('vfqd').textContent = V.defFreq.replace('{u}', String(t.unm));
  $('vrt').innerHTML = bandList(V.retBands, returnBands(t));
  const mx = Math.max(1, ...t.hv);
  $('vhb').innerHTML = t.hv.map((n, i) => `<i style="height:${Math.max(2, (n / mx) * 100)}%" title="${i}시 ${n}"></i>`).join('');
  const kinds = topN(t.kinds, 10), kt = kinds.reduce((a, [, n]) => a + n, 0);
  $('vkd').innerHTML = kt ? kinds.map(([k, n]) => li(V.kindName[k] ?? k, `${pct(ratio(n, kt))} · ${n}`)).join('') : li(V.none, '');
  const tk = topN(t.tick, 20);
  $('vtk').innerHTML = tk.length ? tk.map(([k, n]) => li(tickName(k), `${n}`)).join('') : '';
  const refs = topN(t.refs, 10), rt = refs.reduce((a, [, n]) => a + n, 0);
  $('vrf').innerHTML = rt ? refs.map(([k, n]) => { const p = Math.round((n / rt) * 100); return `<li><div class="adm-row"><b>${esc(V.ref[k] ?? k)}</b><span class="num">${p}% · ${n}</span></div><div class="adm-bar"><i style="width:${p}%"></i></div></li>`; }).join('') : li(V.none, '');
  // 최근 7일 요일별(오늘 포함), 최근 30일 표(최신 먼저)
  const all = [...days.filter((d) => d.day !== t.day), t].sort((a, b) => a.day.localeCompare(b.day));
  const wk = all.slice(-7);
  $('vwk').innerHTML = `<tr><th>요일</th><th>${esc(V.th30[1])}</th><th>${esc(V.th30[2])}</th></tr>` + wk.map((d) => { const w = weekday(d.day); return `<tr class="${w === 0 || w === 6 ? 'we' : ''}"><td>${d.day.slice(5)} ${WD[w]}</td><td>${d.visitors}</td><td>${d.visits}</td></tr>`; }).join('');
  $('v30').innerHTML = `<tr>${V.th30.map((x) => `<th>${esc(x)}</th>`).join('')}</tr>` + all.slice(-30).reverse().map((d) => `<tr><td>${d.day.slice(5)}</td><td>${d.visitors}</td><td>${d.visits}</td><td>${d.visitors ? (d.visits / d.visitors).toFixed(1) : '—'}</td><td>${pct(ratio(d.r5, d.meas))}</td></tr>`).join('');
}

namesReady.then(draw);
addEventListener('wg:live', (e) => { const x = (e as CustomEvent).detail as { visits?: Agg }; if (x?.visits) { today = x.visits; draw(); } });

let vt = 0;
async function loadDays() {
  clearTimeout(vt);
  if (document.hidden) return;
  try {
    const r = await fetch('/admin/api/visits', { cache: 'no-store', credentials: 'same-origin' });
    if (r.ok) { const j = (await r.json()) as { days: Agg[] }; days = j.days ?? []; draw(); dispatchEvent(new CustomEvent('wg:days', { detail: j })); } // 이용 패턴 카드(admin-usage.ts)도 같은 응답
  } catch { /* 다음에 */ }
  vt = window.setTimeout(loadDays, 60_000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadDays(); });
loadDays();

// ── 데이터 상태(빌드 때 기록). 마지막 자동 갱신이 2일, 바이낸스 목록 확인(맥 예약 작업)이 3일 넘게 지났으면 경고 색.
//    미국 기준가 계산(맥): 직전 미국 마감 4시간 뒤에도 그 마감 값이 배포에 없으면 경고 색(src/lib/mac-stale.ts). 한국은 표시만
interface St { mode?: string; universe?: number | null; partial?: string[]; universeDate?: string | null; snapshotTs?: number | null; bnChecked?: string | null; macBase?: Record<string, { close?: number; date?: string; n?: number }>; macUsCloses?: number[]; refresh?: { date?: string; partial?: string[] } | null }
fetch('/admin/build-status.json', { cache: 'no-store', credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((s: St | null) => {
  const fmt = (ts: number) => { const d = new Date(ts + 9 * 3_600_000); return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}`; };
  const rd = s?.refresh?.date ?? null;
  const old = rd ? (Date.now() - Date.parse(`${rd}T00:00:00Z`)) / 86_400_000 > 2 : true;
  const bn = s?.bnChecked ? Date.parse(s.bnChecked) : NaN;
  const bnOld = !(Date.now() - bn <= 3 * 86_400_000); // 기록 없음(NaN)도 경고
  const mu = s?.macBase?.US;
  const macTx = (m?: { date?: string; n?: number }) => (m?.date ? V.dataMacFmt.replace('{d}', m.date).replace('{n}', String(m.n ?? 0)) : V.dataNone);
  const part = [...(s?.partial ?? []), ...(s?.refresh?.partial ?? [])];
  $('vds').innerHTML = [
    li(V.dataUniverse, s?.universeDate ?? V.dataNone),
    li(V.dataSnap, s?.snapshotTs ? fmt(s.snapshotTs) : V.dataNone),
    `<li><b>${esc(V.dataBn)}</b><span class="num${bnOld ? ' warn' : ''}">${esc(bn ? fmt(bn) : V.dataNone)}</span></li>`,
    `<li><b>${esc(V.dataMacUs)}</b><span class="num${macStale(mu, s?.macUsCloses, Date.now()) ? ' warn' : ''}">${esc(macTx(mu))}</span></li>`,
    li(V.dataMacKr, macTx(s?.macBase?.KR)),
    // GitHub Actions refresh-symbols가 끝까지 돈 마지막 날짜(UTC, data/refresh-status.json). 맥 예약 작업은 이 값을 바꾸지 않는다(위 바이낸스·기준가 줄)
    `<li><b>${esc(V.dataRefresh)}</b><span class="num${old ? ' warn' : ''}">${esc(rd ?? V.dataNone)}</span></li>`,
    ...(part.length ? [li(V.dataPartial, [...new Set(part)].join(', '))] : []),
  ].join('');
}).catch(() => { $('vds').innerHTML = li(V.dataNone, ''); });
