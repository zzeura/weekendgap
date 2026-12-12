// 홈 "주말에 많이 움직인 종목"(동적 import: 본장이 닫힌 주말·휴장일에만 불러온다).
// 페이지 첫 값용 REST 최근 체결가(store seedBn, 전 종목 1회 · 탭당 60초 캐시)와 기준가로 순위를 매기고, 상위 5개만 행으로 구독(rows).
// 따로 소켓·요청을 더 쓰지 않는다. 5초 안에 결과가 없으면 섹션 전체를 숨긴다(오류 문구 없음)
import { basisWord } from '../lib/market-session';
import { lastClose } from '../lib/market';
import { LEVERAGED_RE } from '../config';
import { iconHtml } from '../lib/icon-color';
import { seedBn } from './store';
import { watchlist } from './prefs';
import type { Hv } from './rows';

interface Rows { ready: Promise<void>; base(t: string): number | null; rescan(): void }

export function startMovers(hv: Hv, rows: Rows, lang: 'ko' | 'en'): () => void {
  const ko = lang === 'ko';
  const mvSec = document.getElementById('mvsec')!;
  const note = document.getElementById('mvnote');
  if (note && ko) note.textContent = `레버리지·인버스 ETF 제외 · ${basisWord(lastClose('US', Date.now()).date, Date.now(), 'ko')} 대비`;
  let ranked: { t: string; c: number }[] = [];
  let dirSel: 'up' | 'down' = 'up';
  const wld = JSON.parse(document.getElementById('wld')!.textContent!) as Record<string, any[]>;
  const esc = (v: string) => v.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  function renderMv() {
    const ul = document.getElementById('mv');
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
  // 후보: 바이낸스 계약이 있고 레버리지·인버스·지수가 아닌 종목
  const cand = new Map<string, string>();
  for (const [t, r] of Object.entries(hv.q)) {
    if (r[2] === 'index' || r[8] || LEVERAGED_RE.test(r[0])) continue;
    const bn = [r[5], ...r[6].split(',')].find((x) => x.startsWith('bn:'));
    if (bn) cand.set(t, bn.slice(3));
  }
  const hide = () => { if (!ranked.length) mvSec.hidden = true; };
  const hideT = window.setTimeout(hide, 5000);
  let alive = true;
  Promise.all([rows.ready, seedBn()]).then(([, last]) => {
    if (!alive) return;
    if (!last) return hide();
    const out: { t: string; c: number }[] = [];
    for (const [t, sym] of cand) {
      const p = last.get(sym)?.[0], base = rows.base(t);
      if (p && base) out.push({ t, c: p / base - 1 });
    }
    ranked = out.sort((a, z) => z.c - a.c);
    if (!ranked.length) return hide();
    clearTimeout(hideT);
    renderMv();
  });
  return () => { alive = false; clearTimeout(hideT); document.removeEventListener('click', onClick); };
}
