// 측정(수동, 로컬 빌드 전용): 시나리오별 호출 수와 속도를 표로. 가짜 거래소(fetch·WebSocket)만 쓴다(운영 사이트·거래소 호출 없음).
//   WG_SKIP_REFRESH=1 npm run build:pages && npm run check:calls [시나리오 글자들, 예: abf]  → 표 출력 + JSON(--json=파일)
// 세는 것
//  - 거래소 REST: 엔드포인트별 횟수·가중치 합(공식 문서 weight: ticker/price 2, ticker/24hr 1, aggTrades 20, ticker/bookTicker 2, klines limit<100 1·<500 2),
//    같은 엔드포인트·같은 심볼이 5초 안에 다시 나가면 "중복"
//  - 웹소켓: 연결 수, 구독·해제 메시지 수(Binance SUBSCRIBE/UNSUBSCRIBE, Hyperliquid subscribe/unsubscribe), 끝날 때 구독 중인 스트림
//  - 자체 서버: /api/* 요청 수(sendBeacon 포함), 종목 페이지 HTML 미리 받기 수, 새 배포 확인 /version.txt(5분 넘게 숨겼다 복귀할 때만.
//    로컬 기본 빌드('dev')는 확인을 끈다 → 확인까지 보려면 WG_BUILD=x WG_SKIP_REFRESH=1 npm run build:pages)
//  - 화면 갱신 콜백 호출 수(스토어 리스너 호출, window.__wgS.n)
// 속도(ms, 진입은 탐색 시작부터, 사이트 내 이동은 누른 순간부터): 첫 가격, 체결 시각 표시, 실시간 카드 줄 전부(rows8: 키 이름은 예전 8줄 그대로, 지금 6줄), 호가 줄, 체결 메시지 → 큰 가격 반영 지연(중앙값)
// 가짜 거래소(변경 전 빌드와 비교할 수 있게 지금 안 쓰는 호가 REST·bookTicker·l2Book 응답도 남겨 둠): REST 응답 100ms. Binance aggTrade 1초마다(헤드라인 가격이 바뀜)·@ticker 2초·miniTicker 2초·markPrice 1초, bookTicker는 구독 직후 1번(조용한 호가),
//   LIST_SUBSCRIPTIONS 응답. Hyperliquid activeAssetCtx 1초마다(마크가는 3초마다 바뀌고 오라클·펀딩은 매번 바뀜)·trades 1초·l2Book 0.5초
// 시간이 긴 구간(60초·10분)은 page.clock으로 앞당긴다(가짜 거래소 타이머도 같은 시계)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = process.env.WG_DIST || 'dist', PORT = +(process.env.WG_PORT || 4401);
const ONLY = (process.argv.find((a) => /^[a-k]+$/.test(a)) ?? 'abcdefghijk').split('');
const JSON_OUT = process.argv.find((a) => a.startsWith('--json='))?.slice(7);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png' };
const srv = http.createServer((q, r) => {
  // 검색창 인기 목록(/api/popular): 운영 응답 모양({ v, items })의 가짜(검색 인덱스 앞 14개)
  if (q.url.startsWith('/api/popular')) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ v: 1, items: JSON.parse(fs.readFileSync(path.join(ROOT, 'search-index.json'), 'utf8')).slice(0, 14).map(({ t, ko, en, m, s, i, h }) => ({ t, ko, en, m, s, i, h })) })); }
  if (q.url.startsWith('/api/')) { r.writeHead(q.url.startsWith('/api/base') ? 200 : 204, { 'content-type': 'application/json' }); return r.end(q.url.startsWith('/api/base') ? '{"base":{}}' : ''); }
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  for (const c of [f, `${f}.html`, path.join(f, 'index.html')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) { r.writeHead(200, { 'content-type': TYPES[path.extname(c)] ?? 'application/octet-stream' }); return fs.createReadStream(c).pipe(r); }
  r.writeHead(404); r.end();
}).listen(PORT);
const URL0 = `http://localhost:${PORT}`;

// Binance 전 종목(ticker/price 응답용)
const BN = new Set();
for (const f of fs.readdirSync(`${ROOT}/ko/stock`)) {
  const m = fs.readFileSync(`${ROOT}/ko/stock/${f}`, 'utf8').match(/id="qd">(.*?)<\/script>/s);
  if (m) for (const v of JSON.parse(m[1]).venues) if (v.ex === 'bn') BN.add(v.sym);
}

const stub = (BNS) => {
  const W = window, orig = W.fetch.bind(W), now = () => Date.now();
  const C = (W.__c = { rest: [], ws: 0, sub: 0, unsub: 0, streams: new Set(), lat: [], m: {} });
  const mark = (k) => { if (C.m[k] == null) C.m[k] = performance.now(); };
  let id = 500000, tick = 0;
  const pxOf = () => `30.${String(10 + (tick % 90)).padStart(2, '0')}`;
  const sent = new Map(); // 가격 문자열 → 보낸 시각(헤드라인 반영 지연)
  W.__sentPx = sent;
  const WEIGHT = { 'ticker/price': 2, 'ticker/24hr': 1, aggTrades: 20, 'ticker/bookTicker': 2 };
  const R = (o) => new Promise((res) => setTimeout(() => res(new Response(JSON.stringify(o), { status: 200 })), 100));
  W.fetch = async (u, o) => {
    u = String(u);
    if (u.includes('fapi.binance.com')) {
      const ep = u.split('/fapi/v1/')[1].split('?')[0], sym = (u.match(/symbol=(\w+)/) ?? [])[1] ?? '';
      const lim = +((u.match(/limit=(\d+)/) ?? [])[1] ?? 500);
      C.rest.push({ ep, sym, iv: (u.match(/interval=(\w+)/) ?? [])[1] ?? '', t: now(), w: ep === 'klines' ? (lim < 100 ? 1 : lim < 500 ? 2 : 5) : WEIGHT[ep] ?? 1 });
      if (ep === 'ticker/price') return R(BNS.map((s) => ({ symbol: s, price: '30.00', time: now() - 1000 })));
      if (ep === 'ticker/24hr') return R({ symbol: sym, lastPrice: '30.00', quoteVolume: '1000000', closeTime: now() });
      if (ep === 'aggTrades') return R(Array.from({ length: 100 }, (_, i) => ({ a: id - 100 + i, p: '30.00', q: '1', f: 1, l: id - 100 + i, T: now() - (100 - i) * 1500, m: i % 3 === 0 })));
      if (ep === 'ticker/bookTicker') return R({ symbol: sym, bidPrice: '29.99', bidQty: '1', askPrice: '30.01', askQty: '1', time: now() - 5000 });
      if (ep === 'klines') { const st = +(u.match(/startTime=(\d+)/) ?? [])[1] || now() - lim * 60_000, iv = 60_000; return R(Array.from({ length: Math.min(lim, 99) }, (_, i) => [st + i * iv, '30', '30.1', '29.9', String(30 + Math.sin(i / 5) / 10), '1', st + (i + 1) * iv - 1])); }
      return R([]);
    }
    if (u.includes('api.hyperliquid.xyz')) {
      const b = JSON.parse(o?.body ?? '{}');
      C.rest.push({ ep: `hl:${b.type}`, sym: b.req?.coin ?? b.coin ?? '', iv: b.req?.interval ?? '', t: now(), w: 0 });
      if (b.type === 'candleSnapshot') { const st = b.req.startTime, iv = 300_000; return R(Array.from({ length: Math.min(300, Math.max(2, Math.floor((b.req.endTime - st) / iv))) }, (_, i) => ({ t: st + i * iv, c: String(30 + Math.sin(i / 5) / 10) }))); }
      return R([]);
    }
    return orig(u, o);
  };
  W.WebSocket = class {
    constructor(url) {
      if (url.includes('/api/')) { C.apiWs = (C.apiWs ?? 0) + 1; this.readyState = 0; return; } // 접속 세기(presence): 자체 서버 쪽으로 센다
      C.ws++;
      this.url = url; this.readyState = 0; this.bn = url.includes('binance');
      this.subs = new Set((url.split('streams=')[1] || '').split('/').filter(Boolean));
      for (const s of this.subs) C.streams.add(s);
      setTimeout(() => { this.readyState = 1; this.onopen?.({}); this.bk(this.subs); }, 40);
      const send = (o) => this.readyState === 1 && this.onmessage?.({ data: JSON.stringify(o) });
      let n = 0;
      this.tm = setInterval(() => {
        if (this.readyState !== 1) return;
        n++;
        if (this.bn) {
          for (const s of this.subs) {
            const sym = s.split('@')[0].toUpperCase();
            if (s.endsWith('@aggTrade') && n % 2 === 0) { tick++; const p = pxOf(); sent.set(p, performance.now()); send({ stream: s, data: { e: 'aggTrade', s: sym, a: ++id, p, q: '1', f: id, l: id, T: now(), m: tick % 2 === 0 } }); }
            if (s.endsWith('@ticker') && n % 4 === 0) send({ stream: s, data: { e: '24hrTicker', s: sym, c: pxOf(), q: '1000000', E: now(), L: id } });
            if (s.endsWith('@miniTicker') && n % 4 === 0) send({ stream: s, data: { e: '24hrMiniTicker', s: sym, c: '30.00', q: '1000000', E: now() } });
            if (s.endsWith('@markPrice@1s') && n % 2 === 0) send({ stream: s, data: { e: 'markPriceUpdate', s: sym, p: '30.0' + (n % 10), i: '30.0' + (n % 7), r: '0.0001', E: now() } });
          }
        } else {
          for (const k of this.subs) {
            const [t, c] = k.split('|');
            if (t === 'activeAssetCtx' && n % 2 === 0) { if (n % 6 === 0) tick++; const p = pxOf(); if (n % 6 === 0) sent.set(p, performance.now()); send({ channel: 'activeAssetCtx', data: { coin: c, ctx: { markPx: p, oraclePx: '30.0' + (n % 10), funding: '0.0000' + (n % 9), dayNtlVlm: '1000000' } } }); }
            if (t === 'trades' && n % 2 === 0) send({ channel: 'trades', data: [{ coin: c, side: n % 4 ? 'B' : 'A', px: pxOf(), sz: '1', time: now(), tid: ++id, hash: 'x' }] });
            if (t === 'l2Book') send({ channel: 'l2Book', data: { coin: c, time: now(), levels: [[{ px: '29.99', sz: '1', n: 1 }], [{ px: '30.01', sz: '1', n: 1 }]] } });
          }
        }
      }, 500);
    }
    bk(xs) { for (const s of xs) if (s.endsWith('@bookTicker')) setTimeout(() => this.readyState === 1 && this.onmessage?.({ data: JSON.stringify({ stream: s, data: { e: 'bookTicker', s: s.split('@')[0].toUpperCase(), b: '29.98', a: '30.02', T: now(), E: now() } }) }), 30); }
    send(m) {
      const x = JSON.parse(m);
      if (x.method === 'SUBSCRIBE') { C.sub++; x.params.forEach((k) => { this.subs.add(k); C.streams.add(k); }); this.bk(x.params); }
      else if (x.method === 'UNSUBSCRIBE') { C.unsub++; x.params.forEach((k) => this.subs.delete(k)); }
      else if (x.method === 'LIST_SUBSCRIPTIONS') setTimeout(() => this.onmessage?.({ data: JSON.stringify({ result: [...this.subs], id: x.id }) }), 20);
      else if (x.method === 'ping') setTimeout(() => this.onmessage?.({ data: JSON.stringify({ channel: 'pong' }) }), 20);
      else if (x.method === 'subscribe' || x.method === 'unsubscribe') {
        const k = `${x.subscription.type}|${x.subscription.coin}`;
        if (x.method === 'subscribe') { C.sub++; this.subs.add(k); C.streams.add(k); if (x.subscription.type === 'activeAssetCtx') setTimeout(() => { const p = pxOf(); this.onmessage?.({ data: JSON.stringify({ channel: 'activeAssetCtx', data: { coin: x.subscription.coin, ctx: { markPx: p, oraclePx: '30', funding: '0', dayNtlVlm: '1000000' } } }) }); }, 30); }
        else { C.unsub++; this.subs.delete(k); }
      }
    }
    close() { if (this.readyState === 3) return; this.readyState = 3; clearInterval(this.tm); setTimeout(() => this.onclose?.({}), 0); }
    addEventListener() {}
  };
  // 화면 지표: 첫 가격·체결 시각·카드 8줄·호가 줄·체결 → 큰 가격 반영 지연
  const check = () => {
    if (C.wait) return;
    const px = document.getElementById('px');
    if (px && !px.classList.contains('sk') && /\d/.test(px.textContent)) {
      mark('px');
      const t = (px.querySelector('.c-usd')?.textContent ?? px.textContent).replace(/[^\d.]/g, '');
      const s = sent.get(t);
      if (s != null) { C.lat.push(performance.now() - s); sent.delete(t); }
    }
    const bt = document.getElementById('btm');
    if (bt && !bt.hidden && /\d/.test(document.getElementById('btt')?.textContent ?? '')) mark('tt');
    { const ri = document.querySelectorAll('.tc-i'); if (ri.length && [...ri].filter((e) => !e.querySelector('.sk') && /\d\d:\d\d:\d\d/.test(e.textContent)).length === ri.length) mark('rows8'); } // 카드 줄 전부(6줄, 예전 8줄) 채움
    const ba = document.getElementById('tcba');
    if (ba && !ba.classList.contains('sk') && /\d/.test(ba.textContent)) mark('book');
    const wl = document.querySelectorAll('.wl .wr .wr-p .px:not(.sk)');
    if (wl.length) mark('rowpx');
    if (document.querySelector('.row .row-p .px:not(.sk)')) mark('listpx'); // 목록 페이지(/stocks·/us·/kr) 첫 행 가격
  };
  W.__check = check;
  // 사이트 내 이동: 새 문서로 바뀐 뒤부터 잰다(이전 페이지의 채워진 가격을 세지 않게)
  document.addEventListener('astro:before-swap', () => { C.wait = true; });
  document.addEventListener('astro:after-swap', () => { C.wait = false; check(); });
  const start = () => new MutationObserver(check).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  if (document.documentElement) start(); else addEventListener('DOMContentLoaded', start);
};

const b = await chromium.launch();
const results = [];

async function scenario(name, opts, fn) {
  const ctx = await b.newContext({ viewport: opts.desktop ? { width: 1280, height: 2400 } : { width: opts.vw ?? 390, height: opts.vh ?? 2400 }, hasTouch: !opts.desktop, isMobile: !opts.desktop });
  await ctx.addInitScript(stub, [...BN]);
  const reqs = [];
  ctx.on('request', (r) => { const u = r.url(); if (u.startsWith(URL0)) reqs.push({ u: u.slice(URL0.length), t: Date.now(), type: r.resourceType() }); });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  if (opts.clock) await p.clock.install(opts.clock === true ? {} : { time: opts.clock });
  const snap = async () => {
    const c = await p.evaluate(() => { const C = window.__c; return { apiWs: C.apiWs ?? 0, rest: C.rest, ws: C.ws, sub: C.sub, unsub: C.unsub, streams: [...C.streams], lat: C.lat, m: C.m, cb: window.__wgS?.n ?? 0, now: performance.now() }; }).catch(() => null);
    return { ...c, reqs: [...reqs] };
  };
  const out = { name, rows: [] };
  try { await fn(p, snap, out, ctx); } catch (e) { out.err = String(e).slice(0, 200); }
  if (errs.length) out.err = (out.err ? out.err + ' / ' : '') + errs.slice(0, 2).join(' | ');
  results.push(out);
  await ctx.close();
}

// 구간 집계: 두 스냅숏 사이(문서가 바뀌면 a = null로 처음부터)
function diff(a, z, extra = {}) {
  const rest = z.rest.slice(a?.rest?.length ?? 0), reqs = z.reqs.slice(a?.reqs?.length ?? 0);
  const by = {};
  let w = 0, dup = 0;
  const seen = new Map();
  for (const x of rest) {
    by[x.ep] = (by[x.ep] ?? 0) + 1; w += x.w;
    const k = `${x.ep}|${x.sym}|${x.iv ?? ''}`; // 같은 엔드포인트·심볼·간격(기준가 추정 1m와 차트 간격은 다른 요청)
    if (seen.has(k) && x.t - seen.get(k) < 5000) dup++;
    seen.set(k, x.t);
  }
  const api = reqs.filter((r) => r.u.startsWith('/api/')).length + (z.apiWs - (a?.apiWs ?? 0));
  const html = reqs.filter((r) => /^\/(ko|en)\/stock\//.test(r.u) && !r.u.includes('.') && r.type !== 'document' && r.type !== 'fetch').length; // <link rel=prefetch>(라우터 미리 받기). 이동 자체(fetch)는 빼고
  const lat = z.lat.slice(a?.lat?.length ?? 0).sort((x, y) => x - y);
  return {
    rest: by, w, dup, ws: z.ws - (a?.ws ?? 0), sub: z.sub - (a?.sub ?? 0), unsub: z.unsub - (a?.unsub ?? 0),
    api, html, ver: reqs.filter((r) => r.u.startsWith('/version.txt')).length, cb: z.cb - (a?.cb ?? 0), lat: lat.length ? Math.round(lat[Math.floor(lat.length / 2)]) : null, ...extra,
  };
}
const ms = (z, k, t0 = 0) => (z.m?.[k] != null ? Math.round(z.m[k] - t0) : null);
const speed = (z, t0 = 0) => ({ px: ms(z, 'px', t0), tt: ms(z, 'tt', t0), rows8: ms(z, 'rows8', t0), book: ms(z, 'book', t0) });
const visTo = (p, h) => p.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') }); document.dispatchEvent(new Event('visibilitychange')); }, h);
const showCard = (p) => p.evaluate(() => document.getElementById('tc')?.scrollIntoView({ block: 'center', behavior: 'instant' }));
const resetM = (p) => p.evaluate(() => { window.__c.m = {}; window.__sentPx.clear(); });
const clickT = (p) => p.evaluate(() => performance.now());
/** 누른 순간(t0, Date.now())부터 화면 상태를 20ms마다 확인해 처음 참이 된 시각(ms). 문서가 바뀐 뒤(url 일치)만 센다 */
async function poll(p, t0, url, ms = 4000) {
  const got = {};
  while (Date.now() - t0 < ms) {
    const s = await p.evaluate((url) => {
      if (url && !location.pathname.includes(url)) return null;
      const px = document.getElementById('px'), ba = document.getElementById('tcba'), bt = document.getElementById('btm');
      return {
        px: !!px && !px.classList.contains('sk') && /\d/.test(px.textContent),
        tt: !!bt && !bt.hidden && /\d/.test(document.getElementById('btt')?.textContent ?? ''),
        rows8: (() => { const ri = document.querySelectorAll('.tc-i'); return ri.length > 0 && [...ri].filter((e) => !e.querySelector('.sk') && /\d\d:\d\d:\d\d/.test(e.textContent)).length === ri.length; })(),
        book: !!ba && !ba.classList.contains('sk') && /\d/.test(ba.textContent),
        noBook: !ba, // 호가 줄이 없는 화면(2026-12-12부터): 기다리지 않는다
      };
    }, url).catch(() => null);
    if (s) for (const k in s) if (k !== 'noBook' && s[k] && got[k] == null) got[k] = Date.now() - t0;
    if (s && got.px != null && got.tt != null && got.rows8 != null && (got.book != null || s.noBook)) break;
    await p.waitForTimeout(20);
  }
  return { px: got.px ?? null, tt: got.tt ?? null, rows8: got.rows8 ?? null, book: got.book ?? null };
}

// a) 홈 직접 진입 60초
if (ONLY.includes('a')) await scenario('a 홈 60초', { clock: true }, async (p, snap, out) => {
  await p.goto(`${URL0}/ko`);
  await p.waitForTimeout(5000);
  await p.clock.runFor(55_000);
  const z = await snap();
  out.rows.push(['홈 60초', diff(null, z, { 첫행가격: ms(z, 'rowpx') })]);
  out.streams = z.streams;
});

// b) 종목 상세 직접 진입 60초
if (ONLY.includes('b')) for (const [t, k] of [['IONQ', '바이낸스 메인(단독)'], ['BB', '하이퍼리퀴드 메인(단독)'], ['NVDA', '바이낸스 메인 + 하이퍼리퀴드']]) {
  await scenario(`b ${t} 상세 60초`, { clock: true }, async (p, snap, out) => {
    await p.goto(`${URL0}/ko/stock/${t}`);
    await p.waitForTimeout(5000);
    const z5 = await snap();
    await p.clock.runFor(55_000);
    const z = await snap();
    out.rows.push([`${t} ${k}`, diff(null, z, speed(z5))]);
    out.streams = z.streams;
  });
}

// c) 홈에서 종목 행 5개에 차례로 pointerdown 후 스크롤(진입 안 함)
if (ONLY.includes('c')) for (const seen of [false, true]) {
  await scenario(`c 홈 행 터치 5개 ${seen ? '(종목 페이지 본 뒤)' : '(처음)'}`, {}, async (p, snap, out) => {
    if (seen) {
      await p.goto(`${URL0}/ko/stock/IONQ`);
      await p.waitForTimeout(4500);
      await p.evaluate(() => document.querySelector('a.logo')?.click());
      await p.waitForURL('**/ko');
    } else await p.goto(`${URL0}/ko`);
    await p.waitForTimeout(3000);
    await p.evaluate(() => document.querySelector('[data-tab="p"]')?.click());
    await p.waitForTimeout(1500);
    const a = await snap();
    const n = await p.evaluate(() => {
      const xs = [...document.querySelectorAll('.wl .wr-a[data-h]')].filter((x) => x.offsetParent).slice(0, 5);
      xs.forEach((x, i) => setTimeout(() => { x.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' })); window.scrollBy(0, 40); }, i * 300));
      return xs.length;
    });
    await p.waitForTimeout(3000);
    const z = await snap();
    out.rows.push([`행 ${n}개 터치 + 스크롤`, diff(a, z)]);
  });
}

// d) 데스크톱 마우스 올림: 스치듯(각 50ms, 예열 기준 80ms 미만) / 머묾(각 200ms)
if (ONLY.includes('d')) await scenario('d 데스크톱 마우스 올림', { desktop: true }, async (p, snap, out) => {
  // 좌표를 먼저 구해 두고 mouse.move로 옮긴다(hover()는 확인 절차로 머무는 시간이 길어진다). 실제 머문 시간(브라우저 기준)도 기록
  const hov = async (els, ms) => {
    const bx = [];
    for (const r of els) { if (bx.length >= 5) break; const b = await r.boundingBox(); if (b && b.width && b.y >= 0 && b.y + b.height <= (p.viewportSize()?.height ?? 0)) bx.push(b); }
    for (const b of bx) { await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await p.waitForTimeout(ms); }
    await p.mouse.move(5, 5); await p.waitForTimeout(1500); return bx.length;
  };
  const search = async (q = 'a') => { await p.click('#q'); await p.fill('#q', q); await p.waitForSelector('.dd-i[data-h]'); await p.waitForTimeout(500); return p.$$('.dd-i[data-h]'); };
  const step = async (label, els, ms) => { const a = await snap(); const n = await hov(els, ms); out.rows.push([`${label} ${n}개 ${ms}ms씩`, diff(a, await snap())]); };
  await p.goto(`${URL0}/ko`);
  await p.waitForTimeout(4000);
  await p.evaluate(() => document.querySelector('[data-tab="p"]')?.click());
  await p.waitForTimeout(1500);
  await step('홈 행', await p.$$('.wl .wr-a[data-h]'), 50);
  await step('홈 행', await p.$$('.wl .wr-a[data-h]'), 200);
  await step('홈 검색 결과', await search(), 50);
  // 종목 페이지에서(상세 REST 함수가 등록된 뒤) 검색 결과
  await p.goto(`${URL0}/ko/stock/IONQ`);
  await p.waitForTimeout(4000);
  await step('종목 페이지 검색 결과', await search(), 50);
  await p.keyboard.press('Escape');
  await step('종목 페이지 검색 결과(다른 검색어)', await search('m'), 200);
});

// e) 홈 → 검색 → A → 검색 → B
for (const desk of [false, true]) if (ONLY.includes('e')) await scenario(`e 홈 → 검색 → IONQ → 검색 → AMD (${desk ? '데스크톱: 올림 120ms 뒤 클릭' : '모바일 탭'})`, { desktop: desk }, async (p, snap, out) => {
  await p.goto(`${URL0}/ko`);
  await p.waitForTimeout(4500);
  const go = async (t) => {
    if (await p.locator('#sbtn').isVisible()) await p.click('#sbtn');
    await p.fill('.sr-in', t);
    const it = `.dd-i:has(.dd-t:text-is("${t}"))`;
    await p.waitForSelector(it);
    const a = await snap();
    await resetM(p);
    // 모바일: 탭(검색 결과는 pointerdown에 바로 이동, search-ui.ts). 데스크톱(E=1): 결과 위에 올린 뒤 120ms 뒤에 누름
    if (desk) { await p.hover(it); await p.waitForTimeout(120); }
    const t0 = Date.now();
    if (desk) await p.click(it); else await p.tap(it);
    const sp = await poll(p, t0, `/stock/${t}`);
    await p.waitForTimeout(1000);
    const z = await snap();
    out.rows.push([`→ ${t}`, diff(a, z, { ...sp, aggTrades: z.rest.slice(a.rest.length).filter((x) => x.ep === 'aggTrades' && x.sym === `${t}USDT`).length })]);
  };
  await go('IONQ');
  await go('AMD');
});

// f) 상세에서 탭 숨김 3초 / 30초 / 10분 → 복귀
if (ONLY.includes('f')) await scenario('f IONQ 숨김 복귀', { clock: true }, async (p, snap, out) => {
  await p.goto(`${URL0}/ko/stock/IONQ`);
  await p.waitForTimeout(4000);
  await showCard(p);
  await p.waitForTimeout(2000);
  for (const [k, real, ff] of [['3초', 3000, 0], ['30초', 30_000, 0], ['10분', 0, 600_000]]) {
    const a = await snap();
    await visTo(p, true);
    if (real) await p.waitForTimeout(real);
    if (ff) await p.clock.fastForward(ff);
    await resetM(p);
    const t0 = await clickT(p);
    await visTo(p, false);
    // 복귀 뒤 첫 체결 메시지가 큰 가격에 반영되기까지 + 호가 줄
    await p.waitForTimeout(3000);
    const z = await snap();
    out.rows.push([`숨김 ${k} → 복귀 3초`, diff(a, z, { book: ms(z, 'book', t0) })]);
  }
});

// g) 홈 10분(한국장 마감 30분 뒤 시각: 평일 16:00 KST)
if (ONLY.includes('g')) await scenario('g 홈 10분(16:00 KST)', { clock: new Date('2026-12-10T07:00:00Z') }, async (p, snap, out) => {
  await p.goto(`${URL0}/ko`);
  await p.waitForTimeout(5000);
  const a = await snap();
  await p.clock.runFor(595_000);
  const z = await snap();
  out.rows.push(['홈 10분', diff(null, z, { 첫5초뒤REST: diff(a, z).rest })]);
});

// j) 실제 폰 크기(390×844: 인기 8줄이 첫 화면에 다 보임, 360×640: 아래 줄이 첫 화면 밖)로 홈 진입 → 아래까지 천천히 스크롤: 진입분과 스크롤로 늘어난 분(아래 줄 스파크라인 캔들 등)을 따로 센다
if (ONLY.includes('j')) for (const [vw, vh] of [[390, 844], [360, 640]]) await scenario(`j 홈에서 아래까지 스크롤(${vw}×${vh})`, { clock: true, vw, vh }, async (p, snap, out) => {
  await p.goto(`${URL0}/ko`);
  await p.waitForTimeout(5000);
  await p.clock.runFor(10_000);
  const z0 = await snap();
  out.rows.push(['진입 15초(스크롤 없음)', diff(null, z0)]);
  const H = await p.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  for (let y = 0; y < H; y += 300) { await p.evaluate((y) => scrollTo(0, y), y + 300); await p.clock.runFor(800); await p.waitForTimeout(50); }
  await p.clock.runFor(15_000);
  await p.waitForTimeout(1000);
  const z1 = await snap();
  out.rows.push(['아래까지 스크롤 + 15초(늘어난 분)', diff(z0, z1)]);
});

// h) 상세에서 카드를 화면 밖으로 → 20초 뒤 복귀
// i) 시장 묶음 페이지(/ko/us, /ko/kr, /ko/samsung-skhynix)와 전체 종목(/ko/stocks) 60초: 홈과 같은 수준(REST 1회대·화면 근처 행만 구독)인지
if (ONLY.includes('i')) for (const [path, k] of [['/ko/us', '미국주식 묶음'], ['/ko/kr', '한국주식 묶음'], ['/ko/samsung-skhynix', '삼전닉스'], ['/ko/stocks', '전체 종목(비교)']]) {
  await scenario(`i ${k} 60초`, { clock: true }, async (p, snap, out) => {
    await p.goto(`${URL0}${path}`);
    await p.waitForTimeout(5000);
    await p.clock.runFor(55_000);
    const z = await snap();
    out.rows.push([`${path} 60초`, diff(null, z, { 첫행가격: ms(z, 'listpx') })]);
    out.streams = z.streams;
  });
}

if (ONLY.includes('h')) await scenario('h IONQ 카드 이탈 20초 → 복귀', { clock: true }, async (p, snap, out) => {
  await p.setViewportSize({ width: 390, height: 250 }); // 카드 위치 ≈ 595px: 감시 여유 300px 밖으로 벗어나게
  await p.goto(`${URL0}/ko/stock/IONQ`);
  await p.waitForTimeout(4000);
  await showCard(p);
  await p.waitForTimeout(2000);
  const a = await snap();
  await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await p.waitForTimeout(400); // 화면 이탈(IntersectionObserver) 알림이 먼저
  await p.clock.runFor(20_000);
  if (process.env.DBG) console.log('이탈 중 호가', await p.evaluate(() => { const e = document.getElementById('tcba'); return `${e.className}|${e.textContent}|top ${document.getElementById('tc').getBoundingClientRect().top}`; }));
  await resetM(p);
  const t0 = await clickT(p);
  await showCard(p);
  await p.waitForTimeout(2000);
  const z = await snap();
  out.rows.push(['이탈 20초 → 복귀', diff(a, z, { book: ms(z, 'book', t0) })]);
});

// k) 검색창 열기(빈 검색창: 최근 검색 · 인기 6개 · 안내): 열기 전 3초 정착 → 검색창 누름 → 2초. 거래소 REST·구독이 늘지 않아야 함, 자체 서버 요청 수 기록
if (ONLY.includes('k')) for (const [where, url] of [['홈', '/ko'], ['IONQ 상세', '/ko/stock/IONQ'], ['IONQ 상세(같은 세션 두 번째 열기)', '/ko/stock/IONQ#2']]) await scenario(`k 검색창 열기 — ${where}`, {}, async (p, snap, out) => {
  await p.goto(URL0 + url.replace('#2', ''));
  const tap = async () => { if (await p.locator('#sbtn').isVisible()) { await p.click('#sbtn'); await p.waitForTimeout(300); } if (await p.evaluate(() => document.getElementById('dd').hidden)) await p.click('#q'); };
  if (url.endsWith('#2')) { await tap(); await p.waitForTimeout(1500); await p.keyboard.press('Escape'); await p.waitForTimeout(300); }
  await p.waitForTimeout(3000);
  // 대조: 같은 2초를 검색창 없이(홈 스파크라인 캔들처럼 원래 진행 중인 요청과 구분)
  const c0 = await snap();
  await p.waitForTimeout(2000);
  const a = await snap();
  out.rows.push(['대조(열지 않고 2초)', diff(c0, a)]);
  await tap();
  await p.waitForTimeout(2000);
  const z = await snap();
  const pop = await p.evaluate(() => document.querySelectorAll('#dd .dd-p').length);
  const popReq = z.reqs.slice(a.reqs.length).filter((r) => r.u.startsWith('/api/popular')).length;
  out.rows.push(['검색창 열기 → 2초', diff(a, z, { 인기: pop, popular요청: popReq })]);
});

await b.close();
srv.close();

// 표
const fmtRest = (r) => Object.entries(r).map(([k, n]) => `${k}×${n}`).join(' ') || '-';
for (const s of results) {
  console.log(`\n■ ${s.name}${s.err ? `  (오류: ${s.err})` : ''}`);
  for (const [k, v] of s.rows) {
    const sp = ['px', 'tt', 'rows8', 'book', '첫행가격'].filter((x) => x in v).map((x) => `${x} ${v[x] ?? '-'}`).join(' · ');
    console.log(`  ${k}: REST ${fmtRest(v.rest)} (w ${v.w}, 중복 ${v.dup}) | WS 연결 ${v.ws} · 구독 ${v.sub} · 해제 ${v.unsub} | api ${v.api} · html ${v.html}${v.ver ? ` · 버전 확인 ${v.ver}` : ''} | 콜백 ${v.cb} | 반영 ${v.lat ?? '-'}ms${sp ? ` | ${sp}` : ''}${v.aggTrades != null ? ` | 그 종목 aggTrades ${v.aggTrades}` : ''}${v.첫5초뒤REST ? ` | 5초 뒤 REST ${fmtRest(v.첫5초뒤REST)}` : ''}${v.인기 != null ? ` | 인기 ${v.인기}개 · /api/popular ${v.popular요청}` : ''}`);
  }
  if (s.streams) console.log(`  스트림: ${s.streams.join(' ')}`);
}
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
