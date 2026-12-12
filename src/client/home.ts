// 홈: 소개 한 줄 · 장 상태 한 줄 · 지수 타일 · 종목 탭 [관심 | 최근 | 인기] · 많이 움직인 종목. 실시간 구독은 보이는 행만(약 20개 이내).
// 탭 규칙은 src/lib/watchlist.ts(wlView)와 같고, 첫 페인트 전 그리기는 HomePage.astro 인라인 스크립트(window.__wgRenderWL)가 한다.
// 첫 가격과 무관한 코드(움직인 종목·편집·스파크라인·기준가 계산·진단)는 동적 import.
import { marketStatus, isWeekendGap, untilText } from '../lib/market-session';
import { lastClose } from '../lib/market';
import { onPage, bag, lazyStart } from './page';
import { watchlist, set, syncStars } from './prefs';
import * as clock from './clock';
import { readHv, startRows, type Hv } from './rows';
import { lang as getLang } from './state';
import type { Dir } from '../lib/format';

type Tab = 'w' | 'r' | 'p';

onPage('home', () => {
  const b = bag();
  const lang = getLang(), ko = lang === 'ko';
  const hv = readHv() as Hv;
  const $ = (id: string) => document.getElementById(id);
  const w = window as any;
  let gone = false;
  b.add(() => { gone = true; });
  const idle = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 2500 }) : setTimeout(f, 800));

  // ── 장 상태 한 줄: "● 미국 주간거래 중 · ● 한국 정규장". 한국 평일 개장 1시간 전부터 "한국장 개장 전 · 09:00까지 n분"(앰버 점)
  function status() {
    const now = Date.now();
    for (const m of ['US', 'KR'] as const) {
      const box = $(`mb-${m}`);
      if (!box) continue;
      const s = marketStatus(m, now, lang);
      let text = s.label.replace(' · ', ' '), soon = false;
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
  b.add(clock.minute(status));

  // ── 첫 방문 소개 한 줄: 닫으면 다시 안 보임
  const ix = $('introx');
  if (ix) b.on(ix, 'click', () => { set('wg:intro', 1); const i = $('intro'); if (i) i.hidden = true; });

  // ── 실시간 행(지수 타일·종목 탭·움직임 목록)
  const rows = startRows(hv, () => document.querySelectorAll<HTMLElement>('#home .ix-i[data-t], #wl:not([hidden]) .wr[data-t], #pop:not([hidden]) .wr[data-t], #mv .wr[data-t]'));
  b.add(rows.dispose);
  let spark: { observe(): void; dispose(): void; tone(t: string, d: Dir): void } | null = null;
  b.add(() => spark?.dispose());
  b.add(rows.onTone((t, d) => spark?.tone(t, d))); // 스파크라인 색 = 행 등락 숫자 색
  // 스파크라인 청크를 못 받으면 빈 틀(반짝임)을 같은 크기로 숨기고(spFail), 화면으로 돌아올 때 다시 시도(lazyStart)
  let spFail = false;
  const spHide = (on: boolean) => document.querySelectorAll<HTMLElement>('.wsp.sk').forEach((e) => { e.style.visibility = on ? 'hidden' : ''; });
  lazyStart(b, () => new Promise<void>((res) => idle(res)).then(() => import('./wl-spark')).then((m) => {
    if (gone || spark) return;
    spark = m.startWlSpark((t) => {
      const r = hv.q[t];
      if (!r || !r[5]) return null;
      const i = r[5].indexOf(':');
      return { v: { ex: r[5].slice(0, i) as 'hl' | 'bn', sym: r[5].slice(i + 1) }, baseTs: lastClose(r[1], Date.now()).close, base: rows.base(t), dir: rows.dir(t) };
    });
    if (spFail) { spFail = false; spHide(false); }
  }), () => { spFail = true; spHide(true); }, 8000);

  // ── 탭: 지금 보이는 탭은 메모리로 유지(☆를 눌러도 그대로), 사용자가 고른 탭만 'wg:tab'에 기억
  let tab: Tab = w.__wgTab ?? 'p';
  let editing = false;
  const render = (next?: Tab | null) => {
    tab = w.__wgRenderWL?.(next === null ? null : next ?? tab) ?? tab;
    if (editing) $('wl')?.classList.add('edit');
    syncStars(); // 다시 그린 줄의 별 aria-pressed를 관심 여부에 맞춤(색은 <head> 관심 별 스타일이 이미 맞춤)
    rows.rescan(); spark?.observe(); fitRows(); fillBases();
    if (spFail) spHide(true);
  };
  b.on($('tabs')!, 'click', (e) => {
    const t = (e.target as Element).closest<HTMLElement>('[data-tab]')?.dataset.tab as Tab | undefined;
    if (!t || t === tab) return;
    if (editing) setEditing(false);
    set('wg:tab', t);
    render(t);
  });
  // 관심 추가·삭제(☆, 다른 페이지 포함): 보던 탭 그대로 다시 그린다. 편집 중 마지막 종목을 지우면 편집 종료 + 자동 탭(→ 최근·인기)
  b.on(document, 'wg:watch', () => {
    if (editing && !watchlist().length) { setEditing(false); try { localStorage.removeItem('wg:tab'); } catch { /* 무시 */ } render(null); return; }
    if (tab === 'w') render();
  });

  // ── 편집(관심 탭에만): 길게 눌러(모바일)·끌어(데스크톱) 순서 변경, − 로 삭제. 편집 코드는 누를 때 불러온다
  const edBtn = $('wledit');
  function setEditing(on: boolean) {
    editing = on && tab === 'w' && watchlist().length > 0;
    if (edBtn) { edBtn.setAttribute('aria-pressed', String(editing)); edBtn.textContent = (editing ? edBtn.dataset.done : edBtn.dataset.edit) ?? ''; }
    if (!editing) $('wl')?.classList.remove('edit');
    import('./wl-edit').then((m) => (editing ? m.startEdit($('wl')!) : m.stopEdit()));
  }
  if (edBtn) b.on(edBtn, 'click', () => setEditing(!editing));
  b.add(() => { if (editing) import('./wl-edit').then((m) => m.stopEdit()); });

  // ── 목록 폭 맞추기(목록 전체에 같이 적용, 행마다 다르게 하지 않는다). 가격 칸 폭·스파크라인 세로 정렬은 CSS(subgrid)가 맡는다.
  //    1) 한 행이라도 "TICKER · 기준 값"이 말줄임되면 목록 전체에서 기준가를 빼고 티커만(.nob)
  //    2) 그래도 이름 칸이 80px(화면 375px 이하는 64px) 미만이거나 가격이 밀리면 스파크라인을 목록 전체에서 숨김(.nosp). 이름 b가 먼저 말줄임된다(CSS)
  //    다시 재는 때: 목록 크기 변화, 목록 교체(render), 통화 전환, 기준가 글자 변화, 이름 칸 폭 변화(가격 자릿수가 늘어 가격 열이 넓어질 때 등). 값마다 재지 않는다
  let fitRaf = 0;
  const narrow = matchMedia('(max-width:375px)');
  const nameEl = new Map<string, Element>();
  function fitRows() {
    cancelAnimationFrame(fitRaf);
    fitRaf = requestAnimationFrame(() => {
      for (const id of ['wl', 'pop']) {
        const ul = $(id);
        if (!ul || ul.hidden) continue;
        ul.classList.remove('nosp', 'nob');
        const li = [...ul.querySelectorAll<HTMLElement>('.wr')];
        if (li.some((x) => { const s = x.querySelector('.wr-n small'); return !!s && s.scrollWidth > s.clientWidth + 0.5; })) ul.classList.add('nob');
        const nameMin = narrow.matches ? 64 : 80; // 375px 이하는 스파크라인 48px·기준 64px(global.css 같은 미디어 쿼리)
        const tight = li.some((x) => {
          const n = x.querySelector<HTMLElement>('.wr-n'), p = x.querySelector('.wr-p'), a = x.querySelector('.wr-a');
          return !!n && !!p && !!a && (n.clientWidth - (parseFloat(getComputedStyle(n).paddingRight) || 0) < nameMin || p.getBoundingClientRect().right > a.getBoundingClientRect().right + 1);
        });
        if (tight) ul.classList.add('nosp');
        // 이름 칸 폭 감시(첫 행 하나: subgrid라 모든 행이 같은 폭). 같은 요소면 다시 등록하지 않는다(등록 직후 알림으로 도는 것 방지)
        const n0 = li[0]?.querySelector('.wr-n');
        if (n0 && nameEl.get(id) !== n0) { const o = nameEl.get(id); if (o) ro.unobserve(o); nameEl.set(id, n0); ro.observe(n0); }
      }
    });
  }
  const ro = new ResizeObserver(fitRows);
  const box = $('wlbox');
  if (box) ro.observe(box);
  fitRows();
  b.on(document, 'wg:cur', fitRows);
  b.add(rows.onBase(fitRows));
  b.add(() => { ro.disconnect(); cancelAnimationFrame(fitRaf); });

  // ── 기준가: 서버 값·이 브라우저 캐시가 없는 행(지수 타일 포함)만 직접 계산(첫 실시간 가격 표시 뒤 유휴 시간에). 마감이 지나면 다시
  //    인기 탭(8줄)은 화면 근처(rows.nearby, 위아래 한 화면)에 들어온 행만: 스크롤이 멈추면 다시 훑는다
  const baseTickers = () => {
    const nb = new Set(rows.nearby()), q = (s: string) => [...document.querySelectorAll<HTMLElement>(s)].map((e) => e.dataset.t!);
    return [...q('#home .ix-i[data-t], #wl:not([hidden]) .wr[data-t]'), ...q('#pop:not([hidden]) .wr[data-t]').filter((t) => nb.has(t))];
  };
  let primed = false, est: { kick(): void } | null = null, kt = 0;
  function fillBases() {
    if (!primed) return;
    idle(() => {
      if (gone || !baseTickers().some((t) => rows.base(t) === null)) return;
      import('./wl-base').then((m) => { est = m.startWlBase(hv.q, baseTickers, rows, () => !gone); });
    });
  }
  b.on(window, 'scroll', () => { clearTimeout(kt); kt = window.setTimeout(() => (est ? est.kick() : fillBases()), 400); });
  b.add(() => clearTimeout(kt));
  Promise.all([rows.ready, rows.firstShown]).then(() => { primed = true; fillBases(); });
  b.add(rows.onClose(fillBases));

  // ── 지수 타일 아래 상승·하락 수(진입 시점, 새 요청 없음): 첫 가격과 무관해 따로 불러온다(src/client/home-sum.ts)
  const sm = $('ixs');
  //    못 불러오면 6초 뒤 종목 수만(home-sum의 실패 표시와 같음), 화면 복귀 때 다시 시도(lazyStart)
  if (sm) {
    let on = false;
    lazyStart(b, () => import('./home-sum').then((m) => { if (!gone && !on) { on = true; b.add(m.startSum(sm, hv, rows)); } }), () => {
      const x = sm.firstElementChild;
      if (x?.classList.contains('sk')) { x.textContent = sm.dataset.n ?? ''; x.classList.remove('sk'); sm.removeAttribute('aria-busy'); }
    }, 6000);
  }

  // ── 많이 움직인 종목(언제나. 제목은 주말 구간이면 "주말에…", 아니면 "지금…"): 첫 가격과 무관해 따로 불러온다.
  //    순위 값은 요약 줄과 같은 첫 값 REST(seedBn, 페이지당 1회·60초 캐시)를 같이 쓴다(평일에도 호출 수 그대로)
  //    못 불러오면(배포 직후 옛 청크 404 — 2026-12-12 빈 틀 5줄에서 멈춤 재현) 5초 뒤 같은 높이 안에서 "잠시 후 다시 보여 드려요"(home-mv의 실패 표시와 같음),
  //    화면으로 돌아올 때 다시 시도(lazyStart). 늦게라도 시작하면 startMovers가 그 높이 그대로 채운다
  const mvSec = $('mvsec');
  if (mvSec) {
    let on = false;
    lazyStart(b, () => import('./home-mv').then((m) => { if (!gone && !on) { on = true; b.add(m.startMovers(hv, rows, lang, isWeekendGap(Date.now()))); } }), () => {
      const ul = $('mv');
      if (!ul || ul.querySelector('.wr[data-t]')) return;
      ul.style.minHeight = `${ul.offsetHeight}px`;
      const li = document.createElement('li'), sp = document.createElement('span');
      li.className = 'wr'; sp.className = 'wr-a'; sp.style.color = 'var(--mu)'; sp.textContent = mvSec.dataset.wait ?? '';
      li.append(sp); ul.replaceChildren(li);
    });
  }

  // ── 진단 모드(?debug=1)
  if (new URLSearchParams(location.search).get('debug') === '1') {
    Promise.all([import('./debug'), import('./base')]).then(([m, x]) => x.fetchBase().then((r) => { if (!gone) b.add(m.startDebug(() => ({ fx: r?.fx ?? null, base: null, lastAt: 0 }))); }));
  }

  return () => b.dispose();
});
