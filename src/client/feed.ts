// 실시간 시세: 방문자 브라우저 → 거래소 WebSocket 직접 연결(서버 중계 없음). 가격·지수가·펀딩·호가·거래대금은 모두 WS로만 받는다(REST 0회).
//  - Hyperliquid: wss://api.hyperliquid.xyz/ws 연결 1개에 모든 구독을 묶는다.
//      activeAssetCtx{coin} 마크·오라클·펀딩(1시간)·24h 거래대금(구독 즉시 스냅샷 1건 → 이후 변경 시)
//      bbo{coin}            최우선 매수·매도 → 스프레드(상세만)
//  - Binance USDⓈ-M: 스트림이 엔드포인트별로 나뉘어 있어(2026-12 실측) 엔드포인트당 연결 1개, 최대 2개.
//      /market/stream  <sym>@markPrice@1s(p 마크, i 인덱스, r 펀딩) · <sym>@ticker(q 24h 거래대금)
//      /public/stream  <sym>@bookTicker(b/a 최우선 호가) — 첫 표시는 이것의 중간값(가장 빨리 온다), markPrice가 오면 전환
//    첫 연결이 10초 안에 아무 메시지도 못 받으면(예: 미국 IP 차단) onBinanceDown으로 알리고 Binance 값은 버린다.
// 모드:
//  - 상세(종목 페이지): 모든 거래소를 상세 구독. <head> 인라인 스크립트가 먼저 연 연결(window.__wgWS)을 넘겨받는다
//  - 목록(홈·미지원 페이지, dynamic): 화면에 보이는 행만 구독(HL activeAssetCtx, Binance markPrice@1s). 관심종목(detail)은 항상 상세
// 연결 관리(공통): 지수 백오프(1→2→4…최대 30초, 무작위 지연, 연결 직후 끊김 3번이면 최대 2분), 15초 무응답이면 재연결,
//  23시간마다 미리 재연결, 탭이 5분 넘게 숨겨지면 닫고 보이면 즉시 연결, 오프라인이면 닫고 온라인이면 즉시 연결
import { HL_WS, BN_WS, bnUrl, bnMark, bnTicker, bnBook, hlDetailSubs, hlRowSub } from '../lib/feedplan';

export interface FeedVenue { ex: 'hl' | 'bn'; dex?: string; sym: string; fi?: number }
/** mid: Binance bookTicker 중간값(markPrice가 오기 전 첫 표시용) */
export interface Patch { px?: number; ox?: number; f?: number; sp?: number; vol?: number; mid?: boolean }
export interface FeedOptions {
  venues: FeedVenue[];
  /** 마크·오라클·펀딩·스프레드까지 받을 심볼 */
  detail: Set<string>;
  onPatch: (sym: string, p: Patch) => void;
  onBinanceDown?: () => void;
  /** 목록 모드: 처음엔 detail만, setVisible로 보이는 행을 구독 */
  dynamic?: boolean;
}
export interface Feed { setVisible(syms: Set<string>): void }

const HOURS_PER_YEAR = 24 * 365;
const spreadOf = (bid: number, ask: number) => (bid > 0 && ask > bid ? (ask - bid) / ((ask + bid) / 2) : undefined);
const HEARTBEAT_MS = 15_000, PING_MS = 10_000, REFRESH_MS = 23 * 3600_000, HIDDEN_CLOSE_MS = 5 * 60_000;
const HL_MAX_ROW_SUBS = 100; // IP당 구독 한도(1000) 안에서 넉넉히

// ── 연결 통계(거래소별 시도·실패·재연결 횟수). 페이지를 떠날 때 sendBeacon으로 1회 보낸다(개인정보 없음)
type Stat = { attempt: number; fail: number; reconnect: number };
const stats: Record<'hl' | 'bn', Stat> = { hl: { attempt: 0, fail: 0, reconnect: 0 }, bn: { attempt: 0, fail: 0, reconnect: 0 } };
let beaconSent = false;
addEventListener('pagehide', () => {
  if (beaconSent || !(stats.hl.attempt + stats.bn.attempt)) return;
  beaconSent = true;
  navigator.sendBeacon?.('/api/telemetry', JSON.stringify(stats));
});

/** <head> 인라인 스크립트가 먼저 연 연결: 주소 → { ws, buf(받아 둔 메시지), subs(구독 전송 여부) } */
type Early = { ws: WebSocket; buf: string[]; subs: boolean; t0?: number };
const early = ((window as any).__wgWS ?? {}) as Record<string, Early>;

interface SockOpts {
  ex: 'hl' | 'bn';
  url: () => string;
  /** 연결할 구독이 있는지(없으면 열지 않는다) */
  enabled?: () => boolean;
  onOpen: (send: (m: object) => void) => void;
  onMessage: (m: any) => void;
  ping: object;
  /** 첫 연결이 끝내 성공하지 못했을 때(true를 돌려주면 더 시도하지 않음) */
  onNeverOk?: () => boolean;
}

function managedSocket(o: SockOpts) {
  let ws: WebSocket | null = null;
  let delay = 1000, quickFails = 0, openedAt = 0, lastMsg = 0, everOk = false, stopped = false;
  let retryT = 0, pingT = 0, refreshT = 0, guardT = 0, hiddenT = 0;
  const clear = () => { clearInterval(pingT); clearTimeout(refreshT); clearTimeout(guardT); };
  const send = (m: object) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };

  function opened(s: WebSocket, subscribe: boolean, t0?: number) {
    openedAt = lastMsg = Date.now();
    const w = window as any;
    w.__wgOpen ??= {};
    w.__wgOpen[o.ex] ??= t0 ?? performance.now(); // 측정용: 거래소별 첫 연결(열림) 시각
    if (subscribe) o.onOpen(send);
    // 하트비트: 앱 수준 ping(응답도 메시지로 온다), 15초 동안 조용하면 끊고 다시 연결
    pingT = window.setInterval(() => {
      if (s.readyState !== 1) return;
      if (Date.now() - lastMsg > HEARTBEAT_MS) { s.close(); return; }
      s.send(JSON.stringify(o.ping));
    }, PING_MS / 2);
    refreshT = window.setTimeout(() => s.close(), REFRESH_MS);
  }

  function connect() {
    clearTimeout(retryT);
    if (stopped || ws || !navigator.onLine || (document.visibilityState === 'hidden' && hiddenT === -1)) return;
    if (o.enabled && !o.enabled()) return;
    const url = o.url();
    const pre = early[url];
    delete early[url];
    const adopt = pre && pre.ws.readyState <= 1;
    if (adopt) (window as any).__wgAdopted = ((window as any).__wgAdopted ?? 0) + 1;
    const s = (ws = adopt ? pre.ws : new WebSocket(url));
    const st = stats[o.ex];
    if (st.attempt++) st.reconnect++;
    openedAt = 0;
    if (!everOk) guardT = window.setTimeout(() => { if (!everOk && o.onNeverOk?.()) stop(); else s.close(); }, 10_000);
    s.onmessage = (e) => {
      lastMsg = Date.now();
      if (!everOk) { everOk = true; clearTimeout(guardT); }
      let m: any;
      try { m = JSON.parse(e.data); } catch { return; }
      o.onMessage(m);
    };
    s.onclose = () => {
      if (!openedAt) stats[o.ex].fail++; // 열리기 전에 닫힘 = 연결 실패
      clear();
      if (ws === s) ws = null;
      if (stopped) return;
      // 연결 직후 끊김이 이어지면 대기를 더 늘린다
      const quick = !openedAt || Date.now() - openedAt < 10_000;
      quickFails = quick ? quickFails + 1 : 0;
      if (!quick) delay = 1000;
      const cap = quickFails >= 3 ? 120_000 : 30_000;
      const wait = delay * (0.7 + Math.random() * 0.6);
      delay = Math.min(delay * 2, cap);
      retryT = window.setTimeout(connect, wait);
    };
    if (adopt && s.readyState === 1) {
      // 인라인이 이미 열고 구독까지 보냈다 → 구독은 다시 보내지 않고, 받아 둔 메시지를 먼저 처리
      opened(s, !pre.subs, pre.t0);
      for (const d of pre.buf) s.onmessage!(new MessageEvent('message', { data: d }));
    } else {
      s.onopen = () => opened(s, true);
      if (adopt) for (const d of pre.buf) s.onmessage!(new MessageEvent('message', { data: d }));
    }
  }
  function close() { clearTimeout(retryT); ws?.close(); }
  function stop() { stopped = true; close(); }
  function now() { clearTimeout(retryT); delay = 1000; quickFails = 0; connect(); }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenT = window.setTimeout(() => { hiddenT = -1; close(); }, HIDDEN_CLOSE_MS);
    } else {
      if (hiddenT > 0) clearTimeout(hiddenT);
      hiddenT = 0;
      now();
    }
  });
  addEventListener('offline', close);
  addEventListener('online', now);
  connect();
  return { send, ensure: () => { if (!ws) now(); }, open: () => ws?.readyState === 1 };
}

function hyperliquid(o: FeedOptions) {
  const hl = o.venues.filter((v) => v.ex === 'hl');
  if (!hl.length) return null;
  const detail = hl.filter((v) => o.detail.has(v.sym)).map((v) => v.sym);
  // 상세 구독은 고정, 목록 행 구독(activeAssetCtx)은 보이는 행만
  const rows = new Set<string>(o.dynamic ? [] : hl.filter((v) => !o.detail.has(v.sym)).map((v) => v.sym));
  const sock = managedSocket({
    ex: 'hl',
    url: () => HL_WS,
    ping: { method: 'ping' },
    onOpen(send) {
      detail.flatMap(hlDetailSubs).forEach(send);
      rows.forEach((coin) => send(hlRowSub(coin)));
    },
    onMessage(m) {
      if (m.channel === 'activeAssetCtx') {
        const c = m.data.ctx;
        o.onPatch(m.data.coin, { px: Number(c.markPx), ox: Number(c.oraclePx), f: Number(c.funding) * HOURS_PER_YEAR, vol: Number(c.dayNtlVlm) });
      } else if (m.channel === 'bbo') {
        const [b, a] = m.data.bbo;
        const sp = spreadOf(Number(b?.px), Number(a?.px));
        if (sp !== undefined) o.onPatch(m.data.coin, { sp });
      }
    },
  });
  const hlSet = new Set(hl.map((v) => v.sym));
  return (visible: Set<string>) => {
    const want = new Set([...visible].filter((s) => hlSet.has(s) && !o.detail.has(s)).slice(0, HL_MAX_ROW_SUBS));
    for (const c of rows) if (!want.has(c)) { rows.delete(c); sock.send({ method: 'unsubscribe', subscription: { type: 'activeAssetCtx', coin: c } }); }
    for (const c of want) if (!rows.has(c)) { rows.add(c); sock.send(hlRowSub(c)); }
  };
}

function binance(o: FeedOptions) {
  const bn = o.venues.filter((v) => v.ex === 'bn');
  if (!bn.length) return null;
  const fi = new Map(bn.map((v) => [v.sym, v.fi || 8]));
  const detail = bn.filter((v) => o.detail.has(v.sym)).map((v) => v.sym);
  const markSeen = new Set<string>();
  let onFirstMark = (_sym: string) => {};
  let down = false;
  const neverOk = () => {
    if (!down) { down = true; o.onBinanceDown?.(); }
    return true;
  };
  const onMessage = (m: any) => {
    const d = m.data;
    if (!d) return; // ping 응답 등
    if (d.e === 'markPriceUpdate') {
      if (!markSeen.has(d.s)) { markSeen.add(d.s); onFirstMark(d.s); }
      o.onPatch(d.s, { px: Number(d.p), ox: Number(d.i), f: Number(d.r) * (24 / (fi.get(d.s) ?? 8)) * 365 });
    } else if (d.e === '24hrTicker') {
      o.onPatch(d.s, { vol: Number(d.q) });
    } else if (d.e === 'bookTicker') {
      const bid = Number(d.b), ask = Number(d.a);
      const sp = spreadOf(bid, ask);
      // markPrice가 오기 전에는 중간값으로 먼저 보여 준다
      if (!markSeen.has(d.s) && bid > 0 && ask > 0) o.onPatch(d.s, { px: (bid + ask) / 2, mid: true, ...(sp !== undefined ? { sp } : {}) });
      else if (sp !== undefined) o.onPatch(d.s, { sp });
    }
  };
  // 앱 수준 ping: 구독 목록 조회(응답이 메시지로 와서 하트비트가 유지된다)
  const ping = { method: 'LIST_SUBSCRIPTIONS', id: 1 };
  let id = 2;
  /** 엔드포인트 하나의 연결: 고정 스트림 + 동적 스트림(SUBSCRIBE/UNSUBSCRIBE). 연결 전이면 지금 원하는 목록으로 연결 주소를 만든다 */
  const dyn = (path: 'market' | 'public', fixed: string[], rows: Set<string>) => {
    let atConnect = new Set<string>();
    const want = () => [...new Set([...fixed, ...rows])];
    const diff = (send: (m: object) => void) => {
      const w = new Set(want());
      const add = [...w].filter((x) => !atConnect.has(x)), del = [...atConnect].filter((x) => !w.has(x));
      if (add.length) send({ method: 'SUBSCRIBE', params: add, id: id++ });
      if (del.length) send({ method: 'UNSUBSCRIBE', params: del, id: id++ });
      atConnect = w;
    };
    const sock = managedSocket({
      ex: 'bn',
      url: () => { const w = want(); atConnect = new Set(w); return bnUrl(path, w); },
      enabled: () => want().length > 0,
      ping, onMessage, onNeverOk: neverOk,
      onOpen: diff,
    });
    let t = 0;
    // 연결 전이면 즉시 연결(첫 화면 우선), 연결 중이면 50ms 모아 한 번에 보낸다(초당 메시지 한도 10)
    return () => {
      clearTimeout(t);
      if (!sock.open()) { sock.ensure(); return; }
      t = window.setTimeout(() => diff(sock.send), 50);
    };
  };
  // market: 상세(markPrice+ticker) 고정 + 목록 행 markPrice@1s
  // public: 상세 bookTicker 고정 + 목록 행 bookTicker는 첫 표시용(markPrice가 오면 해제 — 호가 변화마다 와서 많다)
  const markRows = new Set<string>(o.dynamic ? [] : bn.filter((v) => !o.detail.has(v.sym)).map((v) => bnMark(v.sym)));
  const bookRows = new Set<string>();
  const syncMarket = dyn('market', [...detail.map(bnMark), ...detail.map(bnTicker)], markRows);
  const syncPublic = dyn('public', detail.map(bnBook), bookRows);
  onFirstMark = (sym) => { if (bookRows.delete(bnBook(sym))) syncPublic(); };
  const bnSet = new Set(bn.map((v) => v.sym));
  return (visible: Set<string>) => {
    if (down) return;
    markRows.clear();
    bookRows.clear();
    for (const s of visible) {
      if (!bnSet.has(s) || o.detail.has(s)) continue;
      markRows.add(bnMark(s));
      if (!markSeen.has(s)) bookRows.add(bnBook(s));
    }
    syncMarket();
    syncPublic();
  };
}

export function startFeed(o: FeedOptions): Feed {
  const h = hyperliquid(o);
  const b = binance(o);
  return { setVisible(syms) { h?.(syms); b?.(syms); } };
}
