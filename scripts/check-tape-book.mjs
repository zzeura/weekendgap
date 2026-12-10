// 화면 확인(수동, 로컬 빌드 전용): "실시간 거래" 카드의 호가 줄이 조용한 종목에서도 비지 않는지(가짜 소켓, 거래소 호출 없음).
//   WG_SKIP_REFRESH=1 npm run build:pages && node scripts/check-tape-book.mjs
// - Hyperliquid(BB): l2Book은 구독 중 0.5초마다 스냅숏(공식 문서 WsBook "pushed on each block that is at least 0.5 since last push"), bbo는 바뀔 때만(여기선 안 옴) →
//   진입 직후·화면 이탈 10초 뒤 복귀 모두 1초 안에 호가 줄이 채워지고, 그 뒤 l2Book 구독은 남지 않고 bbo만 남아야 한다
// - Binance(IONQ): bookTicker 스트림이 구독 직후 한 번만 오고 이후 변화 없음(조용한 종목) → 진입 직후·이탈 11초 뒤 복귀·숨김 복귀 모두
//   REST ticker/bookTicker 1회(book-seed.ts)로 1초 안에 채워짐. 진입 1회에 bookTicker REST는 한 번만
//   (가짜 REST는 마지막 스트림 호가와 그 시각을 돌려준다 = 실제 호가창 상태. 스트림 전이면 60초 전 시각의 다른 값 → 표시는 더 늦은 시각의 값)
// - Binance(NVDA): 스트림이 전혀 안 오는 종목도 REST로 진입 직후 채워짐
// - Binance(AAPL): 스트림도 안 오고 REST도 실패(500) → 3초 뒤 호가 줄을 접는다
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = 'dist', PORT = 4397;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  for (const c of [f, `${f}.html`, path.join(f, 'index.html')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) { r.writeHead(200, { 'content-type': TYPES[path.extname(c)] ?? 'application/octet-stream' }); return fs.createReadStream(c).pipe(r); }
  r.writeHead(404); r.end();
}).listen(PORT);

const stub = () => {
  const W = window, orig = W.fetch;
  W.fetch = async (u, o) => {
    u = String(u);
    const m = u.match(/aggTrades\?symbol=(\w+)/);
    if (m) { const now = Date.now(); return new Response(JSON.stringify(Array.from({ length: 100 }, (_, i) => ({ a: 1000 + i, p: '30.00', q: '1', f: 1, l: 2000 + i, T: now - (100 - i) * 2000, m: i % 3 === 0 }))), { status: 200 }); }
    if (u.includes('ticker/bookTicker')) { const sym = u.split('symbol=')[1]; (W.__bt ??= []).push(sym); await new Promise((r) => setTimeout(r, 120)); const k = (W.__book ??= {})[sym] ?? { b: '29.97', a: '30.03', T: Date.now() - 60_000 }; return sym.startsWith('AAPL') ? new Response('{}', { status: 500 }) : new Response(JSON.stringify({ symbol: sym, bidPrice: k.b, bidQty: '1', askPrice: k.a, askQty: '1', time: k.T }), { status: 200 }); }
    if (u.includes('ticker/24hr')) return new Response(JSON.stringify({ symbol: u.split('symbol=')[1], lastPrice: '30', quoteVolume: '1000000', closeTime: Date.now() }), { status: 200 });
    if (u.includes('fapi') || u.includes('hyperliquid')) return new Response('[]', { status: 200 });
    return orig(u, o);
  };
  const once = new Set();
  W.WebSocket = class {
    constructor(url) {
      (W.__ws ??= []).push(this);
      this.url = url; this.readyState = 0; this.subs = new Set((url.split('streams=')[1] || '').split('/').filter(Boolean)); this.hl = new Set();
      setTimeout(() => { this.readyState = 1; this.onopen?.({}); this.bk(); }, 30);
      const send = (o) => this.onmessage?.({ data: JSON.stringify(o) });
      this.tm = setInterval(() => {
        if (this.readyState !== 1) return;
        for (const st of this.subs) if (st.endsWith('@aggTrade')) send({ stream: st, data: { e: 'aggTrade', s: st.split('@')[0].toUpperCase(), a: W.__gid = (W.__gid ?? 90000) + 1, p: '30.00', q: '1', l: 900000 + W.__gid, T: Date.now(), m: false } }); // 체결은 계속(메인 거래소 유지)
        for (const c of this.hl) send({ channel: 'l2Book', data: { coin: c, time: Date.now(), levels: [[{ px: '29.99', sz: '3', n: 1 }], [{ px: '30.01', sz: '2', n: 1 }]] } });
      }, 500);
    }
    // 구독 직후 bookTicker 한 번(종목당 페이지에서 한 번뿐, AAPL은 안 옴)
    bk() { for (const s of this.subs) if (s.endsWith('@bookTicker') && !once.has(s) && !s.startsWith('aapl') && !s.startsWith('nvda')) { once.add(s); const sym = s.split('@')[0].toUpperCase(); setTimeout(() => { const T = Date.now(); (W.__book ??= {})[sym] = { b: '29.98', a: '30.02', T }; this.onmessage?.({ data: JSON.stringify({ stream: s, data: { e: 'bookTicker', s: sym, b: '29.98', a: '30.02', T, E: T } }) }); }, 50); } }
    send(m) {
      const x = JSON.parse(m);
      if (x.method === 'SUBSCRIBE') { x.params.forEach((k) => this.subs.add(k)); this.bk(); }
      if (x.method === 'UNSUBSCRIBE') x.params.forEach((k) => this.subs.delete(k));
      const t = x.subscription?.type, c = x.subscription?.coin;
      if (t === 'l2Book') { if (x.method === 'subscribe') this.hl.add(c); else this.hl.delete(c); }
      if (t === 'bbo') { this.bbo ??= new Set(); if (x.method === 'subscribe') this.bbo.add(c); else this.bbo.delete(c); }
      if (t === 'activeAssetCtx' && x.method === 'subscribe') setTimeout(() => this.onmessage?.({ data: JSON.stringify({ channel: 'activeAssetCtx', data: { coin: c, ctx: { markPx: '30', oraclePx: '30', funding: '0', dayNtlVlm: '1' } } }) }), 20);
    }
    close() { this.readyState = 3; clearInterval(this.tm); this.onclose?.({}); }
    addEventListener() {}
  };
};

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 200 } }); // 카드 감시 여유 300px 밖으로 벗어나게 낮은 화면
await ctx.addInitScript(stub);
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
// 호가 줄 상태: filled(숫자) · sk(스켈레톤) · folded(접힘) · empty(글자 없는 빈 줄 = 구멍)
const q = () => p.evaluate(() => {
  const l = document.getElementById('tcq'), ba = document.getElementById('tcba');
  if (!l) return 'none';
  if (l.hidden || getComputedStyle(l).display === 'none') return 'folded';
  if (ba.classList.contains('sk')) return 'sk';
  return /\d/.test(ba.textContent) ? 'filled' : 'empty';
});
// Hyperliquid 호가 구독 현황: l2Book 수 · bbo 수
const hlSubs = () => p.evaluate(() => (window.__ws ?? []).filter((w) => w.readyState === 1 && !w.url.includes('binance')).reduce((a, w) => ({ l2: a.l2 + w.hl.size, bbo: a.bbo + (w.bbo?.size ?? 0) }), { l2: 0, bbo: 0 }));
const until = async (want, ms) => { const t0 = Date.now(); let s; while ((s = await q()) !== want && Date.now() - t0 < ms) await p.waitForTimeout(50); return { st: s, ms: Date.now() - t0 }; };
const show = () => p.evaluate(() => document.getElementById('tc').scrollIntoView({ block: 'center', behavior: 'instant' }));
const away = () => p.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
const res = [];
const bt = (t) => p.evaluate((t) => (window.__bt ?? []).filter((x) => x.startsWith(t)).length, t);
const vis = (hd) => p.evaluate((hd) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => hd }); document.dispatchEvent(new Event('visibilitychange')); }, hd);
for (const [t, entry, back] of [['BB', 'filled', 'filled'], ['IONQ', 'filled', 'filled'], ['NVDA', 'filled', 'filled'], ['AAPL', 'folded', 'folded']]) {
  await p.goto(`http://localhost:${PORT}/ko/stock/${t}`);
  await p.waitForFunction(() => !!document.getElementById('tc'));
  await p.waitForTimeout(1500); // 카드는 첫 가격 뒤 동적 import
  await show();
  const r1 = await until(entry, entry === 'folded' ? 4000 : 1000);
  res.push([`${t} 진입`, r1, r1.st === entry]);
  if (t !== 'BB') { await p.waitForTimeout(1500); const n = await bt(t); res.push([`${t} 진입 뒤 bookTicker REST 횟수`, n, n === 1]); }
  if (t === 'IONQ') { const txt = await p.evaluate(() => document.getElementById('tcba').textContent); res.push([`${t} 표시 호가 = 더 늦은 시각(스트림 29.98)`, txt, txt.includes('29.98')]); }
  if (t === 'BB') { await p.waitForTimeout(700); const h = await hlSubs(); res.push([`${t} 진입 뒤 구독(l2Book 0 · bbo 1)`, h, h.l2 === 0 && h.bbo === 1]); }
  await away();
  const top = await p.evaluate(() => document.getElementById('tc').getBoundingClientRect().top);
  await p.waitForTimeout(11_000); // 화면 이탈 10초 뒤 호가를 비운다
  if (process.env.DBG) console.log('  이탈 중', await q(), await p.evaluate(() => document.getElementById('tcba').className + '|' + document.getElementById('tcba').textContent));
  await show();
  const r2 = await until(back, 1000);
  res.push([`${t} 이탈 11초 뒤 복귀(카드 top ${Math.round(top)}px)`, r2, r2.st === back]);
  if (t === 'IONQ' || t === 'NVDA') {
    res.push([`${t} 복귀까지 bookTicker REST 누적`, await bt(t), (await bt(t)) === 2]);
    // 숨김 탭 복귀(40초: 그 사이 Binance 소켓은 구독 없음 30초 규칙으로 닫히고 다시 연결)
    await vis(true); await p.waitForTimeout(40_000); await vis(false);
    const r3 = await until('filled', 1000);
    res.push([`${t} 숨김 40초 복귀`, { ...r3, rest: await bt(t) }, r3.st === 'filled']);
  }
  if (t === 'BB') {
    await p.waitForTimeout(700); const h = await hlSubs(); res.push([`${t} 복귀 뒤 구독(l2Book 0 · bbo 1)`, h, h.l2 === 0 && h.bbo === 1]);
    // 숨김 탭 복귀: 호가를 비우고 다시 l2Book 첫 값 → bbo
    await vis(true); await p.waitForTimeout(1500); await vis(false);
    const r3 = await until('filled', 1000);
    await p.waitForTimeout(700); const h3 = await hlSubs();
    res.push([`${t} 숨김 복귀`, { ...r3, ...h3 }, r3.st === 'filled' && h3.l2 === 0 && h3.bbo === 1]);
  }
}
let bad = errs.length;
for (const [k, v, ok] of res) { if (!ok) bad++; console.log(`${ok ? '✓' : '✗'} ${k}: ${JSON.stringify(v)}`); }
if (errs.length) console.log('페이지 오류', errs);
await b.close();
srv.close();
process.exit(bad ? 1 : 0);
