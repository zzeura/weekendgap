// 공용 가격 스토어: 브라우저 → 거래소 WebSocket 직결(중계 서버 없음). 가격은 WebSocket으로 받고, 예외 하나:
//  - Binance 첫 값: 체결 스트림(miniTicker·aggTrade)은 체결이 있을 때만 오므로(거래가 뜸한 종목은 첫 값이 영영 안 옴),
//    페이지 로드 때 REST /fapi/v1/ticker/price(전 종목 1회, weight 2, 탭당 60초에 1번)로 최근 체결가를 채운다(seedBn).
//    종목 상세는 그 심볼 하나의 /fapi/v1/ticker/24hr(weight 1)로 24h 거래대금(seed24), 최근 집계 체결 100건 /fapi/v1/aggTrades(weight 20)로
//    대표 가격·체결 시각 + "실시간 거래" 카드 체결(seedLast).
//    그 뒤는 WebSocket 체결가만. 체결이 없으면 값 유지(거래소 앱과 같음)
//  - 소켓은 엔드포인트당 탭에 최대 1개: Hyperliquid, Binance /market(aggTrade·ticker·miniTicker), Binance /public(bookTicker, "실시간 거래" 카드가 화면 근처일 때만): src/lib/feedplan.ts
//  - "실시간 거래" 카드(src/client/tape.ts, 동적 import): 체결·최우선 호가는 sink로 넘긴다(REST 묶음은 심볼별 60초 보관, 카드가 아직 없으면 메인 종목 체결만 잠깐 모아 둔다)
//  - 사이트 내 이동(Astro ClientRouter)에도 소켓과 메모리 값을 유지. 페이지는 watch()로 구독만 추가/해제, 해제는 10초 뒤.
//    구독이 하나도 없는 소켓은 30초 뒤 닫는다(다시 필요하면 연다).
//  - 대표가 = 거래소 화면 헤더 값: Binance 최근 체결가(종목 페이지 aggTrade·ticker, 목록 <sym>@miniTicker의 c), Hyperliquid markPx("Mark").
//    Binance 마크가는 대표가에 쓰지 않는다(펀딩과 ?debug=1 진단에만).
//  - 첫 값: <head>에서 먼저 연 연결(window.__wgWS)·REST 요청(window.__wgTP)을 넘겨받는다. 종목 페이지는 메모리 값(홈에서 이동) → REST 최근 체결가 →
//    첫 aggTrade·ticker. 목록은 화면 근처 행만 <sym>@miniTicker. 메시지 순서가 섞여도 거래소 시각(xt)이 더 늦은 값만 받는다.
//  - tt = 마지막 체결 시각: Binance aggTrade의 T만(받기 전·HL은 0 → 시각을 보이지 않는다). "마지막 체결" 표시용
//  - 화면 갱신: 메시지마다 콜백하지 않고 심볼별 최신 값만 고쳐 두었다가 requestAnimationFrame당 1회 알린다. 값이 같으면 알리지 않는다.
//  - 탭이 숨겨지면 메시지를 해석하지 않고(하트비트 시각만 갱신) 화면 알림도 멈춘다. 5분 넘게 숨겨지면 닫고, 보이면 즉시 다시 연결·알림.
//  - 메모리 값은 "지금 열린 같은 소켓에서 받은 값"일 때만 돌려준다(get). 소켓이 끊기면 그 값들은 무효(gen 증가).
//  - 연결 관리: 지수 백오프(1→30초, 무작위 지연, 연결 직후 끊김 3번이면 최대 2분), 15초 무응답이면 재연결, 23시간마다 갱신,
//    오프라인이면 닫고 온라인이면 즉시, pagehide에서 닫고 pageshow(bfcache 복원)에서 즉시 재연결.
import { HL_WS, bnUrl, bnTicker, bnTrade, bnMini, bnBook, BN_TP } from '../lib/feedplan';
import { bnTr, hlTrades, type Tr } from '../lib/tape-parse';
import { exFetch, noteBan, blockedUntil } from '../lib/exrest';
import { diffStreams, pickNewer, hideContinuous, SHORT_HIDE_MS } from '../lib/bn-subs';
import { acceptTrade } from '../lib/bn-trade';

export type Ex = 'hl' | 'bn';
export interface VenueRef { ex: Ex; sym: string; dex?: string; fi?: number }
/** tape = 체결 스트림(카드, 페이지 동안), book = 최우선 호가(카드가 화면 근처일 때)
 *  pre = 종목 링크 미리 구독(common.ts: 누르기 시작·마우스 올림). 스트림은 detail과 같고 REST는 부르지 않는다(REST는 실제로 누를 때 warm)
 *  venue = 종목 페이지의 메인이 아닌 거래소(Binance): 체결·티커 스트림만(메인 대비 %·거래대금). 첫 값은 ticker/24hr lastPrice(체결 시각 없음),
 *  최근 체결 REST(aggTrades)·카드 체결 묶음은 메인(detail)만 */
/** live = 목록에서 지금 화면에 보이는 행: 체결 스트림만 더한다(Binance aggTrade, 가격 = 체결 즉시). REST·콜백 없음(행 콜백은 row가 이미 받는다) */
export type Level = 'row' | 'detail' | 'pre' | 'venue' | 'tape' | 'book' | 'live';
/** vol: 24h 거래대금(USD) */
/** kind: 이 값을 준 곳(mark = HL markPx, trade = Binance aggTrade, ticker = Binance ticker/miniTicker의 c, rest = 첫 값 REST 최근 체결가). xt: 거래소 시각, tt: 마지막 체결 시각
 *  live: 받은 뒤로 그 스트림을 계속 받고 있음. 구독 해제·숨김·소켓 끊김이면 false(그 사이 체결을 놓쳤을 수 있음) → 다시 볼 때 REST로 맞춘다 */
export interface Val { px: number; vol: number | null; kind: 'mark' | 'trade' | 'ticker' | 'rest'; at: number; xt: number; tt: number; gen: number; key: SockKey; live?: boolean; tid?: number; cont?: boolean }
type SockKey = 'hl' | 'bn:market' | 'bn:public';

const HEARTBEAT_MS = 15_000, PING_MS = 10_000, REFRESH_MS = 23 * 3600_000, HIDDEN_CLOSE_MS = 5 * 60_000, RELEASE_MS = 10_000, IDLE_CLOSE_MS = 30_000;

// ── 연결 통계(텔레메트리, 개인정보 없음)
type Stat = { attempt: number; fail: number; reconnect: number };
const stats: Record<Ex, Stat> = { hl: { attempt: 0, fail: 0, reconnect: 0 }, bn: { attempt: 0, fail: 0, reconnect: 0 } };

type Early = { ws: WebSocket; buf: string[]; subs: string[]; t0?: number };
const early = ((window as any).__wgWS ?? {}) as Record<string, Early>;

// __wgS: 스토어가 있다는 표시(<head> 인라인은 사이트 내 이동 때 새 연결을 열지 않는다) + 화면 갱신 콜백 호출 수(n, scripts/check-calls.mjs가 센다)
const S = ((window as any).__wgS = { n: 0 });
const vals = new Map<string, Val>();
const listeners = new Map<string, Set<(sym: string) => void>>();
const stateListeners = new Set<() => void>();
const gens: Record<SockKey, number> = { hl: 1, 'bn:market': 1, 'bn:public': 1 };
let bnDown = false;

// ── 화면 알림: 프레임당 1회, 바뀐 심볼만. 단, 심볼의 첫 값은 기다리지 않고 바로 알린다(첫 가격 최단)
const dirty = new Set<string>();
const told = new Set<string>(); // 첫 값을 이미 알린 심볼
let firstSent = false;
let raf = 0;
function flush() {
  raf = 0;
  if (document.hidden) return;
  const xs = [...dirty];
  dirty.clear();
  for (const sym of xs) listeners.get(sym)?.forEach((f) => { S.n++; f(sym); });
}
function emit(sym: string) {
  const ls = listeners.get(sym);
  if (!ls) return;
  // 첫 값(화면에 쓸 수 있는 값일 때)은 즉시. 소켓이 아직 열리기 전이면 열릴 때 다시 알린다(reemit)
  if (!told.has(sym) && !document.hidden && get(sym)) {
    told.add(sym); ls.forEach((f) => { S.n++; f(sym); });
    // 탭에서 첫 실시간 가격이 화면에 나간 순간(1회): 부가 작업(접속 세기 등)은 이 뒤 유휴 시간에
    if (!firstSent) { firstSent = true; document.dispatchEvent(new Event('wg:first-price')); }
    return;
  }
  dirty.add(sym);
  if (!raf && !document.hidden) raf = requestAnimationFrame(flush);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  for (const s of listeners.keys()) if (vals.has(s)) dirty.add(s);
  if (!raf) raf = requestAnimationFrame(flush);
});
/** 값 갱신(제자리 수정, 바뀐 경우에만 알림). xt(거래소 시각)가 지금 값보다 이르면 가격은 버린다(체결·티커 순서 섞임) */
function put(sym: string, key: SockKey, px: number, kind: Val['kind'], xt = 0) {
  let v = vals.get(sym);
  if (!v) vals.set(sym, (v = { px: 0, vol: null, kind: 'ticker', at: 0, xt: 0, tt: 0, gen: gens[key], key }));
  else if (v.at && !valid(v)) { v.px = 0; v.at = 0; v.xt = 0; v.tt = 0; told.delete(sym); } // 끊긴 소켓의 옛 값은 버린다
  let ch = false;
  // 거래소 시각이 같거나 늦을 때만(체결·티커·REST 순서 섞임 방지)
  if (px > 0 && (!v.at || xt >= v.xt)) {
    if (v.px !== px || v.kind !== kind || v.key !== key || !v.at) ch = true;
    // 마지막 체결 시각: 실제 체결(aggTrade T)만. REST(ticker/24hr closeTime = 통계 갱신 시각)·티커 이벤트 시각·HL(체결 시각 없음)은 쓰지 않는다
    if (kind === 'trade') v.tt = xt;
    if (!v.live) ch = true;
    v.live = true;
    v.px = px; v.kind = kind; v.key = key; v.gen = gens[key]; v.at = Date.now(); v.xt = xt;
  }
  if (ch) emit(sym);
}
/**
 * 종목 상세(Binance) 대표 가격·체결 시각: 체결 이벤트 한 쌍으로만(aggTrade p·T·l, REST ticker/price price·time). src/lib/bn-trade.ts
 * 체결 시각이 지금 표시보다 이르면(과거 이벤트) 가격·시각 모두 덮어쓰지 않는다
 */
function tradePut(sym: string, px: number, T: number, id: number, kind: 'trade' | 'rest') {
  let v = vals.get(sym);
  if (!v) vals.set(sym, (v = { px: 0, vol: null, kind, at: 0, xt: 0, tt: 0, gen: gens['bn:market'], key: 'bn:market', tid: 0 }));
  else if (v.at && !valid(v)) { v.px = 0; v.at = 0; v.xt = 0; v.tt = 0; v.tid = 0; told.delete(sym); }
  if (!(px > 0) || !acceptTrade({ tt: v.tt, tid: v.tid ?? 0 }, T, id)) {
    // REST로 확인했더니 지금 값이 최신. 단 숨김 중에 도착한 응답은 "이어짐"(live)으로 치지 않는다: 숨김 동안 체결 구독이 해제돼 있어
    // 이 응답 뒤 체결을 놓친다 → 보이면 다시 맞춰야 한다(그러지 않으면 복귀 REST가 건너뛰어져 실시간 거래 카드도 비게 된다)
    if (kind === 'rest' && v.at && (!v.live || v.cont === false)) { v.live = !document.hidden; v.cont = true; emit(sym); }
    return;
  }
  v.px = px; v.tt = T; v.xt = T; if (id) v.tid = id;
  v.kind = kind; v.key = 'bn:market'; v.gen = gens['bn:market']; v.at = Date.now(); v.live = kind === 'trade' || !document.hidden; v.cont = true;
  emit(sym);
}
function putVol(sym: string, vol: number) {
  const v = vals.get(sym);
  if (!v) { vals.set(sym, { px: 0, vol, kind: 'ticker', at: 0, xt: 0, tt: 0, gen: 0, key: 'bn:market' }); return; }
  if (v.vol !== vol) { v.vol = vol; emit(sym); }
}

// ── "실시간 거래" 카드로 넘기기(카드 코드는 동적 import라 여기엔 연결 고리만). tr: 체결(rest = REST 최근 체결 묶음), bk: 최우선 매수·매도 호가
export const sink: { tr?: (sym: string, xs: Tr[], rest: boolean) => void; bk?: (sym: string, bid: number, ask: number, at: number) => void } = {};
/**
 * 카드로 넘기기 전 보관:
 *  - REST 최근 체결 묶음(restBatch): 심볼별 마지막 묶음을 60초 보관하고 카드가 (다시) 시작할 때마다 쓴다. 한 번 쓰고 지우지 않는다.
 *    (사이트 내 이동: 검색 결과를 누르는 순간 미리 구독(common.ts prefetch)이 이전 페이지에서 seedLast를 부르면, 묶음은 이전 페이지 카드
 *     ─ 다른 심볼 ─ 에 도착하고, 새 페이지의 seedLast는 5초 중복 합치기로 다시 오지 않는다. 그래서 보관본으로 채운다)
 *    60초 지난 묶음은 쓰지 않는다(오래된 값 표시 금지).
 *  - 스트림 체결(pend): 카드가 아직 없을 때 메인 종목 aggTrade 최대 300건. 카드가 시작할 때 가져간다
 */
export const REST_KEEP_MS = 60_000;
const restBatch = new Map<string, { at: number; xs: Tr[] }>();
export const pend = new Map<string, Tr[]>();
/** 60초 안에 받은 REST 묶음(at = 받은 시각). 없거나 지났으면 null */
export function recentRest(sym: string): { at: number; xs: Tr[] } | null {
  const r = restBatch.get(sym);
  if (r && Date.now() - r.at < REST_KEEP_MS) return r;
  restBatch.delete(sym);
  return null;
}
export function toTape(sym: string, xs: Tr[], rest: boolean) {
  if (rest) restBatch.set(sym, { at: Date.now(), xs });
  if (sink.tr) { sink.tr(sym, xs, rest); return; }
  if (rest) return;
  const a = pend.get(sym) ?? [];
  a.push(...xs);
  if (a.length > 300) a.splice(0, a.length - 300);
  pend.set(sym, a);
}
/** 구독을 처음 시작한 시각(스트림 키 → ms): 카드 집계가 "빠짐없이 받은 구간"을 정할 때 */
const since = new Map<string, number>();
export const subSince = (v: VenueRef) => since.get(v.ex === 'hl' ? `hl|trades|${v.sym}` : `bn:market|${bnTrade(v.sym)}`) ?? Date.now();

// ── 관리형 소켓
interface SockOpts { key: SockKey; ex: Ex; url: () => string; enabled: () => boolean; onOpen: (send: (m: object) => void, adopted: string[] | null) => void; onMessage: (m: any) => void; ping: object; onNeverOk?: () => void }
interface Sock { send(m: object): void; ensure(): void; open(): boolean; close(): void }
const socks: Partial<Record<SockKey, Sock>> = {};
const sockOpen = (k: SockKey) => !!socks[k]?.open();
// ── 숨김: 15초 안 복귀 + 그 사이 수신이 이어졌으면 구독 유지·보정 없음(src/lib/bn-subs.ts hideContinuous). 넘으면 long = 지금처럼 해제
//    at = 숨긴 시각, gap = 숨김 중 가장 긴 수신 공백(소켓별 lastRx), g = 숨길 때 소켓 세대(재연결 확인), cont = 마지막 복귀가 이어졌는지(카드가 씀)
const hide = { at: 0, long: false, gap: 0, g: '', cont: false };
const lastRx: Partial<Record<SockKey, number>> = {};
/** 숨김이 길어져 구독을 해제한 상태(짧은 숨김 동안은 false: 구독·수신 유지) */
const off = () => document.hidden && hide.long;
/** 방금 복귀가 끊김 없이 이어졌는지(그 사이 체결을 모두 받음 → 카드 다시 맞추기·호가 REST 불필요) */
export const hideCont = () => hide.cont;
/** 지금 구독·수신 중인지(오래 숨겨 구독을 내린 상태면 false). 탭 제목처럼 숨김 중에도 보이는 곳이 멈춘 값을 남기지 않게 */
export const receiving = () => !off();

function managed(o: SockOpts): Sock {
  let ws: WebSocket | null = null;
  let delay = 1000, quickFails = 0, openedAt = 0, lastMsg = 0, everOk = false, paused = false;
  let retryT = 0, pingT = 0, refreshT = 0, guardT = 0, hiddenT = 0, pingOffT = 0;
  const clear = () => { clearInterval(pingT); clearTimeout(refreshT); clearTimeout(guardT); };
  const send = (m: object) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
  /** 하트비트(앱 수준 ping, 15초 무응답이면 재연결). 탭이 숨겨지면 멈추고 보이면 다시 */
  function startPing() {
    clearInterval(pingT);
    pingT = 0;
    const s = ws;
    if (!s || s.readyState !== 1 || document.hidden) return;
    lastMsg = Math.max(lastMsg, Date.now() - PING_MS);
    pingT = window.setInterval(() => {
      if (s.readyState !== 1) return;
      if (Date.now() - lastMsg > HEARTBEAT_MS) { s.close(); return; }
      s.send(JSON.stringify(o.ping));
    }, PING_MS / 2);
  }
  function opened(s: WebSocket, adopted: string[] | null) {
    openedAt = lastMsg = Date.now();
    o.onOpen(send, adopted);
    // 열리기 전(<head> 연결을 넘겨받는 중)에 받아 둔 값: 이제 유효하므로 바로 알린다
    for (const [sym, v] of vals) if (v.at && v.key === o.key) { v.gen = gens[o.key]; emit(sym); }
    startPing();
    refreshT = window.setTimeout(() => s.close(), REFRESH_MS);
    notifyState();
  }
  function connect() {
    clearTimeout(retryT);
    if (paused || ws || !navigator.onLine || hiddenT === -1 || !o.enabled()) return;
    const pre = early[o.key];
    delete early[o.key];
    const adopt = pre && pre.ws.readyState <= 1;
    const s = (ws = adopt ? pre.ws : new WebSocket(o.url()));
    const st = stats[o.ex];
    if (st.attempt++) st.reconnect++;
    openedAt = 0;
    if (!everOk) guardT = window.setTimeout(() => { if (!everOk) { o.onNeverOk?.(); s.close(); } }, 10_000);
    s.onmessage = (e) => {
      const t = Date.now();
      if (document.hidden && !hide.long && lastRx[o.key]) hide.gap = Math.max(hide.gap, t - lastRx[o.key]!);
      lastMsg = lastRx[o.key] = t;
      if (!everOk) { everOk = true; clearTimeout(guardT); }
      if (off()) return; // 오래 숨김: 해석하지 않는다(보이면 다음 메시지부터). 짧은 숨김은 저장소에 받는다(화면 갱신은 flush가 멈춤)
      let m: any;
      try { m = JSON.parse(e.data); } catch { return; }
      o.onMessage(m);
    };
    s.onclose = () => {
      if (!openedAt) stats[o.ex].fail++;
      clear();
      if (ws === s) { ws = null; gens[o.key]++; for (const v of vals.values()) if (v.key === o.key) v.live = false; notifyState(); }
      if (paused || !o.enabled()) return; // 구독이 없어 닫은 소켓은 다시 열지 않는다
      const quick = !openedAt || Date.now() - openedAt < 10_000;
      quickFails = quick ? quickFails + 1 : 0;
      if (!quick) delay = 1000;
      const cap = quickFails >= 3 ? 120_000 : 30_000;
      const wait = delay * (0.7 + Math.random() * 0.6);
      delay = Math.min(delay * 2, cap);
      retryT = window.setTimeout(connect, wait);
    };
    if (adopt && s.readyState === 1) {
      opened(s, pre.subs);
      for (const d of pre.buf) s.onmessage!(new MessageEvent('message', { data: d }));
    } else {
      // 인라인 스크립트의 onopen(HL 구독 전송)을 먼저 실행한 뒤 넘겨받는다
      const prev = s.onopen;
      s.onopen = (e) => { if (adopt && prev) prev.call(s, e); opened(s, adopt ? pre.subs : null); };
      if (adopt) { for (const d of pre.buf) s.onmessage!(new MessageEvent('message', { data: d })); pre.buf.length = 0; }
    }
  }
  function close() { clearTimeout(retryT); ws?.close(); }
  function now() { paused = false; clearTimeout(retryT); delay = 1000; quickFails = 0; connect(); }
  document.addEventListener('visibilitychange', () => {
    // 숨김: 앱 ping은 짧은 숨김(15초) 동안 계속(수신 공백 판단·하트비트), 그 뒤 멈춤
    if (document.hidden) { clearTimeout(pingOffT); pingOffT = window.setTimeout(() => { clearInterval(pingT); pingT = 0; }, SHORT_HIDE_MS); hiddenT = window.setTimeout(() => { hiddenT = -1; close(); }, HIDDEN_CLOSE_MS); }
    else { clearTimeout(pingOffT); if (hiddenT > 0) clearTimeout(hiddenT); hiddenT = 0; now(); startPing(); }
  });
  addEventListener('offline', close);
  addEventListener('online', now);
  addEventListener('pagehide', () => { paused = true; close(); });
  addEventListener('pageshow', (e) => { if ((e as PageTransitionEvent).persisted) now(); });
  return { send, ensure: () => { if (!ws) now(); }, open: () => ws?.readyState === 1, close };
}

// ── 구독 참조 카운트(스트림 키 → 수). 해제는 10초 뒤. 키: 'hl|coin', 'bn:market|stream'
const refs = new Map<string, number>();
const releaseT = new Map<string, number>();
const wanted = (prefix: string) => { const out: string[] = []; for (const k of refs.keys()) if (k.startsWith(prefix)) out.push(k.slice(prefix.length)); return out; };
/** 구독이 없는 소켓은 30초 뒤 닫는다 */
const idleT: Partial<Record<SockKey, number>> = {};
function idleCheck(key: SockKey, list: () => string[]) {
  clearTimeout(idleT[key]);
  if (list().length) return;
  idleT[key] = window.setTimeout(() => { if (!list().length) socks[key]?.close(); }, IDLE_CLOSE_MS);
}

// Hyperliquid: activeAssetCtx(마크·오라클·펀딩·24h 거래대금) + "실시간 거래" 카드의 trades·호가. 키 = '종류|coin'(<head> 인라인과 같은 'ctx|coin')
//  호가(book): l2Book(블록마다 최소 0.5초 간격 스냅숏 → 구독 직후 첫 값)의 첫 메시지로 최우선 호가를 채우고 곧바로 해제, 이후는 bbo(바뀔 때만, 가벼움).
//   카드가 호가를 (다시) 구독할 때·실제 구독을 해제했을 때·재연결 때는 다시 l2Book부터. 겹치는 동안 시각이 늦은 값만 쓰는 건 카드(tape.ts)
//  trades·호가는 숨김 탭에서 바로 해제하고 보이면 다시 구독한다(숨김 중 메시지는 해석하지 않으므로 그 사이는 카드가 놓친 사이로 처리)
const hlSent = new Set<string>();
const HL_TYPE: Record<string, string> = { ctx: 'activeAssetCtx', trades: 'trades', l2: 'l2Book', bbo: 'bbo' };
const hlSeeded = new Set<string>(); // l2Book 첫 값을 받아 bbo로 넘어간 coin
const hlMsg = (k: string, on: boolean) => { const i = k.indexOf('|'); return { method: on ? 'subscribe' : 'unsubscribe', subscription: { type: HL_TYPE[k.slice(0, i)], coin: k.slice(i + 1) } }; };
const hlWanted = () => wanted('hl|').filter((k) => !off() || k.startsWith('ctx|')).map((k) => (k.startsWith('book|') ? `${hlSeeded.has(k.slice(5)) ? 'bbo' : 'l2'}|${k.slice(5)}` : k));
function hlSync() {
  const s = socks.hl ??= managed({
    key: 'hl', ex: 'hl', url: () => HL_WS, enabled: () => wanted('hl|').length > 0, ping: { method: 'ping' },
    onOpen(send, adopted) {
      hlSent.clear(); hlSeeded.clear();
      // <head> 인라인은 'ctx|coin' 형식으로 기록한다
      for (const k of adopted ?? []) if (k.startsWith('ctx|')) hlSent.add(k);
      diffHl(send);
    },
    onMessage(m) {
      const d = m.data;
      if (m.channel === 'trades') { const xs = hlTrades(d); if (xs.length) sink.tr?.(d[0].coin, xs, false); return; }
      if (m.channel === 'l2Book' || m.channel === 'bbo') {
        const [b, a] = (m.channel === 'bbo' ? d?.bbo : d?.levels?.map((x: unknown[]) => x?.[0])) ?? []; // 최우선 호가만
        if (b && a) sink.bk?.(d.coin, +b.px, +a.px, +d.time || 0);
        if (m.channel === 'l2Book' && !hlSeeded.has(d.coin) && hlSent.has(`l2|${d.coin}`)) { hlSeeded.add(d.coin); hlSync(); } // 첫 값 뒤 bbo로
        return;
      }
      if (m.channel !== 'activeAssetCtx') return;
      const c = d.ctx;
      put(d.coin, 'hl', +c.markPx, 'mark'); // 펀딩·오라클가는 쓰지 않는다
      if (c.dayNtlVlm !== undefined) putVol(d.coin, +c.dayNtlVlm);
    },
  });
  idleCheck('hl', () => wanted('hl|'));
  if (!s.open()) { s.ensure(); return; }
  diffHl(s.send);
}
function diffHl(send: (m: object) => void) {
  const w = new Set(hlWanted());
  for (const c of w) if (!hlSent.has(c)) { send(hlMsg(c, true)); hlSent.add(c); }
  for (const c of [...hlSent]) if (!w.has(c)) {
    send(hlMsg(c, false)); hlSent.delete(c);
    if (c.startsWith('bbo|') && !w.has(`l2|${c.slice(4)}`)) hlSeeded.delete(c.slice(4)); // 호가 구독이 끝났다: 다음엔 다시 l2Book부터
  }
}

// Binance: /market(체결·티커) + /public(bookTicker: 공식 라우팅상 고빈도 호가는 /public)
type BnKey = 'bn:market' | 'bn:public';
const bnAt: Record<BnKey, Set<string>> = { 'bn:market': new Set(), 'bn:public': new Set() };
let bnId = 2;
// 스트림별 수신 건수·마지막 수신 시각: ?debug=1 패널(debug.ts)이 dbg.msg를 넣었을 때만 센다
export const dbg: { msg?: (stream: string) => void } = {};
function bnMessage(m: any) {
  const d = m.data;
  if (!d) return;
  if (m.stream) dbg.msg?.(m.stream);
  const s: string = d.s;
  switch (d.e) {
    case 'aggTrade': {
      tradePut(s, +d.p, +d.T, +d.l, 'trade');
      if (isDetail(s)) toTape(s, [bnTr(d)], false);
      gw.agg?.(s, +d.l);
      break;
    }
    case '24hrTicker': case '24hrMiniTicker':
      putVol(s, +d.q);
      // 체결(aggTrade) 구독 중(종목 페이지 메인·다른 거래소): 티커는 통계·고장 감시만, 대표 가격은 바꾸지 않는다. 목록 행(miniTicker)은 지금처럼 c가 가격
      // 목록에서 보이는 행만 체결을 받는 심볼(level live)은 티커도 가격에 쓴다: 체결 스트림이 멈춰도(고장 감시는 종목 상세만) 행 가격이 멈추지 않게.
      // 거래소 시각(E)이 지금 값(마지막 체결 T)보다 늦을 때만 받으므로 체결 즉시 값을 덮지 않는다
      if (detailTrade(s)) { if (d.L != null) gw.seen?.(s, +d.L); }
      else put(s, 'bn:market', +d.c, 'ticker', +d.E);
      break;
    case 'bookTicker': sink.bk?.(s, +d.b, +d.a, +d.T || +d.E || 0); break;
  }
}

// ── Binance 첫 값: REST 최근 체결가(전 종목 1회). 탭당 60초에 1번(sessionStorage에 시각과 응답을 두고 60초 안에는 그 응답을 쓴다).
//    418/429 차단 상태(src/lib/exrest.ts)를 지킨다. 실패해도 조용히(WebSocket 체결가를 기다린다)
const SEED_MS = 60_000;
export type Seed = Map<string, [px: number, time: number]>;
let seedP: Promise<Seed | null> | null = null, seedAt = 0;
const ss = (): Storage | null => { try { return sessionStorage; } catch { return null; } };
type TP = { symbol: string; price: string; time: number }[];
/** 탭당 60초 캐시(sessionStorage) + <head>에서 먼저 보낸 요청(pre) 넘겨받기 + 차단 상태 준수. 요청은 한 번만(실패해도 다시 보내지 않는다) */
export async function restOnce<T>(key: string, pre: Promise<Response | null> | undefined, url: string): Promise<T | null> {
  try {
    const c = JSON.parse(ss()?.getItem(key) ?? 'null') as { at: number; d: T } | null;
    if (c && Date.now() - c.at < SEED_MS) return c.d;
  } catch { /* 무시 */ }
  const r = pre
    ? await pre.then((x) => (x ? noteBan('bn', x) : null)).catch(() => null)
    : blockedUntil('bn') > Date.now() ? null : await exFetch('bn', url, { signal: AbortSignal.timeout(3000) }).catch(() => null);
  const d = r?.ok ? ((await r.json().catch(() => null)) as T | null) : null;
  if (d) try { ss()?.setItem(key, JSON.stringify({ at: Date.now(), d })); } catch { /* 저장 공간 */ }
  return d;
}
const takePre = (k: string) => { const w = window as any, p = w[k]; w[k] = undefined; return p; }; // EarlyWs.astro가 먼저 보낸 요청
/** REST 최근 체결가로 저장소 채우기(같은 탭 60초 안 재호출 없음). 결과 = 전 종목 심볼 → [가격, 체결 시각](움직인 종목 순위에도 쓴다) */
export function seedBn(): Promise<Seed | null> {
  if (seedP && Date.now() - seedAt < SEED_MS) return seedP;
  seedAt = Date.now();
  seedP = restOnce<TP>('wg:tp', takePre('__wgTP'), BN_TP).then((d) => {
    if (!Array.isArray(d)) return null;
    const out: Seed = new Map();
    for (const x of d) {
      const p = +x.price, t = +x.time || 0;
      if (!(p > 0)) continue;
      out.set(x.symbol, [p, t]);
      // 화면에서 쓰는 심볼만 저장소에(나머지는 순위 계산용 결과로만)
      if (listeners.has(x.symbol) || vals.has(x.symbol)) restPut(x.symbol, p, t);
    }
    return out;
  }).catch(() => null);
  return seedP;
}

/** REST 값 넣기: 더 최신이면 가격 교체, 지금 값이 더 최신(그 사이 체결 없음)이면 값은 두고 "최신 확인"(live)만 */
function restPut(sym: string, px: number, xt: number) {
  if (isDetail(sym)) { tradePut(sym, px, xt, 0, 'rest'); return; } // 상세: ticker/price의 price·time은 체결 한 쌍
  const v = vals.get(sym);
  if (pickNewer(v?.at && valid(v) ? v : null, { xt }) === 'keep') { if (!v!.live && !document.hidden) { v!.live = true; emit(sym); } return; }
  put(sym, 'bn:market', px, 'rest', xt);
}
/** REST 값 넣기(종목 상세 seed24.ts, ticker/24hr): 가격 + 24h 거래대금(없었거나 놓친 사이였으면) */
export function putRest(sym: string, px: number, xt: number, vol: number) {
  const v = vals.get(sym), stale = v?.vol == null || !v.live;
  // 상세는 24h 거래대금만(lastPrice·closeTime은 체결 한 쌍이 아니라 대표 가격에 쓰지 않는다: 가격은 seedLast ticker/price)
  if (!isDetail(sym)) restPut(sym, px, xt);
  if (stale || isDetail(sym)) putVol(sym, vol);
}
/**
 * 종목 상세 진입 시 최근 집계 체결(REST aggTrades?symbol=&limit=100)의 최신 1건(가격·체결 시각·마지막 체결 ID l): 첫 줄 "· HH:MM:SS 체결"과 가격을 바로.
 * 표시 가격은 이 체결가와 이미 있는 첫 값 중 더 최신 체결(거래소 시각) 하나만. 이후는 aggTrade로 갱신
 */
export function putLastTrade(sym: string, px: number, time: number, id = 0) {
  if (!(px > 0) || !(time > 0)) return;
  tradePut(sym, px, time, id, 'rest'); // id = 마지막 체결 ID(aggTrade l과 같은 기준)
}
/** 목록 행: ticker/price(60초 캐시 규칙, 여러 행이 동시에 와도 요청 하나)로 값 채우기·맞추기 */
function fillFromSeed(sym: string) {
  seedBn().then((m) => { const x = m?.get(sym); if (x) restPut(sym, x[0], x[1]); });
}
/** 종목 상세 REST(ticker/24hr) 맞추기: stock.ts가 seed24를 넣는다(홈 번들에 넣지 않으려고) */
/** m: 0 = ticker/24hr만(다른 거래소 venue), 1 = ticker/24hr + 최근 체결 aggTrades(메인), 2 = 최근 체결만(누를 때 warm, 값이 이어지고 있을 때) */
let detailRefresh: ((sym: string, m: 0 | 1 | 2) => void) | null = null;
export const onDetailRefresh = (f: (sym: string, m: 0 | 1 | 2) => void) => { detailRefresh = f; };
/** 값이 없거나 놓친 사이가 있는(live=false) Binance 심볼 맞추기: 상세는 ticker/24hr, 목록은 ticker/price */
const stale = (sym: string) => { const v = vals.get(sym); return !get(sym) || !v?.live; };
function refresh(sym: string, detail: boolean) {
  if (!detail) { if (stale(sym)) fillFromSeed(sym); }
  else if (stale(sym) || vals.get(sym)!.vol == null) detailRefresh?.(sym, isDetail(sym) ? 1 : 0);
}
/** 메인(detail·pre): 표식 키 bn:head|SYM(소켓 구독 아님). 체결 구독 중(hasTrade) = 메인 또는 다른 거래소(venue) */
const isDetail = (sym: string) => refs.has(`bn:head|${sym}`);
export const isMain = isDetail;
export const hasTrade = (sym: string) => refs.has(`bn:market|${bnTrade(sym)}`);
/** 체결 구독이 목록의 보이는 행(level live)뿐인지(표식 키 bn:live|SYM, 소켓 구독 아님) */
const rowTradeOnly = (sym: string) => (refs.get(`bn:market|${bnTrade(sym)}`) ?? 0) <= (refs.get(`bn:live|${sym}`) ?? 0);
/** 종목 상세(메인·다른 거래소)가 체결을 구독 중인지. 목록의 보이는 행 체결만이면 false(행은 지금처럼 목록 규칙: 보정 REST는 ticker/price, 고장 감시 없음) */
export const detailTrade = (sym: string) => hasTrade(sym) && !rowTradeOnly(sym);
/**
 * 종목 링크를 실제로 눌렀을 때(common.ts, 이동 확정): 도착 페이지를 기다리지 않고 진입 REST를 바로(도착 페이지의 같은 호출은 5초 중복 합치기로 하나).
 * 마우스 올림·누르기 시작(pre)은 웹소켓 구독만 하고 REST는 부르지 않는다. 종목 페이지를 연 적 없는 탭(홈 첫 진입)은 등록된 함수가 없어 도착 페이지가 부른다
 */
export function warm(sym: string) {
  if (detailRefresh && isDetail(sym)) detailRefresh(sym, stale(sym) || vals.get(sym)!.vol == null ? 1 : 2);
}

// 숨김 탭: 15초 동안은 구독·수신 유지(화면 갱신만 멈춤). 15초가 지나면 Binance 구독을 모두 해제(수신 자체 중단, 소켓은 유휴 30초 규칙으로 닫힘),
// HL은 카드 구독(trades·호가)만 해제. 보이면 즉시 재구독 + 놓친 사이를 REST로 맞춘다. 15초 안 복귀라도 수신 공백·재연결이 있었으면 REST로 맞춘다
const bnStreams = (k: BnKey) => (off() ? [] : wanted(`${k}|`));
const sockGens = () => (Object.keys(gens) as SockKey[]).map((k) => `${gens[k]}${sockOpen(k) ? 'o' : 'c'}`).join(',');
let longT = 0;
function hideSync(lost: boolean) {
  if (lost) for (const v of vals.values()) if (v.key === 'bn:market') v.live = false;
  if (socks.hl) hlSync();
  if (socks['bn:public']) bnSync('bn:public');
  if (socks['bn:market']) bnSync('bn:market');
}
document.addEventListener('visibilitychange', () => {
  clearTimeout(longT);
  if (document.hidden) {
    Object.assign(hide, { at: Date.now(), long: false, gap: 0, g: sockGens(), cont: false });
    longT = window.setTimeout(() => { if (document.hidden) { hide.long = true; hideSync(true); } }, SHORT_HIDE_MS);
    return;
  }
  const now = Date.now();
  let gap = hide.gap, down = false;
  for (const k of Object.keys(socks) as SockKey[]) {
    if (!wanted(`${k}|`).length) continue;
    if (!sockOpen(k)) down = true; // 구독이 있는데 열려 있지 않음 = 받지 못했다
    else if (lastRx[k]) gap = Math.max(gap, now - lastRx[k]!);
  }
  hide.cont = hideContinuous({ hiddenMs: now - hide.at, long: hide.long, maxGapMs: gap, reconnected: down || sockGens() !== hide.g });
  const wasLong = hide.long;
  hide.long = false;
  // 이어졌으면 저장소 값이 최신: 재구독·REST 없음(화면은 flush가 바로 다시 그림). 아니면 놓친 사이를 맞춘다.
  // 이어졌어도 숨김 중 도착한 REST 응답 등으로 이어짐이 확인 안 된 값(live=false)은 refresh가 맞춘다
  if (!hide.cont) hideSync(!wasLong);
  for (const sym of listeners.keys()) if (vals.get(sym)?.key === 'bn:market') refresh(sym, detailTrade(sym));
});
// 구독 변경 묶음(소켓별): 마지막 전송 뒤 250ms가 지났으면 바로(첫 화면 즉시), 아니면 남은 시간 뒤 한 번에(SUBSCRIBE·UNSUBSCRIBE 2건 → 초당 8건 이하, 한도 10)
const BN_GAP_MS = 250;
const bnT: Record<BnKey, number> = { 'bn:market': 0, 'bn:public': 0 }, bnSent: Record<BnKey, number> = { 'bn:market': 0, 'bn:public': 0 };
function bnSync(k: BnKey = 'bn:market') {
  if (bnDown) return;
  const s = socks[k] ??= managed({
    key: k, ex: 'bn', url: () => { const w = bnStreams(k); bnAt[k] = new Set(w); return bnUrl(k === 'bn:market' ? 'market' : 'public', w); },
    enabled: () => bnStreams(k).length > 0, ping: { method: 'LIST_SUBSCRIPTIONS', id: 1 },
    onOpen(send, adopted) { if (adopted) bnAt[k] = new Set(adopted); diffBn(k, send); },
    onMessage: bnMessage,
    onNeverOk() { if (k === 'bn:market' && !bnDown) { bnDown = true; notifyState(); } },
  });
  idleCheck(k, () => bnStreams(k));
  if (!s.open()) { s.ensure(); return; }
  clearTimeout(bnT[k]);
  bnT[k] = window.setTimeout(() => diffBn(k, s.send), Math.max(0, BN_GAP_MS - (Date.now() - bnSent[k])));
}
function diffBn(k: BnKey, send: (m: object) => void) {
  // 실제로 보낸 목록(bnAt) 기준: 숨김 중 해제한 스트림은 다시 보일 때 반드시 다시 SUBSCRIBE(src/lib/bn-subs.ts)
  const { add, del, next: w } = diffStreams(bnAt[k], wanted(`${k}|`), off());
  if (add.length) send({ method: 'SUBSCRIBE', params: add, id: bnId++ });
  if (del.length) {
    send({ method: 'UNSUBSCRIBE', params: del, id: bnId++ });
    // 그 심볼 스트림이 하나도 안 남으면 이후 체결을 못 받는다 → 다시 볼 때 맞춤 대상
    if (k === 'bn:market') {
      const left = new Set([...w].map((x) => x.split('@')[0]));
      for (const x of del) { const s0 = x.split('@')[0]; if (!left.has(s0)) { const v = vals.get(s0.toUpperCase()); if (v) v.live = false; } }
    }
  }
  if (add.length || del.length) bnSent[k] = Date.now();
  bnAt[k] = w;
}

/** 구독 키: 목록 행 = <sym>@miniTicker(화면 근처 행만, rows.ts), 상세 = aggTrade + ticker(거래대금). 첫 값은 seedBn
 *  카드: tape = 체결(Binance는 상세의 aggTrade 그대로, HL trades), book = 최우선 호가(Binance /public bookTicker, HL l2Book 첫 값 → bbo) */
function streamKeys(v: VenueRef, level: Level): string[] {
  if (level === 'tape') return [v.ex === 'hl' ? `hl|trades|${v.sym}` : `bn:market|${bnTrade(v.sym)}`];
  if (level === 'live') return v.ex === 'hl' ? [] : [`bn:market|${bnTrade(v.sym)}`, `bn:live|${v.sym}`];
  if (level === 'book') return [v.ex === 'hl' ? `hl|book|${v.sym}` : `bn:public|${bnBook(v.sym)}`];
  if (v.ex === 'hl') return [`hl|ctx|${v.sym}`];
  if (level === 'row') return [`bn:market|${bnMini(v.sym)}`];
  const k = [`bn:market|${bnTrade(v.sym)}`, `bn:market|${bnTicker(v.sym)}`];
  return level === 'venue' ? k : [...k, `bn:head|${v.sym}`];
}
function syncAll(keys: string[]) {
  let h = false, m = false, p = false;
  for (const k of keys) { if (k.startsWith('hl|')) h = true; else if (k.startsWith('bn:public|')) p = true; else if (k.startsWith('bn:market|')) m = true; }
  if (h) hlSync();
  if (m) bnSync('bn:market');
  if (p) bnSync('bn:public');
}

/** 구독. 돌려받은 함수로 해제(실제 해제는 10초 뒤). cb는 그 심볼 값이 바뀐 프레임마다 1회 */
export function watch(v: VenueRef, level: Level, cb?: (sym: string) => void): () => void {
  const keys = streamKeys(v, level);
  // 종목 상세: 지금 aggTrade가 계속 구독 중(해제 대기 포함)이 아니었다면, 저장소의 값은 이전 방문·구독 해제 뒤의 값 →
  // 가격은 보여 주되 체결 시각은 숨기고 흐리게(cont=false). 다음 체결이나 진입 REST(seedLast)가 오면 cont=true
  //  목록 행의 티커(miniTicker)가 마지막으로 정한 값(kind ticker)도 체결 한 쌍이 아니므로 같은 처리. 보이는 행 체결(aggTrade)로 받은 값은 그대로 이어서 쓴다
  if (v.ex === 'bn' && (level === 'detail' || level === 'pre')) { const x = vals.get(v.sym); if (x?.at && (!refs.has(`bn:market|${bnTrade(v.sym)}`) || x.kind === 'ticker')) x.cont = false; }
  for (const k of keys) {
    clearTimeout(releaseT.get(k));
    releaseT.delete(k);
    if (!refs.has(k)) since.set(k, Date.now());
    refs.set(k, (refs.get(k) ?? 0) + 1);
  }
  if (cb) { let s = listeners.get(v.sym); if (!s) { listeners.set(v.sym, (s = new Set())); if (!vals.get(v.sym)?.at) told.delete(v.sym); } s.add(cb); }
  // 값이 없는 Binance 심볼(나중에 화면에 들어온 행·탭 전환·이동 후 새 행): REST 결과로 채운다.
  // 60초 안이면 받아 둔 결과(같은 탭), 지났으면 다시 1회(여러 행이 동시에 와도 요청은 하나). 체결이 뜸한 종목은 miniTicker를 기다리면 영영 비기 때문
  // 다시 보이는 행처럼 구독 해제 뒤의 값(live=false)이면 그 사이 체결을 놓쳤을 수 있으니 같은 규칙으로 맞춘다(응답 전까지 기존 값 표시)
  if (v.ex === 'bn' && (level === 'row' || level === 'detail' || level === 'venue')) refresh(v.sym, level !== 'row');
  if (v.ex === 'hl' && level === 'book') hlSeeded.delete(v.sym); // 카드가 호가를 (다시) 원함: bbo는 바뀌어야 오므로 l2Book 첫 값부터
  syncAll(keys);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (cb) { const s = listeners.get(v.sym); s?.delete(cb); if (s && !s.size) listeners.delete(v.sym); }
    for (const k of keys) {
      if (!refs.has(k)) continue;
      const n = refs.get(k)! - 1;
      if (n > 0) { refs.set(k, n); continue; }
      refs.set(k, 0);
      clearTimeout(releaseT.get(k));
      releaseT.set(k, window.setTimeout(() => { releaseT.delete(k); if (!refs.get(k)) { refs.delete(k); since.delete(k); syncAll([k]); } }, RELEASE_MS));
    }
  };
}

/** 같은 소켓(지금 열린)에서 받은 실시간 값만. 끊겼거나 다시 연결된 뒤 아직 새 값이 없으면 null */
export function get(sym: string): Val | null {
  const v = vals.get(sym);
  return v && v.at && valid(v) ? v : null;
}
/** 놓친 사이가 있을 수 있고(live=false) 받은 지 60초가 넘은 값: 맞출 때까지 가격 글자만 흐리게 */
export const isOld = (v: Val) => !v.live && Date.now() - v.at > 60_000;
/** 유효한 값: 지금 열린 같은 소켓에서 받은 값. REST 첫 값은 소켓이 열리기 전에도(같은 세대 동안) 유효 */
function valid(v: Val) { return v.gen === gens[v.key] && (v.kind === 'rest' || sockOpen(v.key)); }
/** 종목 상세: 지금 aggTrade 구독 중 계속 받은 값인지(false = 이전 방문·구독 해제 뒤의 값, 체결 시각 숨김·흐리게) */
export const isFresh = (v: Val | null) => !!v && v.cont !== false;
/** 마지막으로 받은 값(연결이 끊겼어도). 끊김 표시(흐리게)용 */
export const last = (sym: string): Val | null => vals.get(sym) ?? null;
/** 연결 상태 변화(열림·끊김·Binance 불가) */
export const onState = (f: () => void) => { stateListeners.add(f); return () => stateListeners.delete(f); };
function notifyState() { stateListeners.forEach((f) => f()); }
export const isBinanceDown = () => bnDown;
/** 그 거래소 연결이 열려 있는지(Binance는 market 소켓 기준) */
export const connected = (ex: Ex) => sockOpen(ex === 'hl' ? 'hl' : 'bn:market');

// ── 텔레메트리(개인정보 없음, 공개 페이지 노출 없음): 방문의 10%만 표본. 표본 방문이면 연결 통계와 첫 가격 시간을 모두,
//    아니면 아무것도 보내지 않는다. 페이지를 떠날 때(pagehide) sendBeacon 1회로 묶어 보낸다(fire-and-forget, 응답을 기다리지 않음)
const SAMPLE = Math.random() < 0.1;
const fps: { ex: Ex; kind: string; mode: string; ms: number }[] = [];
/** 첫 가격 표시까지 시간(거래소·첫 스트림 종류·진입 방식) */
export function reportFirstPrice(ms: number, ex: Ex, kind: Val['kind'] | 'memory', mode: 'entry' | 'nav') {
  if (!SAMPLE || !(ms >= 0) || ms > 60_000 || fps.length >= 20) return;
  fps.push({ ex, kind, mode, ms: Math.round(ms) });
}
addEventListener('pagehide', () => {
  if (!SAMPLE || !(stats.hl.attempt + stats.bn.attempt + fps.length)) return;
  try { navigator.sendBeacon?.('/api/telemetry', JSON.stringify({ v: 2, ws: stats, fp: fps })); } catch { /* 무시 */ }
  for (const x of Object.values(stats)) x.attempt = x.fail = x.reconnect = 0;
  fps.length = 0;
});

/** 진단 패널(?debug=1)용: 소켓별 연결 여부, 구독하려는 스트림 수(해제 대기 포함), 지금 거래소에 구독을 보낸 스트림 목록(list) */
export function debugState() {
  const keys: SockKey[] = ['hl', 'bn:market', 'bn:public'];
  return keys.map((k) => ({ key: k, open: sockOpen(k), subs: wanted(`${k}|`).length, list: [...(k === 'hl' ? hlSent : bnAt[k])] }));
}

/** 진단(?debug=1) 행 표시용: 값의 출처와 받은 시각. 값이 없으면 null */
export function debugSrc(sym: string): { kind: Val['kind']; at: number; ok: boolean } | null {
  const v = vals.get(sym);
  return v && v.at ? { kind: v.kind, at: v.at, ok: !!get(sym) } : null;
}

// ── 체결 스트림 고장 감시: src/client/gap-watch.ts(종목 페이지가 첫 가격 뒤 불러와 seen·agg를 넣는다)
export const gw: { seen?: (sym: string, L: number) => void; agg?: (sym: string, l: number) => void } = {};
/** aggTrade 다시 구독(고장 감시) */
export function resubTrade(sym: string) {
  const s = socks['bn:market'], stream = bnTrade(sym);
  if (s?.open()) { s.send({ method: 'UNSUBSCRIBE', params: [stream], id: bnId++ }); bnAt['bn:market'].delete(stream); bnSync(); }
}
