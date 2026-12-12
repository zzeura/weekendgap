// 관리 화면 "이용 패턴" 카드(/admin/live 전용). 오늘 = /admin/api/live의 visits.u(admin-live.ts 'wg:live', 5초마다),
// 지난 날 = /admin/api/visits의 날짜별 u + 많이 본 종목(pop_daily)·못 찾은 검색어(search_miss) 상위 10(admin-visits.ts 'wg:days', 1분마다).
// 숫자는 모두 합계(방문 하나 단위 숫자를 날짜별로 더한 것). 형식은 src/lib/usage.ts. 보고된 방문 30회 미만이면 "표본이 적어 참고만"
import { sumU, emptyU, type UsageAgg } from '../lib/usage';
import { topN, ratio } from '../lib/visit-view';
import { tickName, namesReady } from './admin-names';

const U = JSON.parse(document.getElementById('auc')!.textContent!) as {
  unit: string; none: string; n: string; few: string; dwBands: string[]; pgBands: string[]; ddBands: string[]; kind: Record<string, string>; srch: string;
};
const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
const li = (k: string, v: string) => `<li><b>${esc(k)}</b><span class="num">${esc(v)}</span></li>`;
const bar = (k: string, n: number, tot: number, unit = '') => { const p = Math.round((n / tot) * 100); return `<li><div class="adm-row"><b>${esc(k)}</b><span class="num">${p}% · ${n}${esc(unit)}</span></div><div class="adm-bar"><i style="width:${p}%"></i></div></li>`; };
const bands = (names: string[], ns: number[], unit = '') => { const tot = ns.reduce((a, b) => a + b, 0); return tot ? names.map((n, i) => bar(n, ns[i] ?? 0, tot, unit)).join('') : li(U.none, ''); };
const list = (xs: [string, number][], name: (k: string) => string = (k) => k) => (xs.length ? xs.map(([k, n]) => li(name(k), `${n}`)).join('') : li(U.none, ''));

type Top = { d1: [string, number][]; d7: [string, number][] };
let today: (UsageAgg & { day?: string }) | null = null, todayDay = '';
let days: { day: string; u?: UsageAgg }[] = [];
let pop: Top = { d1: [], d7: [] }, miss: Top = { d1: [], d7: [] };
let span: 'd1' | 'd7' = 'd1';

function draw() {
  // 최근 7일 = 오늘(실시간) + D1의 지난 6일
  const from = new Date(Date.parse(`${todayDay || new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10)}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
  const u = span === 'd1' ? today ?? emptyU() : sumU([today ?? undefined, ...days.filter((d) => d.day >= from && d.day !== todayDay).map((d) => d.u)]);
  $('usn').textContent = U.n.replace('{n}', String(u.n)) + (u.n < 30 ? ` · ${U.few}` : '');
  $('usn').classList.toggle('warn', u.n < 30);
  $('u-dw').innerHTML = bands(U.dwBands, u.dw, U.unit);
  $('u-pg').innerHTML = bands(U.pgBands, u.pg, U.unit);
  const k = topN(u.k, 10), kt = k.reduce((a, [, n]) => a + n, 0);
  $('u-k').innerHTML = kt ? k.map(([x, n]) => bar(U.kind[x] ?? x, n, kt, U.unit)).join('') : li(U.none, '');
  const tr = topN(u.tr, 10);
  $('u-tr').innerHTML = tr.length ? tr.map(([x, n]) => { const [a, b] = x.split('>'); return li(`${U.kind[a] ?? a} → ${U.kind[b] ?? b}`, `${n}`); }).join('') : li(U.none, '');
  $('u-s').innerHTML = li(U.srch, `${pct(ratio(u.s, u.n))} · ${u.s}/${u.n}`);
  $('u-dd').innerHTML = bands(U.ddBands, u.dd);
  $('u-pop').innerHTML = list(pop[span], tickName);
  $('u-st').innerHTML = list(topN(u.st, 10), tickName);
  $('u-miss').innerHTML = list(miss[span]);
}

$('useg').addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('button[data-sp]');
  if (!b) return;
  span = b.dataset.sp as 'd1' | 'd7';
  $('useg').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  draw();
});
addEventListener('wg:live', (e) => {
  const v = (e as CustomEvent).detail?.visits as { day?: string; u?: UsageAgg } | undefined;
  if (!v) return;
  today = v.u ?? emptyU(); todayDay = v.day ?? todayDay;
  draw();
});
addEventListener('wg:days', (e) => {
  const j = (e as CustomEvent).detail as { days?: { day: string; u?: UsageAgg }[]; pop?: Top; miss?: Top };
  days = j.days ?? []; pop = j.pop ?? pop; miss = j.miss ?? miss;
  draw();
});
namesReady.then(draw);
