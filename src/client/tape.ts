// 종목 상세 "실시간 거래" 카드(첫 가격과 무관 → stock.ts가 첫 가격 뒤 동적 import).
//  - 메인 거래소 한 곳만(거래소 섞지 않음). Binance: 체결 = 상세가 이미 구독 중인 aggTrade + 진입 REST aggTrades 100건(seed24.ts seedLast),
//    호가 = /public <sym>@bookTicker(호가가 바뀔 때만 옴) + 호가 구독을 시작할 때(진입·화면 이탈 뒤 복귀·숨김 복귀·재연결) REST bookTicker 1회(book-seed.ts).
//    REST·스트림 중 거래소 시각이 더 늦은 값만 표시. Hyperliquid: trades + 호가(l2Book 첫 값 → bbo, store.ts. REST 없음).
//    체결 버퍼·집계·같은 순간 체결 합치기 규칙은 src/lib/tape.ts
//  - 체결 구독은 카드가 있는 동안, 호가 구독은 카드가 화면 근처일 때만(벗어나고 10초 지나면 호가는 비운다)
//  - 호가 줄: 카드 시작 3초 안에 호가를 한 번도 못 받으면 줄 자리를 접는다(빈 구멍 대신). 한 번 받은 뒤에는 접지 않고, 비운 동안은 스켈레톤
//  - 화면 갱신은 250ms로 묶는다(체결마다 DOM을 건드리지 않음). 숨김 탭은 스토어가 구독을 해제하고, 보이면 기존 복귀 보정(REST)이 체결 묶음을 다시 넣는다
//  - 놓친 사이(숨김 복귀·재연결) 뒤 Binance는 보정 묶음이 올 때까지(최대 3초, src/lib/tape.ts hold) 집계 줄을 스켈레톤으로(단정 문구 "체결 없음" 금지)
//  - 체결 줄 색(한국식, src/lib/tape.ts rowTone): 가격 칸 = 기준가 대비(큰 가격과 같은 moveOf, 표시값 기준) 높으면 빨강·낮으면 파랑·같거나 모르면 본문색,
//    수량 칸 = 사는 쪽이 체결시키면 빨강·파는 쪽이면 파랑(굵기는 본문). 통화 전환·기준가 변경 때 보이는 8줄을 다시 판정. 하이퍼리퀴드도 같음
//  - 연결이 끊겼거나 이전 방문의 값이면 숫자를 "오래된 값"(.old, 글자색 --lb)으로. 높이는 8줄 고정(빈 줄 유지)
import { TAPE_COPY } from '../lib/copy';
import { compactUsd, type Lang, type Dir } from '../lib/format';
import { kstHMS } from '../lib/bn-trade';
import { Tape, ROWS, fmtQ, HOLD_MS, rowTone, aggArea, connStep, type ConnState } from '../lib/tape';
import { watch, sink, pend, recentRest, subSince, connected, onState, hideCont, type VenueRef } from './store';
import { restDiag } from './seed24';
import { seedBook } from './book-seed';
import type { Tr } from '../lib/tape';
import * as clock from './clock';

export interface TapeOpts {
  venue: VenueRef;
  /** 카드용 가격 글자($/원 토글 반영, 통화 기호 없이) */
  fmt: (px: number) => string;
  /** 기준가 대비 방향(큰 가격과 같은 moveOf, 표시값 기준). 기준가를 모르면 null */
  dir: (px: number) => Dir | null;
  /** 기준가가 바뀌면 부를 다시 그리기 함수를 넘겨받는다(stock.ts showBase) */
  re: (f: () => void) => void;
  lang: Lang;
  /** 대표 가격이 이전 방문의 값·놓친 사이를 맞추는 중인지(오래된 값 표시) */
  stale: () => boolean;
}

const BOOK_DROP_MS = 10_000, WAIT_MS = 3_000;

export function startTape(o: TapeOpts): () => void {
  const C = TAPE_COPY[o.lang];
  const v = o.venue, hl = v.ex === 'hl';
  const $ = (id: string) => document.getElementById(id);
  const card = $('tc');
  if (!card) return () => {};
  const rows = [...card.querySelectorAll<HTMLElement>('.tc-i')];
  let tape = new Tape(subSince(v));
  let bid = 0, ask = 0, bkAt = 0, got = false, flash = false, lost = false, bookSeen = false, bookFold = false;
  const offs: (() => void)[] = [];

  // REST 묶음 넣기. cont = 지금 구독이 이어지는 동안 받은 묶음(그 가장 오래된 체결부터 빠짐없음 → 집계 구간 확장), 아니면 목록에만
  const useRest = (xs: Tr[], cont: boolean, now: number) => {
    const n = xs.filter((x) => !tape.has(x.id)).length;
    const top = cont ? tape.rest(xs, now) : tape.add(xs, now);
    if (restDiag.sym === v.sym) restDiag.used += n;
    got = true;
    return top;
  };
  // 카드가 (다시) 시작할 때: 60초 안의 REST 묶음(스토어 보관본: 이전 페이지에서 미리 받은 것·5초 중복 합치기로 다시 안 오는 것 포함) + 카드 전에 온 스트림 체결
  const now0 = Date.now(), since = subSince(v);
  const rb = recentRest(v.sym);
  if (rb) useRest(rb.xs, rb.at >= since, now0);
  const p = pend.get(v.sym)?.filter((x) => x.t >= since - 1000); // 지금 구독 전(이전 방문)의 체결은 버린다
  pend.delete(v.sym);
  if (p?.length) { tape.add(p, now0); got = true; }

  let t = 0;
  const dirty = () => { if (!t && !document.hidden) t = window.setTimeout(render, 250); };
  sink.tr = (sym, xs, rest) => {
    if (sym !== v.sym) return;
    const now = Date.now();
    const was = got;
    const top = rest ? useRest(xs, true, now) : tape.add(xs, now);
    if (top && !rest && was) flash = true;
    got = true;
    dirty();
  };
  let alive = true;
  sink.bk = (sym, b, a, at) => { if (sym === v.sym) putBook(b, a, at); };
  function putBook(b: number, a: number, at: number) {
    if (!alive || !(b > 0) || !(a >= b) || at < bkAt) return; // 두 출처(HL l2Book → bbo, Binance REST ↔ 스트림)가 겹치면 더 늦은 시각의 값만
    bkAt = at;
    if (b === bid && a === ask) return;
    bid = b; ask = a;
    if (!bookSeen) { bookSeen = true; render(); return; } // 첫 호가는 바로(접힌 줄 펴기 포함)
    dirty();
  }
  // Binance 호가 첫 값: 카드가 화면 근처(호가 구독 중)이고 지금 비어 있을 때만 REST 1회(같은 심볼 5초 안 중복은 하나로)
  const seedBk = () => { if (!hl && relBook && !(bid > 0)) seedBook(v.sym).then((x) => { if (x && relBook) putBook(x.bid, x.ask, x.at); }); };
  offs.push(() => { alive = false; sink.tr = undefined; sink.bk = undefined; clearTimeout(t); });
  offs.push(watch(v, 'tape'));

  // 호가: 화면 근처일 때만 구독
  let relBook: (() => void) | null = null, dropT = 0;
  const io = new IntersectionObserver(([e]) => {
    if (e.isIntersecting) {
      clearTimeout(dropT);
      if (!relBook) { relBook = watch(v, 'book'); seedBk(); }
    } else if (relBook) {
      relBook(); relBook = null;
      dropT = window.setTimeout(() => { bid = ask = 0; dirty(); }, BOOK_DROP_MS);
    }
  }, { rootMargin: '300px 0px' });
  io.observe(card);
  offs.push(() => { io.disconnect(); relBook?.(); clearTimeout(dropT); });

  // 놓친 사이: 숨김 복귀·재연결이면 Binance는 가진 체결을 두고 보정 REST 묶음을 기다려 빈 사이를 메운다(오지 않으면 가진 체결로 센다), HL은 줄·집계를 함께 비운다
  //  Binance는 보정 묶음을 기다리는 동안(최대 HOLD_MS) 집계 줄 스켈레톤, 기한이 지나면 다시 그린다. 호가는 REST로 바로 다시
  //  재연결 순서 문제: 숨김 중 소켓이 닫히면(구독 없는 소켓 30초 규칙·5분 넘게 숨김·휴대폰 백그라운드) 보일 때 복귀 보정 REST가 먼저 도착하고
  //  소켓은 그 뒤 다시 열린다 → 재연결 resync가 방금 복원한 집계를 지웠다("최근 1분 체결 없음"). 그래서 재연결 resync는
  //  끊긴 뒤(lostAt 이후)에 받은 보정 묶음이 있으면 다시 넣는다(그 묶음 이후는 다시 연 구독이 잇는다)
  let holdOff = () => {}, lostAt = 0; // lostAt = 이어받기가 끊긴 시각(숨긴 시각 또는 보이는 중 끊긴 시각)
  const resync = () => {
    const now = Date.now();
    tape.gap(now, hl, !hl); bid = ask = 0;
    const rb = hl ? null : recentRest(v.sym);
    if (rb && lostAt && rb.at >= lostAt) useRest(rb.xs, true, now);
    render(); seedBk();
    holdOff(); if (!hl) holdOff = clock.after(HOLD_MS + 50, render);
  };
  offs.push(() => holdOff());
  // 짧은 숨김(15초 안)이고 그 사이 수신이 이어졌으면(store.ts hideCont) 받은 체결·호가가 그대로 최신: 다시 맞추지 않고 그리기만
  const onVis = () => { if (document.hidden) lostAt = Date.now(); else if (hideCont()) render(); else resync(); };
  document.addEventListener('visibilitychange', onVis);
  offs.push(() => document.removeEventListener('visibilitychange', onVis));
  // 카드가 소켓 연결 전에 시작할 수 있다(첫 가격이 REST로 먼저 오고, 다른 소켓(HL 등)이 먼저 열려 상태 알림이 옴: 2026-12-10 운영 삼성전자 새로고침).
  // 한 번도 연결된 적 없는 상태 → 첫 연결은 놓친 사이가 아니다(진입 REST 묶음이 이미 채웠다): resync·보정 대기(빈 틀 3초) 없이 그리기만
  const cs: ConnState = { everOk: connected(v.ex), lost: false };
  offs.push(onState(() => {
    const r = connStep(cs, connected(v.ex));
    lost = cs.lost;
    if (r === 'lost' && !document.hidden) lostAt = Date.now(); // 끊긴 시각(숨김 중이면 숨긴 시각 그대로)
    if (r === 'resync') { resync(); return; }
    render();
  }));
  const onCur = () => render();
  document.addEventListener('wg:cur', onCur);
  offs.push(() => document.removeEventListener('wg:cur', onCur));
  // 집계는 체결이 없어도 시간이 지나면 바뀐다(5분 창)
  offs.push(clock.every(5_000, render));
  // 체결이 한참 없으면(REST도 없음) "체결 대기 중"
  offs.push(clock.after(WAIT_MS, () => { if (!got) got = true; if (!bookSeen) bookFold = true; render(); }));

  const set = (el: Element | null | undefined, s: string) => { if (el && el.textContent !== s) el.textContent = s; };
  const unsk = (el: Element | null) => { if (el?.classList.contains('sk')) el.classList.remove('sk'); };
  const sk = (el: Element | null) => { if (el && !el.classList.contains('sk')) el.classList.add('sk'); };
  // (다시) 시작: 이전 카드(메인 거래소 교체 전)의 호가 글자를 남기지 않는다
  const vis = (el: HTMLElement | null, on: boolean) => { if (el) { const x = on ? '' : 'hidden'; if (el.style.visibility !== x) el.style.visibility = x; } };
  // 집계 영역도 첫 값 전에는 전부 빈 틀(HTML 처음 상태와 같게)
  { const q0 = $('tcq'); if (q0) q0.hidden = false; sk($('tcba')); sk($('tcsp')); for (const id of ['tcm', 'tcb', 'tcs']) { sk($(id)); vis($(id), true); } const br = card.querySelector<HTMLElement>('.tc-bar'); sk(br); vis(br, true); }

  function render() {
    clearTimeout(t); t = 0;
    if (document.hidden) return;
    const now = Date.now();
    card!.classList.toggle('old', !connected(v.ex) || o.stale());
    // 호가 한 줄: 3초 안에 한 번도 못 받으면 접는다. 받은 뒤 비운 동안(화면 이탈·숨김 복귀)은 스켈레톤
    const q = $('tcq'), ba = $('tcba'), sp = $('tcsp');
    if (q && q.hidden !== (bookFold && !bookSeen)) q.hidden = bookFold && !bookSeen;
    if (bid > 0 && ask > 0) {
      set(ba, `${C.bid} ${o.fmt(bid)} · ${C.ask} ${o.fmt(ask)}`);
      set(sp, `${C.spread} ${(((ask - bid) / ((ask + bid) / 2)) * 100).toFixed(2)}%`);
      unsk(ba); unsk(sp);
    } else if (bookSeen) { sk(ba); sk(sp); }
    if (!got) return; // 첫 값 전: 스켈레톤 그대로
    // 최근 5분: 건수·거래대금, 10건 이상이면 매수·매도 비중과 막대
    const a = tape.agg(now);
    const mins = a.full ? 5 : Math.max(1, Math.floor((now - a.start) / 60_000)); // 시작 = 가진 체결의 가장 오래된 시각까지(src/lib/tape.ts)
    const m = $('tcm');
    // 불변 조건: 줄에 최근 N분 안의 체결이 있으면 "체결 없음"을 보이지 않는다(같은 목록이라 생기면 안 됨 → 개발 빌드 경고, 화면은 스켈레톤)
    const odd = !a.n && tape.rowsWithin(now, mins * 60_000);
    if (odd && import.meta.env.DEV) console.warn('[wg] 실시간 거래: 줄에는 최근 체결이 있는데 집계가 0건', { mins, rows: tape.rows.length });
    // 집계 영역(가운데 글자·비율 글자·막대)은 한 상태로만: 전부 빈 틀(보정 묶음 대기·불일치) 또는 전부 값. 일부만 빈 틀인 상태 없음
    const bb = $('tcb'), ss = $('tcs'), bar = card!.querySelector<HTMLElement>('.tc-bar');
    const area = [m, bb, ss, bar];
    const st = aggArea(a, odd);
    if (st.wait) {
      for (const e of area) sk(e);
      vis(bb, true); vis(ss, true); vis(bar, true);
    } else {
      set(m, a.n ? `${C.win(mins)} · ${C.n(a.n)}${a.vol > 0 ? ` · ${compactUsd(a.vol)}` : ''}` : C.none(mins));
      if (st.ratio) {
        set(bb, `${C.buy} ${a.buyPct}%`); set(ss, `${C.sell} ${a.sellPct}%`);
        const g = String(a.buyPct), g2 = String(a.sellPct), bi = $('tcbb'), si = $('tcsb');
        if (bi && bi.style.flexGrow !== g) bi.style.flexGrow = g;
        if (si && si.style.flexGrow !== g2) si.style.flexGrow = g2;
      }
      for (const e of area) unsk(e);
      vis(bb, st.ratio); vis(ss, st.ratio); vis(bar, st.ratio);
    }
    // 체결 8줄(최신이 위). 없으면 빈 줄, 0건이면 첫 줄 "체결 대기 중"
    for (let i = 0; i < ROWS; i++) {
      const row = rows[i], x = tape.rows[i];
      if (!row) continue;
      const [pb, qs, ts] = row.children as unknown as HTMLElement[];
      for (const c of [pb, qs, ts]) unsk(c);
      if (x) {
        set(pb, o.fmt(x.px)); set(qs, fmtQ(x.q)); set(ts, kstHMS(x.t));
        const [pc, qc] = rowTone(o.dir(x.px), x.buy); // 통화 전환(wg:cur)·기준가 변경(o.re) 때마다 다시 판정
        if (pb.className !== pc) pb.className = pc;
        if (qs.className !== qc) qs.className = qc;
      } else {
        set(pb, i === 0 && !tape.rows.length ? C.wait : ''); set(qs, ''); set(ts, '');
        if (pb.className !== 'tc-wt') pb.className = 'tc-wt';
        if (qs.className) qs.className = '';
      }
    }
    if (flash && rows[0]) { const f = rows[0]; f.classList.remove('nw'); void f.offsetWidth; f.classList.add('nw'); }
    flash = false;
  }
  render();
  o.re(render);
  return () => { o.re(() => {}); while (offs.length) offs.pop()!(); tape = new Tape(Date.now()); };
}
