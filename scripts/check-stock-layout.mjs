// 화면 확인(수동, 로컬 빌드 전용, WG_DIST=다른 빌드 폴더로 변경 전과 비교 가능): 종목 상세 첫 화면 배치 — 가격 영역 → "실시간 거래" 카드(체결 6줄) → 차트 순서, 넘침·잘림·겹침·CLS.
//   WG_SKIP_REFRESH=1 npm run build:pages && node scripts/check-stock-layout.mjs
// - dist를 로컬에서 띄우고 거래소 fetch·WebSocket을 가짜로 바꾼다(운영 사이트·거래소 호출 없음 → wg_internal 표시 불필요)
// - 브라우저: Chromium·WebKit. 폭 320·360·390·430(높이 800)과 넓은 화면 1280×900. 종목: 체결 많은 미국(NVDA), 체결 뜸한 한국(NAVER), 지수(SPX), 하이퍼리퀴드 메인(GME)
// - 확인: 순서(가격 #px < 카드 #tc < 차트 #ch, 넓은 화면은 왼쪽 열 안에서), 가로 넘침(문서 폭 > 화면 폭), 카드 칸 글자 잘림(scrollWidth > clientWidth)·줄 겹침,
//   줄 높이, 줄 수 6, CLS(layout-shift, 입력 없음: 카드·차트가 움직인 값은 0이어야 함, 전체 합은 참고 — 가격 영역 자체의 작은 흔들림은 이번 범위 밖), 빈 틀 높이 = 채운 뒤 높이, 콘솔 오류
// - 가격 줄(320·360·390): 빈 틀·첫 값·통화 전환 뒤 큰 가격 높이가 같은지(원화 긴 SKHX·NAVER·달러 NVDA·지수 SPX, CLS 전체 0.01 미만)
// - 390×660: 체결 6줄이 모두 보이는지(마지막 줄 아래 끝 ≤ 660), 차트 카드가 몇 px 보이는지
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pw = require('playwright');
const ROOT = process.env.WG_DIST || 'dist', PORT = +(process.env.WG_PORT || 4403);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png' };
const srv = http.createServer((q, r) => {
  if (q.url.startsWith('/api/')) { r.writeHead(q.url.startsWith('/api/base') ? 200 : 204, { 'content-type': 'application/json' }); return r.end(q.url.startsWith('/api/base') ? '{"base":{}}' : ''); }
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  for (const c of [f, `${f}.html`, path.join(f, 'index.html')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) { r.writeHead(200, { 'content-type': TYPES[path.extname(c)] ?? 'application/octet-stream' }); return fs.createReadStream(c).pipe(r); }
  r.writeHead(404); r.end();
}).listen(PORT);

// 가짜 거래소: aggTrades 100건(바이낸스), 체결 스트림(바이낸스 aggTrade 0.5초마다 확률, HL trades 1초마다), 1분봉 차트 값
const stub = () => {
  const W = window, orig = W.fetch;
  // CLS: 전체 합과, 카드·차트가 움직인 항목(원인이 #tc·#ch 또는 그 안)의 합. WebKit은 layout-shift를 지원하지 않아 null(빈 틀·채운 뒤 카드 높이 비교로 대신)
  W.__lsh = null; W.__lshTc = null;
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (e.hadRecentInput) continue; W.__lsh += e.value; const ns = (e.sources || []).map((x) => x.node).filter((n) => n?.closest); if (ns.some((n) => n.closest('#tc,#ch')) && !ns.some((n) => n.closest('.mc>section:first-child'))) W.__lshTc += e.value; /* 가격 영역이 함께 움직인 항목은 가격 영역 몫(그 아래 카드·차트는 밀려 내려갈 뿐) */ } }).observe({ type: 'layout-shift', buffered: true });
    if (PerformanceObserver.supportedEntryTypes?.includes('layout-shift')) { W.__lsh = 0; W.__lshTc = 0; }
  } catch {}
  const kl = (n, px) => Array.from({ length: n }, (_, i) => { const t = Date.now() - (n - i) * 60_000; return [t, String(px), String(px + 0.2), String(px - 0.2), String(px + (i % 5) * 0.05), '1', t + 59_999, '1', 1, '1', '1', '0']; });
  W.fetch = async (u, o) => {
    u = String(u);
    const m = u.match(/aggTrades\?symbol=(\w+)/);
    if (m) { await new Promise((r) => setTimeout(r, 150)); const now = Date.now(); return new Response(JSON.stringify(Array.from({ length: 100 }, (_, i) => { const T = Math.floor(now / 2000) * 2000 - (100 - i) * 2000, a = T / 2000; return { a, p: (+(W.__pxv ?? 30) + (a % 7) * 0.01).toFixed(2), q: String(1 + (a % 4) * 0.25), f: a, l: a, T, m: a % 3 === 0 }; })), { status: 200 }); }
    if (u.includes('ticker/bookTicker')) { const sym = u.split('symbol=')[1]; return new Response(JSON.stringify({ symbol: sym, bidPrice: '29.97', bidQty: '1', askPrice: '30.03', askQty: '1', time: Date.now() }), { status: 200 }); }
    if (u.includes('ticker/24hr')) return new Response(JSON.stringify({ symbol: u.split('symbol=')[1], lastPrice: W.__pxv ?? '30', quoteVolume: '1000000', closeTime: Date.now() }), { status: 200 });
    if (u.includes('klines')) return new Response(JSON.stringify(kl(300, 30)), { status: 200 });
    if (u.includes('hyperliquid') && o?.body && String(o.body).includes('candleSnapshot')) return new Response(JSON.stringify(kl(300, 20).map((k) => ({ t: k[0], T: k[6], o: k[1], h: k[2], l: k[3], c: k[4], v: '1', n: 1 }))), { status: 200 });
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
          if (s.endsWith('@miniTicker')) send({ e: '24hrMiniTicker', s: sym, c: W.__pxv ?? '30.00', q: '1000000', E: Date.now() });
          if (s.endsWith('@aggTrade') && Math.random() < (sym === 'NVDAUSDT' ? 0.9 : 0)) { const a = gid++; send({ e: 'aggTrade', s: sym, a, p: W.__pxv ?? '30.01', q: '12.5', l: 900000 + a, T: Date.now(), m: a % 2 === 0 }); }
        }
      }, 500);
    }
    send(m) {
      const x = JSON.parse(m);
      if (x.method === 'SUBSCRIBE') x.params.forEach((k) => this.subs.add(k));
      if (x.method === 'UNSUBSCRIBE') x.params.forEach((k) => this.subs.delete(k));
      const c = x.subscription?.coin;
      if (x.subscription?.type === 'trades') { const tr = (n) => this.readyState === 1 && this.onmessage?.({ data: JSON.stringify({ channel: 'trades', data: Array.from({ length: n }, (_, i) => ({ coin: c, side: i % 2 ? 'A' : 'B', px: '20.00', sz: '1', time: Date.now() - i * 1000, tid: gid++, hash: '0x' })) }) }); setTimeout(() => tr(10), 20); this.hlT ??= setInterval(() => tr(1), 1000); }
      if (x.subscription?.type === 'activeAssetCtx') setTimeout(() => this.onmessage?.({ data: JSON.stringify({ channel: 'activeAssetCtx', data: { coin: c, ctx: { markPx: '20', oraclePx: '20', funding: '0', dayNtlVlm: '1' } } }) }), 20);
    }
    close() { this.readyState = 3; this.onclose?.({}); }
    addEventListener() {}
  };
};

const measure = () => {
  const r = (id) => document.getElementById(id)?.getBoundingClientRect();
  const px = r('px'), tc = r('tc'), ch = r('ch');
  const rows = [...document.querySelectorAll('.tc-i')], hd = document.querySelector('.tc-hd');
  const rr = rows.map((e) => e.getBoundingClientRect());
  let overlap = 0;
  for (let i = 1; i < rr.length; i++) if (rr[i].top < rr[i - 1].bottom - 0.5) overlap++;
  const clip = [];
  for (const e of [hd, ...rows]) for (const c of e?.children ?? []) if (c.scrollWidth > c.clientWidth + 1 && c.textContent.trim()) clip.push(c.textContent.trim());
  // 글자 세로 잘림: 칸 글자 높이(글꼴 줄 상자)가 줄 높이를 넘으면
  let vclip = 0;
  for (const e of [hd, ...rows]) for (const c of e?.children ?? []) { const b = c.getBoundingClientRect(), p = e.getBoundingClientRect(); if (b.top < p.top - 0.5 || b.bottom > p.bottom + 0.5) vclip++; }
  const ws = [...document.querySelectorAll('.tc-h, .tc-hd, .tc-i')].filter((e) => e.scrollWidth > e.clientWidth + 1).length;
  return {
    order: !!(px && tc && ch && px.bottom <= tc.top && tc.bottom <= ch.top),
    sameCol: !!(tc && ch && Math.abs(tc.left - ch.left) < 1),
    hOverflow: document.documentElement.scrollWidth > window.innerWidth,
    rows: rows.length, rowH: rr[0]?.height ?? null, hdH: hd?.getBoundingClientRect().height ?? null,
    filled: rows.filter((e) => !e.querySelector('.sk') && /\d\d:\d\d:\d\d/.test(e.textContent)).length,
    overlap, clip, vclip, ws,
    cls: window.__lsh, clsTc: window.__lshTc,
    lastRowBottom: rr.at(-1)?.bottom ?? null, tcTop: tc?.top ?? null, tcH: tc?.height ?? null, chTop: ch?.top ?? null, chBottom: ch?.bottom ?? null,
    vh: window.innerHeight,
  };
};

const TS = ['NVDA', 'NAVER', 'SPX', 'GME'];
const SIZES = [[320, 800], [360, 800], [390, 800], [430, 800], [1280, 900]];
let bad = false;
const out = [];
for (const br of ['chromium', 'webkit']) {
  const b = await pw[br].launch();
  for (const [w, h] of [...SIZES, [390, 660]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } });
    await ctx.addInitScript(stub);
    for (const t of TS) {
      if (h === 660 && t !== 'NVDA' && t !== 'NAVER') continue;
      const p = await ctx.newPage();
      const errs = [];
      p.on('pageerror', (e) => errs.push(e.message));
      p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
      await p.goto(`http://localhost:${PORT}/ko/stock/${t}`);
      await p.waitForTimeout(4500);
      const m = await p.evaluate(measure);
      // 빈 틀(첫 값 전) 높이 = 채운 뒤 높이: 같은 문서를 스크립트 없이 열어 카드 높이 비교
      const p0 = await ctx.newPage();
      await p0.route('**/*.js', (r) => r.abort());
      await p0.goto(`http://localhost:${PORT}/ko/stock/${t}`);
      const tcH0 = await p0.evaluate(() => document.getElementById('tc')?.getBoundingClientRect().height ?? null);
      await p0.close();
      const ok = m.order && m.sameCol && !m.hOverflow && m.rows === 6 && m.filled === 6 && m.overlap === 0 && m.clip.length === 0 && m.vclip === 0 && m.ws === 0 && (m.clsTc === null || m.clsTc === 0) && errs.length === 0 && tcH0 !== null && Math.abs(tcH0 - m.tcH) < 0.5;
      if (!ok) bad = true;
      const extra = h === 660 ? ` · 6줄 모두 보임 ${m.lastRowBottom <= h ? '예' : '아니오'}(마지막 줄 아래 ${m.lastRowBottom.toFixed(0)}px) · 차트 보임 ${Math.max(0, Math.min(h, m.chBottom) - m.chTop).toFixed(0)}px / 차트 높이 ${(m.chBottom - m.chTop).toFixed(0)}px (차트 위 ${m.chTop.toFixed(0)}px)` : '';
      out.push(`${ok ? '✓' : '✗'} ${br} ${w}×${h} ${t}: 순서 ${m.order ? 'OK' : '✗'} · 넘침 ${m.hOverflow ? '있음' : '없음'} · 줄 ${m.filled}/${m.rows} · 줄 높이 ${m.rowH} · 열제목 ${m.hdH} · 겹침 ${m.overlap} · 잘림 ${m.clip.length}${m.clip.length ? `(${m.clip.slice(0, 3).join(',')})` : ''} · 세로잘림 ${m.vclip} · CLS 카드·차트 ${m.clsTc ?? '측정 불가'} (전체 ${m.cls === null ? '측정 불가' : m.cls.toFixed(4)}) · 카드 ${m.tcH.toFixed(1)}px(빈 틀 ${tcH0?.toFixed(1)})${errs.length ? ` · 오류 ${errs.slice(0, 2).join(' | ')}` : ''}${extra}`);
      await p.close();
    }
    await ctx.close();
  }
  await b.close();
}

// 가격 줄(320·360·390): 빈 틀(스크립트 없이 연 같은 문서)·첫 값 뒤·통화 전환($/원) 뒤 큰 가격(#px) 높이가 같은지.
// 원화가 긴 종목(SKHX ≈ ₩1,216,000: 가짜 가격 $922), 원화 보통(NAVER $30 → ₩39,650), 달러(NVDA $187.20), 지수(SPX). 390px 미만은 병기 통화가 언제나 다음 줄(global.css .pp .px2)
for (const br of ['chromium', 'webkit']) {
  const b = await pw[br].launch();
  for (const w of [320, 360, 390]) {
    for (const [t, pxv] of [['SKHX', '922'], ['NAVER', '30'], ['NVDA', '187.2'], ['SPX', '6012.5']]) {
      const ctx = await b.newContext({ viewport: { width: w, height: 800 } });
      await ctx.addInitScript((v) => { window.__pxv = v; }, pxv);
      await ctx.addInitScript(stub);
      const p0 = await ctx.newPage();
      await p0.route('**/*.js', (r) => r.abort());
      await p0.goto(`http://localhost:${PORT}/ko/stock/${t}`);
      const h0 = await p0.evaluate(() => document.getElementById('px').getBoundingClientRect().height);
      await p0.close();
      const p = await ctx.newPage();
      await p.goto(`http://localhost:${PORT}/ko/stock/${t}`);
      await p.waitForTimeout(3500);
      const [h1, txt, cls] = await p.evaluate(() => [document.getElementById('px').getBoundingClientRect().height, document.getElementById('px').innerText.replace(/\n/g, ' '), window.__lsh]);
      await p.evaluate(() => { const y = document.getElementById('tc').getBoundingClientRect().top; window.__tcY = y; document.getElementById('px').click(); });
      await p.waitForTimeout(400);
      const [h2, txt2, dy] = await p.evaluate(() => [document.getElementById('px').getBoundingClientRect().height, document.getElementById('px').innerText.replace(/\n/g, ' '), document.getElementById('tc').getBoundingClientRect().top - window.__tcY]);
      await p.evaluate(() => document.getElementById('px').click());
      const ok = Math.abs(h0 - h1) < 0.5 && Math.abs(h1 - h2) < 0.5 && Math.abs(dy) < 0.5 && (cls === null || cls < 0.01);
      if (!ok) bad = true;
      out.push(`${ok ? '✓' : '✗'} 가격 줄 ${br} ${w} ${t}: 빈 틀 ${h0.toFixed(0)} → 값 ${h1.toFixed(0)}(${txt}) → 통화 전환 ${h2.toFixed(0)}(${txt2}, 아래 카드 이동 ${dy.toFixed(1)}) · CLS 전체 ${cls === null ? '측정 불가' : cls.toFixed(4)}`);
      await ctx.close();
    }
  }
  await b.close();
}
srv.close();
console.log(out.join('\n'));
process.exit(bad ? 1 : 0);
