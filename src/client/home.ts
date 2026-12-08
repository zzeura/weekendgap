// 홈: 장 상태 두 칸 · 지수 타일 · 관심종목(56px 스파크라인) · 주말에 많이 움직인 종목. 실시간 구독은 보이는 행만(약 20개 이내).
import { marketStatus, isWeekendGap, untilText, basisWord } from '../lib/market-session';
import { lastClose } from '../lib/market';
import { LEVERAGED_RE } from '../config';
import { iconHtml } from '../lib/icon-color';
import { onPage, bag } from './page';
import { watchlist, toggleWatch } from './prefs';
import * as clock from './clock';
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
      if (box.classList.contains('on') !== (s.open && !soon)) box.classList.toggle('on', s.open && !soon);
      if (box.classList.contains('soon') !== soon) box.classList.toggle('soon', soon);
      const st = box.querySelector('.mb-s')!;
      if (st.textContent !== text) st.textContent = text;
    }
  }
  status();
  b.add(clock.minute(status)); // 분 경계에 맞춘 공용 타이머(숨김 중 멈춤)

  // ── 실시간 행(지수 타일·관심종목·움직임 목록)
  const rows = startRows(hv, () => document.querySelectorAll<HTMLElement>('#home .ix-i[data-t], #wl .wr[data-t], #rec .wr[data-t], #mv .wr[data-t]'));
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
      return { v: { ex: r[5].slice(0, i) as 'hl' | 'bn', sym: r[5].slice(i + 1) }, baseTs: lastClose(r[1], Date.now()).close, base: rows.base(t) };
    });
  }));
  const rerender = () => {
    (window as any).__wgRenderWL?.();
    rows.rescan(); spark?.observe();
    // 편집 중 마지막 종목을 지웠으면 편집을 끝낸다(추천은 편집 대상이 아님)
    if (editing && !watchlist().length) setEditing(false);
    else if (editing) document.getElementById('wl')?.classList.add('edit');
    observeRows();
  };
  b.on(document, 'wg:watch', rerender);

  // 추천 행의 +: 관심종목에 추가(페이지 이동 없음). 추천 4개 중 누른 종목만 저장된다
  b.on(document, 'click', ((e: Event) => {
    const add = (e.target as Element).closest<HTMLButtonElement>('#rec [data-add]');
    if (!add) return;
    e.preventDefault();
    if (!watchlist().includes(add.dataset.add!)) toggleWatch(add.dataset.add!);
  }) as EventListener);

  // ── 행 폭 우선순위: 가격·등락% > "TICKER · 기준 값" > 이름 > 스파크라인. CSS로 이름이 먼저 말줄임되고 스파크라인은 40px까지 준다.
  //    그래도 겹치면 스파크라인을 숨긴다(.nosp). 폭·글자가 바뀔 때마다(ResizeObserver) 다시 계산
  let fitRaf = 0;
  function fitRows() {
    cancelAnimationFrame(fitRaf);
    fitRaf = requestAnimationFrame(() => {
      document.querySelectorAll<HTMLElement>('#wl .wr, #rec .wr').forEach((li) => {
        li.classList.remove('nosp', 'nosm');
        const a = li.querySelector('.wr-a'), sm = li.querySelector('.wr-n small'), sp = li.querySelector('.wsp'), p = li.querySelector('.wr-p');
        if (!a || !sm || !sp || !p) return;
        // 가격 칸이 행 밖으로 밀리거나 스파크라인이 글자와 겹치면 → 스파크라인 숨김
        const over = () => p.getBoundingClientRect().right > a.getBoundingClientRect().right - 2;
        const z = sp.getBoundingClientRect();
        if (z.width < 39.5 || sm.getBoundingClientRect().right + 8 > z.left || z.right + 8 > p.getBoundingClientRect().left || over()) li.classList.add('nosp');
        // 그래도 가격이 밀리면 "TICKER · 기준 값"도 말줄임(가격·등락%가 최우선)
        if (over()) li.classList.add('nosm');
      });
    });
  }
  // 목록 폭·"기준 값" 글자 폭·가격 칸 폭이 바뀔 때만 다시 계산(가격 틱마다가 아니라 크기가 바뀔 때)
  const ro = new ResizeObserver(fitRows);
  function observeRows() {
    ro.disconnect();
    ['wl', 'rec'].forEach((id) => { const el = document.getElementById(id); if (el) ro.observe(el); });
    document.querySelectorAll('#wl .wr-n small, #rec .wr-n small, #wl .wr-p, #rec .wr-p').forEach((x) => ro.observe(x));
  }
  observeRows();
  b.add(() => { ro.disconnect(); cancelAnimationFrame(fitRaf); });

  // ── 관심종목 행 기준가: 서버 값·이 브라우저 캐시가 없는 행만 직접 계산(첫 실시간 가격 표시 뒤 유휴 시간에, 코드는 동적 import)
  //    지수 타일도 같은 방식(HL 1분봉)으로 채운다. 마감이 지나 기준가가 바뀌면(rows.onClose) 다시
  const wlTickers = () => [...document.querySelectorAll<HTMLElement>('#home .ix-i[data-t], #wl .wr[data-t], #rec .wr[data-t]')].map((e) => e.dataset.t!);
  const fillBases = () => idle(() => {
    if (gone || !wlTickers().some((t) => rows.base(t) === null)) return;
    import('./wl-base').then((m) => m.startWlBase(hv.q, wlTickers, rows, () => !gone));
  });
  Promise.all([rows.ready, rows.firstShown]).then(fillBases);
  b.add(rows.onClose(fillBases));

  // ── 진단 모드(?debug=1): 환율·연결 스트림(동적 import)
  if (new URLSearchParams(location.search).get('debug') === '1') {
    Promise.all([import('./debug'), fetchBase()]).then(([m, x]) => { if (!gone) b.add(m.startDebug(() => ({ fx: x?.fx ?? null, base: null, lastAt: 0 }))); });
  }

  // ── 관심종목 편집: "편집" → 길게 눌러(모바일)·끌어(데스크톱) 순서 변경, − 로 삭제. 편집 코드는 누를 때 불러온다
  let editing = false;
  const edBtn = document.getElementById('wledit');
  function setEditing(on: boolean) {
    editing = on && watchlist().length > 0; // 저장된 관심종목에만
    if (edBtn) {
      edBtn.setAttribute('aria-pressed', String(editing));
      edBtn.textContent = editing ? (ko ? '완료' : 'Done') : (ko ? '편집' : 'Edit');
    }
    if (!editing) document.getElementById('wl')?.classList.remove('edit');
    import('./wl-edit').then((m) => (editing ? m.startEdit(document.getElementById('wl')!) : m.stopEdit()));
  }
  if (edBtn) b.on(edBtn, 'click', () => setEditing(!editing));
  b.add(() => { if (editing) import('./wl-edit').then((m) => m.stopEdit()); });

  // ── 주말에 많이 움직인 종목: 본장이 닫힌 주말·휴장일에만. Binance !markPrice@arr@1s 스냅샷(나눠 오는 메시지를 모아 합침)으로
  //    계산하고 즉시 해제, 이후 상위 5개만 개별 구독. 5초 안에 결과가 없으면 섹션 전체를 숨긴다(오류 문구 없음)
  const mvSec = document.getElementById('mvsec');
  const showMv = isWeekendGap(Date.now());
  if (mvSec) mvSec.hidden = !showMv;
  const note = document.getElementById('mvnote');
  if (note && ko) note.textContent = `레버리지·인버스 ETF 제외 · ${basisWord(lastClose('US', Date.now()).date, Date.now(), 'ko')} 대비`;
  let ranked: { t: string; c: number }[] = [];
  let dirSel: 'up' | 'down' = 'up';
  const wld = JSON.parse(document.getElementById('wld')!.textContent!) as Record<string, any[]>;
  function renderMv() {
    const ul = document.getElementById('mv');
    if (!ul || !ranked.length) return;
    const xs = (dirSel === 'up' ? ranked.filter((x) => x.c > 0) : [...ranked].reverse().filter((x) => x.c < 0)).slice(0, 5);
    const esc = (v: string) => v.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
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
  if (showMv && mvSec) {
    // 후보: 바이낸스 계약이 있고 레버리지·인버스·지수가 아닌 종목
    const cand = new Map<string, string>();
    for (const [t, r] of Object.entries(hv.q)) {
      if (r[2] === 'index' || r[8] || LEVERAGED_RE.test(r[0])) continue;
      const bn = [r[5], ...r[6].split(',')].find((x) => x.startsWith('bn:'));
      if (bn) cand.set(t, bn.slice(3));
    }
    const hide = () => { if (!ranked.length) mvSec.hidden = true; };
    const hideT = window.setTimeout(hide, 5000);
    b.add(() => clearTimeout(hideT));
    Promise.all([rows.ready, markArrOnce(new Set(cand.values()), 4800)]).then(([, mark]) => {
      if (!mark) return hide();
      const out: { t: string; c: number }[] = [];
      for (const [t, sym] of cand) {
        const p = mark.get(sym), base = rows.base(t);
        if (p && base) out.push({ t, c: p / base - 1 });
      }
      ranked = out.sort((a, z) => z.c - a.c);
      if (!ranked.length) return hide();
      clearTimeout(hideT);
      renderMv();
    });
  }

  return () => b.dispose();
});
