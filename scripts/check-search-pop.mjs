// 화면 확인(수동, 로컬 빌드만): 빈 검색창의 목록 = 최근 검색(있으면) → 인기 종목 6개(2열 3줄, 순위·로고·종목명) → 초성 안내(맨 아래).
//   (a) 구성(최근 검색 유무별)·제목 문구(v=1 "지금 많이 보는 종목", v=0 "많이 찾는 종목")·최근 검색·지금 종목 제외 (b) 순위를 못 받으면 인기 영역 없음
//   (c) 순위가 늦게 와도 최근 검색 줄이 밀리지 않음 (d) 칸 높이 44px 이상·2열이 넘치지 않음·가로 스크롤 없음(320·360·390·430·1280px)
//   (e) 키보드 ↓↑·Enter가 인기 항목까지 이어짐, 스크린리더용 group·setsize (f) 검색창을 여는 동작으로 거래소 요청·웹소켓 구독이 늘지 않음, 홈은 /api/popular 요청 없음
//   WG_SKIP_REFRESH=1 npm run build:pages && node scripts/check-search-pop.mjs
// - dist를 로컬에서 띄우고 /api/popular는 가짜(검색 인덱스 앞 14개), 거래소 fetch·WebSocket은 응답 없는 가짜(운영 사이트·거래소 호출 없음)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = process.env.WG_DIST || 'dist', PORT = +(process.env.WG_PORT || 4402);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const IDX = JSON.parse(fs.readFileSync(path.join(ROOT, 'search-index.json'), 'utf8'));
const POP = ['SMSN', 'SKHX', 'NVDA', 'TSLA', 'IONQ', 'PLTR', 'HYUNDAI', 'AAPL', 'MSFT', 'AMD', 'META', 'AMZN', 'GOOGL', 'COIN'].map((t) => IDX.find((x) => x.t === t)).filter(Boolean)
  .map(({ t, ko, en, m, s, i, h }) => ({ t, ko, en, m, s, i, h }));
// 기본 목록(v=0): 운영 /api/popular와 같은 규칙(src/lib/popular.ts popLists, DEFAULT_WATCH + 한국 묶음 + 거래대금 순)으로 빌드 산출물에서 만든다(한국 먼저 순서)
const PR = JSON.parse(fs.readFileSync(path.join(ROOT, 'pop-rows.json'), 'utf8'));
const DEFAULT_WATCH = ['SMSN', 'SKHX', 'NVDA', 'TSLA'];
const popLists = (pop, kr, fill, n) => { const P = [...new Set([...pop, ...fill].filter((t) => PR.ko[t]))], K = [...new Set(kr.filter((t) => PR.ko[t]))]; return { us: [...new Set([...P.slice(0, 5), ...K, ...P])].slice(0, n), kr: [...new Set([...K, ...P])].slice(0, n) }; };
const DEF = popLists(DEFAULT_WATCH, PR.kr, PR.fill, 14).kr.map((t) => IDX.find((x) => x.t === t)).filter(Boolean).map(({ t, ko, en, m, s, i, h }) => ({ t, ko, en, m, s, i, h }));
let mode = { v: 1, delay: 0, fail: false }, popHits = 0;
const listOf = () => (mode.v ? POP : DEF);
const srv = http.createServer(async (q, r) => {
  if (q.url.startsWith('/api/popular')) {
    popHits++;
    if (mode.delay) await new Promise((z) => setTimeout(z, mode.delay));
    if (mode.fail) { r.writeHead(500); return r.end(); }
    r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ v: mode.v, items: listOf() }));
  }
  if (q.url.startsWith('/api/')) { r.writeHead(204); return r.end(); }
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  for (const c of [f, `${f}.html`, path.join(f, 'index.html')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) { r.writeHead(200, { 'content-type': TYPES[path.extname(c)] ?? 'application/octet-stream' }); return fs.createReadStream(c).pipe(r); }
  r.writeHead(404); r.end();
}).listen(PORT);
const URL0 = `http://localhost:${PORT}`;

const stub = (recent) => {
  try { localStorage.setItem('wg:intro', '1'); if (recent) localStorage.setItem('wg:recent', JSON.stringify(recent)); else localStorage.removeItem('wg:recent'); } catch { /* 무시 */ }
  const W = window, orig = W.fetch.bind(W);
  W.__ex = { rest: 0, ws: 0, sub: 0 };
  W.fetch = async (u, o) => { if (/fapi|hyperliquid|binance/.test(String(u))) { W.__ex.rest++; return new Promise(() => {}); } return orig(u, o); };
  W.WebSocket = class { constructor() { W.__ex.ws++; this.readyState = 0; } send() { W.__ex.sub++; } close() {} };
};
const view = () => {
  const dd = document.getElementById('dd'), q = document.getElementById('q');
  const grp = [...dd.querySelectorAll('[role=group]')].map((g) => ({ h: g.querySelector('[id^=ddh]')?.textContent, n: g.querySelectorAll('[role=option]').length, set: [...g.querySelectorAll('[role=option]')].every((o, k, a) => o.getAttribute('aria-setsize') === String(a.length) && o.getAttribute('aria-posinset') === String(k + 1)) }));
  const ddr = dd.getBoundingClientRect();
  const pops = [...dd.querySelectorAll('.dd-p')];
  const rect = (e) => e.getBoundingClientRect();
  return {
    hidden: dd.hidden, grp, tipLast: dd.lastElementChild?.classList.contains('dd-tip'),
    pop: pops.map((e) => e.querySelector('.dd-n').textContent), popT: pops.map((e) => e.dataset.h ?? ''),
    rank: pops.map((e) => e.querySelector('.dd-k')?.textContent).join(''), logo: pops.every((e) => e.querySelector('.ic')),
    cols: new Set(pops.map((e) => Math.round(rect(e).left))).size, rows: new Set(pops.map((e) => Math.round(rect(e).top))).size,
    minH: Math.min(...[...dd.querySelectorAll('.dd-i')].map((e) => rect(e).height)),
    over: pops.some((e) => rect(e).right > ddr.right + 0.5 || rect(e).left < ddr.left - 0.5 || e.scrollWidth > e.clientWidth + 1),
    nameCut: pops.filter((e) => { const n = e.querySelector('.dd-n'); return n.scrollWidth > n.clientWidth + 1; }).length,
    ellipsis: pops.every((e) => getComputedStyle(e.querySelector('.dd-n')).textOverflow === 'ellipsis'),
    ddOver: dd.scrollWidth > dd.clientWidth + 1, hs: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    recentTops: [...dd.querySelectorAll('[aria-labelledby=ddh-r] .dd-i')].map((e) => Math.round(rect(e).top)),
    ad: q.getAttribute('aria-activedescendant'), ex: { ...window.__ex },
    // 폭: 목록 vs 본문(main 안쪽 = 좌우 여백 뺀 폭) vs 검색창
    dd: { l: ddr.left, r: ddr.right, t: ddr.top, w: ddr.width }, vw: document.documentElement.clientWidth,
    main: (() => { const m = document.querySelector('main'), r = m.getBoundingClientRect(), cs = getComputedStyle(m); return { l: r.left + parseFloat(cs.paddingLeft), r: r.right - parseFloat(cs.paddingRight) }; })(),
    sr: (() => { const r = q.getBoundingClientRect(); return { l: r.left, r: r.right, b: r.bottom }; })(),
    cutNames: pops.filter((e) => { const n = e.querySelector('.dd-n'); return n.scrollWidth > n.clientWidth + 1; }).map((e) => e.querySelector('.dd-n').textContent),
  };
};

const b = await chromium.launch();
const bad = [], log = [];
const fail = (tag, m) => bad.push(`${tag}: ${m}`);
const RECENT = ['NVDA', 'IONQ', 'SMSN'].map((t) => { const x = IDX.find((y) => y.t === t); return { t, ko: x.ko, en: x.en, m: x.m, s: 1, ...(x.i ? { i: 1 } : {}) }; });

// 검색창 열기: 좁은 폭은 헤더 🔍 버튼(#sbtn)을 누르면 검색창이 열리고 포커스된다(common.ts), 넓은 폭은 검색창을 바로 누름
// 터치 기기는 화면 좌표로 톡(Playwright click은 누르기 전에 페이지를 스크롤해 '뒤 페이지 스크롤 위치' 검사를 흐린다)
async function tapSearch(p) {
  const touch = await p.evaluate(() => matchMedia('(pointer:coarse)').matches);
  const hit = async (sel) => { if (!touch) return p.click(sel); const r = await p.evaluate((s) => { const e = document.querySelector(s).getBoundingClientRect(); return [e.x + e.width / 2, e.y + e.height / 2]; }, sel); return p.touchscreen.tap(r[0], r[1]); };
  if (await p.locator('#sbtn').isVisible()) await hit('#sbtn');
  if (await p.evaluate(() => document.getElementById('dd').hidden)) await hit('#q');
}
async function open(w, url, recent, m) {
  mode = { v: 1, delay: 0, fail: false, ...m };
  const ctx = await b.newContext({ viewport: { width: w, height: 800 }, hasTouch: w < 800, isMobile: w < 800 });
  await ctx.addInitScript(stub, recent);
  const p = await ctx.newPage();
  await p.goto(URL0 + url);
  await p.waitForTimeout(800);
  const before = await p.evaluate(() => ({ ...window.__ex }));
  const h0 = popHits;
  await tapSearch(p);
  return { ctx, p, before, h0 };
}

for (const w of [320, 360, 390, 430, 768, 1280]) for (const [rn, recent] of [['최근 없음', null], ['최근 3개', RECENT]]) for (const v of [1, 0]) {
  const tag = `${w}px ${rn} v=${v} IONQ 상세`;
  const { ctx, p, before, h0 } = await open(w, '/ko/stock/IONQ', recent, { v });
  await p.waitForTimeout(800);
  const x = await p.evaluate(view);
  const title = v ? '지금 많이 보는 종목' : '많이 찾는 종목';
  const want = recent ? [['최근 검색', 3], [title, 6]] : [[title, 6]];
  if (JSON.stringify(x.grp.map((g) => [g.h, g.n])) !== JSON.stringify(want)) fail(tag, `구성 ${JSON.stringify(x.grp)}`);
  if (!x.grp.every((g) => g.set)) fail(tag, 'aria-setsize·posinset');
  if (!x.tipLast) fail(tag, '안내가 맨 아래가 아님');
  if (x.rank !== '123456' || !x.logo) fail(tag, `순위 ${x.rank}·로고 ${x.logo}`);
  const excl = new Set(['IONQ', ...(recent ? recent.map((r) => r.t) : [])]);
  const popTs = await p.evaluate(() => [...document.querySelectorAll('#dd .dd-p')].map((e) => e.id));
  const shown = listOf().filter((y) => !excl.has(y.t)).slice(0, 6).map((y) => y.ko);
  if (JSON.stringify(x.pop) !== JSON.stringify(shown)) fail(tag, `인기 ${x.pop.join(',')} ≠ ${shown.join(',')}`);
  if (x.cols !== 2 || x.rows !== 3) fail(tag, `${x.cols}열 ${x.rows}줄`);
  if (x.minH < 44) fail(tag, `칸 높이 ${x.minH}`);
  if (x.over || x.ddOver || x.hs || !x.ellipsis) fail(tag, `넘침 칸 ${x.over}·목록 ${x.ddOver}·가로 스크롤 ${x.hs}·말줄임 ${x.ellipsis}`);
  if (x.ex.rest !== before.rest || x.ex.ws !== before.ws || x.ex.sub !== before.sub) fail(tag, `거래소 요청·구독 증가 ${JSON.stringify(before)} → ${JSON.stringify(x.ex)}`);
  if (popHits - h0 !== 1) fail(tag, `/api/popular ${popHits - h0}회`);
  // 키보드: ↓를 최근+인기 수만큼 → 마지막 인기, 한 번 더 → 처음(순환)
  const n = (recent?.length ?? 0) + 6;
  for (let i = 0; i < n; i++) await p.keyboard.press('ArrowDown');
  const last = await p.evaluate(() => document.getElementById('q').getAttribute('aria-activedescendant'));
  if (last !== popTs[5]) fail(tag, `↓ ${n}번 = ${last}(기대 ${popTs[5]})`);
  await p.keyboard.press('ArrowUp');
  await p.keyboard.press('Enter');
  await p.waitForTimeout(800);
  const want5 = listOf().filter((y) => !excl.has(y.t))[4].t;
  if (!p.url().endsWith(`/ko/stock/${want5}`)) fail(tag, `Enter 이동 ${p.url()}(기대 ${want5})`);
  // 같은 세션 다시 열기: /api/popular 다시 안 받음
  const h1 = popHits;
  await tapSearch(p);
  await p.waitForTimeout(500);
  if (popHits !== h1) fail(tag, '두 번째 열기에 /api/popular 다시 요청');
  if (w === 320 && rn === '최근 없음' && v === 1) log.push(`320px 이름 말줄임 ${x.nameCut}/6칸`);
  await ctx.close();
}

// 목록 폭: 폰 폭(640 미만) = 본문 폭(홈·종목 상세 모두 같은 모양), 넓은 화면 = 검색창 오른쪽 끝에 맞추고 최소 360px, 화면 밖으로 안 넘침.
// 세로 위치 = 검색창 아래 6px. 이름 잘림: 기본 목록(v=0)으로 390px 이상에서 인기 6개 이름 모두 말줄임 없음
const widthRows = [];
for (const w of [320, 360, 390, 430, 768, 1280]) for (const [where, url] of [['홈', '/ko'], ['종목 상세', '/ko/stock/IONQ']]) {
  const tag = `${w}px ${where} 폭`;
  const { ctx, p } = await open(w, url, null, { v: 0 });
  await p.waitForTimeout(800);
  const x = await p.evaluate(view);
  const d = (a, b) => Math.abs(a - b) <= 0.5;
  if (w < 640) { if (!d(x.dd.l, x.main.l) || !d(x.dd.r, x.main.r)) fail(tag, `목록 ${x.dd.l.toFixed(1)}~${x.dd.r.toFixed(1)} ≠ 본문 ${x.main.l}~${x.main.r}`); }
  else if (!d(x.dd.r, x.sr.r) || x.dd.w < 360 - 0.5 || x.dd.w + 0.5 < x.sr.r - x.sr.l) fail(tag, `목록 ${x.dd.l.toFixed(1)}~${x.dd.r.toFixed(1)}(폭 ${x.dd.w}) 검색창 ${x.sr.l.toFixed(1)}~${x.sr.r.toFixed(1)}`);
  if (x.dd.l < 0 || x.dd.r > x.vw || x.hs) fail(tag, `화면 밖·가로 스크롤 ${x.dd.l}~${x.dd.r}/${x.vw}`);
  if (Math.abs(x.dd.t - x.sr.b - 6) > 1) fail(tag, `세로 위치 검색창 아래 ${(x.dd.t - x.sr.b).toFixed(1)}px`);
  if (w >= 390 && x.cutNames.length) fail(tag, `이름 잘림 ${x.cutNames.join(', ')}`);
  if (x.pop.length !== 6 || x.cols !== 2) fail(tag, `인기 ${x.pop.length}개 ${x.cols}열`);
  widthRows.push(`${w}px ${where}: 목록 ${Math.round(x.dd.w)}px(본문 ${Math.round(x.main.r - x.main.l)}·검색창 ${Math.round(x.sr.r - x.sr.l)}) · 잘린 이름 ${x.cutNames.length ? x.cutNames.join(', ') : '없음'}`);
  // 지금 기본 목록에 없을 수 있는 이름도: 칸에 넣어 보고 말줄임 없는지(390px)
  if (w === 390) {
    const cut = await p.evaluate((names) => { const n = document.querySelector('#dd .dd-p .dd-n'), o = n.textContent, out = []; for (const t of names) { n.textContent = t; if (n.scrollWidth > n.clientWidth + 1) out.push(t); } n.textContent = o; return out; }, ['SK하이닉스', '삼성전기', '샌디스크']);
    if (cut.length) fail(tag, `칸에 넣은 이름 잘림 ${cut.join(', ')}`);
  }
  // 폭 바꾸기(회전): 열린 채로 390 ↔ 844, 다시 맞는지
  if (w === 390) {
    await p.setViewportSize({ width: 844, height: 390 });
    await p.waitForTimeout(200);
    const y = await p.evaluate(view);
    if (!y.hidden && (y.dd.r > y.vw || y.dd.l < 0 || !d(y.dd.r, y.sr.r))) fail(`${where} 회전 844px`, `목록 ${y.dd.l}~${y.dd.r} 검색창 ${y.sr.l}~${y.sr.r}`);
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(200);
    const z = await p.evaluate(view);
    if (!z.hidden && (!d(z.dd.l, z.main.l) || !d(z.dd.r, z.main.r))) fail(`${where} 회전 복귀 390px`, `목록 ${z.dd.l}~${z.dd.r} 본문 ${z.main.l}~${z.main.r}`);
    widthRows.push(`  ↳ 열린 채 844px로 회전: ${y.hidden ? '닫힘' : `목록 ${Math.round(y.dd.w)}px`} → 390px 복귀: ${z.hidden ? '닫힘' : `목록 ${Math.round(z.dd.w)}px`}`);
  }
  await ctx.close();
}
log.push(...widthRows);
// 같은 페이지에서 닫았다가(Esc) 🔍로 다시 열기(좁은 폭): 다시 열리고 인기 목록 그대로, /api/popular 다시 안 받음
for (const w of [390, 1280]) {
  const { ctx, p } = await open(w, '/ko/stock/IONQ', null, {});
  await p.waitForTimeout(800);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(400);
  const h1 = popHits;
  await tapSearch(p);
  await p.waitForTimeout(400);
  const x = await p.evaluate(view);
  if (x.hidden || x.pop.length !== 6 || popHits !== h1) fail(`${w}px Esc 뒤 다시 열기`, `닫힘 ${x.hidden}·인기 ${x.pop.length}·요청 ${popHits - h1}`);
  await ctx.close();
}
// 순위 실패: 인기 영역 없음(빈 틀 없음), 최근 검색·안내만
{
  const { ctx, p } = await open(390, '/ko/stock/IONQ', RECENT, { fail: true });
  await p.waitForTimeout(800);
  const x = await p.evaluate(view);
  if (JSON.stringify(x.grp.map((g) => g.h)) !== '["최근 검색"]' || !x.tipLast || x.pop.length) fail('순위 실패', JSON.stringify(x.grp));
  await ctx.close();
}
// 순위가 늦게 와도 최근 검색 줄 위치 그대로
{
  const { ctx, p } = await open(390, '/ko/stock/IONQ', RECENT, { delay: 700 });
  await p.waitForTimeout(250);
  const a = await p.evaluate(view);
  await p.waitForTimeout(1200);
  const z = await p.evaluate(view);
  if (a.pop.length || z.pop.length !== 6 || JSON.stringify(a.recentTops) !== JSON.stringify(z.recentTops)) fail('늦은 순위', `전 ${a.pop.length}개 ${a.recentTops} → 뒤 ${z.pop.length}개 ${z.recentTops}`);
  await ctx.close();
}
// 홈: 화면의 인기 탭 목록을 그대로(요청 없음), 빌드 기본 목록이라 "많이 찾는 종목"
{
  const { ctx, p, before, h0 } = await open(390, '/ko', null, {});
  await p.waitForTimeout(800);
  const x = await p.evaluate(view);
  const homeOrder = await p.evaluate(() => [...document.querySelectorAll('#pop li[data-t] .wr-n b')].map((e) => e.textContent).slice(0, 6));
  if (popHits !== h0) fail('홈', `/api/popular ${popHits - h0}회`);
  if (x.grp[0]?.h !== '많이 찾는 종목' || JSON.stringify(x.pop) !== JSON.stringify(homeOrder)) fail('홈', `${x.grp[0]?.h} ${x.pop} ≠ ${homeOrder}`);
  if (x.ex.rest !== before.rest || x.ex.ws !== before.ws || x.ex.sub !== before.sub) fail('홈', `거래소 요청·구독 증가 ${JSON.stringify(before)} → ${JSON.stringify(x.ex)}`);
  log.push(`홈 인기 = 인기 탭 앞 6개: ${x.pop.join(', ')}`);
  await ctx.close();
}

// ── 폰 폭 검색 화면(640px 미만): 손가락으로 밀기 = 스크롤(이동·거래소 요청 없음), 톡 누르기만 이동, 취소·덮개·뒤로 가기로 닫힘(헤더 원래대로),
//    닫은 뒤 뒤로 가기 한 번 = 이전 페이지, 앞으로 가기로 다시 열리지 않음, 키보드 높이(화면 480px)에서 마지막 줄까지 스크롤, 뒤 페이지 스크롤 위치 그대로, 지우기
const swipe = async (cdp, x, y, dy) => cdp.send('Input.synthesizeScrollGesture', { x: Math.round(x), y: Math.round(y), yDistance: dy, speed: 1200, gestureSourceType: 'touch', repeatCount: 1 });
const state = (p) => p.evaluate(() => {
  const hd = document.querySelector('.hd'), dd = document.getElementById('dd'), q = document.getElementById('q');
  const vis = (id) => { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== 'none'; };
  const x = document.getElementById('srx').getBoundingClientRect(), tip = dd.querySelector('.dd-tip')?.getBoundingClientRect();
  return { sx: hd.classList.contains('sx'), open: !dd.hidden, hash: location.hash, path: location.pathname, y: Math.round(scrollY), theme: vis('theme'), logo: getComputedStyle(document.querySelector('.logo')).display !== 'none',
    cancel: vis('srx') ? [Math.round(x.width), Math.round(x.height)] : null, ddTop: dd.scrollTop, ddMax: dd.scrollHeight - dd.clientHeight, focus: document.activeElement === q, val: q.value,
    tipB: tip ? tip.bottom : null, vh: window.visualViewport ? visualViewport.height : innerHeight, inert: document.querySelector('main')?.inert ?? null, rest: window.__ex.rest, recent: !!dd.querySelector('[aria-labelledby=ddh-r]') };
});
const mobRows = [];
for (const w of [320, 360, 390, 430]) for (const [where, url] of [['홈', '/ko'], ['종목 상세', '/ko/stock/IONQ']]) {
  const tag = `${w}px ${where} 검색 화면`;
  mode = { v: 1, delay: 0, fail: false };
  const ctx = await b.newContext({ viewport: { width: w, height: 800 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(stub, RECENT);
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(URL0 + '/ko/us');
  await p.goto(URL0 + url);
  await p.waitForTimeout(3600); // 라우터(첫 가격 뒤 또는 3초 뒤) 불러온 뒤
  await p.evaluate(() => scrollTo(0, 300));
  await p.waitForTimeout(100);
  const y0 = (await state(p)).y;
  await tapSearch(p);
  await p.waitForTimeout(600);
  let s1 = await state(p);
  if (!s1.sx || !s1.open || s1.hash !== '#search' || s1.theme || !s1.cancel || s1.cancel[0] < 44 || s1.cancel[1] < 44 || s1.inert !== true) fail(tag, `열림 ${JSON.stringify(s1)}`);
  // 키보드가 올라온 높이(화면 480px)
  await p.setViewportSize({ width: w, height: 480 });
  await p.waitForTimeout(200);
  const r0 = s1.rest;
  const it = await p.$('#dd .dd-p');
  const bb = await it.boundingBox();
  await swipe(cdp, bb.x + bb.width / 2, bb.y + bb.height / 2, -160);
  await p.waitForTimeout(400);
  let s2 = await state(p);
  if (s2.path !== new URL(URL0 + url).pathname || !s2.open) fail(tag, `밀었더니 이동·닫힘 ${s2.path} ${s2.open}`);
  if (s2.ddMax > 0 && s2.ddTop <= 0) fail(tag, `목록이 스크롤되지 않음(${s2.ddTop}/${s2.ddMax})`);
  if (s2.rest !== r0) fail(tag, `민 뒤 거래소 REST ${r0} → ${s2.rest}`);
  if (s2.focus) fail(tag, '밀어도 키보드(포커스)가 그대로');
  const sw = `${s2.ddTop}/${s2.ddMax}px`;
  for (let i = 0; i < 3; i++) await swipe(cdp, w / 2, 200, -400);
  await p.waitForTimeout(300);
  s2 = await state(p);
  if (s2.tipB == null || s2.tipB > s2.vh + 0.5) fail(tag, `마지막 줄(초성 안내) 아래 끝 ${s2.tipB} > 보이는 화면 ${s2.vh}`);
  // 목록 끝·덮개에서 더 밀어도 뒤 페이지 그대로
  await swipe(cdp, w / 2, 200, -400);
  await p.setViewportSize({ width: w, height: 800 });
  await p.waitForTimeout(200);
  const sh = await p.evaluate(() => document.getElementById('dd').getBoundingClientRect().bottom);
  if (sh < 760) await swipe(cdp, w / 2, Math.min(780, sh + 20), -300);
  await p.waitForTimeout(300);
  s2 = await state(p);
  if (s2.y !== y0) fail(tag, `열린 동안 뒤 페이지 스크롤 ${y0} → ${s2.y}`);
  // 취소: 닫힘·글자 지움·헤더 원래대로·스크롤 그대로·기록 단계 없음
  await p.fill('#q', '');
  await p.tap('#srx');
  await p.waitForTimeout(500);
  let s3 = await state(p);
  if (s3.sx || s3.open || s3.hash || !s3.theme || !s3.logo || s3.y !== y0 || s3.inert || s3.val) fail(tag, `취소 뒤 ${JSON.stringify(s3)}`);
  // 덮개 누르기
  await tapSearch(p); await p.waitForTimeout(500);
  const ddb = await p.evaluate(() => document.getElementById('dd').getBoundingClientRect().bottom);
  if (ddb < 780) { await p.touchscreen.tap(w / 2, Math.round((ddb + 800) / 2)); await p.waitForTimeout(500); s3 = await state(p); if (s3.open || s3.sx || s3.hash) fail(tag, `덮개 누른 뒤 ${JSON.stringify(s3)}`); }
  else fail(tag, '덮개가 보일 자리가 없음');
  // 뒤로 가기로 닫기 → 한 번 더 뒤로 = 이전 페이지(/ko/us)
  await tapSearch(p); await p.waitForTimeout(500);
  await p.goBack(); await p.waitForTimeout(500);
  s3 = await state(p);
  if (s3.open || s3.sx || s3.hash || s3.path !== new URL(URL0 + url).pathname || s3.y !== y0) fail(tag, `뒤로 가기로 닫은 뒤 ${JSON.stringify(s3)}`);
  // 앞으로 가기: 다시 열리지 않음
  await p.goForward().catch(() => {}); await p.waitForTimeout(600);
  s3 = await state(p);
  if (s3.open || s3.sx || s3.hash) fail(tag, `앞으로 가기 뒤 다시 열림 ${JSON.stringify(s3)}`);
  await p.goBack(); await p.waitForURL('**/ko/us', { timeout: 5000 }).catch(() => {});
  if (!p.url().endsWith('/ko/us')) fail(tag, `닫은 뒤 뒤로 가기 한 번에 이전 페이지로 안 감: ${p.url()}`);
  await p.goForward(); await p.waitForTimeout(3600);
  // 지우기
  await tapSearch(p); await p.waitForTimeout(500);
  if (!(await state(p)).recent) fail(tag, '최근 검색이 없음(지우기 전)');
  await p.tap('#dd .dd-clr'); await p.waitForTimeout(300);
  s3 = await state(p);
  if (s3.recent || !s3.open || (await p.evaluate(() => localStorage.getItem('wg:recent'))) !== '[]') fail(tag, `지우기 뒤 ${JSON.stringify(s3)}`);
  // 톡 누르기 = 이동, 고른 뒤 뒤로 가기 한 번 = 검색 전 페이지(기록 단계 안 남음)
  const want = await p.evaluate(() => document.querySelector('#dd .dd-p').dataset.i);
  const t = await p.evaluate((i) => { const e = document.querySelector(`#dd .dd-i[data-i="${i}"] .dd-n`); return e.textContent; }, want);
  await p.tap('#dd .dd-p');
  await p.waitForTimeout(1200);
  const moved = p.url();
  if (moved.endsWith(url) || moved.includes('#search')) fail(tag, `톡 눌렀는데 이동 안 함: ${moved}(${t})`);
  await p.goBack(); await p.waitForTimeout(800);
  if (!p.url().endsWith(url)) fail(tag, `고른 뒤 뒤로 가기: ${p.url()}`);
  if (errs.length) fail(tag, `페이지 오류 ${errs.slice(0, 2).join(' | ')}`);
  mobRows.push(`${tag}: 취소 ${s1.cancel?.join('×')}px · 밀기 스크롤 ${sw}(키보드 높이) · 이동 없음 · 이전 페이지까지 뒤로 1번`);
  await ctx.close();
}
// 라우터를 불러오기 전(첫 3초 안)에 열고 닫아도 뒤로 가기 한 번 = 이전 페이지
for (const [where, url] of [['홈', '/ko'], ['종목 상세', '/ko/stock/IONQ']]) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(stub, RECENT);
  const p = await ctx.newPage();
  await p.goto(URL0 + '/ko/us'); await p.goto(URL0 + url);
  await tapSearch(p); await p.waitForTimeout(400);
  const s = await state(p);
  await p.goBack(); await p.waitForTimeout(400);
  const s2 = await state(p);
  if (s.hash !== '#search' || s2.open || s2.hash) fail(`${where} 라우터 전`, `열림 ${s.hash} · 뒤로 뒤 ${JSON.stringify(s2)}`);
  await p.waitForTimeout(3500); // 라우터가 늦게 와도
  await p.goBack(); await p.waitForURL('**/ko/us', { timeout: 5000 }).catch(() => {});
  if (!p.url().endsWith('/ko/us')) fail(`${where} 라우터 전`, `뒤로 가기 한 번에 이전 페이지로 안 감 ${p.url()}`);
  await ctx.close();
}
// 열린 채 새로고침 → 뒤로 가기 한 번 = 이전 페이지(라우터가 #search 단계를 되돌림)
{
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(stub, RECENT);
  const p = await ctx.newPage();
  await p.goto(URL0 + '/ko/us'); await p.goto(URL0 + '/ko');
  await p.waitForTimeout(3600);
  await tapSearch(p); await p.waitForTimeout(500);
  await p.reload(); await p.waitForTimeout(4000);
  const s = await state(p);
  await p.goBack(); await p.waitForURL('**/ko/us', { timeout: 5000 }).catch(() => {});
  if (s.open || !p.url().endsWith('/ko/us')) fail('열린 채 새로고침', `새로고침 뒤 ${JSON.stringify({ open: s.open, hash: s.hash })} · 뒤로 한 번 → ${p.url()}`);
  await ctx.close();
}
// 넓은 화면(768·1280): 목록은 화면 안에서 스크롤, 덮개·취소·기록 단계 없음, 바깥 클릭·Esc로 닫힘
for (const w of [768, 1280]) {
  const tag = `${w}px 넓은 화면`;
  const ctx = await b.newContext({ viewport: { width: w, height: 420 } });
  await ctx.addInitScript(stub, RECENT);
  const p = await ctx.newPage();
  await p.goto(URL0 + '/ko/stock/IONQ'); await p.waitForTimeout(3600);
  await p.click('#q'); await p.waitForTimeout(600);
  const x = await p.evaluate(() => { const dd = document.getElementById('dd'), r = dd.getBoundingClientRect(); return { b: r.bottom, h: innerHeight, sc: dd.scrollHeight > dd.clientHeight, sx: document.querySelector('.hd').classList.contains('sx'), x: getComputedStyle(document.getElementById('srx')).display, bd: getComputedStyle(document.getElementById('srbd')).display, hash: location.hash }; });
  if (x.b > x.h || !x.sc || x.sx || x.x !== 'none' || x.bd !== 'none' || x.hash) fail(tag, JSON.stringify(x));
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown');
  if ((await p.evaluate(() => document.getElementById('q').getAttribute('aria-activedescendant'))) !== 'ddo1') fail(tag, '↓ 두 번 ≠ ddo1');
  await p.mouse.click(10, 400); await p.waitForTimeout(300);
  if (!(await p.evaluate(() => document.getElementById('dd').hidden))) fail(tag, '바깥 클릭으로 안 닫힘');
  await p.click('#q'); await p.waitForTimeout(300); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  if (!(await p.evaluate(() => document.getElementById('dd').hidden))) fail(tag, 'Esc로 안 닫힘');
  // 마우스로 항목 클릭 = 이동
  await p.click('#q'); await p.waitForTimeout(500);
  await p.click('#dd .dd-p'); await p.waitForTimeout(1200);
  if (p.url().endsWith('/ko/stock/IONQ')) fail(tag, '클릭으로 이동 안 함');
  mobRows.push(`${tag}: 목록 아래 끝 ${Math.round(x.b)}/${x.h}px · 안에서 스크롤 · 바깥 클릭·Esc 닫힘`);
  await ctx.close();
}
log.push(...mobRows);
await b.close();
srv.close();
console.log(log.join('\n'));
console.log(bad.length ? `✗ ${bad.length}건\n${bad.join('\n')}` : '✓ 빈 검색창: 구성·제목·제외·순위 실패·늦은 순위·크기·넘침·키보드·요청 수 모두 정상(320·360·390·430·768·1280px), 목록 폭 = 폰 폭은 본문 폭·넓은 화면은 검색창 오른쪽 맞춤 최소 360px');
process.exit(bad.length ? 1 : 0);
