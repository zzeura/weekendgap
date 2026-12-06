// 실시간 시세: 방문자 브라우저 → 거래소 WebSocket 직접 연결(서버 중계 없음). 가격·지수가·펀딩·호가·거래대금은 모두 WS로만 받는다(REST 0회).
//  - Hyperliquid: wss://api.hyperliquid.xyz/ws 연결 1개에 모든 구독을 묶는다.
//      allMids{dex}         목록용 중간가(필요한 dex만)
//      activeAssetCtx{coin} 상세용 마크·오라클·펀딩(1시간)·24h 거래대금
//      bbo{coin}            상세용 최우선 매수·매도 → 스프레드
//  - Binance USDⓈ-M: 2026-12 기준 스트림이 엔드포인트별로 나뉘어 있어(실측) 엔드포인트당 연결 1개, 최대 2개.
//      /market/stream  <sym>@markPrice@1s(p 마크, i 인덱스, r 펀딩) · <sym>@ticker(q 24h 거래대금)
//      /public/stream  <sym>@bookTicker(b/a 최우선 호가)  ※ 레거시 /stream은 markPrice를 보내지 않는다
//    첫 연결이 10초 안에 아무 메시지도 못 받으면(예: 미국 IP 차단) onBinanceDown으로 알리고 Binance 값은 버린다.
// 연결 관리(공통):
//  - 끊기면 지수 백오프(1→2→4…최대 30초, 무작위 지연). 연결 직후(10초 안) 끊김이 3번 이어지면 최대 2분까지 늘린다
//  - 하트비트: 10초마다 앱 수준 ping, 15초 동안 메시지가 없으면 끊고 다시 연결
//  - 23시간마다 미리 재연결(Binance는 24시간에 강제 종료)
//  - 탭이 5분 넘게 숨겨지면 닫고, 다시 보이면 즉시 연결
//  - 오프라인이면 닫고, 온라인이 되면 즉시 연결
export interface FeedVenue { ex: 'hl' | 'bn'; dex?: string; sym: string; fi?: number }
export interface Patch { px?: number; ox?: number; f?: number; sp?: number; vol?: number }
export interface FeedOptions {
  venues: FeedVenue[];
  /** 마크·오라클·펀딩·스프레드까지 받을 심볼 */
  detail: Set<string>;
  onPatch: (sym: string, p: Patch) => void;
  onBinanceDown?: () => void;
}

const HOURS_PER_YEAR = 24 * 365;
const spreadOf = (bid: number, ask: number) => (bid > 0 && ask > bid ? (ask - bid) / ((ask + bid) / 2) : undefined);

const HEARTBEAT_MS = 15_000, PING_MS = 10_000, REFRESH_MS = 23 * 3600_000, HIDDEN_CLOSE_MS = 5 * 60_000;

// ── 연결 통계(거래소별 시도·실패·재연결 횟수). 페이지를 떠날 때 sendBeacon으로 1회 보낸다(개인정보 없음)
type Stat = { attempt: number; fail: number; reconnect: number };
const stats: Record<'hl' | 'bn', Stat> = { hl: { attempt: 0, fail: 0, reconnect: 0 }, bn: { attempt: 0, fail: 0, reconnect: 0 } };
let beaconSent = false;
addEventListener('pagehide', () => {
  if (beaconSent || !(stats.hl.attempt + stats.bn.attempt)) return;
  beaconSent = true;
  navigator.sendBeacon?.('/api/telemetry', JSON.stringify(stats));
});

interface SockOpts {
  ex: 'hl' | 'bn';
  url: string;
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

  function connect() {
    clearTimeout(retryT);
    if (stopped || ws || !navigator.onLine || document.visibilityState === 'hidden' && hiddenT === -1) return;
    const s = (ws = new WebSocket(o.url));
    const st = stats[o.ex];
    if (st.attempt++) st.reconnect++;
    openedAt = 0;
    if (!everOk) guardT = window.setTimeout(() => { if (!everOk && o.onNeverOk?.()) stop(); else s.close(); }, 10_000);
    s.onopen = () => {
      openedAt = lastMsg = Date.now();
      o.onOpen((m) => s.readyState === 1 && s.send(JSON.stringify(m)));
      // 하트비트: 앱 수준 ping(응답도 메시지로 온다), 15초 동안 조용하면 끊고 다시 연결
      pingT = window.setInterval(() => {
        if (s.readyState !== 1) return;
        if (Date.now() - lastMsg > HEARTBEAT_MS) { s.close(); return; }
        s.send(JSON.stringify(o.ping));
      }, PING_MS / 2);
      refreshT = window.setTimeout(() => s.close(), REFRESH_MS);
    };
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
}

function hyperliquid(o: FeedOptions) {
  const hl = o.venues.filter((v) => v.ex === 'hl');
  if (!hl.length) return;
  const coins = new Set(hl.map((v) => v.sym));
  const dexes = [...new Set(hl.map((v) => v.dex!))];
  const detail = hl.filter((v) => o.detail.has(v.sym)).map((v) => v.sym);
  managedSocket({
    ex: 'hl',
    url: 'wss://api.hyperliquid.xyz/ws',
    ping: { method: 'ping' },
    onOpen(send) {
      const sub = (subscription: object) => send({ method: 'subscribe', subscription });
      dexes.forEach((dex) => sub({ type: 'allMids', dex }));
      detail.forEach((coin) => { sub({ type: 'activeAssetCtx', coin }); sub({ type: 'bbo', coin }); });
    },
    onMessage(m) {
      if (m.channel === 'allMids') {
        for (const [coin, mid] of Object.entries(m.data.mids as Record<string, string>)) {
          // 상세 구독 중인 코인은 마크가를 쓰므로 중간가로 덮지 않는다
          if (coins.has(coin) && !o.detail.has(coin)) o.onPatch(coin, { px: Number(mid) });
        }
      } else if (m.channel === 'activeAssetCtx') {
        const c = m.data.ctx;
        o.onPatch(m.data.coin, { px: Number(c.markPx), ox: Number(c.oraclePx), f: Number(c.funding) * HOURS_PER_YEAR, vol: Number(c.dayNtlVlm) });
      } else if (m.channel === 'bbo') {
        const [b, a] = m.data.bbo;
        const sp = spreadOf(Number(b?.px), Number(a?.px));
        if (sp !== undefined) o.onPatch(m.data.coin, { sp });
      }
    },
  });
}

function binance(o: FeedOptions) {
  const bn = o.venues.filter((v) => v.ex === 'bn');
  if (!bn.length) return;
  const fi = new Map(bn.map((v) => [v.sym, v.fi || 8]));
  const lower = (s: string) => s.toLowerCase();
  const market = bn.map((v) => `${lower(v.sym)}@markPrice@1s`)
    .concat(bn.filter((v) => o.detail.has(v.sym)).map((v) => `${lower(v.sym)}@ticker`));
  const pub = bn.filter((v) => o.detail.has(v.sym)).map((v) => `${lower(v.sym)}@bookTicker`);
  let down = false;
  const neverOk = () => {
    if (!down) { down = true; o.onBinanceDown?.(); }
    return true;
  };
  const onMessage = (m: any) => {
    const d = m.data;
    if (!d) return; // ping 응답 등
    if (d.e === 'markPriceUpdate') {
      o.onPatch(d.s, { px: Number(d.p), ox: Number(d.i), f: Number(d.r) * (24 / (fi.get(d.s) ?? 8)) * 365 });
    } else if (d.e === '24hrTicker') {
      o.onPatch(d.s, { vol: Number(d.q) });
    } else if (d.e === 'bookTicker') {
      const sp = spreadOf(Number(d.b), Number(d.a));
      if (sp !== undefined) o.onPatch(d.s, { sp });
    }
  };
  // 앱 수준 ping: 구독 목록 조회(응답이 메시지로 와서 하트비트가 유지된다)
  const ping = { method: 'LIST_SUBSCRIPTIONS', id: 1 };
  for (const [path, streams] of [['market', market], ['public', pub]] as const) {
    if (streams.length) managedSocket({ ex: 'bn', url: `wss://fstream.binance.com/${path}/stream?streams=${streams.join('/')}`, ping, onOpen() {}, onMessage, onNeverOk: neverOk });
  }
}

export function startFeed(o: FeedOptions) {
  hyperliquid(o);
  binance(o);
}
