// 회귀 확인(수동, 로컬 빌드 전용): "실시간 거래" 카드(체결 6줄)가 진입 경로와 상관없이 REST 최근 체결로 바로 채워지고, 숨김 복귀·재연결·이동 뒤 비지 않는지 실제 ClientRouter 이동으로.
//   WG_SKIP_REFRESH=1 npm run build:pages && node scripts/check-tape-nav.mjs [A B C D]
// - dist를 로컬에서 띄우고(운영 사이트를 열지 않음 → wg_internal 표시 불필요) 거래소 fetch·WebSocket을 가짜로 바꾼다(바이낸스 REST 호출 없음)
// - 종목 페이지 응답을 600ms 늦춰 실제처럼 "검색 결과를 누르는 순간 미리 부른 REST가 이전 페이지에서 도착"하게 만든다(2026-12 버그 재현 조건)
// - 경로: 직접 진입, 종목 → 검색 → 종목, 5초 안 재진입, 홈 → 검색 → 종목, 숨김 복귀. 각각 카드 6줄이 모두 채워지는지(REST 묶음이 들어감)
// - 숨김 복귀 시간순(가짜 시계 page.clock): 40초(구독 없는 소켓 30초 규칙으로 닫힘)·10분(5분 넘게 숨김 → 닫힘) 숨겼다가 복귀.
//   채워진 줄 수를 100ms마다 기록해 한 번도 0이 되지 않는지, 1초 안에 첫 줄이 복귀 보정 묶음의 최근 체결(10초 안)로 바뀌는지. 진입·복귀의 호가 REST(ticker/bookTicker) 횟수도 적는다.
//   복귀 때 소켓 다시 연결은 800ms(휴대폰처럼 REST 150ms보다 늦게: 2026-12 버그 재현 조건)
// - 불변 조건(경로마다 100ms 간격): 한 번 채워진 줄이 다시 비지 않음, 바이낸스 메인은 큰 가격 = 첫 줄 가격(같은 체결). 새로고침(바이낸스 소켓이 늦음·빠름),
//   숨김 3초·20초 복귀, 보이는 중 재연결, 홈 목록 행 진입, 종목 → 종목, 메인 거래소가 다른 종목(하이퍼리퀴드 메인 GME)으로 이동·되돌아오기
// playwright가 필요하다(클라우드 세션엔 설치돼 있음. 맥: npx playwright@latest 또는 전역 설치)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
// 기본 종목: 이동 직전 페이지에 값이 없는 종목(관련 종목·홈 기본 목록에 없는 것)이어야 버그 조건이 된다
const ROOT = 'dist', PORT = 4399, [A, B, C, D] = [process.argv[2] || 'IONQ', process.argv[3] || 'NAVER', process.argv[4] || 'AAPL', process.argv[5] || 'AMD'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  for (const c of [f, `${f}.html`, path.join(f, 'index.html')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) { r.writeHead(200, { 'content-type': TYPES[path.extname(c)] ?? 'application/octet-stream' }); return fs.createReadStream(c).pipe(r); }
  r.writeHead(404); r.end();
}).listen(PORT);

// 브라우저 안 가짜 거래소: aggTrades 100건(150ms, 같은 체결 = 같은 ID: ID는 체결 시각에서 → 다시 불러도 겹치는 체결만 같은 ID), 상세 aggTrade 가끔, 행 miniTicker
const stub = () => {
  const W = window, orig = W.fetch;
  W.__agg = [];
  W.fetch = async (u, o) => {
    u = String(u);
    const m = u.match(/aggTrades\?symbol=(\w+)/);
    if (m) { W.__agg.push(m[1]); await new Promise((r) => setTimeout(r, 150)); const now = Date.now(); return new Response(JSON.stringify(Array.from({ length: 100 }, (_, i) => { const T = Math.floor(now / 2000) * 2000 - (100 - i) * 2000, a = T / 2000; return { a, p: '30.00', q: '1', f: a, l: a, T, m: a % 3 === 0 }; })), { status: 200 }); }
    if (u.includes('ticker/bookTicker')) { const sym = u.split('symbol=')[1]; (W.__bt ??= []).push(sym); return new Response(JSON.stringify({ symbol: sym, bidPrice: '29.97', bidQty: '1', askPrice: '30.03', askQty: '1', time: Date.now() - 60_000 }), { status: 200 }); }
    if (u.includes('ticker/24hr')) return new Response(JSON.stringify({ symbol: u.split('symbol=')[1], lastPrice: '30', quoteVolume: '1000000', closeTime: Date.now() }), { status: 200 });
    if (u.includes('fapi') || u.includes('hyperliquid')) return new Response('[]', { status: 200 });
    return orig(u, o);
  };
  let gid = 50000;
  W.WebSocket = class {
    constructor(url) {
      (W.__socks ??= []).push(this);
      this.url = url; this.readyState = 0; this.subs = new Set((url.split('streams=')[1] || '').split('/').filter(Boolean));
      setTimeout(() => { this.readyState = 1; this.onopen?.({}); }, (url.includes('binance') ? W.__bnDelay : undefined) ?? W.__wsDelay ?? 30); // 복귀 시나리오: 휴대폰처럼 다시 연결이 REST(150ms)보다 늦게(800ms)
      if (url.includes('binance')) setInterval(() => {
        if (this.readyState !== 1) return;
        for (const s of this.subs) {
          const sym = s.split('@')[0].toUpperCase(), send = (data) => this.onmessage?.({ data: JSON.stringify({ stream: s, data }) });
          if (s.endsWith('@miniTicker')) send({ e: '24hrMiniTicker', s: sym, c: '30.00', q: '1000000', E: Date.now() });
          if (s.endsWith('@aggTrade') && Math.random() < (W.__aggP ?? 0.3)) { const a = gid++; send({ e: 'aggTrade', s: sym, a, p: '30.01', q: '1', l: 900000 + a, T: Date.now(), m: false }); }
        }
      }, 500);
    }
    send(m) { const x = JSON.parse(m); if (x.method === 'SUBSCRIBE') x.params.forEach((k) => this.subs.add(k)); if (x.method === 'UNSUBSCRIBE') x.params.forEach((k) => this.subs.delete(k)); if (x.subscription?.type === 'trades') { const c = x.subscription.coin, tr = (n) => this.readyState === 1 && this.onmessage?.({ data: JSON.stringify({ channel: 'trades', data: Array.from({ length: n }, (_, i) => ({ coin: c, side: i % 2 ? 'A' : 'B', px: '20.00', sz: '1', time: Date.now() - i * 1000, tid: gid++, hash: '0x' })) }) }); setTimeout(() => tr(10), 20); this.hlT ??= setInterval(() => tr(1), 1000); } if (x.subscription?.type === 'activeAssetCtx') setTimeout(() => this.onmessage?.({ data: JSON.stringify({ channel: 'activeAssetCtx', data: { coin: x.subscription.coin, ctx: { markPx: '20', oraclePx: '20', funding: '0', dayNtlVlm: '1' } } }) }), 20); }
    close() { this.readyState = 3; this.onclose?.({}); }
    addEventListener() {}
  };
};

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 900 } });
await ctx.addInitScript(stub);
await ctx.route(/\/(ko|en)\/stock\/[A-Z0-9]+(\?.*)?$/, async (r) => { await new Promise((x) => setTimeout(x, 600)); await r.continue(); });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
// 채워진 줄 = 스켈레톤(.sk, 자리 글자 00:00:00)이 아니고 시각이 있는 줄
const state = () => p.evaluate(() => ({
  rows: [...document.querySelectorAll('.tc-i')].filter((e) => !e.querySelector('.sk') && /\d\d:\d\d:\d\d/.test(e.textContent)).length,
  all: document.querySelectorAll('.tc-i').length,
}));
const waitRows = async (t0) => { let x = { rows: 0, all: 0 }; while (Date.now() - t0 < 5000 && ((x = await state()).rows < 6)) await p.waitForTimeout(50); return { ...x, ms: Date.now() - t0 }; };
const search = async (t) => {
  if (await p.locator('#sbtn').isVisible()) await p.click('#sbtn');
  await p.fill('.sr-in', t);
  const it = `.dd-i:has(.dd-t:text-is("${t}"))`;
  await p.waitForSelector(it);
  const t0 = Date.now();
  await p.click(it);
  await p.waitForURL(`**/stock/${t}*`);
  await p.waitForFunction(() => !!document.getElementById('tc'));
  return waitRows(t0);
};
const vis = (h) => p.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, h);

const res = [];
await p.goto(`http://localhost:${PORT}/ko/stock/${A}`);
res.push([`직접 진입 ${A}`, await waitRows(Date.now())]);
await p.waitForTimeout(3500); // 라우터 지연 로딩
res.push([`${A} → 검색 → ${B}`, await search(B)]);
res.push([`${B} → 검색 → ${A}(5초 안 재진입)`, await search(A)]);
await p.waitForTimeout(1000);
res.push([`${A} → 검색 → ${C}`, await search(C)]);
await p.goto(`http://localhost:${PORT}/ko/stock/${B}`); // 이 문서에서 종목 페이지를 본 뒤 홈으로(사이트 내 이동)
await p.waitForTimeout(3500);
await p.evaluate(() => document.querySelector('a.logo')?.click());
await p.waitForURL('**/ko');
await p.waitForTimeout(1500);
res.push([`홈 → 검색 → ${D}`, await search(D)]);
await vis(true); await p.waitForTimeout(7000); await vis(false);
res.push(['숨김 복귀', await waitRows(Date.now())]);

// ── 숨김 복귀 시간순(가짜 시계). 소켓 열림 30ms, REST 150ms(위 가짜 거래소 그대로)
const res2 = [];
{
  const c2 = await b.newContext({ viewport: { width: 390, height: 900 } });
  await c2.addInitScript(stub);
  const q = await c2.newPage();
  q.on('pageerror', (e) => errs.push(e.message));
  await q.clock.install();
  await q.goto(`http://localhost:${PORT}/ko/stock/${A}`);
  await q.waitForFunction(() => !!document.getElementById('tc'));
  await q.waitForTimeout(3000);
  const bt0 = await q.evaluate(() => (window.__bt ?? []).length);
  res2.push([`진입 1회 bookTicker REST(참고)`, bt0, true]);
  const vis2 = (h) => q.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, h);
  // 채워진 줄 수, 첫 줄 시각이 지금(가짜 시계)보다 몇 초 전인지
  const look = () => q.evaluate(() => {
    const rs = [...document.querySelectorAll('.tc-i')].filter((e) => !e.querySelector('.sk') && /\d\d:\d\d:\d\d/.test(e.textContent));
    const t = rs[0]?.textContent.match(/(\d\d):(\d\d):(\d\d)/);
    const kst = (Date.now() / 1000 + 9 * 3600) % 86400;
    return { n: rs.length, age: t ? Math.round(((kst - (+t[1] * 3600 + +t[2] * 60 + +t[3])) + 86400) % 86400) : null };
  });
  for (const [name, ms] of [['30초 넘게 본 뒤 40초 숨김', 40_000], ['10분 숨김', 600_000]]) {
    await q.waitForTimeout(500);
    await vis2(true);
    await q.clock.fastForward(ms);
    await q.evaluate(() => { window.__wsDelay = 800; });
    const t0 = Date.now();
    await vis2(false);
    const tl = []; let prev = null, okAt = null, empty = false, last = null;
    while (Date.now() - t0 < 3500) {
      const s = await look(), dt = Date.now() - t0, k = `${s.n}줄 첫줄 ${s.age}초 전`;
      if (k !== prev) { tl.push(`${dt}ms ${k}`); prev = k; }
      if (s.n === 0) empty = true;
      if (okAt === null && s.n === 6 && s.age !== null && s.age < 10) okAt = dt;
      last = s;
      await q.waitForTimeout(100);
    }
    const n2 = await q.evaluate(() => (window.__bt ?? []).length);
    res2.push([`${name} → 복귀`, { 복원ms: okAt, 빈상태: empty, bookTicker누적: n2, 시간순: tl }, okAt !== null && okAt <= 1000 && !empty && last.n === 6]);
  }
  await c2.close();
}
// ── 불변 조건(100ms 간격): 한 번 채워진 뒤 줄이 비면(채워진 줄 0) 위반, 바이낸스 메인은 큰 가격 글자 = 첫 줄 가격 글자(통화 기호만 뺀 값)
const res3 = [];
{
  const c3 = await b.newContext({ viewport: { width: 390, height: 900 } });
  await c3.addInitScript(stub);
  await c3.addInitScript(() => {
    window.__aggP = 0; // 스트림 체결 없음(REST 묶음만): 체결이 뜸한 종목
    window.__viol = []; window.__seen = false;
    setInterval(() => {
      const tc = document.getElementById('tc');
      if (tc !== window.__tc) { window.__tc = tc; window.__seen = false; } // 새 페이지의 카드는 빈 틀부터(이동 뒤 첫 채움 시간은 위 waitRows가 잰다)
      if (!tc) return;
      const n = [...document.querySelectorAll('.tc-i')].filter((e) => !e.querySelector('.sk') && /\d\d:\d\d:\d\d/.test(e.textContent)).length;
      if (n) window.__seen = true;
      else if (window.__seen && !document.hidden) window.__viol.push('채워진 줄이 다시 비었음');
    }, 100);
  });
  const q = await c3.newPage();
  q.on('pageerror', (e) => errs.push(e.message));
  const vis3 = (h) => q.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, h);
  const take = () => q.evaluate(() => { const v = window.__viol.slice(); window.__viol.length = 0; return v; });
  // 큰 가격과 첫 줄 가격(바이낸스 메인만 같아야 함: 하이퍼리퀴드 큰 가격은 마크가 — CLAUDE.md 대표 가격 예외)
  const pair = () => q.evaluate(() => {
    const px = document.getElementById('px'), f = document.querySelector('.tc-i b');
    const a = [...(px?.children ?? [])].filter((e) => e.matches('.c-usd,.c-krw')).map((e) => e.textContent.replace(/^[$₩]/, ''));
    const ex = document.getElementById('tc')?.dataset.ex, r = f?.textContent ?? '';
    return { ex, big: a, row: r, same: a.includes(r), rows: document.querySelectorAll('.tc-i').length };
  });
  const check = async (name, f, wait = 5000) => {
    await take(); await f(); await q.waitForTimeout(wait);
    const v = await take(), pp = await pair();
    const ok = v.length === 0 && pp.rows === 6 && (pp.ex !== 'bn' || pp.same);
    res3.push([name, { 위반: v.length, 예: v[0] ?? null, 거래소: pp.ex, 큰가격: pp.big.join('/'), 첫줄: pp.row, 같음: pp.same }, ok]);
  };
  const tcOn = () => q.waitForFunction(() => !!document.getElementById('tc'));
  const go = async (t) => {
    if (await q.locator('#sbtn').isVisible()) await q.click('#sbtn');
    await q.fill('.sr-in', t); const it = `.dd-i:has(.dd-t:text-is("${t}"))`; await q.waitForSelector(it); await q.click(it);
    await q.waitForURL(`**/stock/${t}*`); await tcOn();
  };
  await check(`직접 진입 ${A}`, async () => { await q.goto(`http://localhost:${PORT}/ko/stock/${A}`); await tcOn(); });
  await check(`새로고침 ${A}(바이낸스 소켓이 REST보다 늦음 800ms)`, async () => { await q.evaluate(() => sessionStorage.setItem('__bnd', '800')); await q.addInitScript(() => { const d = sessionStorage.getItem('__bnd'); if (d) window.__bnDelay = +d; }); await q.reload(); await tcOn(); });
  await check(`새로고침 ${B}(한국, 체결 뜸함)`, async () => { await q.goto(`http://localhost:${PORT}/ko/stock/${B}`); await tcOn(); });
  await q.waitForTimeout(3000); // 라우터 지연 로딩
  await check('숨김 3초 → 복귀', async () => { await vis3(true); await q.waitForTimeout(3000); await vis3(false); });
  await check('숨김 20초 → 복귀', async () => { await vis3(true); await q.waitForTimeout(20000); await vis3(false); });
  await check('보이는 중 웹소켓 재연결', async () => { await q.evaluate(() => { for (const w of window.__socks) if (w.url.includes('/market') && w.readyState === 1) w.close(); }); });
  const H = 'NVDA'; // 홈 기본 목록에 보이는 종목
  await check(`홈 목록 행 눌러 진입(${H}, 보이는 행 체결 구독)`, async () => {
    await q.goto(`http://localhost:${PORT}/ko`); await q.waitForTimeout(4000);
    await q.evaluate((t) => document.querySelector(`a[href$="/stock/${t}"]`)?.click(), H);
    await q.waitForURL(`**/stock/${H}*`); await tcOn();
  });
  await check(`종목 → 종목 이동(${H} → 검색 → ${D})`, () => go(D));
  await check(`메인 거래소가 다른 종목으로(${D} 바이낸스 → GME 하이퍼리퀴드)`, () => go('GME'));
  await check('지수(SPX, 하이퍼리퀴드)', () => go('SPX'));
  await check(`되돌아오기(SPX → ${A} 바이낸스)`, () => go(A));
  await c3.close();
}
await b.close();
srv.close();
let bad = errs.length > 0;
for (const [k, v] of res) { const ok = v.rows === 6 && v.all === 6; if (!ok) bad = true; console.log(`${ok ? '✓' : '✗'} ${k}: ${JSON.stringify(v)}`); }
for (const [k, v, ok] of res2) { if (!ok) bad = true; console.log(`${ok ? '✓' : '✗'} ${k}: ${JSON.stringify(v)}`); }
for (const [k, v, ok] of res3) { if (!ok) bad = true; console.log(`${ok ? '✓' : '✗'} 불변 — ${k}: ${JSON.stringify(v)}`); }
if (errs.length) console.log('페이지 오류:', errs);
process.exit(bad ? 1 : 0);
