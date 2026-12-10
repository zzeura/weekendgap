// 회귀 확인(수동, 로컬 빌드 전용): "실시간 거래" 카드가 진입 경로와 상관없이 REST 최근 체결로 바로 채워지는지 실제 ClientRouter 이동으로.
//   WG_SKIP_REFRESH=1 npm run build:pages && node scripts/check-tape-nav.mjs [A B C D]
// - dist를 로컬에서 띄우고(운영 사이트를 열지 않음 → wg_internal 표시 불필요) 거래소 fetch·WebSocket을 가짜로 바꾼다(바이낸스 REST 호출 없음)
// - 종목 페이지 응답을 600ms 늦춰 실제처럼 "검색 결과를 누르는 순간 미리 부른 REST가 이전 페이지에서 도착"하게 만든다(2026-12 버그 재현 조건)
// - 경로: 직접 진입, 종목 → 검색 → 종목, 5초 안 재진입, 홈 → 검색 → 종목, 숨김 복귀. 각각 카드 8줄 + 최근 5분 집계 10건 이상(REST 묶음이 들어감)을 확인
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

// 브라우저 안 가짜 거래소: aggTrades 100건(150ms), 상세 aggTrade 가끔, 행 miniTicker
const stub = () => {
  const W = window, orig = W.fetch;
  W.__agg = [];
  W.fetch = async (u, o) => {
    u = String(u);
    const m = u.match(/aggTrades\?symbol=(\w+)/);
    if (m) { W.__agg.push(m[1]); await new Promise((r) => setTimeout(r, 150)); const now = Date.now(); return new Response(JSON.stringify(Array.from({ length: 100 }, (_, i) => ({ a: 1000 + i, p: '30.00', q: '1', f: 1, l: 2000 + i, T: now - (100 - i) * 2000, m: i % 3 === 0 }))), { status: 200 }); }
    if (u.includes('ticker/24hr')) return new Response(JSON.stringify({ symbol: u.split('symbol=')[1], lastPrice: '30', quoteVolume: '1000000', closeTime: Date.now() }), { status: 200 });
    if (u.includes('fapi') || u.includes('hyperliquid')) return new Response('[]', { status: 200 });
    return orig(u, o);
  };
  let gid = 50000;
  W.WebSocket = class {
    constructor(url) {
      this.url = url; this.readyState = 0; this.subs = new Set((url.split('streams=')[1] || '').split('/').filter(Boolean));
      setTimeout(() => { this.readyState = 1; this.onopen?.({}); }, 30);
      if (url.includes('binance')) setInterval(() => {
        if (this.readyState !== 1) return;
        for (const s of this.subs) {
          const sym = s.split('@')[0].toUpperCase(), send = (data) => this.onmessage?.({ data: JSON.stringify({ stream: s, data }) });
          if (s.endsWith('@miniTicker')) send({ e: '24hrMiniTicker', s: sym, c: '30.00', q: '1000000', E: Date.now() });
          if (s.endsWith('@aggTrade') && Math.random() < 0.3) { const a = gid++; send({ e: 'aggTrade', s: sym, a, p: '30.01', q: '1', l: 900000 + a, T: Date.now(), m: false }); }
        }
      }, 500);
    }
    send(m) { const x = JSON.parse(m); if (x.method === 'SUBSCRIBE') x.params.forEach((k) => this.subs.add(k)); if (x.method === 'UNSUBSCRIBE') x.params.forEach((k) => this.subs.delete(k)); if (x.subscription?.type === 'activeAssetCtx') setTimeout(() => this.onmessage?.({ data: JSON.stringify({ channel: 'activeAssetCtx', data: { coin: x.subscription.coin, ctx: { markPx: '20', oraclePx: '20', funding: '0', dayNtlVlm: '1' } } }) }), 20); }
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
// 채워진 줄 = 스켈레톤(.sk, 자리 글자 00:00:00)이 아니고 시각이 있는 줄. 집계 = "최근 N분 · n건"의 n(REST 묶음이 들어가면 10건 이상)
const state = () => p.evaluate(() => ({
  rows: [...document.querySelectorAll('.tc-i')].filter((e) => !e.querySelector('.sk') && /\d\d:\d\d:\d\d/.test(e.textContent)).length,
  agg: document.getElementById('tcm')?.classList.contains('sk') ? 0 : +(document.getElementById('tcm')?.textContent.match(/(\d+)(건| trades)/)?.[1] ?? 0),
}));
const waitRows = async (t0) => { let x = { rows: 0, agg: 0 }; while (Date.now() - t0 < 5000 && ((x = await state()).rows < 8 || x.agg < 10)) await p.waitForTimeout(50); return { ...x, ms: Date.now() - t0 }; };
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
// 복귀 보정 REST가 집계(최근 5분 건수)를 다시 채우는지: 숨김 동안 놓친 사이를 묶음이 메워야 한다
res.push(['숨김 복귀', await waitRows(Date.now())]);
await b.close();
srv.close();
let bad = errs.length > 0;
for (const [k, v] of res) { const ok = v.rows === 8 && v.agg >= 10; if (!ok) bad = true; console.log(`${ok ? '✓' : '✗'} ${k}: ${JSON.stringify(v)}`); }
for (const e of errs) console.log('page error:', e);
process.exit(bad ? 1 : 0);
