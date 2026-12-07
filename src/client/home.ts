// 홈: 장 상태 두 칸 · 지수 타일 · 관심종목(56px 스파크라인) · 주말에 많이 움직인 종목. 실시간 구독은 보이는 행만(약 20개 이내).
import { marketStatus, isWeekendGap, untilText, basisWord } from '../lib/market-session';
import { lastClose } from '../lib/market';
import { LEVERAGED_RE } from '../config';
import { iconHtml } from '../lib/icon-color';
import { onPage, bag } from './page';
import { readHv, startRows, type Hv } from './rows';
import { markArrOnce } from './store';
import { fetchBase } from './base';
import { lang as getLang } from './state';

onPage('home', () => {
  const b = bag();
  const lang = getLang(), ko = lang === 'ko';
  const hv = readHv() as Hv;

  // ── 장 상태(1번 함수 문구). 한국 평일 08:00~09:00은 "한국장 개장 전 · 09:00까지 n분"(앰버 점)
  function status() {
    const now = Date.now();
    for (const m of ['US', 'KR'] as const) {
      const box = document.getElementById(`mb-${m}`);
      if (!box) continue;
      const s = marketStatus(m, now, lang);
      let text = s.label, soon = false;
      if (m === 'KR' && ko) {
        const reg = s.day.segs.find((x) => x.name === 'regular');
        if (reg && now < reg.start && reg.start - now <= 3_600_000) {
          soon = true;
          const p = new Date(reg.start + 9 * 3_600_000);
          text = `한국장 개장 전 · ${String(p.getUTCHours()).padStart(2, '0')}:${String(p.getUTCMinutes()).padStart(2, '0')}까지 ${untilText(reg.start - now)}`;
        }
      }
      box.classList.toggle('on', s.open && !soon);
      box.classList.toggle('soon', soon);
      const st = box.querySelector('.mb-s')!;
      if (st.textContent !== text) st.textContent = text;
    }
  }
  status();
  b.interval(status, 15_000);

  // ── 실시간 행(지수 타일·관심종목·움직임 목록)
  const rows = startRows(hv, () => document.querySelectorAll<HTMLElement>('#home .ix-i[data-t], #wl .wr[data-t], #mv .wr[data-t]'));
  b.add(rows.dispose);
  // 56px 스파크라인(캔들 요청 코드)은 첫 가격 뒤 유휴 시간에 불러온다
  let spark: { observe(): void; dispose(): void } | null = null;
  let gone = false;
  b.add(() => { gone = true; spark?.dispose(); });
  const idle = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 2500 }) : setTimeout(f, 800));
  idle(() => import('./wl-spark').then((m) => {
    if (gone) return;
    spark = m.startWlSpark((t) => {
      const r = hv.q[t];
      if (!r || !r[5]) return null;
      const i = r[5].indexOf(':');
      return { v: { ex: r[5].slice(0, i) as 'hl' | 'bn', sym: r[5].slice(i + 1) }, baseTs: r[4], base: rows.base(t) };
    });
  }));
  const rerender = () => { (window as any).__wgRenderWL?.(); rows.rescan(); spark?.observe(); if (editing) document.getElementById('wl')?.classList.add('edit'); };
  b.on(document, 'wg:watch', rerender);

  // ── 관심종목 편집: "편집" → 길게 눌러(모바일)·끌어(데스크톱) 순서 변경, − 로 삭제. 편집 코드는 누를 때 불러온다
  let editing = false;
  const edBtn = document.getElementById('wledit');
  if (edBtn) b.on(edBtn, 'click', () => {
    editing = !editing;
    edBtn.setAttribute('aria-pressed', String(editing));
    edBtn.textContent = editing ? (ko ? '완료' : 'Done') : (ko ? '편집' : 'Edit');
    import('./wl-edit').then((m) => (editing ? m.startEdit(document.getElementById('wl')!) : m.stopEdit()));
  });
  b.add(() => { if (editing) import('./wl-edit').then((m) => m.stopEdit()); });

  // ── 주말에 많이 움직인 종목: Binance !markPrice@arr@1s를 한 번 받아 계산하고 즉시 해제(이후 5개만 개별 구독)
  const mvH = document.getElementById('h-mv');
  const weekend = isWeekendGap(Date.now());
  if (mvH) mvH.textContent = weekend ? (ko ? '주말에 많이 움직인 종목' : 'Biggest weekend movers') : (ko ? '최근 많이 움직인 종목' : 'Recent movers');
  const note = document.getElementById('mvnote');
  if (note && ko) note.textContent = `레버리지·인버스 ETF 제외 · ${basisWord(lastClose('US', Date.now()).date, Date.now(), 'ko')} 대비`;
  let ranked: { t: string; c: number }[] = [];
  let dirSel: 'up' | 'down' = 'up';
  const wld = JSON.parse(document.getElementById('wld')!.textContent!) as Record<string, any[]>;
  function renderMv() {
    const ul = document.getElementById('mv');
    if (!ul || !ranked.length) return;
    const xs = (dirSel === 'up' ? ranked.filter((x) => x.c > 0) : [...ranked].reverse().filter((x) => x.c < 0)).slice(0, 5);
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    ul.innerHTML = xs.map(({ t }) => {
      const x = wld[t];
      return `<li class="wr m-${x[1]}" data-t="${t}"><a class="wr-a" href="/${lang}/stock/${t}"${x[5] ? ` data-h="${x[5]}"` : ''}>${iconHtml(t, !!x[4], 36)}<span class="wr-n"><b>${esc(x[0])}</b><small>${t}</small></span><span class="wr-p"><span class="px sk"><span class="c-usd">${x[6]}</span><span class="c-krw">${x[7]}</span></span><span class="chg sk">▲0.00%</span></span></a></li>`;
    }).join('') || `<li class="wr"><span class="wr-a" style="color:var(--mu)">${ko ? '해당 종목이 없어요' : 'None'}</span></li>`;
    rows.rescan();
  }
  b.on(document, 'click', ((e: Event) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('button[data-mv]');
    if (!btn) return;
    dirSel = btn.dataset.mv as 'up' | 'down';
    document.querySelectorAll('button[data-mv]').forEach((x) => x.setAttribute('aria-pressed', String(x === btn)));
    renderMv();
  }) as EventListener);
  fetchBase().then(() => markArrOnce()).then((arr) => {
    if (!arr) { const ul = document.getElementById('mv'); if (ul) ul.innerHTML = `<li class="wr"><span class="wr-a" style="color:var(--mu)">${ko ? '지금은 불러올 수 없어요' : 'Unavailable right now'}</span></li>`; return; }
    const mark = new Map(arr.map((x) => [x.s, x.p]));
    const out: { t: string; c: number }[] = [];
    for (const [t, r] of Object.entries(hv.q)) {
      if (r[2] === 'index' || r[8] || LEVERAGED_RE.test(r[0])) continue; // 지수·레버리지·인버스 제외
      const bn = [r[5], ...r[6].split(',')].find((x) => x.startsWith('bn:'));
      const base = rows.base(t);
      const p = bn ? mark.get(bn.slice(3)) : undefined;
      if (!p || !base) continue;
      out.push({ t, c: p / base - 1 });
    }
    ranked = out.sort((a, z) => z.c - a.c);
    renderMv();
  });

  return () => b.dispose();
});
