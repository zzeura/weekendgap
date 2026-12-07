// 공용 가격 스토어: 브라우저 → 거래소 WebSocket 직결(중계 서버 없음). 가격은 WebSocket으로만 받는다(REST 0회).
//  - 연결은 거래소·엔드포인트당 1개: Hyperliquid 1개, Binance /market(markPrice·ticker·!markPrice@arr) · /public(bookTicker·depth5)
//  - 사이트 내 이동(Astro ClientRouter)에도 소켓과 메모리 값은 유지된다. 페이지는 watch()로 구독만 추가/해제하고,
//    해제는 10초 뒤에 실제로 보낸다(그 사이 다시 필요하면 그대로 재사용).
//  - 메모리 값은 "지금 열린 같은 소켓에서 받은 값"일 때만 돌려준다(get). 소켓이 끊기면 그 값들은 무효(gen 증가).
//  - <head> 인라인 스크립트가 먼저 연 연결(window.__wgWS)을 엔드포인트별로 넘겨받는다(받아 둔 메시지 먼저 처리).
//  - 연결 관리: 지수 백오프(1→30초, 무작위 지연, 연결 직후 끊김 3번이면 최대 2분), 15초 무응답이면 재연결, 23시간마다 갱신,
//    탭이 5분 넘게 숨겨지면 닫기, 오프라인이면 닫고 온라인이면 즉시, pagehide에서 닫고 pageshow(bfcache 복원)에서 즉시 재연결.
import { HL_WS, bnUrl, bnMark, bnTicker, bnBook, bnDepth, FIRST_DEPTH5 } from '../lib/feedplan';

export type Ex = 'hl' | 'bn';
export interface VenueRef { ex: Ex; sym: string; dex?: string; fi?: number }
export type Level = 'row' | 'detail';
/** f: 펀딩비(거래소 원래 주기의 비율: HL 1시간, Binance 정산 주기), sp: 스프레드, vol: 24h 거래대금(USD) */
export interface Val { px: number; ox: number | null; f: number | null; sp: number | null; vol: number | null; kind: 'mark' | 'mid' | 'depth'; at: number; gen: number; key: SockKey }
type SockKey = 'hl' | 'bn:market' | 'bn:public';

const HEARTBEAT_MS = 15_000, PING_MS = 10_000, REFRESH_MS = 23 * 3600_000, HIDDEN_CLOSE_MS = 5 * 60_000, RELEASE_MS = 10_000;
const spreadOf = (bid: number, ask: number) => (bid > 0 && ask > bid ? (ask - bid) / ((ask + bid) / 2) : null);

// ── 연결 통계(텔레메트리, 개인정보 없음)
type Stat = { attempt: number; fail: number; reconnect: number };
const stats: Record<Ex, Stat> = { hl: { attempt: 0, fail: 0, reconnect: 0 }, bn: { attempt: 0, fail: 0, reconnect: 0 } };

type Early = { ws: WebSocket; buf: string[]; subs: string[]; t0?: number };
const early = ((window as any).__wgWS ?? {}) as Record<string, Early>;

const vals = new Map<string, Val>();
const listeners = new Map<string, Set<(sym: string) => void>>();
const anyListeners = new Set<(sym: string) => void>();
const stateListeners = new Set<() => void>();
const gens: Record<SockKey, number> = { hl: 1, 'bn:market': 1, 'bn:public': 1 };
const markSeen = new Set<string>();
let bnDown = false;

function emit(sym: string) {
  listeners.get(sym)?.forEach((f) => f(sym));
  anyListeners.forEach((f) => f(sym));
}
function put(sym: string, key: SockKey, p: Partial<Val>) {
  const cur = vals.get(sym);
  const base: Val = cur && cur.gen === gens[cur.key] && sockOpen(cur.key) ? cur : { px: 0, ox: null, f: null, sp: null, vol: null, kind: 'mid', at: 0, gen: gens[key], key };
  const v = { ...base, ...p };
  if (p.px !== undefined) { v.gen = gens[key]; v.key = key; v.at = Date.now(); }
  vals.set(sym, v);
  emit(sym);
}

// ── 관리형 소켓
interface SockOpts { key: SockKey; ex: Ex; url: () => string; enabled: () => boolean; onOpen: (send: (m: object) => void, adopted: string[] | null) => void; onMessage: (m: any) => void; ping: object; onNeverOk?: () => void }
interface Sock { send(m: object): void; ensure(): void; open(): boolean; close(): void; now(): void }
const socks: Partial<Record<SockKey, Sock>> = {};
const sockOpen = (k: SockKey) => !!socks[k]?.open();

function managed(o: SockOpts): Sock {
  let ws: WebSocket | null = null;
  let delay = 1000, quickFails = 0, openedAt = 0, lastMsg = 0, everOk = false, paused = false;
  let retryT = 0, pingT = 0, refreshT = 0, guardT = 0, hiddenT = 0;
  const clear = () => { clearInterval(pingT); clearTimeout(refreshT); clearTimeout(guardT); };
  const send = (m: object) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
  function opened(s: WebSocket, adopted: string[] | null) {
    openedAt = lastMsg = Date.now();
    o.onOpen(send, adopted);
    pingT = window.setInterval(() => {
      if (s.readyState !== 1) return;
      if (Date.now() - lastMsg > HEARTBEAT_MS) { s.close(); return; }
      s.send(JSON.stringify(o.ping));
    }, PING_MS / 2);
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
      let m: any;
      try { m = JSON.parse(e.data); } catch { return; }
      o.onMessage(m);
    };
    s.onclose = () => {
      if (!openedAt) stats[o.ex].fail++;
      clear();
      if (ws === s) { ws = null; gens[o.key]++; notifyState(); }
      if (paused) return;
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
      if (adopt) for (const d of pre.buf) s.onmessage!(new MessageEvent('message', { data: d }));
      if (adopt) pre.buf.length = 0;
    }
  }
  function close() { clearTimeout(retryT); ws?.close(); }
  function now() { paused = false; clearTimeout(retryT); delay = 1000; quickFails = 0; connect(); }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenT = window.setTimeout(() => { hiddenT = -1; close(); }, HIDDEN_CLOSE_MS);
    else { if (hiddenT > 0) clearTimeout(hiddenT); hiddenT = 0; now(); }
  });
  addEventListener('offline', close);
  addEventListener('online', now);
  addEventListener('pagehide', () => { paused = true; close(); });
  addEventListener('pageshow', (e) => { if ((e as PageTransitionEvent).persisted) now(); });
  return { send, ensure: () => { if (!ws) now(); }, open: () => ws?.readyState === 1, close, now };
}

// ── 구독 참조 카운트(스트림 키 → 수). 해제는 10초 뒤
const refs = new Map<string, number>(); // 'hl|ctx|coin', 'hl|bbo|coin', 'bn:market|stream', 'bn:public|stream'
const releaseT = new Map<string, number>();
const wanted = (prefix: string) => [...refs.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));

// Hyperliquid
const hlSent = new Set<string>(); // 이 연결에서 보낸 구독 키('ctx|coin', 'bbo|coin')
const hlMsg = (k: string, on: boolean) => {
  const [type, coin] = k.split('|');
  return { method: on ? 'subscribe' : 'unsubscribe', subscription: { type: type === 'ctx' ? 'activeAssetCtx' : 'bbo', coin } };
};
function hlSync() {
  const s = socks.hl ??= managed({
    key: 'hl', ex: 'hl', url: () => HL_WS, enabled: () => wanted('hl|').length > 0, ping: { method: 'ping' },
    onOpen(send, adopted) {
      hlSent.clear();
      for (const k of adopted ?? []) hlSent.add(k);
      diffHl(send);
    },
    onMessage(m) {
      if (m.channel === 'activeAssetCtx') {
        const c = m.data.ctx;
        put(m.data.coin, 'hl', { px: Number(c.markPx), ox: Number(c.oraclePx), f: Number(c.funding), vol: Number(c.dayNtlVlm), kind: 'mark' });
      } else if (m.channel === 'bbo') {
        const [b, a] = m.data.bbo;
        const sp = spreadOf(Number(b?.px), Number(a?.px));
        if (sp !== null && vals.has(m.data.coin)) { const v = vals.get(m.data.coin)!; v.sp = sp; emit(m.data.coin); }
      }
    },
  });
  if (!s.open()) { s.ensure(); return; }
  diffHl(s.send);
}
function diffHl(send: (m: object) => void) {
  const w = new Set(wanted('hl|'));
  for (const k of w) if (!hlSent.has(k)) { send(hlMsg(k, true)); hlSent.add(k); }
  for (const k of [...hlSent]) if (!w.has(k)) { send(hlMsg(k, false)); hlSent.delete(k); }
}

// Binance
const bnAt: Record<'market' | 'public', Set<string>> = { market: new Set(), public: new Set() };
let bnId = 2;
const fiOf = new Map<string, number>();
const arrWaiters = new Set<(xs: { s: string; p: number }[]) => void>();
function bnOnMessage(path: 'market' | 'public') {
  return (m: any) => {
    const d = m.data;
    if (!d) return;
    if (Array.isArray(d)) { // !markPrice@arr@1s
      const xs = d.map((x: any) => ({ s: x.s as string, p: Number(x.p) }));
      arrWaiters.forEach((f) => f(xs));
      return;
    }
    const key: SockKey = `bn:${path}`;
    if (d.e === 'markPriceUpdate') {
      const first = !markSeen.has(d.s);
      markSeen.add(d.s);
      put(d.s, key, { px: Number(d.p), ox: Number(d.i), f: Number(d.r), kind: 'mark' });
      if (first) bnFirstMark(d.s);
    } else if (d.e === '24hrTicker') {
      const v = vals.get(d.s);
      if (v) { v.vol = Number(d.q); emit(d.s); } else put(d.s, key, { vol: Number(d.q) });
    } else if (d.e === 'bookTicker') {
      const bid = Number(d.b), ask = Number(d.a), sp = spreadOf(bid, ask);
      if (!markSeen.has(d.s) && bid > 0 && ask > 0) put(d.s, key, { px: (bid + ask) / 2, sp, kind: 'mid' });
      else if (sp !== null && vals.has(d.s)) { vals.get(d.s)!.sp = sp; emit(d.s); }
    } else if (d.e === 'depthUpdate') {
      const b = Number(d.b?.[0]?.[0]), a = Number(d.a?.[0]?.[0]);
      if (!markSeen.has(d.s) && b > 0 && a > 0 && !(vals.get(d.s)?.at)) put(d.s, key, { px: (b + a) / 2, sp: spreadOf(b, a), kind: 'depth' });
    }
  };
}
/** 첫 markPrice 뒤: 목록 행의 bookTicker(첫 표시용)와 depth5는 해제 */
function bnFirstMark(sym: string) {
  const s = sym.toLowerCase();
  for (const k of [...refs.keys()]) {
    if (k === `bn:public|${s}@depth5@100ms` || k === `bn:public|row:${s}@bookTicker`) refs.delete(k);
  }
  bnSync('public');
}
const bnStreams = (path: 'market' | 'public') => [...new Set(wanted(`bn:${path}|`).map((x) => x.replace(/^row:/, '')))];
const bnLast: Record<'market' | 'public', number> = { market: 0, public: 0 };
function bnSync(path: 'market' | 'public') {
  if (bnDown) return;
  const key: SockKey = `bn:${path}`;
  const s = socks[key] ??= managed({
    key, ex: 'bn', url: () => { const w = bnStreams(path); bnAt[path] = new Set(w); return bnUrl(path, w); },
    enabled: () => bnStreams(path).length > 0, ping: { method: 'LIST_SUBSCRIPTIONS', id: 1 },
    onOpen(send, adopted) { if (adopted) bnAt[path] = new Set(adopted); diffBn(path, send); },
    onMessage: bnOnMessage(path),
    onNeverOk() { if (!bnDown) { bnDown = true; notifyState(); } },
  });
  if (!s.open()) { s.ensure(); return; }
  // 초당 메시지 한도(10) 안에서: 50ms 모아 한 번에
  clearTimeout(bnLast[path]);
  bnLast[path] = window.setTimeout(() => diffBn(path, s.send), 50);
}
function diffBn(path: 'market' | 'public', send: (m: object) => void) {
  const w = new Set(bnStreams(path));
  const add = [...w].filter((x) => !bnAt[path].has(x)), del = [...bnAt[path]].filter((x) => !w.has(x));
  if (add.length) send({ method: 'SUBSCRIBE', params: add, id: bnId++ });
  if (del.length) send({ method: 'UNSUBSCRIBE', params: del, id: bnId++ });
  bnAt[path] = w;
}

function streamKeys(v: VenueRef, level: Level): string[] {
  if (v.ex === 'hl') return level === 'detail' ? [`hl|ctx|${v.sym}`, `hl|bbo|${v.sym}`] : [`hl|ctx|${v.sym}`];
  const k: string[] = [`bn:market|${bnMark(v.sym)}`];
  if (level === 'detail') {
    k.push(`bn:market|${bnTicker(v.sym)}`, `bn:public|${bnBook(v.sym)}`);
    if (FIRST_DEPTH5 && !markSeen.has(v.sym)) k.push(`bn:public|${bnDepth(v.sym)}`);
  } else if (!markSeen.has(v.sym)) k.push(`bn:public|row:${bnBook(v.sym)}`);
  return k;
}
function syncAll(keys: string[]) {
  if (keys.some((k) => k.startsWith('hl|'))) hlSync();
  if (keys.some((k) => k.startsWith('bn:market|'))) bnSync('market');
  if (keys.some((k) => k.startsWith('bn:public|'))) bnSync('public');
}

/** 구독. 돌려받은 함수로 해제(실제 해제는 10초 뒤). cb는 그 심볼 값이 바뀔 때마다 */
export function watch(v: VenueRef, level: Level, cb?: (sym: string) => void): () => void {
  if (v.fi) fiOf.set(v.sym, v.fi);
  const keys = streamKeys(v, level);
  for (const k of keys) {
    clearTimeout(releaseT.get(k));
    releaseT.delete(k);
    refs.set(k, (refs.get(k) ?? 0) + 1);
  }
  if (cb) { let s = listeners.get(v.sym); if (!s) listeners.set(v.sym, (s = new Set())); s.add(cb); }
  syncAll(keys);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (cb) listeners.get(v.sym)?.delete(cb);
    for (const k of keys) {
      const n = (refs.get(k) ?? 0) - 1;
      if (n > 0) { refs.set(k, n); continue; }
      if (!refs.has(k)) continue;
      refs.set(k, 0);
      clearTimeout(releaseT.get(k));
      releaseT.set(k, window.setTimeout(() => { if (!refs.get(k)) { refs.delete(k); syncAll([k]); } releaseT.delete(k); }, RELEASE_MS));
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
export const onAny = (f: (sym: string) => void) => { anyListeners.add(f); return () => anyListeners.delete(f); };
/** 연결 상태 변화(열림·끊김·Binance 불가) */
export const onState = (f: () => void) => { stateListeners.add(f); return () => stateListeners.delete(f); };
function notifyState() { stateListeners.forEach((f) => f()); }
export const isBinanceDown = () => bnDown;
/** 그 거래소 연결이 열려 있는지(Binance는 market 소켓 기준) */
export const connected = (ex: Ex) => (ex === 'hl' ? sockOpen('hl') : sockOpen('bn:market') || sockOpen('bn:public'));
export const fundingHours = (sym: string) => fiOf.get(sym) ?? 8;

/**
 * Binance 전 종목 마크가 스냅샷(!markPrice@arr@1s): 바이낸스는 이 스트림을 1초마다 여러 메시지로 나눠 보낸다
 * (2026-12-07 실측: 첫 메시지에 코인 선물만 747개 오고 주식 선물은 다음 메시지에). 그래서 첫 메시지 뒤 collectMs 동안 모아 합친 뒤 해제한다.
 * want(symbol)를 주면 원하는 심볼이 모두 모이는 즉시 끝낸다. timeoutMs 안에 아무것도 없으면 null.
 */
export function markArrOnce(want?: Set<string>, timeoutMs = 5000, collectMs = 2200): Promise<Map<string, number> | null> {
  return new Promise((res) => {
    const k = 'bn:market|!markPrice@arr@1s';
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
    const on = (xs: { s: string; p: number }[]) => {
      for (const x of xs) if (x.p > 0) got.set(x.s, x.p);
      if (want && [...want].every((s) => got.has(s))) return done(true);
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
  // bfcache로 돌아오면 이어서 새로 센다
  for (const x of Object.values(stats)) x.attempt = x.fail = x.reconnect = 0;
  fps.length = 0;
});

(window as any).__wgS = 1; // <head> 인라인 스크립트: 이미 스토어가 있으면(사이트 내 이동) 새 연결을 열지 않는다
