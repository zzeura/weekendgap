// "실시간 거래" 카드의 체결 버퍼·최근 5분 집계(순수 로직: src/client/tape.ts와 테스트가 같이 쓴다).
//  - 체결 한 건 = 거래소가 준 체결 그대로(Binance aggTrade = 집계 체결, Hyperliquid trades의 WsTrade). 거래소를 섞지 않는다
//  - buy = 사는 쪽이 체결시킨 거래(Binance m=false, Hyperliquid side "B": 문서 Notation "Side is aggressing side for trades")
//  - 중복 제거: 체결 ID(Binance 집계 체결 ID a, Hyperliquid 시각+tid: tid는 해시라 순서가 없고 문서가 (block_time, coin, tid)를 고유 ID로 안내)
//  - rows: 화면 8줄(최신이 앞). 거래소 시각(ms)·가격·방향이 모두 같은 체결은 한 줄로 합치고 수량을 더한다(표시용).
//    합치기 전 원래 체결은 raw(최신 100건)에 두고, 집계(win)는 합치지 않은 원래 체결 기준. 집계: 최근 5분(now − t < 5분) 체결의 거래대금(가격×수량) 기준 매수·매도 비중.
//  - 줄과 집계는 같은 체결 목록에서: 카드가 가진 체결(REST 묶음 + 그 뒤 받은 체결) 중 최근 5분 것은 모두 win에 있다(줄 ⊂ raw, raw의 5분 안 체결 ⊂ win).
//    "최근 N분"의 시작(agg().start) = 이어받기 시작(from)과 가진 체결의 가장 오래된 시각 중 이른 쪽 → 줄에 있는 체결이 집계 구간 밖으로 빠지지 않는다.
//    (2026-12-10 운영 IONQ: 보이는 중 웹소켓 재연결이 집계만 비우고 줄은 남겨 "최근 1분 체결 없음"과 1분 안 체결 줄이 함께 보였다)
//  - 놓친 사이(gap): Binance는 가진 체결을 그대로 두고 보정 묶음(rest)이 오면 빈 사이를 메운다(ID로 중복 무시). HL은 맞출 방법이 없어 줄·집계를 함께 비운다
//  - 복원 대기(hold): Binance는 gap 뒤 보정 묶음이 올 때까지(최대 HOLD_MS) 집계를 "모름"(agg().pending, 스켈레톤)으로 둔다(놓친 체결이 빠진 숫자를 잠깐이라도 보이지 않게).
//    보정이 안 오면(보이는 중 재연결처럼 REST가 없는 경로) HOLD_MS 뒤 가진 체결로 센 값
import type { Tr } from './tape-parse';
import type { Dir } from './format';
export type { Tr } from './tape-parse';
export { bnTr, hlTrades } from './tape-parse';
/** 체결 줄 색(한국식): [가격 칸, 수량 칸] class. 가격 = 기준가 대비 방향(큰 가격과 같은 move/moveOf의 dir, 표시값 기준) → 높으면 up·낮으면 down,
 *  같거나(flat) 기준가를 모르면(null) ''(본문색). 수량 = 체결 방향: 사는 쪽이 체결시킴 up, 파는 쪽 down */
export const rowTone = (dir: Dir | null, buy: boolean): [string, string] => [dir === 'up' || dir === 'down' ? dir : '', buy ? 'up' : 'down'];
export const ROWS = 8, WIN_MS = 5 * 60_000, MIN_N = 10, RAW = 100, HOLD_MS = 3_000;

/** 같은 순간(ms)·같은 가격·같은 방향 체결을 한 줄로(수량 합). 입력·출력 모두 최신이 앞 */
export function mergeRows(xs: Tr[], n = ROWS): Tr[] {
  const out: Tr[] = [], at = new Map<string, Tr>();
  for (const x of xs) {
    const k = `${x.t}|${x.px}|${x.buy ? 1 : 0}`, y = at.get(k);
    if (y) { y.q += x.q; continue; }
    if (out.length >= n && x.t < out[out.length - 1].t) break; // 정렬돼 있어 같은 줄 후보는 같은 시각뿐
    const z = { ...x };
    at.set(k, z);
    out.push(z);
  }
  return out.slice(0, n);
}

/** 수량: 단위 없이 소수 둘째 자리 고정(0.60, 11.95) */
const qf = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtQ = (q: number) => qf.format(q);

export class Tape {
  /** 화면 8줄(합친 뒤) */
  rows: Tr[] = [];
  /** 받은 체결 원본(최신 100건, 최신이 앞) */
  raw: Tr[] = [];
  /** 집계 구간의 체결(오래된 순) */
  win: Tr[] = [];
  /** 빠짐없이 받은 구간의 시작 시각(이전 체결은 집계에 넣지 않는다) */
  from: number;
  /** 이 시각까지 보정 묶음을 기다리는 중(0 = 아님) */
  hold = 0;
  private ids = new Set<number | string>();
  constructor(now: number) { this.from = now; }

  /** 체결 넣기(순서 무관, 중복 무시). 맨 윗줄이 바뀌었으면 true */
  add(xs: Tr[], now: number): boolean {
    const top = this.rows[0], topQ = top?.q;
    let wch = false;
    for (const x of xs) {
      if (!(x.px > 0) || !(x.t > 0) || this.ids.has(x.id)) continue;
      this.ids.add(x.id);
      this.raw.push(x);
      if (now - x.t < WIN_MS) { this.win.push(x); wch = true; }
    }
    const ord = (a: Tr, b: Tr) => b.t - a.t || (typeof a.id === 'number' && typeof b.id === 'number' ? b.id - a.id : 0);
    this.raw.sort(ord);
    if (wch) this.win.sort((a, b) => ord(b, a));
    this.raw.length = Math.min(this.raw.length, RAW);
    this.rows = mergeRows(this.raw);
    this.prune(now);
    const t0 = this.rows[0];
    return t0?.id !== top?.id || t0?.q !== topQ;
  }

  has(id: number | string) { return this.ids.has(id); }

  /** REST로 받은 최근 체결 묶음(가장 최근 limit건): 그 가장 오래된 체결부터는 빠짐없음(지금 구간과 이어진다고 본다) */
  rest(xs: Tr[], now: number) {
    this.hold = 0;
    if (xs.length) this.from = Math.min(this.from, Math.min(...xs.map((x) => x.t)));
    return this.add(xs, now);
  }

  /** 놓친 사이(숨김·끊김·구독 해제). clear면 줄·집계를 함께 비우고 지금부터(맞출 방법이 없는 거래소),
   *  아니면 가진 체결은 그대로 두고 wait면 보정 묶음(rest)을 HOLD_MS까지 기다린다(그동안 agg().pending) */
  gap(now: number, clear = false, wait = false) {
    this.hold = wait ? now + HOLD_MS : 0;
    if (clear) { this.win = []; this.rows = this.raw = []; this.from = now; this.ids = new Set(); } // 다시 구독하며 오는 최근 체결(HL 첫 메시지)이 줄·집계를 함께 채우게
    this.prune(now);
  }

  /** 줄(화면 8줄)에 now 기준 ms 안의 체결이 있는지(불변 조건 확인용) */
  rowsWithin(now: number, ms: number) { return this.rows.some((x) => now - x.t < ms); }

  private prune(now: number) {
    let i = 0;
    while (i < this.win.length && now - this.win[i].t >= WIN_MS) i++;
    if (i) this.win.splice(0, i);
    // 중복 제거용 ID는 목록·집계에 남은 것 + 최근 5분(늦게 온 같은 체결 대비)만
    if (this.ids.size > 2 * (this.win.length + RAW) + 64) {
      const keep = new Set<number | string>([...this.raw, ...this.win].map((x) => x.id));
      this.ids = keep;
    }
  }

  /** 최근 5분 집계. show = 비중 숫자·막대를 보일지(MIN_N건 이상), start = "최근 N분"의 시작, pending = 보정 묶음을 기다리는 중(집계 줄은 스켈레톤) */
  agg(now: number) {
    this.prune(now);
    let b = 0, s = 0;
    for (const x of this.win) { const v = x.px * x.q; if (x.buy) b += v; else s += v; }
    const n = this.win.length, tot = b + s;
    const buyPct = tot > 0 ? Math.round((b / tot) * 100) : 50;
    const start = Math.min(this.from, this.win[0]?.t ?? this.from);
    return { n, vol: tot, buyPct, sellPct: 100 - buyPct, show: n >= MIN_N && tot > 0, start, full: now - start >= WIN_MS, pending: now < this.hold };
  }
}

/** 집계 영역(가운데 글자·비율 글자·막대)의 상태: 한 상태로만 바뀐다. wait = 전부 빈 틀, value = 전부 값(비율·막대는 ratio일 때만 보임).
 *  빈 틀은 보정 묶음을 기다릴 때(pending)와 줄·집계 불일치(odd, 생기면 안 됨)뿐. 첫 값 전(줄도 없음)은 카드가 그리지 않아 처음 HTML의 빈 틀 그대로 */
export function aggArea(a: { pending: boolean; show: boolean }, odd: boolean): { wait: boolean; ratio: boolean } {
  const wait = a.pending || odd;
  return { wait, ratio: !wait && a.show };
}

/** 연결 상태 알림 처리: 'resync' = 끊겼다가 다시 연결(놓친 사이), 'render' = 그리기만.
 *  카드가 한 번도 연결되지 않은 소켓으로 시작했으면 첫 연결은 놓친 사이가 아니다(진입 REST 묶음이 이미 채움) */
export interface ConnState { everOk: boolean; lost: boolean }
export function connStep(s: ConnState, ok: boolean): 'resync' | 'render' | 'lost' {
  if (!ok) { if (!s.everOk) return 'render'; const first = !s.lost; s.lost = true; return first ? 'lost' : 'render'; }
  if (!s.everOk) { s.everOk = true; return 'render'; }
  if (s.lost) { s.lost = false; return 'resync'; }
  return 'render';
}
