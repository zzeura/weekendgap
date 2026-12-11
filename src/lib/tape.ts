// "실시간 거래" 카드의 체결 버퍼(순수 로직: src/client/tape.ts와 테스트가 같이 쓴다).
//  - 체결 한 건 = 거래소가 준 체결 그대로(Binance aggTrade = 집계 체결, Hyperliquid trades의 WsTrade). 거래소를 섞지 않는다
//  - buy = 사는 쪽이 체결시킨 거래(Binance m=false, Hyperliquid side "B": 문서 Notation "Side is aggressing side for trades")
//  - 중복 제거: 체결 ID(Binance 집계 체결 ID a, Hyperliquid 시각+tid: tid는 해시라 순서가 없고 문서가 (block_time, coin, tid)를 고유 ID로 안내)
//  - rows: 화면 줄(최신이 앞, 최대 ROWS. 카드는 화면의 줄 수만큼 그린다). 거래소 시각(ms)·가격·방향이 모두 같은 체결은 한 줄로 합치고 수량을 더한다(표시용).
//    합치기 전 원래 체결은 raw(최신 100건)
//  - 놓친 사이(gap): Binance는 가진 체결을 그대로 두고 보정 묶음(REST)이 오면 빈 사이를 메운다(ID로 중복 무시). HL은 맞출 방법이 없어 줄을 비운다
//  - 매수·매도 비중·건수 집계와 보정 대기(hold)는 카드에서 빠져 없앴다(2026-12-12)
import type { Tr } from './tape-parse';
import type { Dir } from './format';
export type { Tr } from './tape-parse';
export { bnTr, hlTrades } from './tape-parse';
/** 체결 줄 색(한국식): [가격 칸, 수량 칸] class. 가격 = 기준가 대비 방향(큰 가격과 같은 move/moveOf의 dir, 표시값 기준) → 높으면 up·낮으면 down,
 *  같거나(flat) 기준가를 모르면(null) ''(본문색). 수량 = 체결 방향: 사는 쪽이 체결시킴 up, 파는 쪽 down */
export const rowTone = (dir: Dir | null, buy: boolean): [string, string] => [dir === 'up' || dir === 'down' ? dir : '', buy ? 'up' : 'down'];
export const ROWS = 8, RAW = 100;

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
  /** 화면 줄(합친 뒤, 최대 ROWS) */
  rows: Tr[] = [];
  /** 받은 체결 원본(최신 100건, 최신이 앞) */
  raw: Tr[] = [];
  private ids = new Set<number | string>();

  /** 체결 넣기(순서 무관, 중복 무시). 맨 윗줄이 바뀌었으면 true */
  add(xs: Tr[], _now?: number): boolean {
    const top = this.rows[0], topQ = top?.q;
    for (const x of xs) {
      if (!(x.px > 0) || !(x.t > 0) || this.ids.has(x.id)) continue;
      this.ids.add(x.id);
      this.raw.push(x);
    }
    const ord = (a: Tr, b: Tr) => b.t - a.t || (typeof a.id === 'number' && typeof b.id === 'number' ? b.id - a.id : 0);
    this.raw.sort(ord);
    this.raw.length = Math.min(this.raw.length, RAW);
    this.rows = mergeRows(this.raw);
    // 중복 제거용 ID는 목록에 남은 것만(목록 밖으로 밀린 오래된 체결은 다시 와도 정렬 뒤 잘린다)
    if (this.ids.size > 2 * RAW + 64) this.ids = new Set(this.raw.map((x) => x.id));
    const t0 = this.rows[0];
    return t0?.id !== top?.id || t0?.q !== topQ;
  }

  has(id: number | string) { return this.ids.has(id); }

  /** 놓친 사이(숨김·끊김·구독 해제). clear면 줄을 비운다(맞출 방법이 없는 거래소: 다시 구독하며 오는 최근 체결(HL 첫 메시지)이 채운다).
   *  아니면 가진 체결을 그대로 두고 보정 묶음(add)이 빈 사이를 메운다 */
  gap(clear = false) {
    if (clear) { this.rows = this.raw = []; this.ids = new Set(); }
  }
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
