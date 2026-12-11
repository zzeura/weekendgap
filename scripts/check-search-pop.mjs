// 화면 확인(수동, 로컬 빌드만): 빈 검색창의 목록 = 최근 검색(있으면) → 인기 종목 6개(2열 3줄, 순위·로고·종목명) → 초성 안내(맨 아래).
//   (a) 구성(최근 검색 유무별)·제목 문구(v=1 "지금 많이 보는 종목", v=0 "많이 찾는 종목")·최근 검색·지금 종목 제외 (b) 순위를 못 받으면 인기 영역 없음
//   (c) 순위가 늦게 와도 최근 검색 줄이 밀리지 않음 (d) 칸 높이 44px 이상·2열이 넘치지 않음·가로 스크롤 없음(320·360·390·430·1280px)
//   (e) 키보드 ↓↑·Enter가 인기 항목까지 이어짐, 스크린리더용 group·setsize (f) 검색창을 여는 동작으로 거래소 요청·웹소켓 구독이 늘지 않음, 홈은 /api/popular 요청 없음
//   (g) 넓은 화면(1280px) 스크롤된 홈·종목 상세에서 입력·지우기·방향키·한글 조합·Esc·바깥 클릭 뒤 scrollY 그대로, 앵커 이동(장 상태 → 거래 시간 카드)은 헤더 아래 8px
//   WG_SKIP_REFRESH=1 npm run build:pages && node scripts/check-search-pop.mjs
// - dist를 로컬에서 띄우고 /api/popular는 가짜(검색 인덱스 앞 14개), 거래소 fetch·WebSocket은 응답 없는 가짜(운영 사이트·거래소 호출 없음)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PW = require('playwright');
// 브라우저: --browser=webkit|chromium. 없으면 Chromium → WebKit(사파리 엔진) 차례로 자기 자신을 실행해 둘 다 통과해야 성공
const BROWSER = process.argv.find((a) => a.startsWith('--browser='))?.slice(10);
if (!BROWSER) {
  const { spawnSync } = await import('node:child_process');
  let code = 0;
  for (const br of ['chromium', 'webkit']) {
    console.log(`\n■ ${br}`);
    code ||= spawnSync(process.execPath, [new URL(import.meta.url).pathname, ...process.argv.slice(2), `--browser=${br}`], { stdio: 'inherit' }).status ?? 1;
  }
  process.exit(code);
}
const chromium = PW[BROWSER];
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
    // 안쪽(여백 뺀) 폭: 폰 폭 전체 화면 검색은 상자가 화면 전체 폭이고 내용이 본문 폭
    ddc: (() => { const cs = getComputedStyle(dd); return { l: ddr.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), r: ddr.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth) }; })(),
    hb: document.querySelector('.hd').getBoundingClientRect().bottom,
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
  await p.waitForTimeout(BROWSER === 'webkit' ? 1500 : 800); // 페이지 자체의 첫 REST(홈 차트 1분봉 등)가 끝난 뒤를 기준으로: WebKit은 ~0.9초에 나감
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
  if (w < 640) { if (!d(x.ddc.l, x.main.l) || !d(x.ddc.r, x.main.r)) fail(tag, `목록 안쪽 ${x.ddc.l.toFixed(1)}~${x.ddc.r.toFixed(1)} ≠ 본문 ${x.main.l}~${x.main.r}`); }
  else if (!d(x.dd.r, x.sr.r) || x.dd.w < 360 - 0.5 || x.dd.w + 0.5 < x.sr.r - x.sr.l) fail(tag, `목록 ${x.dd.l.toFixed(1)}~${x.dd.r.toFixed(1)}(폭 ${x.dd.w}) 검색창 ${x.sr.l.toFixed(1)}~${x.sr.r.toFixed(1)}`);
  if (x.dd.l < 0 || x.dd.r > x.vw || x.hs) fail(tag, `화면 밖·가로 스크롤 ${x.dd.l}~${x.dd.r}/${x.vw}`);
  if (w < 640 ? Math.abs(x.dd.t - x.hb) > 1 : Math.abs(x.dd.t - x.sr.b - 6) > 1) fail(tag, w < 640 ? `세로 위치: 헤더 아래 끝 ${x.hb} ≠ 목록 위 ${x.dd.t}` : `세로 위치 검색창 아래 ${(x.dd.t - x.sr.b).toFixed(1)}px`);
  if (w >= 390 && x.cutNames.length) fail(tag, `이름 잘림 ${x.cutNames.join(', ')}`);
  if (x.pop.length !== 6 || x.cols !== 2) fail(tag, `인기 ${x.pop.length}개 ${x.cols}열`);
  widthRows.push(`${w}px ${where}: 목록 ${w < 640 ? `안쪽 ${Math.round(x.ddc.r - x.ddc.l)}px(전체 화면)` : `${Math.round(x.dd.w)}px`}(본문 ${Math.round(x.main.r - x.main.l)}·검색창 ${Math.round(x.sr.r - x.sr.l)}) · 잘린 이름 ${x.cutNames.length ? x.cutNames.join(', ') : '없음'}`);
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
    if (!z.hidden && (!d(z.ddc.l, z.main.l) || !d(z.ddc.r, z.main.r))) fail(`${where} 회전 복귀 390px`, `목록 안쪽 ${z.ddc.l}~${z.ddc.r} 본문 ${z.main.l}~${z.main.r}`);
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

// ── 폰 폭 전체 화면 검색(640px 미만, 홈·종목 상세, 320·360·390·430px). Chromium은 CDP 터치 밀기, WebKit(사파리 엔진)은 터치 밀기 흉내가 없어
//    목록 위 휠 스크롤 + 손가락 이벤트(pointer touch) 흉내로 '밀면 이동 안 함'을 본다.
//    덮음(헤더 아래 ~ 화면 끝, 불투명) · 헤더엔 검색창과 취소만 · 끝(초성 안내)까지 스크롤 · visualViewport가 줄어도(아이폰 키보드) 끝까지 닿음 ·
//    밀기 = 이동·거래소 REST 없음, 키보드 내림 · 톡 = 이동 · 취소·Esc로 닫힘(헤더·뒤 페이지 스크롤 그대로) · 지우기 · 기록: 열고 닫아도 history.length 그대로
const swipe = async (p, cdp, x, y, dy) => {
  if (cdp) return cdp.send('Input.synthesizeScrollGesture', { x: Math.round(x), y: Math.round(y), yDistance: dy, speed: 1200, gestureSourceType: 'touch', repeatCount: 1 });
  // WebKit(모바일 흉내)는 휠·터치 밀기 흉내가 없음: 목록 요소를 직접 스크롤(넘치는 상자가 스크롤 가능한지만 확인)
  await p.evaluate((d) => document.getElementById('dd').scrollBy(0, d), -dy); await p.waitForTimeout(150);
};
const state = (p) => p.evaluate(() => {
  const hd = document.querySelector('.hd'), dd = document.getElementById('dd'), q = document.getElementById('q');
  const r = dd.getBoundingClientRect(), tip = dd.querySelector('.dd-tip')?.getBoundingClientRect(), x = document.getElementById('srx').getBoundingClientRect();
  const shown = [...document.querySelector('.hd-in').children].filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0).map((e) => e.id || e.className.split(' ')[0]);
  const hb = hd.getBoundingClientRect().bottom, W = innerWidth, H = innerHeight;
  const pts = [[W / 2, hb + 20], [4, (hb + H) / 2], [W - 4, (hb + H) / 2], [W / 2, H - 4]];
  const covered = !dd.hidden && pts.every(([px, py]) => dd.contains(document.elementFromPoint(px, py)));
  const bg = getComputedStyle(dd).backgroundColor;
  return { sx: hd.classList.contains('sx'), open: !dd.hidden, hash: location.hash, path: location.pathname, y: Math.round(scrollY), shown, hl: history.length,
    rect: [Math.round(r.top), Math.round(r.left), Math.round(r.right), Math.round(r.bottom)], hb: Math.round(hb), W, H, covered, opaque: !/rgba\(.*,\s*0(\.\d+)?\)$/.test(bg) && bg !== 'transparent',
    cancel: shown.includes('srx') ? [Math.round(x.width), Math.round(x.height)] : null, ddTop: Math.round(dd.scrollTop), ddMax: dd.scrollHeight - dd.clientHeight, focus: document.activeElement === q, val: q.value,
    tipB: tip ? Math.round(tip.bottom) : null, vh: window.visualViewport ? visualViewport.height : innerHeight, scale: window.visualViewport?.scale ?? 1, fs: parseFloat(getComputedStyle(q).fontSize),
    kb: dd.style.getPropertyValue('--kb'), inert: document.querySelector('main')?.inert ?? null, rest: window.__ex.rest, recent: !!dd.querySelector('[aria-labelledby=ddh-r]') };
});
// 손가락 이벤트 흉내(WebKit·Chromium 공통): 항목 위에서 누르고 dy만큼 움직였다 떼고 click
const fakeDrag = (p, sel, dy) => p.evaluate(([s, d]) => {
  const e = document.querySelector(s), r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const o = (yy) => ({ bubbles: true, cancelable: true, composed: true, pointerType: 'touch', isPrimary: true, pointerId: 7, clientX: x, clientY: yy });
  e.dispatchEvent(new PointerEvent('pointerdown', o(y)));
  for (let k = 1; k <= 4; k++) e.dispatchEvent(new PointerEvent('pointermove', o(y + (d * k) / 4)));
  e.dispatchEvent(new PointerEvent('pointerup', o(y + d)));
  e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y + d }));
}, [sel, dy]);
const toEnd = async (p, cdp, w) => { for (let i = 0; i < 6; i++) { const s = await state(p); if (s.ddMax - s.ddTop <= 1) break; await swipe(p, cdp, w / 2, Math.min(s.H - 40, s.hb + 160), -400); await p.waitForTimeout(250); } };
const tapEl = async (p, sel) => { const r = await p.evaluate((s) => { const e = document.querySelector(s).getBoundingClientRect(); return [e.x + e.width / 2, e.y + e.height / 2]; }, sel); await p.touchscreen.tap(r[0], r[1]); };
const isCdp = BROWSER === 'chromium';
const mobRows = [];
async function phone(w, url, recent = RECENT) {
  mode = { v: 1, delay: 0, fail: false };
  const ctx = await b.newContext({ viewport: { width: w, height: 800 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(stub, recent);
  const p = await ctx.newPage();
  const cdp = isCdp ? await ctx.newCDPSession(p) : null;
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(URL0 + '/ko/us');
  await p.goto(URL0 + url);
  await p.waitForTimeout(3600); // 라우터(첫 가격 뒤 또는 3초 뒤) 불러온 뒤
  return { ctx, p, cdp, errs };
}
for (const w of [320, 360, 390, 430]) for (const [where, url] of [['홈', '/ko'], ['종목 상세', '/ko/stock/IONQ']]) {
  const tag = `${w}px ${where} 검색 화면`;
  const { ctx, p, cdp, errs } = await phone(w, url);
  const path0 = new URL(URL0 + url).pathname;
  await p.evaluate(() => scrollTo({ top: 300, behavior: 'instant' })); await p.waitForTimeout(300);
  const s0 = await state(p), y0 = s0.y, hl0 = s0.hl;
  await tapSearch(p); await p.waitForTimeout(600);
  const s1 = await state(p);
  // 덮음·헤더·취소 크기·글자 16px 이상·확대·밀림 없음·기록 단계 없음
  if (!s1.open || !s1.sx || !s1.covered || !s1.opaque || s1.rect[0] !== s1.hb || s1.rect[1] !== 0 || s1.rect[2] !== s1.W || s1.rect[3] !== s1.H) fail(tag, `덮음 ${JSON.stringify({ rect: s1.rect, hb: s1.hb, W: s1.W, H: s1.H, covered: s1.covered, opaque: s1.opaque })}`);
  if (JSON.stringify(s1.shown) !== '["sr","srx"]') fail(tag, `헤더에 보이는 것 ${s1.shown.join(',')}`);
  if (!s1.cancel || s1.cancel[0] < 44 || s1.cancel[1] < 44) fail(tag, `취소 크기 ${s1.cancel}`);
  if (s1.fs < 16 || s1.scale !== 1 || s1.y !== y0 || s1.hash || s1.hl !== hl0 || s1.inert !== true) fail(tag, `열기: 글자 ${s1.fs}px·배율 ${s1.scale}·스크롤 ${y0}→${s1.y}·${s1.hash}·기록 ${hl0}→${s1.hl}·inert ${s1.inert}`);
  // 밀기(진짜 터치는 Chromium만): 이동·닫힘·REST 없음, 목록만 스크롤, 키보드(포커스) 내림
  const r0 = s1.rest;
  const bb = await (await p.$('#dd .dd-p')).boundingBox();
  await swipe(p, cdp, bb.x + bb.width / 2, bb.y + bb.height / 2, -160); await p.waitForTimeout(400);
  let s2 = await state(p);
  if (s2.path !== path0 || !s2.open) fail(tag, `밀었더니 이동·닫힘 ${s2.path} ${s2.open}`);
  if (s2.ddMax > 0 && s2.ddTop <= 0) fail(tag, `목록이 스크롤되지 않음(${s2.ddTop}/${s2.ddMax})`);
  if (isCdp && s2.focus) fail(tag, '밀어도 키보드(포커스)가 그대로');
  // 손가락 이벤트 흉내: 항목 위에서 40px 움직인 뒤 뗌 → 이동 없음·REST 없음·포커스 빠짐
  // (검색창은 손가락 톡으로 다시 포커스: Playwright focus()는 사람이 못 하는 페이지 스크롤을 일으켜 '뒤 페이지 스크롤 그대로' 검사를 흐림)
  await tapEl(p, '#q'); await p.waitForTimeout(200);
  await fakeDrag(p, '#dd .dd-p', -40); await p.waitForTimeout(500);
  s2 = await state(p);
  if (s2.path !== path0 || !s2.open || s2.rest !== r0 || s2.focus) fail(tag, `손가락 흉내 밀기 뒤 ${JSON.stringify({ path: s2.path, open: s2.open, rest: [r0, s2.rest], focus: s2.focus })}`);
  // 끝까지(초성 안내): 키보드 없는 높이
  await toEnd(p, cdp, w);
  s2 = await state(p);
  if (s2.tipB == null || s2.tipB > s2.H) fail(tag, `초성 안내 아래 끝 ${s2.tipB} > 화면 ${s2.H}(${s2.ddTop}/${s2.ddMax})`);
  // 아이폰 키보드 흉내: 레이아웃은 그대로, visualViewport 높이만 KH → --kb 여백, 끝까지 밀면 초성 안내가 보이는 칸 안
  const KH = 340; // 작은 아이폰 + 키보드 정도(목록이 넘치는 높이)
  await p.evaluate((h) => { Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => h }); visualViewport.dispatchEvent(new Event('resize')); }, KH);
  await p.waitForTimeout(150);
  await toEnd(p, cdp, w);
  let s3 = await state(p);
  if (s3.kb !== `${800 - KH}px` || s3.tipB == null || s3.tipB > KH) fail(tag, `키보드 흉내(${KH}px): --kb ${s3.kb}·초성 안내 아래 끝 ${s3.tipB}`);
  // visualViewport가 틀려도(키보드가 올라왔는데 높이가 그대로) 목록은 화면 끝까지라 스크롤은 됨: 레이아웃 높이만 KH(안드로이드식)
  await p.evaluate(() => { delete visualViewport.height; Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => innerHeight }); visualViewport.dispatchEvent(new Event('resize')); });
  await p.setViewportSize({ width: w, height: KH }); await p.waitForTimeout(200);
  // 목록이 넘치는 높이에서 항목 위를 손가락으로 밀기: 목록만 스크롤, 이동·REST 없음
  await p.evaluate(() => { document.getElementById('dd').scrollTop = 0; }); await p.waitForTimeout(100);
  const b2 = await (await p.$('#dd .dd-p')).boundingBox();
  await swipe(p, cdp, b2.x + b2.width / 2, b2.y + b2.height / 2, -160); await p.waitForTimeout(400);
  s3 = await state(p);
  if (s3.ddMax <= 0 || s3.ddTop <= 0 || s3.path !== path0 || !s3.open || s3.rest !== r0) fail(tag, `${KH}px 밀기: ${s3.ddTop}/${s3.ddMax} ${s3.path} 열림 ${s3.open} REST ${r0}→${s3.rest}`);
  const sw = `${s3.ddTop}/${s3.ddMax}px(${KH}px 높이)`;
  await toEnd(p, cdp, w);
  s3 = await state(p);
  if (s3.tipB == null || s3.tipB > KH || s3.kb !== '0px') fail(tag, `화면 ${KH}px(visualViewport 그대로): 초성 안내 ${s3.tipB}·--kb ${s3.kb}`);
  await p.setViewportSize({ width: w, height: 800 }); await p.waitForTimeout(200);
  s3 = await state(p);
  if (s3.y !== y0) fail(tag, `열린 동안 뒤 페이지 스크롤 ${y0} → ${s3.y}`);
  // 취소: 닫힘·글자 지움·헤더 원래대로·스크롤 그대로·기록 그대로
  await tapEl(p, '#q'); await p.keyboard.type('ab'); await p.waitForTimeout(200); // fill()은 사람이 못 하는 프로토콜 스크롤을 일으킴
  await tapEl(p, '#srx'); await p.waitForTimeout(500);
  s3 = await state(p);
  if (s3.sx || s3.open || s3.hash || s3.shown.includes('srx') || !s3.shown.includes('theme') || s3.y !== y0 || s3.inert || s3.val || s3.hl !== hl0) fail(tag, `취소 뒤 ${JSON.stringify(s3)}`);
  // Esc
  await tapSearch(p); await p.waitForTimeout(400);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  s3 = await state(p);
  if (s3.sx || s3.open || !s3.shown.includes('theme') || s3.y !== y0 || s3.inert || s3.hl !== hl0) fail(tag, `Esc 뒤 ${JSON.stringify(s3)}`);
  // 열고 닫기 5번: history.length 그대로
  for (let k = 0; k < 5; k++) { await tapSearch(p); await p.waitForTimeout(200); await tapEl(p, '#srx'); await p.waitForTimeout(200); }
  s3 = await state(p);
  if (s3.hl !== hl0 || s3.hash || s3.open) fail(tag, `열고 닫기 5번 뒤 기록 ${hl0}→${s3.hl} ${s3.hash}`);
  // 취소 뒤 뒤로 가기 한 번 = 이전 페이지(/ko/us)
  await p.goBack(); await p.waitForURL('**/ko/us', { timeout: 5000 }).catch(() => {});
  if (!p.url().endsWith('/ko/us')) fail(tag, `취소 뒤 뒤로 가기 한 번: ${p.url()}`);
  await p.goForward(); await p.waitForURL(`**${path0}`, { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(600);
  // 지우기
  await tapSearch(p); await p.waitForTimeout(500);
  if (!(await state(p)).recent) fail(tag, '최근 검색이 없음(지우기 전)');
  await tapEl(p, '#dd .dd-clr'); await p.waitForTimeout(300);
  s3 = await state(p);
  if (s3.recent || !s3.open || (await p.evaluate(() => localStorage.getItem('wg:recent'))) !== '[]') fail(tag, `지우기 뒤 ${JSON.stringify({ recent: s3.recent, open: s3.open })}`);
  // 톡 = 이동(헤더·잠금 풀림), 뒤로 한 번 = 원래 페이지(검색 안 열림), 앞으로 한 번 = 종목 페이지
  const hl1 = s3.hl;
  await tapEl(p, '#dd .dd-p'); await p.waitForTimeout(1200);
  const moved = new URL(p.url()).pathname;
  const sm = await state(p);
  if (moved === path0 || sm.open || sm.sx || sm.hash || (await p.evaluate(() => document.documentElement.classList.contains('sx-lock')))) fail(tag, `톡: ${moved} ${JSON.stringify({ open: sm.open, sx: sm.sx })}`);
  if (sm.hl !== hl1 + 1) fail(tag, `톡 이동 뒤 기록 ${hl1}→${sm.hl}`);
  await p.goBack(); await p.waitForTimeout(800);
  const sb = await state(p);
  if (sb.path !== path0 || sb.open || sb.sx || sb.hash) fail(tag, `고른 뒤 뒤로 한 번: ${JSON.stringify({ path: sb.path, open: sb.open, hash: sb.hash })}`);
  await p.goForward(); await p.waitForTimeout(800);
  if (new URL(p.url()).pathname !== moved) fail(tag, `앞으로 한 번: ${p.url()} ≠ ${moved}`);
  if (errs.length) fail(tag, `페이지 오류 ${errs.slice(0, 2).join(' | ')}`);
  mobRows.push(`${tag}: 덮음 ${s1.rect.join(',')} · 헤더 ${s1.shown.join('+')} · 취소 ${s1.cancel?.join('×')}px · 밀기 스크롤 ${sw} · 키보드 흉내 끝까지 · 기록 그대로`);
  await ctx.close();
}
// 새로고침·bfcache·탭 전환: 저절로 열리지 않고 기록 단계 안 늘어남. 라우터를 불러오기 전(첫 3초)에 열고 취소해도 뒤로 한 번 = 이전 페이지
{
  const tag = '390px 새로고침·bfcache·탭 전환';
  const { ctx, p } = await phone(390, '/ko/stock/IONQ');
  const hl0 = (await state(p)).hl;
  await tapSearch(p); await p.waitForTimeout(400);
  await p.reload(); await p.waitForTimeout(1500);
  let s = await state(p);
  if (s.open || s.sx || s.hash || s.hl !== hl0) fail(tag, `새로고침 뒤 ${JSON.stringify({ open: s.open, hash: s.hash, hl: [hl0, s.hl] })}`);
  await tapSearch(p); await p.waitForTimeout(300);
  await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
  s = await state(p);
  if (s.hl !== hl0 || s.hash) fail(tag, `탭 전환 뒤 기록 ${hl0}→${s.hl}`);
  await tapEl(p, '#srx'); await p.waitForTimeout(300);
  // 열린 채 다른 사이트로 갔다가(전체 이동) 뒤로 = bfcache 또는 새로 불러옴: 저절로 열린 채가 아님
  await tapSearch(p); await p.waitForTimeout(300);
  await p.goto(URL0 + '/ko/us'); await p.goBack(); await p.waitForTimeout(800);
  s = await state(p);
  if (s.open || s.sx || s.hash || (await p.evaluate(() => document.documentElement.classList.contains('sx-lock')))) fail(tag, `다른 페이지 갔다 뒤로 ${JSON.stringify({ open: s.open, sx: s.sx, hash: s.hash })}`);
  await ctx.close();
  for (const [where, url] of [['홈', '/ko'], ['종목 상세', '/ko/stock/IONQ']]) {
    const c2 = await b.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
    await c2.addInitScript(stub, RECENT);
    const q = await c2.newPage();
    await q.goto(URL0 + '/ko/us'); await q.goto(URL0 + url);
    await tapSearch(q); await q.waitForTimeout(300); await tapEl(q, '#srx'); await q.waitForTimeout(3500);
    await q.goBack(); await q.waitForURL('**/ko/us', { timeout: 5000 }).catch(() => {});
    if (!q.url().endsWith('/ko/us')) fail(`${where} 라우터 전 열고 취소`, `뒤로 한 번: ${q.url()}`);
    await c2.close();
  }
}
// 넓은 화면(768·1280): 목록은 화면 안에서 스크롤, 덮개·취소·기록 단계 없음, 바깥 클릭·Esc로 닫힘
for (const w of [768, 1280]) {
  const tag = `${w}px 넓은 화면`;
  const ctx = await b.newContext({ viewport: { width: w, height: 420 } });
  await ctx.addInitScript(stub, RECENT);
  const p = await ctx.newPage();
  await p.goto(URL0 + '/ko/stock/IONQ'); await p.waitForTimeout(3600);
  await p.click('#q'); await p.waitForTimeout(600);
  const x = await p.evaluate(() => { const dd = document.getElementById('dd'), r = dd.getBoundingClientRect(); return { b: r.bottom, h: innerHeight, sc: dd.scrollHeight > dd.clientHeight, sx: document.querySelector('.hd').classList.contains('sx'), x: getComputedStyle(document.getElementById('srx')).display, bd: !!document.getElementById('srbd'), hash: location.hash, inHd: !!document.querySelector('.sr #dd') }; });
  if (x.b > x.h || !x.sc || x.sx || x.x !== 'none' || x.bd || x.hash || !x.inHd) fail(tag, JSON.stringify(x));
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
// 넓은 화면(1280px) 스크롤된 상태: 입력·지우기·한글 조합(Chromium)·방향키·Esc·바깥 클릭 뒤 scrollY 그대로
// (html scroll-padding-top 때문에 브라우저가 sticky 헤더 안 캐럿을 보이려고 글자마다 페이지를 올리던 문제, global.css html:has(#q:focus))
for (const [where, url] of [['홈', '/ko'], ['종목 상세', '/ko/stock/IONQ']]) {
  const tag = `1280px 스크롤된 ${where}`;
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(stub, RECENT);
  const p = await ctx.newPage();
  await p.goto(URL0 + url); await p.waitForTimeout(1500);
  await p.evaluate(() => scrollTo({ top: 600, behavior: 'instant' })); await p.waitForTimeout(300);
  const y0 = await p.evaluate(() => scrollY);
  if (y0 < 200) fail(tag, `스크롤이 안 됨(${y0})`);
  const ys = [];
  const rec = async (k) => { await p.waitForTimeout(200); ys.push([k, await p.evaluate(() => scrollY)]); };
  const clickQ = async () => { const c = await p.evaluate(() => { const r = document.getElementById('q').getBoundingClientRect(); return [r.x + 20, r.y + r.height / 2]; }); await p.mouse.click(c[0], c[1]); };
  await clickQ(); await rec('포커스');
  for (const ch of 'nvda') { await p.keyboard.type(ch); await rec(ch); }
  for (let i = 0; i < 2; i++) { await p.keyboard.press('Backspace'); await rec('⌫'); }
  for (let i = 0; i < 3; i++) { await p.keyboard.press('ArrowDown'); await rec('↓'); }
  if (isCdp) {
    await p.keyboard.press('Control+A'); await p.keyboard.press('Backspace'); await rec('⌫');
    const cdp = await ctx.newCDPSession(p);
    for (const s of ['ㅅ', '삼', '삼ㅅ', '삼서']) { await cdp.send('Input.imeSetComposition', { text: s, selectionStart: s.length, selectionEnd: s.length }); await rec(`조합 ${s}`); }
    await cdp.send('Input.insertText', { text: '삼성' }); await rec('조합 끝');
  }
  await p.keyboard.press('Escape'); await rec('Esc');
  await clickQ(); await p.keyboard.type('a'); await rec('다시 a');
  await p.mouse.click(5, 700); await rec('바깥 클릭');
  if (!(await p.evaluate(() => document.getElementById('dd').hidden))) fail(tag, '바깥 클릭으로 안 닫힘');
  const moved = ys.filter(([, y]) => Math.abs(y - y0) > 1);
  if (moved.length) fail(tag, `scrollY ${y0} → ${moved.map(([k, y]) => `${k}:${y}`).join(' ')}`);
  mobRows.push(`${tag}: scrollY ${y0} 그대로(${ys.length}단계: 입력·지우기·↓${isCdp ? '·한글 조합' : ''}·Esc·바깥 클릭)`);
  await ctx.close();
}
// 앵커 이동(종목 상세 장 상태 한 줄 → 거래 시간 카드): 제목이 헤더 아래 8px(scroll-padding-top = 헤더 높이 + 8px)에 멈춤, 390·1280px
for (const w of [390, 1280]) {
  const tag = `${w}px 앵커 이동`;
  const ctx = await b.newContext({ viewport: { width: w, height: 800 } });
  await ctx.addInitScript(stub, RECENT);
  const p = await ctx.newPage();
  await p.goto(URL0 + '/ko/stock/IONQ'); await p.waitForTimeout(1500);
  await p.click('#nxs'); await p.waitForTimeout(1500);
  const a = await p.evaluate(() => ({ y: Math.round(scrollY), top: Math.round(document.getElementById('h-nx').getBoundingClientRect().top), hb: Math.round(document.querySelector('.hd').getBoundingClientRect().bottom) }));
  if (a.y < 100 || a.top !== a.hb + 8) fail(tag, JSON.stringify(a));
  mobRows.push(`${tag}: scrollY ${a.y} · 제목 위 ${a.top}px(헤더 아래 끝 ${a.hb}px + 8)`);
  await ctx.close();
}
log.push(...mobRows);
await b.close();
srv.close();
console.log(log.join('\n'));
console.log(bad.length ? `✗ ${bad.length}건\n${bad.join('\n')}` : '✓ 빈 검색창: 구성·제목·제외·순위 실패·늦은 순위·크기·넘침·키보드·요청 수 모두 정상(320·360·390·430·768·1280px), 목록 폭 = 폰 폭은 본문 폭·넓은 화면은 검색창 오른쪽 맞춤 최소 360px');
process.exit(bad.length ? 1 : 0);
