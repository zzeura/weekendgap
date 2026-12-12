// 홈 "많이 움직인 종목"(동적 import, 언제나 보임). 제목: 주말 구간(isWeekendGap)이면 "주말에 많이 움직인 종목", 아니면 "지금 많이 움직인 종목".
// 페이지 첫 값용 REST 최근 체결가(store seedBn, 전 종목 1회 · 탭당 60초 캐시 — 요약 줄 home-sum.ts와 같은 요청)와 기준가로 순위를 매기고,
// 상위 5개만 행으로 구독(rows). 따로 소켓·요청을 더 쓰지 않는다.
// 5초 안에 순위를 못 만들면(첫 값 실패·기준가 없음) 섹션을 없애지 않고 목록 높이를 그대로 둔 채 "잠시 후 다시 보여 드려요" 한 줄(세로 이동 없음).
// 그 뒤 값이 오면(늦게 도착, 또는 숨김 복귀 등으로 다른 곳이 첫 값을 다시 받음 — 여기서 요청하지 않음) 다시 채운다.
// 설명 줄 기준: 후보 종목들의 직전 마감 날짜(시장별 lastClose)가 모두 같으면 "금요일 종가 대비"(basisWord), 다르면 "직전 종가 대비"
import { basisWord } from '../lib/market-session';
import { lastClose } from '../lib/market';
import { LEVERAGED_RE } from '../config';
import { iconHtml } from '../lib/icon-color';
import { seedBn, seedHeld } from './store';
import { watchlist } from './prefs';
import type { Hv } from './rows';

interface Rows { ready: Promise<void>; base(t: string): number | null; rescan(): void }

export function startMovers(hv: Hv, rows: Rows, lang: 'ko' | 'en', weekend: boolean): () => void {
  const ko = lang === 'ko';
  const mvSec = document.getElementById('mvsec')!;
  const D = mvSec.dataset;
  const h2 = document.getElementById('h-mv');
  const title = (weekend ? D.we : D.now) ?? '';
  if (h2 && h2.textContent !== title) h2.textContent = title;
  // 후보: 바이낸스 계약이 있고 레버리지·인버스·지수가 아닌 종목
  const cand = new Map<string, string>();
  const mkts = new Set<string>();
  for (const [t, r] of Object.entries(hv.q)) {
    if (r[2] === 'index' || r[8] || LEVERAGED_RE.test(r[0])) continue;
    const bn = [r[5], ...r[6].split(',')].find((x) => x.startsWith('bn:'));
    if (bn) { cand.set(t, bn.slice(3)); mkts.add(r[1]); }
  }
  const note = document.getElementById('mvnote');
  if (note) {
    const now = Date.now(), dates = new Set([...mkts].map((m) => lastClose(m as 'US' | 'KR', now).date));
    const b = dates.size === 1 ? basisWord([...dates][0], now, lang) : D.prev ?? '';
    note.textContent = `${D.ex} · ${(D.vs ?? '{b}').replace('{b}', b)}`;
  }
  let ranked: { t: string; c: number }[] = [];
  let dirSel: 'up' | 'down' = 'up';
  const wld = JSON.parse(document.getElementById('wld')!.textContent!) as Record<string, any[]>;
  const esc = (v: string) => v.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const ul = document.getElementById('mv');
  // 목록 높이 고정(빈 틀 5줄 높이): 실패 문구·줄 수가 적을 때도 아래 내용이 올라오지 않게
  if (ul) ul.style.minHeight = `${ul.offsetHeight}px`;
  function renderMv() {
    if (!ul || !ranked.length) return;
    const xs = (dirSel === 'up' ? ranked.filter((x) => x.c > 0) : [...ranked].reverse().filter((x) => x.c < 0)).slice(0, 5);
    const w = new Set(watchlist()), ADD = ko ? '관심종목에 추가' : 'Add to watchlist';
    // 별 = 다른 목록과 같은 관심 별(누르기는 common.ts가 문서 전체에서 처리, 채운 모양은 <head> 스타일)
    ul.innerHTML = xs.map(({ t }) => {
      const x = wld[t];
      return `<li class="wr m-${x[1]}" data-t="${t}"><a class="wr-a" href="/${lang}/stock/${t}"${x[5] ? ` data-h="${x[5]}"` : ''}>${iconHtml(t, !!x[4], 36)}<span class="wr-n"><b>${esc(x[0])}</b><small>${t}</small></span><span class="wr-p"><span class="px sk"><span class="c-usd">${x[6]}</span><span class="c-krw">${x[7]}</span></span><span class="chg sk">▲0.00%</span></span></a><button class="star" type="button" data-t="${t}" aria-pressed="${w.has(t)}" aria-label="${ADD}: ${esc(x[0])}"></button></li>`;
    }).join('') || `<li class="wr"><span class="wr-a" style="color:var(--mu)">${ko ? '해당 종목이 없어요' : 'None'}</span></li>`;
    rows.rescan();
  }
  const onClick = (e: Event) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('button[data-mv]');
    if (!btn) return;
    dirSel = btn.dataset.mv as 'up' | 'down';
    document.querySelectorAll('button[data-mv]').forEach((x) => x.setAttribute('aria-pressed', String(x === btn)));
    renderMv();
  };
  document.addEventListener('click', onClick);
  let alive = true, waiting = false;
  const wait = () => {
    if (!alive || ranked.length || waiting || !ul) return;
    waiting = true;
    ul.innerHTML = `<li class="wr"><span class="wr-a" style="color:var(--mu)">${esc(D.wait ?? '')}</span></li>`;
  };
  const waitT = window.setTimeout(wait, 5000);
  let tried: Promise<unknown> | null = null;
  const rank = (sp: Promise<Awaited<ReturnType<typeof seedBn>>>) => {
    tried = sp;
    Promise.all([rows.ready, sp]).then(([, last]) => {
      if (!alive || ranked.length) return;
      if (!last) return wait();
      const out: { t: string; c: number }[] = [];
      for (const [t, sym] of cand) {
        const p = last.get(sym)?.[0], base = rows.base(t);
        if (p && base) out.push({ t, c: p / base - 1 });
      }
      if (!out.length) return wait();
      ranked = out.sort((a, z) => z.c - a.c);
      waiting = false;
      clearTimeout(waitT);
      renderMv();
    });
  };
  rank(seedBn());
  // 실패 뒤: 화면으로 돌아올 때 다른 곳(목록 행 보정)이 첫 값을 새로 받았으면 그 결과로 다시 시도(여기서는 요청하지 않음)
  let vt = 0;
  const onVis = () => {
    clearTimeout(vt);
    if (document.hidden || ranked.length) return;
    vt = window.setTimeout(() => { const s = seedHeld(); if (alive && !ranked.length && s && s !== tried) rank(s); }, 2000);
  };
  document.addEventListener('visibilitychange', onVis);
  return () => { alive = false; clearTimeout(waitT); clearTimeout(vt); document.removeEventListener('click', onClick); document.removeEventListener('visibilitychange', onVis); };
}
