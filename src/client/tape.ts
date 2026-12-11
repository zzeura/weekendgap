// 종목 상세 "실시간 거래" 카드(첫 가격과 무관 → stock.ts가 첫 가격 뒤 동적 import). 제목·거래소, 열 제목, 체결 6줄만.
//  - 메인 거래소 한 곳만(거래소 섞지 않음). Binance: 체결 = 상세가 이미 구독 중인 aggTrade + 진입 REST aggTrades 100건(seed24.ts seedLast).
//    Hyperliquid: trades 구독(store.ts. REST 없음). 체결 버퍼·같은 순간 체결 합치기 규칙은 src/lib/tape.ts
//  - 체결 구독은 카드가 있는 동안. 호가·매수 매도 비중은 보이지 않아 구독·REST도 없다(2026-12-12 제거)
//  - 화면 갱신은 250ms로 묶는다(체결마다 DOM을 건드리지 않음). 숨김 탭은 스토어가 구독을 해제하고, 보이면 기존 복귀 보정(REST)이 체결 묶음을 다시 넣는다
//  - 놓친 사이(숨김 복귀·재연결): Binance는 가진 체결을 두고 보정 REST 묶음으로 빈 사이를 메운다(줄이 비지 않음), HL은 줄을 비우고 다시 구독하며 오는 최근 체결로
//  - 체결 줄 색(한국식, src/lib/tape.ts rowTone): 가격 칸 = 기준가 대비(큰 가격과 같은 moveOf, 표시값 기준) 높으면 빨강·낮으면 파랑·같거나 모르면 본문색,
//    수량 칸 = 사는 쪽이 체결시키면 빨강·파는 쪽이면 파랑(굵기는 본문). 통화 전환·기준가 변경 때 보이는 줄을 다시 판정. 하이퍼리퀴드도 같음
//  - 연결이 끊겼거나 이전 방문의 값이면 숫자를 "오래된 값"(.old, 글자색 --lb)으로. 높이는 화면의 줄 수(6줄) 고정(빈 줄 유지)
import { TAPE_COPY } from '../lib/copy';
import { type Lang, type Dir } from '../lib/format';
import { kstHMS } from '../lib/bn-trade';
import { Tape, fmtQ, rowTone, connStep, type ConnState } from '../lib/tape';
import { watch, sink, pend, recentRest, subSince, connected, onState, hideCont, type VenueRef } from './store';
import { restDiag } from './seed24';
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

const WAIT_MS = 3_000;

export function startTape(o: TapeOpts): () => void {
  const C = TAPE_COPY[o.lang];
  const v = o.venue, hl = v.ex === 'hl';
  const card = document.getElementById('tc');
  if (!card) return () => {};
  const rows = [...card.querySelectorAll<HTMLElement>('.tc-i')];
  let tape = new Tape();
  let got = false, flash = false;
  const offs: (() => void)[] = [];

  // REST 묶음 넣기(ID로 중복 무시: 스트림과 겹쳐도 한 번만)
  const useRest = (xs: Tr[], now: number) => {
    const n = xs.filter((x) => !tape.has(x.id)).length;
    const top = tape.add(xs, now);
    if (restDiag.sym === v.sym) restDiag.used += n;
    got = true;
    return top;
  };
  // 카드가 (다시) 시작할 때: 60초 안의 REST 묶음(스토어 보관본: 이전 페이지에서 미리 받은 것·5초 중복 합치기로 다시 안 오는 것 포함) + 카드 전에 온 스트림 체결
  const now0 = Date.now(), since = subSince(v);
  const rb = recentRest(v.sym);
  if (rb) useRest(rb.xs, now0);
  const p = pend.get(v.sym)?.filter((x) => x.t >= since - 1000); // 지금 구독 전(이전 방문)의 체결은 버린다
  pend.delete(v.sym);
  if (p?.length) { tape.add(p, now0); got = true; }

  let t = 0;
  const dirty = () => { if (!t && !document.hidden) t = window.setTimeout(render, 250); };
  sink.tr = (sym, xs, rest) => {
    if (sym !== v.sym) return;
    const now = Date.now();
    const was = got;
    const top = rest ? useRest(xs, now) : tape.add(xs, now);
    if (top && !rest && was) flash = true;
    got = true;
    dirty();
  };
  offs.push(() => { sink.tr = undefined; clearTimeout(t); });
  offs.push(watch(v, 'tape'));

  // 놓친 사이: 숨김 복귀·재연결이면 Binance는 가진 체결을 두고 보정 REST 묶음이 오면 빈 사이를 메운다(sink.tr rest), HL은 줄을 비운다
  //  재연결 순서 문제: 숨김 중 소켓이 닫히면(구독 없는 소켓 30초 규칙·5분 넘게 숨김·휴대폰 백그라운드) 보일 때 복귀 보정 REST가 먼저 도착하고
  //  소켓은 그 뒤 다시 열린다 → 재연결 resync는 끊긴 뒤(lostAt 이후)에 받은 보정 묶음이 있으면 다시 넣는다(그 묶음 이후는 다시 연 구독이 잇는다)
  let lostAt = 0; // 이어받기가 끊긴 시각(숨긴 시각 또는 보이는 중 끊긴 시각)
  const resync = () => {
    const now = Date.now();
    tape.gap(hl);
    const rb = hl ? null : recentRest(v.sym);
    if (rb && lostAt && rb.at >= lostAt) useRest(rb.xs, now);
    render();
  };
  // 짧은 숨김(15초 안)이고 그 사이 수신이 이어졌으면(store.ts hideCont) 받은 체결이 그대로 최신: 다시 맞추지 않고 그리기만
  const onVis = () => { if (document.hidden) lostAt = Date.now(); else if (hideCont()) render(); else resync(); };
  document.addEventListener('visibilitychange', onVis);
  offs.push(() => document.removeEventListener('visibilitychange', onVis));
  // 카드가 소켓 연결 전에 시작할 수 있다(첫 가격이 REST로 먼저 오고, 다른 소켓(HL 등)이 먼저 열려 상태 알림이 옴: 2026-12-10 운영 삼성전자 새로고침).
  // 한 번도 연결된 적 없는 상태 → 첫 연결은 놓친 사이가 아니다(진입 REST 묶음이 이미 채웠다): resync 없이 그리기만
  const cs: ConnState = { everOk: connected(v.ex), lost: false };
  offs.push(onState(() => {
    const r = connStep(cs, connected(v.ex));
    if (r === 'lost' && !document.hidden) lostAt = Date.now(); // 끊긴 시각(숨김 중이면 숨긴 시각 그대로)
    if (r === 'resync') { resync(); return; }
    render();
  }));
  const onCur = () => render();
  document.addEventListener('wg:cur', onCur);
  offs.push(() => document.removeEventListener('wg:cur', onCur));
  // 오래된 값 표시(.old: 대표 가격이 오래됨)는 체결이 없어도 시간이 지나면 바뀐다
  offs.push(clock.every(5_000, render));
  // 체결이 한참 없으면(REST도 없음) "체결 대기 중"
  offs.push(clock.after(WAIT_MS, () => { got = true; render(); }));

  const set = (el: Element | null | undefined, s: string) => { if (el && el.textContent !== s) el.textContent = s; };
  const unsk = (el: Element | null) => { if (el?.classList.contains('sk')) el.classList.remove('sk'); };

  function render() {
    clearTimeout(t); t = 0;
    if (document.hidden) return;
    card!.classList.toggle('old', !connected(v.ex) || o.stale());
    if (!got) return; // 첫 값 전: 빈 틀 그대로
    // 체결 줄(최신이 위, 화면의 줄 수만큼). 없으면 빈 줄, 0건이면 첫 줄 "체결 대기 중"
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], x = tape.rows[i];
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
  return () => { o.re(() => {}); while (offs.length) offs.pop()!(); tape = new Tape(); };
}
