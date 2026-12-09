// 정확도 페이지: /api/accuracy → 현재 기준 요약 + 종목별 + 주차별(이전 기준 기록은 구분 표시)
import { API_BASE } from '../config';
import { onPage } from './page';
import { lang as getLang } from './state';

interface Row { t: string; mkt: string; date: string; base: number | null; est: number; open: number; basis?: string }
interface Sum { n: number; mae: number; hit: number; nDir?: number }

onPage('accpage', () => {
  const ko = getLang() === 'ko';
  const names = JSON.parse(document.getElementById('acc-names')!.textContent!) as Record<string, string>;
  const root = document.getElementById('acc-root')!;
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const p2 = (r: number) => `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r * 100).toFixed(2)}%`;
  const num = (v: number) => (v >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : v.toFixed(v < 1 ? 4 : 2));
  const trial = (r: Row) => r.basis === 'day';
  fetch(`${API_BASE}/accuracy`, { signal: AbortSignal.timeout(6000) })
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { overall: Sum; recent4w?: Record<'KR' | 'US' | 'index', Sum>; trial?: Sum; tickers: Record<string, Sum>; rows: Row[] } | null) => {
      if (!d) return;
      // 최근 4주 평균 오차(한국·미국·지수). 3건 미만이면 "집계 중"
      const r4 = document.getElementById('acc-4w');
      if (r4) {
        const lab = { KR: ko ? '한국' : 'Korea', US: ko ? '미국' : 'US', index: ko ? '지수' : 'Indices' } as const;
        r4.innerHTML = (['KR', 'US', 'index'] as const).map((g) => {
          const s = d.recent4w?.[g];
          return `<li><b>${lab[g]}</b> ${s && s.n >= 3 ? `±${(s.mae * 100).toFixed(2)}% <small>(${s.n}${ko ? '건' : ''})</small>` : (ko ? '집계 중' : 'Collecting')}</li>`;
        }).join('');
      }
      if (!d.rows?.length) return;
      const o = d.overall;
      let h = o.n ? `<p><b>${ko ? '전체' : 'Overall'}</b>: ${ko ? '평균 차이' : 'MAE'} ±${(o.mae * 100).toFixed(2)}% · ${ko ? '방향 일치' : 'direction'} ${o.hit}/${o.nDir ?? o.n} (${o.n}${ko ? '건' : ''})</p>` : '';
      if (d.trial?.n) h += `<p class="note">${ko ? '주간거래 시작 직후(10:05) 시험 기록 · 평균에서 제외' : 'Day-session trial records (excluded)'}: ±${(d.trial.mae * 100).toFixed(2)}% (${d.trial.n}${ko ? '건' : ''})</p>`;
      const sum = Object.entries(d.tickers).sort((a, z) => z[1].n - a[1].n || a[1].mae - z[1].mae);
      if (sum.length) {
        h += `<h2>${ko ? '종목별' : 'By ticker'}</h2><div class="ex-w card"><table class="ex num"><thead><tr><th>${ko ? '종목' : 'Ticker'}</th><th>${ko ? '횟수' : 'N'}</th><th>${ko ? '평균 차이' : 'MAE'}</th><th>${ko ? '방향 일치' : 'Dir.'}</th></tr></thead><tbody>`;
        for (const [t, s] of sum) h += `<tr id="${esc(t)}"><td><a href="/${ko ? 'ko' : 'en'}/stock/${esc(t)}">${esc(names[t] ?? t)}</a> <small>${esc(t)}</small></td><td>${s.n}</td><td>±${(s.mae * 100).toFixed(2)}%</td><td>${s.hit}/${s.nDir ?? s.n}</td></tr>`;
        h += '</tbody></table></div>';
      }
      const byDate = new Map<string, Row[]>();
      for (const r of d.rows) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
      for (const [date, rows] of byDate) {
        h += `<h2>${esc(date)}</h2><div class="ex-w card"><table class="ex num"><thead><tr><th>${ko ? '종목' : 'Ticker'}</th><th>${ko ? '기준가' : 'Base'}</th><th>${ko ? '주말 선물가' : 'Weekend'}</th><th>${ko ? '비교값' : 'Ref.'}</th><th>${ko ? '차이' : 'Error'}</th></tr></thead><tbody>`;
        for (const r of rows) h += `<tr><td>${esc(names[r.t] ?? r.t)}${trial(r) ? ` <small>${ko ? '10:05 시험·평균 제외' : 'trial, excluded'}</small>` : ''}</td><td>${r.base ? num(r.base) : '—'}</td><td>${num(r.est)}</td><td>${num(r.open)}</td><td>${p2(r.est / r.open - 1)}</td></tr>`;
        h += '</tbody></table></div>';
      }
      root.innerHTML = h;
      if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
    })
    .catch(() => {});
});
