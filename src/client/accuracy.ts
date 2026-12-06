// 적중률 페이지: /api/accuracy를 받아 종목별 요약과 주차별 기록을 그린다.
// 컨테이너는 최소 높이를 확보해 두어 표가 들어와도 아래 요소가 밀리지 않는다.
import { API_BASE } from '../config';
import { lang as getLang } from './state';

interface Row { t: string; mkt: string; date: string; base: number | null; est: number; open: number }
interface Sum { n: number; mae: number; hit: number; nDir?: number }
const lang = getLang();
const ko = lang === 'ko';
const names = JSON.parse(document.getElementById('acc-names')!.textContent!) as Record<string, string>;
const root = document.getElementById('acc-root')!;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const p2 = (r: number) => `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r * 100).toFixed(2)}%`;
const num = (v: number) => (v >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : v.toFixed(v < 1 ? 4 : 2));

fetch(`${API_BASE}/accuracy`, { signal: AbortSignal.timeout(6000) })
  .then((r) => (r.ok ? r.json() : null))
  .then((d: { overall: Sum; tickers: Record<string, Sum>; rows: Row[] } | null) => {
    if (!d || !d.rows?.length) return;
    const o = d.overall;
    const sum = Object.entries(d.tickers).sort((a, b) => b[1].n - a[1].n || a[1].mae - b[1].mae);
    const byDate = new Map<string, Row[]>();
    for (const r of d.rows) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
    let html = `<p><b>${ko ? '전체' : 'Overall'}</b>: ${ko ? '평균 절대오차' : 'MAE'} ±${(o.mae * 100).toFixed(2)}% · ${ko ? '방향 적중' : 'direction'} ${o.hit}/${o.nDir ?? o.n} (${o.n}${ko ? '건' : ' records'})</p>`;
    html += `<h2>${ko ? '종목별' : 'By ticker'}</h2><div class="ex-w card"><table class="ex num"><thead><tr><th>${ko ? '종목' : 'Ticker'}</th><th>${ko ? '횟수' : 'N'}</th><th>${ko ? '평균 절대오차' : 'MAE'}</th><th>${ko ? '방향 적중' : 'Direction'}</th></tr></thead><tbody>`;
    for (const [t, s] of sum) {
      html += `<tr id="${esc(t)}"><td><a href="/${lang}/stock/${esc(t)}">${esc(names[t] ?? t)}</a> <small>${esc(t)}</small></td><td>${s.n}</td><td>±${(s.mae * 100).toFixed(2)}%</td><td>${s.hit}/${s.nDir ?? s.n}</td></tr>`;
    }
    html += '</tbody></table></div>';
    for (const [date, rows] of byDate) {
      html += `<h2>${esc(date)}</h2><div class="ex-w card"><table class="ex num"><thead><tr><th>${ko ? '종목' : 'Ticker'}</th><th>${ko ? '기준가' : 'Base'}</th><th>${ko ? '예상가' : 'Est.'}</th><th>${ko ? '시초가' : 'Open'}</th><th>${ko ? '오차' : 'Error'}</th></tr></thead><tbody>`;
      for (const r of rows) {
        html += `<tr><td>${esc(names[r.t] ?? r.t)}</td><td>${r.base ? num(r.base) : '—'}</td><td>${num(r.est)}</td><td>${num(r.open)}</td><td>${p2(r.est / r.open - 1)}</td></tr>`;
      }
      html += '</tbody></table></div>';
    }
    root.innerHTML = html;
    if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  })
  .catch(() => {});
