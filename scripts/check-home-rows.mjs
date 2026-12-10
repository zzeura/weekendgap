// 화면 확인(수동, 로컬 빌드 전용): 홈 종목 목록(국내·미국 섞인 "최근" 탭)의 행 정렬·말줄임·스파크라인 스켈레톤을 폭별로 숫자로.
//   WG_SKIP_REFRESH=1 npm run build:pages && node scripts/check-home-rows.mjs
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
const ROOT = 'dist', PORT = 4398;
const SEEN = (process.argv[2] || 'NAVER,SMSN,IONQ,NVDA,SKHX,TSLA,AAPL,HYUNDAI,PLTR').split(',');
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
for (const w of (process.env.WIDTHS || "430,390,360,320").split(",").map(Number)) {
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
await b.close();
srv.close();
process.exit(bad ? 1 : 0);
