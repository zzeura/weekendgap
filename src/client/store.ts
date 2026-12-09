// 공용 가격 스토어: 브라우저 → 거래소 WebSocket 직결(중계 서버 없음). 가격은 WebSocket으로만 받는다(REST 0회).
//  - 소켓은 엔드포인트당 탭에 최대 1개: Hyperliquid, Binance /market(aggTrade·ticker·miniTicker·markPrice), /public(첫 값용 bookTicker만): src/lib/feedplan.ts
//  - 사이트 내 이동(Astro ClientRouter)에도 소켓과 메모리 값을 유지. 페이지는 watch()로 구독만 추가/해제, 해제는 10초 뒤.
//    구독이 하나도 없는 소켓은 30초 뒤 닫는다(다시 필요하면 연다).
//  - 대표가 = 거래소 화면 헤더 값: Binance 최근 체결가(종목 페이지 aggTrade, 목록 !miniTicker@arr의 c), Hyperliquid markPx("Mark").
//    Binance 마크가는 대표가에 쓰지 않는다(펀딩과 ?debug=1 진단에만).
//  - 첫 값: <head>에서 먼저 연 연결(window.__wgWS)을 넘겨받는다. 종목 페이지는 메모리 값(홈에서 이동) → 없으면 /public bookTicker 중간가를
//    임시값으로 즉시 보이고, 첫 aggTrade·ticker(체결가)가 오면 교체 후 bookTicker 해제. 목록은 화면 근처 행만 <sym>@miniTicker.
//    전 종목 배열(!miniTicker@arr)은 상시 쓰지 않는다(움직인 종목 계산 때만 잠깐). 메시지 순서가 섞여도 거래소 시각(xt)이 더 늦은 값만 받는다.
//  - 화면 갱신: 메시지마다 콜백하지 않고 심볼별 최신 값만 고쳐 두었다가 requestAnimationFrame당 1회 알린다. 값이 같으면 알리지 않는다.
//  - 탭이 숨겨지면 메시지를 해석하지 않고(하트비트 시각만 갱신) 화면 알림도 멈춘다. 5분 넘게 숨겨지면 닫고, 보이면 즉시 다시 연결·알림.
//  - 메모리 값은 "지금 열린 같은 소켓에서 받은 값"일 때만 돌려준다(get). 소켓이 끊기면 그 값들은 무효(gen 증가).
//  - 연결 관리: 지수 백오프(1→30초, 무작위 지연, 연결 직후 끊김 3번이면 최대 2분), 15초 무응답이면 재연결, 23시간마다 갱신,
//    오프라인이면 닫고 온라인이면 즉시, pagehide에서 닫고 pageshow(bfcache 복원)에서 즉시 재연결.
import { HL_WS, bnUrl, bnMark, bnTicker, bnTrade, bnMini, bnBook, BN_ARR } from '../lib/feedplan';

export type Ex = 'hl' | 'bn';
export interface VenueRef { ex: Ex; sym: string; dex?: string; fi?: number }
export type Level = 'row' | 'detail';
/** f: 펀딩비(거래소 원래 주기의 비율: HL 1시간, Binance 정산 주기), vol: 24h 거래대금(USD) */
/** kind: 이 값을 준 스트림(mark = HL markPx, trade = Binance aggTrade, ticker = Binance ticker/miniTicker의 c, mid = bookTicker 중간가 임시값). xt: 거래소 시각 */
export interface Val { px: number; ox: number | null; f: number | null; vol: number | null; kind: 'mark' | 'trade' | 'ticker' | 'mid'; at: number; xt: number; gen: number; key: SockKey }
type SockKey = 'hl' | 'bn:market' | 'bn:public';

const HEARTBEAT_MS = 15_000, PING_MS = 10_000, REFRESH_MS = 23 * 3600_000, HIDDEN_CLOSE_MS = 5 * 60_000, RELEASE_MS = 10_000, IDLE_CLOSE_MS = 30_000;

// ── 연결 통계(텔레메트리, 개인정보 없음)
type Stat = { attempt: number; fail: number; reconnect: number };
const stats: Record<Ex, Stat> = { hl: { attempt: 0, fail: 0, reconnect: 0 }, bn: { attempt: 0, fail: 0, reconnect: 0 } };

type Early = { ws: WebSocket; buf: string[]; subs: string[]; t0?: number };
const early = ((window as any).__wgWS ?? {}) as Record<string, Early>;

const vals = new Map<string, Val>();
const listeners = new Map<string, Set<(sym: string) => void>>();
const stateListeners = new Set<() => void>();
const gens: Record<SockKey, number> = { hl: 1, 'bn:market': 1, 'bn:public': 1 };
const marks = new Map<string, number>(); // Binance 마크가(진단 패널 전용)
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
  for (const sym of xs) listeners.get(sym)?.forEach((f) => f(sym));
}
function emit(sym: string) {
  const ls = listeners.get(sym);
  if (!ls) return;
  // 첫 값(화면에 쓸 수 있는 값일 때)은 즉시. 소켓이 아직 열리기 전이면 열릴 때 다시 알린다(reemit)
  if (!told.has(sym) && !document.hidden && get(sym)) {
    told.add(sym); ls.forEach((f) => f(sym));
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
function put(sym: string, key: SockKey, px: number | null, ox: number | null, f: number | null, kind: Val['kind'] | null, xt = 0) {
  let v = vals.get(sym);
  if (!v) vals.set(sym, (v = { px: 0, ox: null, f: null, vol: null, kind: 'ticker', at: 0, xt: 0, gen: gens[key], key }));
  else if (v.at && (v.gen !== gens[v.key] || !sockOpen(v.key))) { v.px = 0; v.at = 0; v.xt = 0; told.delete(sym); } // 끊긴 소켓의 옛 값은 버린다
  let ch = false;
  // 임시값(mid)은 체결가가 아직 없을 때만, 체결가는 임시값을 언제나 덮고 그 밖엔 거래소 시각이 같거나 늦을 때만
  const ok = !v.at || v.kind === 'mid' || (kind !== 'mid' && xt >= v.xt);
  if (px !== null && px > 0 && ok) {
    if (v.px !== px || v.kind !== kind || v.key !== key || !v.at) ch = true;
    v.px = px; v.kind = kind!; v.key = key; v.gen = gens[key]; v.at = Date.now(); v.xt = xt;
  }
  if (ox !== null && v.ox !== ox) { v.ox = ox; ch = true; }
  if (f !== null && v.f !== f) { v.f = f; ch = true; }
  if (ch) emit(sym);
}
function putVol(sym: string, vol: number) {
  const v = vals.get(sym);
  if (!v) { vals.set(sym, { px: 0, ox: null, f: null, vol, kind: 'ticker', at: 0, xt: 0, gen: 0, key: 'bn:market' }); return; }
  if (v.vol !== vol) { v.vol = vol; emit(sym); }
}

// ── 관리형 소켓
interface SockOpts { key: SockKey; ex: Ex; url: () => string; enabled: () => boolean; onOpen: (send: (m: object) => void, adopted: string[] | null) => void; onMessage: (m: any) => void; ping: object; onNeverOk?: () => void }
interface Sock { send(m: object): void; ensure(): void; open(): boolean; close(): void }
const socks: Partial<Record<SockKey, Sock>> = {};
const sockOpen = (k: SockKey) => !!socks[k]?.open();

function managed(o: SockOpts): Sock {
  let ws: WebSocket | null = null;
  let delay = 1000, quickFails = 0, openedAt = 0, lastMsg = 0, everOk = false, paused = false;
  let retryT = 0, pingT = 0, refreshT = 0, guardT = 0, hiddenT = 0;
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
      lastMsg = Date.now();
      if (!everOk) { everOk = true; clearTimeout(guardT); }
      if (document.hidden) return; // 숨김: 해석하지 않는다(보이면 다음 메시지부터)
      let m: any;
      try { m = JSON.parse(e.data); } catch { return; }
      o.onMessage(m);
    };
    s.onclose = () => {
      if (!openedAt) stats[o.ex].fail++;
      clear();
      if (ws === s) { ws = null; gens[o.key]++; notifyState(); }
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
    if (document.hidden) { clearInterval(pingT); pingT = 0; hiddenT = window.setTimeout(() => { hiddenT = -1; close(); }, HIDDEN_CLOSE_MS); }
    else { if (hiddenT > 0) clearTimeout(hiddenT); hiddenT = 0; now(); startPing(); }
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
function idleCheck(key: SockKey, prefix: string) {
  clearTimeout(idleT[key]);
  if (wanted(prefix).length) return;
  idleT[key] = window.setTimeout(() => { if (!wanted(prefix).length) socks[key]?.close(); }, IDLE_CLOSE_MS);
}

// Hyperliquid: activeAssetCtx만(마크·오라클·펀딩·24h 거래대금)
const hlSent = new Set<string>();
const hlMsg = (coin: string, on: boolean) => ({ method: on ? 'subscribe' : 'unsubscribe', subscription: { type: 'activeAssetCtx', coin } });
function hlSync() {
  const s = socks.hl ??= managed({
    key: 'hl', ex: 'hl', url: () => HL_WS, enabled: () => wanted('hl|').length > 0, ping: { method: 'ping' },
    onOpen(send, adopted) {
      hlSent.clear();
      // <head> 인라인은 'ctx|coin' 형식으로 기록한다
      for (const k of adopted ?? []) if (k.startsWith('ctx|')) hlSent.add(k.slice(4));
      diffHl(send);
    },
    onMessage(m) {
      if (m.channel !== 'activeAssetCtx') return;
      const c = m.data.ctx;
      put(m.data.coin, 'hl', +c.markPx, +c.oraclePx, +c.funding, 'mark');
      if (c.dayNtlVlm !== undefined) putVol(m.data.coin, +c.dayNtlVlm);
    },
  });
  idleCheck('hl', 'hl|');
  if (!s.open()) { s.ensure(); return; }
  diffHl(s.send);
}
function diffHl(send: (m: object) => void) {
  const w = new Set(wanted('hl|'));
  for (const c of w) if (!hlSent.has(c)) { send(hlMsg(c, true)); hlSent.add(c); }
  for (const c of [...hlSent]) if (!w.has(c)) { send(hlMsg(c, false)); hlSent.delete(c); }
}

// Binance: /market(체결·티커·마크) + /public(종목 페이지 첫 값용 bookTicker만, 잠깐)
type BnPath = 'market' | 'public';
const bnAt: Record<BnPath, Set<string>> = { market: new Set(), public: new Set() };
let bnId = 2;
const arrWaiters = new Set<(d: any[]) => void>();
const bookKey = (sym: string) => `bn:public|${bnBook(sym)}`;
/** 체결가(aggTrade·ticker·miniTicker의 c)를 받았으면 임시값용 bookTicker 해제 */
function dropBook(sym: string) { if (refs.delete(bookKey(sym))) bnSync('public'); }
function bnOnMessage(path: BnPath) {
  const key: SockKey = `bn:${path}`;
  return (m: any) => {
    const d = m.data;
    if (!d) return;
    if (Array.isArray(d)) { arrWaiters.forEach((f) => f(d)); return; } // !miniTicker@arr: 움직인 종목 계산에만(잠깐 열고 닫음)
    const s: string = d.s;
    switch (d.e) {
      case 'aggTrade': put(s, key, +d.p, null, null, 'trade', +d.T); dropBook(s); break;
      case '24hrTicker': case '24hrMiniTicker': put(s, key, +d.c, null, null, 'ticker', +d.E); putVol(s, +d.q); dropBook(s); break;
      case 'markPriceUpdate': marks.set(s, +d.p); put(s, key, null, +d.i, d.r === '' || d.r == null ? null : +d.r, null); break; // 마크가는 대표가 아님
      case 'bookTicker': { const b = +d.b, a = +d.a; if (b > 0 && a > 0) put(s, key, (b + a) / 2, null, null, 'mid'); break; } // 임시값(체결가가 오면 교체)
    }
  };
}
const bnStreams = (path: BnPath) => wanted(`bn:${path}|`);
// 구독 변경 묶음: 250ms 디바운스 + 경로당 최소 간격 250ms(SUBSCRIBE·UNSUBSCRIBE 2건 → 초당 8건 이하, Binance 한도 초당 10건)
const BN_GAP_MS = 250;
const bnT: Record<BnPath, number> = { market: 0, public: 0 };
const bnSent: Record<BnPath, number> = { market: 0, public: 0 };
function bnSync(path: BnPath = 'market') {
  if (bnDown) return;
  const key: SockKey = `bn:${path}`;
  const s = socks[key] ??= managed({
    key, ex: 'bn', url: () => { const w = bnStreams(path); bnAt[path] = new Set(w); return bnUrl(path, w); },
    enabled: () => bnStreams(path).length > 0, ping: { method: 'LIST_SUBSCRIPTIONS', id: 1 },
    onOpen(send, adopted) { if (adopted) bnAt[path] = new Set(adopted); diffBn(path, send); },
    onMessage: bnOnMessage(path),
    onNeverOk() { if (path === 'market' && !bnDown) { bnDown = true; notifyState(); } },
  });
  idleCheck(key, `bn:${path}|`);
  if (!s.open()) { s.ensure(); return; }
  clearTimeout(bnT[path]);
  bnT[path] = window.setTimeout(() => { bnSent[path] = Date.now(); diffBn(path, s.send); }, Math.max(BN_GAP_MS - (Date.now() - bnSent[path]), path === 'public' ? 0 : BN_GAP_MS));
}
function diffBn(path: BnPath, send: (m: object) => void) {
  const w = new Set(bnStreams(path));
  const add = [...w].filter((x) => !bnAt[path].has(x)), del = [...bnAt[path]].filter((x) => !w.has(x));
  if (add.length) send({ method: 'SUBSCRIBE', params: add, id: bnId++ });
  if (del.length) send({ method: 'UNSUBSCRIBE', params: del, id: bnId++ });
  bnAt[path] = w;
}

/**
 * 구독 키: 목록 행 = <sym>@miniTicker(화면 근처 행만, rows.ts), 상세 = aggTrade + ticker(첫 값·거래대금) + markPrice(펀딩)
 * + 아직 체결가가 없으면 /public bookTicker(중간가 임시값, 체결가가 오면 해제)
 */
function streamKeys(v: VenueRef, level: Level): string[] {
  if (v.ex === 'hl') return [`hl|${v.sym}`];
  if (level === 'row') return [`bn:market|${bnMini(v.sym)}`];
  const k = [`bn:market|${bnTrade(v.sym)}`, `bn:market|${bnTicker(v.sym)}`, `bn:market|${bnMark(v.sym)}`];
  const cur = get(v.sym);
  if (!cur || cur.kind === 'mid') k.push(bookKey(v.sym));
  return k;
}
function syncAll(keys: string[]) {
  let h = false, m = false, p = false;
  for (const k of keys) { if (k.startsWith('hl|')) h = true; else if (k.startsWith('bn:market|')) m = true; else p = true; }
  if (h) hlSync();
  if (m) bnSync('market');
  if (p) bnSync('public');
}

/** 구독. 돌려받은 함수로 해제(실제 해제는 10초 뒤). cb는 그 심볼 값이 바뀐 프레임마다 1회 */
export function watch(v: VenueRef, level: Level, cb?: (sym: string) => void): () => void {
  const keys = streamKeys(v, level);
  for (const k of keys) {
    clearTimeout(releaseT.get(k));
    releaseT.delete(k);
    refs.set(k, (refs.get(k) ?? 0) + 1);
  }
  if (cb) { let s = listeners.get(v.sym); if (!s) { listeners.set(v.sym, (s = new Set())); if (!vals.get(v.sym)?.at) told.delete(v.sym); } s.add(cb); }
  syncAll(keys);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (cb) { const s = listeners.get(v.sym); s?.delete(cb); if (s && !s.size) listeners.delete(v.sym); }
    for (const k of keys) {
      if (!refs.has(k)) continue; // 임시값용 bookTicker처럼 이미 해제된 키
      const n = refs.get(k)! - 1;
      if (n > 0) { refs.set(k, n); continue; }
      refs.set(k, 0);
      clearTimeout(releaseT.get(k));
      releaseT.set(k, window.setTimeout(() => { releaseT.delete(k); if (!refs.get(k)) { refs.delete(k); syncAll([k]); } }, RELEASE_MS));
    }
  };
}

/** 같은 소켓(지금 열린)에서 받은 실시간 값만. 끊겼거나 다시 연결된 뒤 아직 새 값이 없으면 null */
export function get(sym: string): Val | null {
  const v = vals.get(sym);
  if (!v || !v.at || v.gen !== gens[v.key] || !sockOpen(v.key)) return null;
  return v;
}
/** 마지막으로 받은 값(연결이 끊겼어도). 끊김 표시(흐리게)용 */
export const last = (sym: string): Val | null => vals.get(sym) ?? null;
/** 연결 상태 변화(열림·끊김·Binance 불가) */
export const onState = (f: () => void) => { stateListeners.add(f); return () => stateListeners.delete(f); };
function notifyState() { stateListeners.forEach((f) => f()); }
export const isBinanceDown = () => bnDown;
/** 그 거래소 연결이 열려 있는지(Binance는 market 소켓 기준) */
export const connected = (ex: Ex) => sockOpen(ex === 'hl' ? 'hl' : 'bn:market');

/**
 * Binance 전 종목 최근 체결가 모으기(!miniTicker@arr, 목록과 같은 스트림): 1초마다 바뀐 종목만 오므로 collectMs 동안 모아 합친다.
 * want(symbol)를 주면 원하는 심볼이 모두 모이는 즉시 끝낸다. timeoutMs 안에 아무것도 없으면 null. 원하는 심볼만 남긴다
 */
export function lastArrOnce(want?: Set<string>, timeoutMs = 5000, collectMs = 3000): Promise<Map<string, number> | null> {
  return new Promise((res) => {
    const k = `bn:market|${BN_ARR}`;
    const got = new Map<string, number>();
    let collectT = 0, finished = false;
    const done = (ok: boolean) => {
      if (finished) return;
      finished = true;
      clearTimeout(t); clearTimeout(collectT);
      arrWaiters.delete(on);
      const n = (refs.get(k) ?? 1) - 1;
      if (n > 0) refs.set(k, n); else { refs.delete(k); bnSync('market'); }
      res(ok && got.size ? got : null);
    };
    const on = (d: any[]) => {
      for (const x of d) if (!want || want.has(x.s)) { const p = +x.c; if (p > 0) got.set(x.s, p); }
      if (want && got.size >= want.size) return done(true);
      if (!collectT) collectT = window.setTimeout(() => done(true), collectMs);
    };
    const t = window.setTimeout(() => done(got.size > 0), timeoutMs);
    arrWaiters.add(on);
    refs.set(k, (refs.get(k) ?? 0) + 1);
    bnSync('market');
  });
}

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

(window as any).__wgS = 1; // <head> 인라인 스크립트: 이미 스토어가 있으면(사이트 내 이동) 새 연결을 열지 않는다

/** 진단 패널(?debug=1)용: 소켓별 연결 여부와 구독 스트림 수 */
export function debugState() {
  const keys: SockKey[] = ['hl', 'bn:market', 'bn:public'];
  return keys.map((k) => ({ key: k, open: sockOpen(k), subs: wanted(`${k}|`).length }));
}
/** 진단 패널용 Binance 마크가(대표가 아님) */
export const debugMark = (sym: string) => marks.get(sym) ?? null;
