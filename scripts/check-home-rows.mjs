// 화면 확인(수동): 홈 종목 목록의 (1) 행 정렬·말줄임·스파크라인 스켈레톤(로컬 빌드만) (2) 보이는 바이낸스 행의 체결(aggTrade) 구독
//   (3) 같은 종목의 목록 행과 종목 상세 대표가가 같은 체결에서 함께 바뀌는지(두 쪽이 처음 같은 값을 보인 뒤부터, 0.5초 안 — 진입 직후 한 틱 차이·목록 약 150ms 먼저는 정상).
//   WG_SKIP_REFRESH=1 npm run build:pages && node scripts/check-home-rows.mjs [--only=layout,subs,same] [티커,…(layout의 최근 탭)]
//   운영 측정(맥): node scripts/check-home-rows.mjs --prod  → (2)(3)만, weekendgap.com + 실제 바이낸스 웹소켓, markInternal.
//     거래소 REST는 페이지 진입분만(홈 ticker/price 폭마다 1회·탭당 60초 캐시, 종목 상세 2쪽 진입 REST 각 1회). 접속이 안 되는 환경(클라우드)은 "건너뜀"
// (1) 레이아웃 = 아래 measure. (2)(3) = subsCheck·sameCheck(파일 아래쪽). (4) header = 폭별 헤더 배치(로고 글자 표시·겹침·줄바꿈·검색창 폭, 로컬 빌드만)
//   (5) order = 한국 정규장 중/아닐 때 홈 순서(코스피200 타일·인기 탭 8줄)·첫 그리기 뒤 순서 변화 없음·레이아웃 이동 0·보이는 행 체결 구독(로컬 빌드만)
// - dist를 로컬에서 띄우고 거래소 fetch·WebSocket을 가짜로 바꾼다(운영 사이트·거래소 REST 호출 없음)
// - 확인: (a) 스파크라인 왼쪽 좌표가 모든 행에서 같은지 (b) 말줄임된 작은 줄("TICKER · 기준 값")이 없는지 (c) 가격이 행 밖으로 넘치지 않는지
//         (d) 값 도착 전후 행·목록 높이가 같은지 (e) 보인 뒤 2초 지나도 스켈레톤인 스파크라인이 없고, NVDA가 기준선만이 아니라 선으로 그려졌는지
//   같은 종목이 숨은 인기 목록에도 있는 경우(NVDA)와 캔들이 비어 오는 종목(빈 응답)을 일부러 넣는다
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = process.env.WG_DIST || 'dist', PORT = +(process.env.WG_PORT || 4398);
const ARGS = process.argv.slice(2), PROD = ARGS.includes('--prod');
const ONLY = (ARGS.find((a) => a.startsWith('--only='))?.slice(7) ?? (PROD ? 'subs,same' : 'layout,header,order,sum,subs,same')).split(',');
const SEEN = (ARGS.find((a) => !a.startsWith('--')) || 'NAVER,SMSN,IONQ,NVDA,SKHX,TSLA,AAPL,HYUNDAI,PLTR').split(',');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  for (const c of [f, `${f}.html`, path.join(f, 'index.html')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) { r.writeHead(200, { 'content-type': TYPES[path.extname(c)] ?? 'application/octet-stream' }); return fs.createReadStream(c).pipe(r); }
  r.writeHead(404); r.end();
}).listen(PORT);

const stub = (seen) => {
  const W = window, orig = W.fetch;
  try { localStorage.setItem('wg:seen', JSON.stringify(seen)); localStorage.setItem('wg:tab', JSON.stringify('r')); localStorage.setItem('wg:intro', '1'); } catch { /* 무시 */ }
  // 행 가격 = 그 종목 기준가 × 1.01(종목마다 자릿수가 다르게)
  const px = (sym) => { try { const q = JSON.parse(document.getElementById('hv').textContent).q; for (const r of Object.values(q)) if (r[5].endsWith(':' + sym) && r[3]) return (r[3] * 1.01).toFixed(2); } catch { /* 무시 */ } return '30.00'; };
  W.fetch = async (u, o) => {
    u = String(u);
    const k = u.match(/klines\?symbol=(\w+).*startTime=(\d+).*endTime=(\d+)/);
    if (k) {
      await new Promise((r) => setTimeout(r, 400));
      if (k[1].startsWith('PLTR')) return new Response('[]', { status: 200 }); // 빈 캔들
      const p = +px(k[1]), t0 = +k[2], n = 40, st = (+k[3] - t0) / n;
      return new Response(JSON.stringify(Array.from({ length: n }, (_, i) => [t0 + i * st, String(p), String(p * 1.01), String(p * 0.99), String(p * (1 + Math.sin(i / 4) / 100)), '1', t0 + (i + 1) * st - 1])), { status: 200 });
    }
    if (u.includes('fapi') || u.includes('hyperliquid')) return new Response('[]', { status: 200 });
    return orig(u, o);
  };
  W.WebSocket = class {
    constructor(url) {
      this.url = url; this.readyState = 0; this.subs = new Set((url.split('streams=')[1] || '').split('/').filter(Boolean));
      setTimeout(() => { this.readyState = 1; this.onopen?.({}); }, W.__wsDelay ?? 1500); // 값 도착 전 상태를 잴 시간
      if (url.includes('binance')) setInterval(() => {
        if (this.readyState !== 1) return;
        for (const s of this.subs) {
          const sym = s.split('@')[0].toUpperCase();
          if (s.endsWith('@miniTicker')) this.onmessage?.({ data: JSON.stringify({ stream: s, data: { e: '24hrMiniTicker', s: sym, c: px(sym), q: '1000000', E: Date.now() } }) });
        }
      }, 500);
    }
    send(m) { const x = JSON.parse(m); if (x.method === 'SUBSCRIBE') x.params.forEach((k) => this.subs.add(k)); if (x.subscription?.type === 'activeAssetCtx') setTimeout(() => this.onmessage?.({ data: JSON.stringify({ channel: 'activeAssetCtx', data: { coin: x.subscription.coin, ctx: { markPx: px(x.subscription.coin), oraclePx: '20', funding: '0', dayNtlVlm: '1' } } }) }), 20); }
    close() { this.readyState = 3; this.onclose?.({}); }
    addEventListener() {}
  };
};

const measure = (p) => p.evaluate(() => {
  const ul = document.getElementById('wl');
  const li = [...ul.querySelectorAll('.wr')];
  const r = (e) => e.getBoundingClientRect();
  const sp = li.map((x) => x.querySelector('.wsp')).filter((e) => e && getComputedStyle(e).display !== 'none');
  return {
    rows: li.length, spW: [...new Set(sp.map((e) => Math.round(r(e).width)))],
    nameIn: Math.round(Math.min(...li.map((x) => { const n = x.querySelector('.wr-n'); return n.clientWidth - parseFloat(getComputedStyle(n).paddingRight); }))),
    ellip: li.filter((x) => { const b = x.querySelector('.wr-n b'); return b.scrollWidth > b.clientWidth + 0.5; }).map((x) => x.querySelector('.wr-n b').textContent), nameW: Math.round(Math.min(...li.map((x) => r(x.querySelector('.wr-n')).width))), pW: li.map((x) => Math.round(r(x.querySelector('.wr-p')).width)),
    nosp: ul.classList.contains('nosp'), nob: ul.classList.contains('nob'),
    spLeft: [...new Set(sp.map((e) => Math.round(r(e).left * 10) / 10))],
    cut: li.filter((x) => { const s = x.querySelector('.wr-n small'); return s && s.scrollWidth > s.clientWidth + 0.5; }).map((x) => x.dataset.t),
    over: li.filter((x) => { const p = x.querySelector('.wr-p'), a = x.querySelector('.wr-a'); return r(p).right > r(a).right + 0.5 || r(p).left < r(x.querySelector('.wr-n')).right - 0.5; }).map((x) => x.dataset.t),
    h: li.map((x) => Math.round(r(x).height * 10) / 10), H: Math.round(r(ul).height * 10) / 10,
    baseOnly: sp.filter((e) => e.querySelector('svg') && !e.querySelector('polyline')).map((e) => e.dataset.t),
    skLeft: sp.filter((e) => e.classList.contains('sk')).map((e) => e.dataset.t),
    pxSk: li.filter((x) => x.querySelector('.px.sk')).length,
  };
});

const b = await chromium.launch();
let bad = 0;
if (ONLY.includes('layout') && !PROD) for (const w of (process.env.WIDTHS || "430,390,360,320").split(",").map(Number)) {
  const ctx = await b.newContext({ viewport: { width: w, height: 1200 } });
  await ctx.addInitScript(stub, SEEN);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://localhost:${PORT}/ko`);
  await p.waitForTimeout(300);
  const pre = await measure(p);
  await p.waitForFunction(() => !document.querySelector('#wl .px.sk'), null, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(2500); // 보인 뒤 2초 규칙
  const mid = await measure(p); // 이때 스켈레톤이 남아 있으면 안 된다(요청 대기 중이면 기준선)
  // 캔들 요청은 행마다 300ms 간격 + 응답 400ms → 다 받을 때까지 기다린 뒤 선으로 바뀌었는지
  let post = mid;
  for (let i = 0; i < 40 && (post = await measure(p)).baseOnly.includes('NVDA'); i++) await p.waitForTimeout(250);
  const ok = {
    a: post.nosp || (post.spLeft.length === 1 && post.spW.length === 1 && new Set(post.pW).size === 1),
    b: post.cut.length === 0,
    c: post.over.length === 0,
    d: pre.H === post.H && pre.h.join() === post.h.join() && pre.spLeft.join() === post.spLeft.join(),
    // 마감 직후(그 시장 마감 15분 안)는 캔들 점이 1개라 기준선만이 맞다 → 선 확인은 NVDA(숨은 인기 목록에도 있는 종목, 2026-12 버그)로만
    e: mid.skLeft.length === 0 && post.skLeft.length === 0 && !post.baseOnly.includes('NVDA'),
  };
  const pass = Object.values(ok).every(Boolean) && !errs.length;
  if (!pass) bad++;
  console.log(`${pass ? '✓' : '✗'} ${w}px`, JSON.stringify({ ok, pre: { spLeft: pre.spLeft, H: pre.H, pxSk: pre.pxSk }, post: { nameIn: post.nameIn, ellip: post.ellip, spW: post.spW, nameW: post.nameW, pW: post.pW.join('/'), spLeft: post.spLeft, H: post.H, nosp: post.nosp, nob: post.nob, cut: post.cut, over: post.over, skLeft: post.skLeft, baseOnly: post.baseOnly, pxSk: post.pxSk } }), errs.length ? errs : '');
  await ctx.close();
}

// ── (2)(3) 실시간 구독 확인 ──────────────────────────────────────────────────────────────
// 가짜 거래소(로컬): /market 소켓의 지금 구독 집합(window.__mk)을 URL·SUBSCRIBE·UNSUBSCRIBE로 따라간다.
//  체결은 시각으로 정해진다(심볼별 주기 period, 체결 ID = floor(now/period), 가격 = 기준가×(1+ID%17/1000)) → 같은 브라우저의 여러 페이지가 같은 체결을 받는다.
//  NVDA·SKHX 등은 0.3초마다, RARE(뜸한 종목)는 5초마다. miniTicker·ticker는 1초마다 지금 체결가(c)로.
// 운영(--prod): 실제 WebSocket을 감싸 /market 소켓 구독 집합만 따라간다(메시지는 건드리지 않음)
const RARE = ['NAVERUSDT', 'SAMSUNGEMUSDT'];
const live = (cfg) => {
  const W = window, N = W.WebSocket;
  W.__mk = new Set();
  try { for (const [k, v] of Object.entries(cfg.ls)) localStorage.setItem(k, JSON.stringify(v)); } catch { /* 무시 */ }
  const track = (ws, url) => {
    if (!/binance/.test(url) || !/\/market\//.test(url)) return;
    W.__mk = new Set((url.split('streams=')[1] || '').split('/').filter(Boolean));
    const set = W.__mk;
    ws.__set = set;
    return set;
  };
  const onSend = (set, m) => { try { const x = JSON.parse(m); if (x.method === 'SUBSCRIBE') x.params.forEach((k) => set.add(k)); if (x.method === 'UNSUBSCRIBE') x.params.forEach((k) => set.delete(k)); } catch { /* 무시 */ } };
  if (cfg.prod) {
    W.WebSocket = class extends N {
      constructor(u, p) { super(u, p); const set = track(this, String(u)); if (set) this.addEventListener('close', () => { if (W.__mk === set) W.__mk = new Set(); }); }
      send(m) { if (this.__set) onSend(this.__set, m); super.send(m); }
    };
    return;
  }
  const orig = W.fetch;
  // ticker/price 응답의 심볼 목록은 문서가 다 읽힌 뒤 그때 읽는다(<head>의 첫 요청 때는 페이지 데이터가 아직 없음). 가격 규칙(base)은 그대로
  const hvNow = () => JSON.parse(document.getElementById('hv')?.textContent || '{"q":{}}').q;
  const dom = () => new Promise((r) => (document.readyState === 'loading' ? addEventListener('DOMContentLoaded', () => r(), { once: true }) : r()));
  // 가짜 체결가의 바탕은 모든 종목·페이지에서 30(목록 행과 종목 상세가 같은 체결 = 같은 가격을 받게. 페이지마다 데이터가 달라도 같아야 한다)
  const base = () => 30;
  const period = (sym) => (cfg.rare.includes(sym) ? 5000 : 300);
  const trade = (sym, now = Date.now()) => { const p = period(sym), id = Math.floor(now / p); return { id, T: id * p, px: (base(sym) * (1 + (id % 17) / 1000)).toFixed(2) }; };
  W.fetch = async (u, o) => {
    u = String(u);
    const s1 = u.match(/symbol=(\w+)/)?.[1];
    if (u.includes('ticker/price')) return dom().then(() => new Response(JSON.stringify(Object.values(hvNow()).filter((r) => r[5].startsWith('bn:')).map((r) => { const s = r[5].slice(3), t = trade(s); return { symbol: s, price: t.px, time: t.T }; })), { status: 200 }));
    if (s1 && u.includes('aggTrades')) { const t = trade(s1); return new Response(JSON.stringify([{ a: t.id, p: t.px, q: '1', f: t.id, l: t.id, T: t.T, m: false }]), { status: 200 }); }
    if (s1 && u.includes('ticker/24hr')) { const t = trade(s1); return new Response(JSON.stringify({ symbol: s1, lastPrice: t.px, quoteVolume: '1000000', closeTime: t.T }), { status: 200 }); }
    if (u.includes('fapi') || u.includes('hyperliquid')) return new Response('[]', { status: 200 });
    return orig(u, o);
  };
  W.WebSocket = class {
    constructor(url) {
      this.url = url; this.readyState = 0;
      const set = track(this, url) ?? new Set((url.split('streams=')[1] || '').split('/').filter(Boolean));
      this.subs = set;
      setTimeout(() => { this.readyState = 1; this.onopen?.({}); }, 150);
      const last = new Map();
      let tick = 0;
      if (url.includes('binance')) this.iv = setInterval(() => {
        if (this.readyState !== 1) return;
        tick++;
        for (const s of this.subs) {
          const sym = s.split('@')[0].toUpperCase(), t = trade(sym), send = (d) => this.onmessage?.({ data: JSON.stringify({ stream: s, data: d }) });
          if (s.endsWith('@aggTrade') && last.get(s) !== t.id) { last.set(s, t.id); send({ e: 'aggTrade', s: sym, p: t.px, q: '1', T: t.T, l: t.id, m: false }); }
          if (tick % 20 === 0 && s.endsWith('@miniTicker')) send({ e: '24hrMiniTicker', s: sym, c: t.px, q: '1000000', E: Date.now() });
          if (tick % 20 === 0 && s.endsWith('@ticker')) send({ e: '24hrTicker', s: sym, c: t.px, q: '1000000', E: Date.now(), L: t.id });
        }
      }, 50);
    }
    send(m) {
      onSend(this.subs, m);
      const x = JSON.parse(m);
      if (x.subscription?.type === 'activeAssetCtx') setTimeout(() => this.onmessage?.({ data: JSON.stringify({ channel: 'activeAssetCtx', data: { coin: x.subscription.coin, ctx: { markPx: '20', oraclePx: '20', funding: '0', dayNtlVlm: '1' } } }) }), 20);
    }
    close() { clearInterval(this.iv); this.readyState = 3; if (W.__mk === this.subs) W.__mk = new Set(); this.onclose?.({}); }
    addEventListener() {}
  };
};

/** 지금 화면에 보이는(뷰포트와 겹치는) 목록 행 중 바이낸스 행과 그 aggTrade 구독 여부. covered = 헤더(.hd)에 완전히 가려졌는데 보이는 행으로 잡힌 것 */
const cover = (p) => p.evaluate(() => {
  const q = JSON.parse(document.getElementById('hv').textContent).q;
  const SEL = '#home .ix-i[data-t], #wl:not([hidden]) .wr[data-t], #pop:not([hidden]) .wr[data-t], #mv .wr[data-t]';
  const hd = document.querySelector('.hd')?.getBoundingClientRect().bottom ?? 0;
  const vis = [...document.querySelectorAll(SEL)].filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.bottom > 0 && r.top < innerHeight; });
  const bn = vis.filter((e) => q[e.dataset.t]?.[5].startsWith('bn:'));
  const sym = (e) => q[e.dataset.t][5].slice(3);
  return {
    vis: vis.length, bn: bn.length,
    missing: bn.filter((e) => !window.__mk.has(sym(e).toLowerCase() + '@aggTrade')).map((e) => e.dataset.t),
    covered: bn.filter((e) => e.getBoundingClientRect().bottom <= hd).map((e) => e.dataset.t),
    partial: bn.filter((e) => { const r = e.getBoundingClientRect(); return r.top < hd && r.bottom > hd; }).length,
    agg: [...window.__mk].filter((k) => k.endsWith('@aggTrade')).length,
  };
});
/** 보이는 모든 바이낸스 행이 구독될 때까지 걸린 시간(ms, 최대 4초). 끝까지 빠지면 마지막 상태 */
async function until(p, t0 = Date.now()) {
  let c;
  for (;;) {
    c = await cover(p);
    if ((c.bn && !c.missing.length) || Date.now() - t0 > 4000) return { ...c, ms: Date.now() - t0 };
    await p.waitForTimeout(50);
  }
}

const SITE = PROD ? 'https://weekendgap.com' : `http://localhost:${PORT}`;
async function ctxFor(w, ls) {
  const ctx = await b.newContext(w <= 430 ? { viewport: { width: w, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: w, height: 900 } });
  if (PROD) { const { markInternal } = await import('./lib/internal.ts'); await markInternal(ctx); }
  await ctx.addInitScript(live, { prod: PROD, rare: RARE, ls });
  return ctx;
}
const fmt = (c) => `보임 ${c.vis}(바이낸스 ${c.bn}) · 체결 구독 ${c.agg} · 빠짐 ${c.missing.length ? c.missing.join(',') : 0} · 헤더에 가림 ${c.covered.length}${c.partial ? `(일부 ${c.partial})` : ''} · ${c.ms}ms`;

async function subsCheck() {
  const res = [];
  const POP = 'p', SEEN2 = ['NVDA', 'SKHX', 'SMSN', 'SEMCO', 'NAVER', 'TSLA', 'AAPL', 'IONQ', 'PLTR', 'HYUNDAI', 'MSFT', 'AMZN', 'META', 'GOOGL', 'COIN', 'MSTR'];
  for (const w of [390, 1280]) {
    const ctx = await ctxFor(w, { 'wg:intro': '1', 'wg:tab': POP, 'wg:seen': SEEN2, 'wg:watch': ['SEMCO', 'NAVER', 'NVDA', 'SKHX', 'SMSN'], 'wg:wadd': ['SEMCO', 'NAVER', 'NVDA', 'SKHX', 'SMSN'] });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    const step = async (name, act) => { const t0 = Date.now(); await act(); const c = await until(p, t0); res.push({ w, name, ...c }); console.log(`${c.missing.length || !c.bn ? '✗' : '✓'} ${w}px ${name}: ${fmt(c)}`); };
    const goList = () => p.evaluate(() => { const r = document.getElementById('tabs').getBoundingClientRect(); scrollBy(0, r.top - 70); });
    await step('인기(서버가 그린 행) 첫 진입', () => p.goto(`${SITE}/ko`));
    await step('인기: 목록으로 스크롤', goList);
    await step('인기: 한 화면 더 스크롤', () => p.evaluate(() => scrollBy(0, innerHeight * 0.8)));
    await step('인기: 빠른 스크롤 끝까지 → 위로', async () => { for (let i = 0; i < 8; i++) { await p.evaluate(() => scrollBy(0, 300)); await p.waitForTimeout(30); } await goList(); });
    await step('탭 전환 → 최근(브라우저가 그린 행)', () => p.click('#tabs [data-tab="r"]'));
    await step('최근: 한 화면 스크롤', () => p.evaluate(() => scrollBy(0, innerHeight * 0.8)));
    await step('탭 전환 → 관심', async () => { await goList(); await p.click('#tabs [data-tab="w"]'); });
    await step('탭 전환 → 인기', () => p.click('#tabs [data-tab="p"]'));
    await step('탭 전환 → 최근', () => p.click('#tabs [data-tab="r"]'));
    // 종목 페이지로 갔다가 뒤로(사이트 내 이동: 라우터가 늦게 붙으므로 첫 가격 뒤 잠깐 기다린다)
    await p.waitForTimeout(1500);
    const t = await p.evaluate(() => document.querySelector('#wl:not([hidden]) .wr a, #pop:not([hidden]) .wr a')?.getAttribute('href'));
    await p.click(`a[href="${t}"]`);
    await p.waitForURL(/\/stock\//);
    await p.waitForTimeout(1500);
    await step('종목 페이지 → 뒤로(사이트 내 이동)', () => p.goBack());
    await step('뒤로 뒤 스크롤', () => p.evaluate(() => scrollBy(0, innerHeight * 0.5)));
    if (errs.length) { console.log('  오류', errs); res.push({ w, name: 'pageerror', missing: errs }); }
    await ctx.close();
  }
  return res.filter((r) => r.missing.length || r.bn === 0).length;
}

/** (3) 같은 브라우저에서 홈(최근 탭: 행) + 종목 상세 2쪽(잦은 종목·뜸한 종목)을 같이 열고, 가격 글자가 바뀐 순간을 기록해 맞춘다 */
async function sameCheck() {
  const MS = PROD ? 60_000 : 12_000, PAIRS = [['NVDA', '잦은'], ['NAVER', '뜸한']];
  const ctx = await ctxFor(1280, { 'wg:intro': '1', 'wg:tab': 'r', 'wg:seen': PAIRS.map((x) => x[0]) });
  const rec = () => { window.__ch = []; const go = (sel, k) => { const el = document.querySelector(sel); if (!el) return setTimeout(() => go(sel, k), 100); let last = ''; new MutationObserver(() => { const t = el.textContent; if (t && t !== last && !el.closest('.sk')) { last = t; window.__ch.push([k, Date.now(), t]); } }).observe(el, { childList: true, characterData: true, subtree: true }); }; window.__go = go; };
  const home = await ctx.newPage();
  await home.goto(`${SITE}/ko`);
  await home.evaluate(rec);
  for (const [t] of PAIRS) await home.evaluate((t) => window.__go(`#wl .wr[data-t="${t}"] .px .c-usd`, t), t);
  const det = [];
  for (const [t] of PAIRS) { const p = await ctx.newPage(); await p.goto(`${SITE}/ko/stock/${t}`); await p.evaluate(rec); await p.evaluate(() => window.__go('#px > .c-usd', 'd')); det.push(p); }
  await home.evaluate((t) => document.querySelector(`#wl .wr[data-t="${t}"]`)?.scrollIntoView({ block: 'center' }), PAIRS[0][0]);
  await home.waitForTimeout(MS);
  let fail = 0;
  for (const [i, [t, kind]] of PAIRS.entries()) {
    const row0 = (await home.evaluate(() => window.__ch)).filter((x) => x[0] === t), d0 = await det[i].evaluate(() => window.__ch);
    // 판정 기준(docs/row-detail-mismatch.md 조사 결과에 맞춤, 가격 코드는 그대로):
    //  · 진입 직후: 행의 첫 값은 ticker/price, 상세의 첫 값은 aggTrades 최신 → 다음 체결까지 한 틱 다를 수 있다.
    //    그래서 두 쪽이 처음 같은 가격을 보인 순간(맞춤 시작) 이후의 변화만 비교한다. 맞춤 시작이 없으면 실패
    //  · 이어서: 목록(miniTicker)이 같은 체결의 aggTrade보다 약 150ms 먼저 움직인다 → 같은 가격으로 0.5초 안이면 같은 체결
    const at = (a, ts) => { let v; for (const x of a) if (x[1] <= ts) v = x[2]; return v; };
    const t0 = [...d0, ...row0].map((x) => x[1]).sort((a, z) => a - z).find((ts) => { const a = at(d0, ts); return a !== undefined && a === at(row0, ts); });
    const d = t0 === undefined ? [] : d0.filter((x) => x[1] > t0), row = t0 === undefined ? [] : row0.filter((x) => x[1] > t0);
    // 상세의 가격 변화마다 같은 가격으로 바뀐 행 변화가 0.5초 안에 있는지(양쪽 다 기록 구간 안). 반대 방향도
    const near = (a, b) => a.filter(([, at, px]) => b.some(([, bt, bp]) => bp === px && Math.abs(bt - at) <= 500)).length;
    const sync = { detail: d.length, row: row.length, detailMatched: near(d, row), rowMatched: near(row, d) };
    const lag = d.map(([, at, px]) => row.find(([, bt, bp]) => bp === px && Math.abs(bt - at) <= 500)).filter(Boolean).map((r, j) => r[1] - d.filter(([, at, px]) => row.some(([, bt, bp]) => bp === px && Math.abs(bt - at) <= 500))[j][1]);
    const ok = t0 !== undefined && sync.detail > 0 && sync.detailMatched >= sync.detail - 1 && sync.rowMatched >= sync.row - 1;
    if (!ok) fail++;
    const first = Math.min(...[...d0, ...row0].map((x) => x[1]));
    lag.sort((a, z) => a - z);
    console.log(`${ok ? '✓' : '✗'} 행·상세 같은 체결 ${t}(${kind}, ${MS / 1000}초): 상세 변화 ${sync.detail} · 행 변화 ${sync.row} · 같은 가격으로 0.5초 안 함께 바뀜 상세 ${sync.detailMatched}/${sync.detail}, 행 ${sync.rowMatched}/${sync.row} · 행−상세 시차 중앙값 ${lag.length ? lag[lag.length >> 1] : '—'}ms · 맞춤 시작 ${t0 === undefined ? '없음' : `첫 값 뒤 ${((t0 - first) / 1000).toFixed(1)}초(그 전 변화 상세 ${d0.length - d.length}·행 ${row0.length - row.length} 제외)`}`);
  }
  await ctx.close();
  return fail;
}

// ── (4) 헤더: 320·360·390·430px(+ 1280px)에서 로고 글자(한국어 "주말갭"은 항상, 영문은 640px 이상)·심볼과 글자 세로 가운데·
//    로고와 다음 요소(검색창, 종목 페이지는 작은 가격·검색 버튼) 겹침 없음·글자 줄바꿈 없음·헤더 넘침 없음·검색창 최소 폭·헤더 높이 56px·테마 버튼 오른쪽 끝
const SR_MIN = 120;
async function headerCheck() {
  let fail = 0;
  const pages = [['/ko', 'ko 홈'], ['/ko/stocks', 'ko 목록'], ['/ko/stock/SKHX', 'ko 종목'], ['/ko/stock/SKHX#mini', 'ko 종목(작은 가격)'], ['/ko/guide/perpetual-futures', 'ko 안내 글'], ['/en', 'en 홈'], ['/en/stock/SKHX#mini', 'en 종목(작은 가격)']];
  for (const w of [320, 360, 390, 430, 1280]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 800 } });
    await ctx.addInitScript(live, { prod: false, rare: [], ls: { 'wg:intro': '1' } }); // 가짜 거래소(거래소 REST·웹소켓 호출 없음)
    const p = await ctx.newPage();
    const out = [];
    for (const [u, name] of pages) {
      await p.goto(`http://localhost:${PORT}${u.split('#')[0]}`);
      const m = await p.evaluate((mini) => {
        if (mini) { document.documentElement.dataset.mini = '1'; const x = document.getElementById('hdpx'); if (x) { x.querySelector('.px').textContent = '₩1,278,000'; x.querySelector('.chg').textContent = '+12.34%'; } }
        const r = (e) => e.getBoundingClientRect(), vis = (e) => !!e && getComputedStyle(e).display !== 'none' && r(e).width > 0;
        const hd = document.querySelector('.hd'), inn = hd.querySelector('.hd-in'), logo = hd.querySelector('.logo'), tx = hd.querySelector('svg.logo-ko, .logo-tx'), mk = hd.querySelector('.logo-mk'), hid = logo.querySelector('.vh');
        const kids = [...inn.children].filter((e) => vis(e) && !e.classList.contains('hd-sp'));
        const next = kids[kids.indexOf(logo) + 1];
        const sr = hd.querySelector('.sr'), th = document.getElementById('theme');
        const txt = vis(tx);
        return {
          txt, label: logo.getAttribute('aria-label'), text: tx.tagName === 'svg' ? tx.getAttribute('aria-label') : tx.textContent,
          svg: tx.tagName === 'svg' ? { role: tx.getAttribute('role'), fill: tx.querySelector('path')?.getAttribute('fill'), hid: hid?.textContent ?? null, hidOk: !!hid && getComputedStyle(hid).display !== 'none' && r(hid).width <= 1, h: Math.round(r(tx).height * 10) / 10, gap: Math.round((r(tx).left - r(mk).right) * 10) / 10 } : null,
          over: next ? Math.round(r(logo).right - r(next).left) : null, nextOf: next?.id || next?.className.split(' ')[0],
          wrap: txt && tx.tagName !== 'svg' && (tx.getClientRects().length > 1 || r(tx).height > parseFloat(getComputedStyle(tx).fontSize) * 1.6),
          mid: txt ? Math.round(Math.abs((r(tx).top + r(tx).bottom) / 2 - (r(mk).top + r(mk).bottom) / 2) * 10) / 10 : 0,
          spill: inn.scrollWidth > inn.clientWidth + 0.5 || kids.some((e) => r(e).right > innerWidth + 0.5),
          sr: vis(sr) ? Math.round(r(sr).width) : null, hh: Math.round(r(hd).height), th: Math.round(innerWidth - r(th).right),
          tw: txt ? Math.round(r(tx).width) : 0,
        };
      }, u.endsWith('#mini'));
      const ko = u.startsWith('/ko');
      const bad = [];
      if (ko && !m.txt) bad.push('글자 숨김');
      if (!ko && m.txt !== (w >= 640)) bad.push('영문 글자 표시 규칙');
      if (m.label !== (ko ? '주말갭' : 'WeekendGap') || m.text !== m.label) bad.push('이름');
      if (m.over !== null && m.over > 0) bad.push(`겹침 ${m.over}px`);
      if (m.wrap) bad.push('줄바꿈');
      // 한국어: Pretendard 글자 외곽선 SVG(role=img·aria-label·currentColor, 잉크 높이 16px, 심볼과 간격 8.7px = 지금 글자와 같음) + 화면에 안 보이는 글자
      if (ko && (!m.svg || m.svg.role !== 'img' || m.svg.fill !== 'currentColor' || m.svg.hid !== '주말갭' || !m.svg.hidOk || m.svg.h !== 16 || Math.abs(m.svg.gap - 8.7) > 0.2)) bad.push(`SVG 로고 ${JSON.stringify(m.svg)}`);
      if (!ko && m.svg) bad.push('영문에 SVG 로고');
      if (m.mid > 1) bad.push(`세로 어긋남 ${m.mid}px`);
      if (m.spill) bad.push('넘침');
      if (m.sr !== null && m.sr < SR_MIN) bad.push(`검색창 ${m.sr}px`);
      if (m.hh !== 57 && m.hh !== 56) bad.push(`헤더 높이 ${m.hh}`);
      if (m.th !== (w >= 640 ? 24 : 16)) bad.push(`테마 버튼 위치 ${m.th}`);
      if (bad.length) fail++;
      out.push(`${bad.length ? '✗' : '✓'} ${name}: 글자 ${m.txt ? `보임 ${m.tw}px${m.svg ? `(SVG 높이 ${m.svg.h}px · 심볼 간격 ${m.svg.gap}px)` : ''}` : '숨김'}${m.sr !== null ? ` · 검색창 ${m.sr}px` : ''} · 다음(${m.nextOf})과 간격 ${m.over === null ? '—' : -m.over}px${bad.length ? ` ← ${bad.join(', ')}` : ''}`);
    }
    console.log(`── 헤더 ${w}px\n  ${out.join('\n  ')}`);
    await ctx.close();
  }
  return fail;
}

// ── (5) 홈 순서: 가짜 시계(빌드 목록 안의 시각)로 한국 정규장 중(미국 먼저)·밤(한국 먼저)을 열어
//    첫 그리기 순간(첫 rAF)의 순서 = 3초 뒤 순서, 세로 레이아웃 이동(layout-shift) 0(가격이 들어와 칸 너비가 바뀌는 가로 이동은 바꾸기 전에도 있어 따로 표시), 인기 탭 순서 = 서버가 준 순서(미국 먼저)/data-kr(한국 먼저),
//    지수 타일 첫 번째(한국 먼저면 코스피200), 목록으로 스크롤했을 때 보이는 바이낸스 행이 모두 aggTrade 구독
const firstPaint = () => {
  const snap = () => ({ pop: [...(document.getElementById('pop')?.children ?? [])].map((e) => e.dataset.t), ix: [...document.querySelectorAll('#home .ix .ix-i')].map((e) => e.dataset.t) });
  window.__cls = 0; window.__clsY = 0;
  // 가격이 들어와 칸 너비가 바뀌는 가로 이동(바꾸기 전 빌드에도 있음)과 세로 이동(순서·줄 바뀜)을 나눠 센다
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__cls += e.value; if ((e.sources || []).some((x) => Math.abs(x.previousRect.y - x.currentRect.y) > 0.5 || x.previousRect.height !== x.currentRect.height)) window.__clsY += e.value; } }).observe({ type: 'layout-shift', buffered: true }); } catch { /* 무시 */ }
  requestAnimationFrame(() => { window.__fp = snap(); });
  window.__snap = snap;
};
async function orderCheck() {
  let fail = 0;
  const day = (h) => { const d = new Date(Date.now() + 9 * 3_600_000); for (let i = 1; i < 10; i++) { const x = new Date(d.getTime() + i * 86_400_000); if (x.getUTCDay() >= 1 && x.getUTCDay() <= 5) return Date.parse(`${x.toISOString().slice(0, 10)}T${h}:00+09:00`); } return 0; };
  // 다음 평일 10:00(한국 장중, 휴장일이면 한국 먼저가 맞음 → 아래에서 HTML의 판단 결과와 비교), 같은 날 22:00(한국 먼저)
  const cases = [['한국 장중', day('10:00')], ['평일 밤', day('22:00')]];
  for (const w of [320, 360, 390, 430]) for (const [name, at] of cases) {
    const ctx = await b.newContext({ viewport: { width: w, height: 844 } });
    await ctx.addInitScript(live, { prod: false, rare: [], ls: { 'wg:intro': '1', 'wg:tab': 'p' } });
    await ctx.addInitScript(firstPaint);
    const p = await ctx.newPage();
    await p.clock.install({ time: at });
    await p.goto(`http://localhost:${PORT}/ko`);
    await p.clock.resume();
    await p.waitForTimeout(3000);
    const r = await p.evaluate(() => ({ fp: window.__fp, now: window.__snap(), cls: window.__cls, sum: [document.getElementById('ixs')?.textContent ?? '', !!document.querySelector('#ixs .sk')], clsY: window.__clsY, kf: window.__wgKF, kr: (document.getElementById('pop').dataset.kr || '').split(',') }));
    await p.evaluate(() => { const r = document.getElementById('pop').getBoundingClientRect(); scrollBy(0, r.top - 70); });
    const c = await until(p);
    const html = await (await fetch(`http://localhost:${PORT}/ko`)).text();
    const us = [...html.match(/<ul class="list wl pop" id="pop"[^>]*>([\s\S]*?)<\/ul>/)[1].matchAll(/<li class="wr[^"]*" data-t="([^"]+)"/g)].map((m) => m[1]);
    const want = r.kf ? r.kr : us;
    const bad = [];
    if (name === '평일 밤' && !r.kf) bad.push('밤인데 미국 먼저');
    if (r.now.pop.join() !== want.join()) bad.push(`인기 순서 ${r.now.pop.join(',')}`);
    if (r.now.pop.length !== 8 || new Set(r.now.pop).size !== 8) bad.push('8줄·중복');
    if ((r.now.ix[0] === 'KR200') !== !!r.kf) bad.push(`타일 ${r.now.ix.join(',')}`);
    if (r.fp.pop.join() !== r.now.pop.join() || r.fp.ix.join() !== r.now.ix.join()) bad.push('첫 그리기 뒤 순서 바뀜');
    if (r.clsY > 0) bad.push(`세로 레이아웃 이동 ${r.clsY.toFixed(4)}`);
    if (c.missing.length || !c.bn) bad.push(`구독 빠짐 ${c.missing.join(',')}`);
    if (r.sum[1]) bad.push(`요약 줄 빈 틀 그대로`); // 가짜 시계(빌드 뒤 날짜)라 기준가가 없으면 종목 수만이 맞다 → 숫자 검사는 (6) sum
    if (bad.length) fail++;
    console.log(`${bad.length ? '✗' : '✓'} 순서 ${w}px ${name}(${new Date(at + 9 * 3_600_000).toISOString().slice(5, 16).replace('T', ' ')} KST): ${r.kf ? '한국 먼저' : '미국 먼저'} · 타일 ${r.now.ix.join(',')} · 인기 ${r.now.pop.join(',')} · 세로 이동 ${r.clsY} (가격 너비 가로 이동 ${r.cls.toFixed(4)}) · 요약 「${r.sum[0]}」 · 보이는 바이낸스 ${c.bn}행 구독 빠짐 ${c.missing.length}${bad.length ? ` ← ${bad.join(', ')}` : ''}`);
    await ctx.close();
  }
  return fail;
}

// ── (6) 지수 타일 아래 상승·하락 수(진입 시점): 지금 시각, 모든 종목 기준가를 /api/base로 주고(가짜) ticker/price 첫 값(가짜 거래소)으로 센 값이
//    페이지 데이터로 계산한 기대값(지수·레버리지 빼고 메인이 Binance인 종목 수, 하락 0 — 가짜 가격 ≥ 기준가)과 같은지, 첫 값 실패 땐 종목 수만,
//    빈 틀 → 숫자로 바뀔 때 세로 레이아웃 이동 0(ko·en, 320~430px)
async function sumCheck() {
  let fail = 0;
  const esb = require('esbuild');
  const code = esb.buildSync({ entryPoints: ['src/lib/market.ts'], bundle: true, format: 'esm', platform: 'node', write: false }).outputFiles[0].text;
  const { lastClose } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
  const close = { US: lastClose('US', Date.now()).close, KR: lastClose('KR', Date.now()).close };
  for (const lang of ['ko', 'en']) for (const w of [320, 360, 390, 430]) for (const tp of ['ok', 'fail']) {
    if (tp === 'fail' && (lang === 'en' || w !== 390)) continue;
    const ctx = await b.newContext({ viewport: { width: w, height: 844 } });
    await ctx.addInitScript(live, { prod: false, rare: [], ls: { 'wg:intro': '1', 'wg:tab': 'p' } });
    await ctx.addInitScript(firstPaint);
    if (tp === 'fail') await ctx.addInitScript(() => { const f = window.fetch; window.fetch = (u, o) => (String(u).includes('ticker/price') ? Promise.resolve(new Response('', { status: 500 })) : f(u, o)); });
    await ctx.route('**/api/base*', async (rt) => {
      const html = fs.readFileSync(path.join(ROOT, `${lang}.html`), 'utf8');
      const q = JSON.parse(html.match(/<script type="application\/json" id="hv">([\s\S]*?)<\/script>/)[1]).q;
      // 가짜 거래소 가격 = 30 × (1 + 0~1.6%)(live의 base()) → 기준가 30이면 상승 또는 보합
      const base = Object.fromEntries(Object.keys(q).map((t) => [t, { px: 30, ts: close[q[t][1]], kind: 'provisional' }]));
      await rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ fx: null, base }) });
    });
    const p = await ctx.newPage();
    await p.goto(`http://localhost:${PORT}/${lang}`);
    await p.waitForTimeout(3000);
    const r = await p.evaluate(() => {
      const e = document.getElementById('ixs'), q = JSON.parse(document.getElementById('hv').textContent).q;
      const want = Object.values(q).filter((r) => r[2] !== 'index' && !r[8] && r[5].startsWith('bn:')).length;
      return { txt: e.firstElementChild.textContent, sk: !!e.querySelector('.sk'), busy: e.hasAttribute('aria-busy'), n: e.dataset.n, f: e.dataset.f, want, h: e.getBoundingClientRect().height, clsY: window.__clsY };
    });
    const bad = [];
    if (r.sk || r.busy) bad.push('빈 틀 그대로');
    if (tp === 'fail') { if (r.txt !== r.n) bad.push('첫 값 실패인데 종목 수만이 아님'); }
    else {
      const m = r.txt.match(/(\d+)\D+(\d+)\D+(\d+)/);
      if (!m || r.txt !== r.f.replace('{n}', m[1]).replace('{u}', m[2]).replace('{d}', m[3])) bad.push('문구 형식');
      else if (+m[1] !== r.want || +m[3] !== 0 || +m[2] > r.want) bad.push(`센 수 ${m[1]}(기대 ${r.want}) · 하락 ${m[3]}(기대 0)`);
    }
    if (r.clsY > 0) bad.push(`세로 레이아웃 이동 ${r.clsY.toFixed(4)}`);
    if (bad.length) fail++;
    console.log(`${bad.length ? '✗' : '✓'} 요약 ${lang} ${w}px ${tp === 'ok' ? '첫 값 받음' : '첫 값 실패'}: 「${r.txt}」 · 높이 ${r.h}px · 세로 이동 ${r.clsY}${bad.length ? ` ← ${bad.join(', ')}` : ''}`);
    await ctx.close();
  }
  return fail;
}

if (PROD) {
  const { unreachable } = await import('./lib/reach.mjs');
  if ((await unreachable([SITE, 'https://fapi.binance.com/fapi/v1/ping'])).length) { await b.close(); srv.close(); process.exit(0); }
}
if (ONLY.includes('header') && !PROD) bad += await headerCheck();
if (ONLY.includes('order') && !PROD) bad += await orderCheck();
if (ONLY.includes('sum') && !PROD) bad += await sumCheck();
if (ONLY.includes('subs')) bad += await subsCheck();
if (ONLY.includes('same')) bad += await sameCheck();
await b.close();
srv.close();
process.exit(bad ? 1 : 0);
