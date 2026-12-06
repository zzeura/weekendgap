// 실시간 시세: 방문자 브라우저 → 거래소 직접 연결(서버 중계 없음).
//  - Hyperliquid: wss://api.hyperliquid.xyz/ws 연결 1개.
//      allMids{dex}         목록용 중간가(필요한 dex만)
//      activeAssetCtx{coin} 상세용 마크·오라클·펀딩(1시간)·24h 거래대금
//      bbo{coin}            상세용 최우선 매수·매도 → 스프레드
//  - Binance USDⓈ-M: 2026-12 기준 엔드포인트가 나뉘어 있다(실측).
//      /market/stream  <sym>@markPrice@1s(p 마크, i 인덱스, r 펀딩) · <sym>@ticker(q 24h 거래대금)
//      /public/stream  <sym>@bookTicker(b/a 최우선 호가)  ※ 레거시 /stream은 markPrice를 보내지 않는다
//    연결에 실패하면(예: 미국 IP 차단) onBinanceDown으로 알리고 Binance 값은 조용히 버린다.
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

function hyperliquid(o: FeedOptions) {
  const hl = o.venues.filter((v) => v.ex === 'hl');
  if (!hl.length) return;
  const coins = new Set(hl.map((v) => v.sym));
  const dexes = [...new Set(hl.map((v) => v.dex!))];
  const detail = hl.filter((v) => o.detail.has(v.sym)).map((v) => v.sym);
  let ws: WebSocket, ping = 0, retry = 1000;

  const connect = () => {
    ws = new WebSocket('wss://api.hyperliquid.xyz/ws');
    ws.onopen = () => {
      retry = 1000;
      const sub = (subscription: object) => ws.send(JSON.stringify({ method: 'subscribe', subscription }));
      dexes.forEach((dex) => sub({ type: 'allMids', dex }));
      detail.forEach((coin) => { sub({ type: 'activeAssetCtx', coin }); sub({ type: 'bbo', coin }); });
      ping = window.setInterval(() => ws.readyState === 1 && ws.send('{"method":"ping"}'), 50_000);
    };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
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
    };
    ws.onclose = () => {
      clearInterval(ping);
      setTimeout(connect, (retry = Math.min(retry * 2, 30_000)));
    };
  };
  connect();

  // 첫 스프레드는 l2Book REST(weight 2)로 즉시 채운다. 이후는 bbo WS
  for (const coin of detail) {
    fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'l2Book', coin }) })
      .then((r) => r.json())
      .then((d) => {
        const sp = spreadOf(Number(d.levels?.[0]?.[0]?.px), Number(d.levels?.[1]?.[0]?.px));
        if (sp !== undefined) o.onPatch(coin, { sp });
      })
      .catch(() => {});
  }
}

function binance(o: FeedOptions) {
  const bn = o.venues.filter((v) => v.ex === 'bn');
  if (!bn.length) return;
  const fi = new Map(bn.map((v) => [v.sym, v.fi || 8]));
  const lower = (s: string) => s.toLowerCase();
  const market = bn.map((v) => `${lower(v.sym)}@markPrice@1s`)
    .concat(bn.filter((v) => o.detail.has(v.sym)).map((v) => `${lower(v.sym)}@ticker`));
  const pub = bn.filter((v) => o.detail.has(v.sym)).map((v) => `${lower(v.sym)}@bookTicker`);
  let everOk = false, down = false;

  const fail = () => {
    if (everOk || down) return;
    down = true;
    o.onBinanceDown?.();
  };
  const open = (path: string, streams: string[], retry = 1000) => {
    if (!streams.length || down) return;
    const ws = new WebSocket(`wss://fstream.binance.com/${path}/stream?streams=${streams.join('/')}`);
    const guard = window.setTimeout(() => { if (!everOk) { ws.close(); fail(); } }, 10_000);
    ws.onmessage = (e) => {
      everOk = true;
      clearTimeout(guard);
      const { data: d } = JSON.parse(e.data);
      if (d.e === 'markPriceUpdate') {
        o.onPatch(d.s, { px: Number(d.p), ox: Number(d.i), f: Number(d.r) * (24 / (fi.get(d.s) ?? 8)) * 365 });
      } else if (d.e === '24hrTicker') {
        o.onPatch(d.s, { vol: Number(d.q) });
      } else if (d.e === 'bookTicker') {
        const sp = spreadOf(Number(d.b), Number(d.a));
        if (sp !== undefined) o.onPatch(d.s, { sp });
      }
    };
    ws.onerror = () => { if (!everOk) fail(); };
    ws.onclose = () => {
      clearTimeout(guard);
      if (everOk && !down) setTimeout(() => open(path, streams, Math.min(retry * 2, 30_000)), retry);
    };
  };
  open('market', market);
  open('public', pub);
}

export function startFeed(o: FeedOptions) {
  hyperliquid(o);
  binance(o);
}
