// 종목 상세 "실시간 거래" 카드(첫 가격과 무관 → stock.ts가 첫 가격 뒤 동적 import).
//  - 메인 거래소 한 곳만(거래소 섞지 않음). Binance: 체결 = 상세가 이미 구독 중인 aggTrade + 진입 REST aggTrades 100건(seed24.ts seedLast),
//    호가 = /public <sym>@bookTicker(호가가 바뀔 때만 옴). Hyperliquid: trades + 호가(l2Book 첫 값 → bbo, store.ts. REST 없음).
//    체결 버퍼·집계·같은 순간 체결 합치기 규칙은 src/lib/tape.ts
//  - 체결 구독은 카드가 있는 동안, 호가 구독은 카드가 화면 근처일 때만(벗어나고 10초 지나면 호가는 비운다)
//  - 호가 줄: 카드 시작 3초 안에 호가를 한 번도 못 받으면 줄 자리를 접는다(빈 구멍 대신). 한 번 받은 뒤에는 접지 않고, 비운 동안은 스켈레톤
//  - 화면 갱신은 250ms로 묶는다(체결마다 DOM을 건드리지 않음). 숨김 탭은 스토어가 구독을 해제하고, 보이면 기존 복귀 보정(REST)이 체결 묶음을 다시 넣는다
//  - 연결이 끊겼거나 이전 방문의 값이면 숫자를 "오래된 값"(.old, 글자색 --lb)으로. 높이는 8줄 고정(빈 줄 유지)
import { TAPE_COPY } from '../lib/copy';
import { compactUsd, type Lang } from '../lib/format';
import { kstHMS } from '../lib/bn-trade';
import { Tape, ROWS, fmtQ } from '../lib/tape';
import { watch, sink, pend, recentRest, subSince, connected, onState, type VenueRef } from './store';
import { restDiag } from './seed24';
import type { Tr } from '../lib/tape';
import * as clock from './clock';

export interface TapeOpts {
  venue: VenueRef;
  /** 카드용 가격 글자($/원 토글 반영, 통화 기호 없이) */
  fmt: (px: number) => string;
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
  sink.bk = (sym, b, a, at) => {
    if (sym !== v.sym || !(b > 0) || !(a >= b) || at < bkAt) return; // 두 구독(HL l2Book → bbo)이 겹치는 동안 더 늦은 시각의 값만
    bkAt = at;
    if (b === bid && a === ask) return;
    bid = b; ask = a;
    if (!bookSeen) { bookSeen = true; render(); return; } // 첫 호가는 바로(접힌 줄 펴기 포함)
    dirty();
  };
  offs.push(() => { sink.tr = undefined; sink.bk = undefined; clearTimeout(t); });
  offs.push(watch(v, 'tape'));

  // 호가: 화면 근처일 때만 구독
  let relBook: (() => void) | null = null, dropT = 0;
  const io = new IntersectionObserver(([e]) => {
    if (e.isIntersecting) {
      clearTimeout(dropT);
      relBook ??= watch(v, 'book');
    } else if (relBook) {
      relBook(); relBook = null;
      dropT = window.setTimeout(() => { bid = ask = 0; dirty(); }, BOOK_DROP_MS);
    }
  }, { rootMargin: '300px 0px' });
  io.observe(card);
  offs.push(() => { io.disconnect(); relBook?.(); clearTimeout(dropT); });

  // 놓친 사이: 숨김 복귀·재연결이면 집계를 지금부터 다시(Binance는 복귀 보정 REST 묶음이 다시 채운다, HL은 목록도 비운다)
  const resync = () => { tape.gap(Date.now(), hl); bid = ask = 0; render(); };
  const onVis = () => { if (!document.hidden) resync(); };
  document.addEventListener('visibilitychange', onVis);
  offs.push(() => document.removeEventListener('visibilitychange', onVis));
  offs.push(onState(() => {
    const ok = connected(v.ex);
    if (!ok) lost = true;
    else if (lost) { lost = false; resync(); return; }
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
  { const q0 = $('tcq'); if (q0) q0.hidden = false; sk($('tcba')); sk($('tcsp')); }
  const vis = (el: HTMLElement | null, on: boolean) => { if (el) { const x = on ? '' : 'hidden'; if (el.style.visibility !== x) el.style.visibility = x; } };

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
    const span = now - tape.from;
    const mins = a.full ? 5 : Math.max(1, Math.floor(span / 60_000));
    const m = $('tcm');
    set(m, a.n ? `${C.win(mins)} · ${C.n(a.n)}${a.vol > 0 ? ` · ${compactUsd(a.vol)}` : ''}` : C.none(mins)); unsk(m);
    const bb = $('tcb'), ss = $('tcs'), bar = card!.querySelector<HTMLElement>('.tc-bar');
    if (a.show) {
      set(bb, `${C.buy} ${a.buyPct}%`); set(ss, `${C.sell} ${a.sellPct}%`);
      const g = String(a.buyPct), g2 = String(a.sellPct), bi = $('tcbb'), si = $('tcsb');
      if (bi && bi.style.flexGrow !== g) bi.style.flexGrow = g;
      if (si && si.style.flexGrow !== g2) si.style.flexGrow = g2;
    }
    vis(bb, a.show); vis(ss, a.show); vis(bar, a.show);
    // 체결 8줄(최신이 위). 없으면 빈 줄, 0건이면 첫 줄 "체결 대기 중"
    for (let i = 0; i < ROWS; i++) {
      const row = rows[i], x = tape.rows[i];
      if (!row) continue;
      const [pb, qs, ts] = row.children as unknown as HTMLElement[];
      for (const c of [pb, qs, ts]) unsk(c);
      if (x) {
        set(pb, o.fmt(x.px)); set(qs, fmtQ(x.q)); set(ts, kstHMS(x.t));
        const cls = x.buy ? 'up' : 'down';
        if (pb.className !== cls) pb.className = cls;
      } else {
        set(pb, i === 0 && !tape.rows.length ? C.wait : ''); set(qs, ''); set(ts, '');
        if (pb.className !== 'tc-wt') pb.className = 'tc-wt';
      }
    }
    if (flash && rows[0]) { const f = rows[0]; f.classList.remove('nw'); void f.offsetWidth; f.classList.add('nw'); }
    flash = false;
  }
  render();
  return () => { while (offs.length) offs.pop()!(); tape = new Tape(Date.now()); };
}
