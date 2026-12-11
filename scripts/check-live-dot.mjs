// 화면 확인(수동, 로컬 빌드만): 종목 상세 "● 바이낸스 선물 · 체결" 줄의 초록 점이 반짝여 가장 커진 순간(@keyframes fl 0% = scale 1.6)에
//   (a) 점이 그려지는 영역이 넘침을 자르는 조상(overflow ≠ visible)의 영역 안에 있는지 (b) 가로 스크롤이 없는지
//   (c) 점의 평소 자리(줄 왼쪽 끝)·글자 시작 위치(점 8px + 2px + 간격 4px = 14px)가 그대로인지. 폭 320·360·390·430·1280, 다크·라이트.
//   WG_SKIP_REFRESH=1 npm run build:pages && node scripts/check-live-dot.mjs [티커,…]
// - dist를 로컬에서 띄우고 거래소 fetch·WebSocket은 응답 없는 가짜(운영 사이트·거래소 호출 없음). 점은 class로 직접 반짝 상태를 만든다
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = process.env.WG_DIST || 'dist', PORT = +(process.env.WG_PORT || 4399);
const TICKERS = (process.argv.slice(2).find((a) => !a.startsWith('--')) || 'NVDA,SMSN,KR200').split(',');
const WIDTHS = [320, 360, 390, 430, 1280], THEMES = ['dark', 'light'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  for (const c of [f, `${f}.html`, path.join(f, 'index.html')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) { r.writeHead(200, { 'content-type': TYPES[path.extname(c)] ?? 'application/octet-stream' }); return fs.createReadStream(c).pipe(r); }
  r.writeHead(404); r.end();
}).listen(PORT);

const stub = (theme) => {
  try { localStorage.setItem('wg:theme', theme); localStorage.setItem('wg:intro', '1'); } catch { /* 무시 */ }
  const orig = window.fetch;
  window.fetch = async (u, o) => (/fapi|hyperliquid|binance/.test(String(u)) ? new Promise(() => {}) : orig(u, o));
  window.WebSocket = class { constructor() { this.readyState = 0; } send() {} close() {} };
};

const measure = () => {
  const d = document.getElementById('sdl'), stl = document.getElementById('stl'), l = document.getElementById('stll'), ven = document.getElementById('svn');
  if (!d || !stl) return { err: '점 없음' };
  ven.textContent ||= '바이낸스';
  document.getElementById('btm')?.removeAttribute('hidden');
  const btt = document.getElementById('btt'); if (btt) btt.textContent = '18:48:01';
  d.classList.add('on');
  const rest = d.getBoundingClientRect(), venL = ven.getBoundingClientRect().left - stl.getBoundingClientRect().left, lh = l.getBoundingClientRect().height;
  // 가장 커진 순간: 반짝 애니메이션 0% 지점에서 멈춤
  d.classList.add('fl');
  d.style.animationPlayState = 'paused'; d.style.animationDelay = '0s';
  const big = d.getBoundingClientRect();
  const clips = [];
  for (let e = d.parentElement; e && e !== document.documentElement; e = e.parentElement) {
    const cs = getComputedStyle(e), x = cs.overflowX !== 'visible', y = cs.overflowY !== 'visible';
    if (!x && !y && cs.contain.indexOf('paint') < 0) continue;
    const r = e.getBoundingClientRect(), bl = parseFloat(cs.borderLeftWidth), bt = parseFloat(cs.borderTopWidth);
    const box = { l: r.left + bl, t: r.top + bt, r: r.left + bl + e.clientWidth, b: r.top + bt + e.clientHeight };
    const all = cs.contain.indexOf('paint') >= 0;
    const cut = [((x || all) && big.left < box.l - 0.01) && 'left', ((x || all) && big.right > box.r + 0.01) && 'right', ((y || all) && big.top < box.t - 0.01) && 'top', ((y || all) && big.bottom > box.b + 0.01) && 'bottom'].filter(Boolean);
    if (cut.length) clips.push(`${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${[...e.classList].join('.')} ${cut.join('·')}`);
  }
  const de = document.documentElement;
  return {
    clips, hscroll: Math.max(de.scrollWidth, document.body.scrollWidth) > de.clientWidth,
    restW: rest.width, bigW: big.width, dotFromStl: rest.left - stl.getBoundingClientRect().left, venL, lh,
  };
};

const browser = await chromium.launch();
const bad = [];
let n = 0;
for (const theme of THEMES) for (const w of WIDTHS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(stub, theme);
  const page = await ctx.newPage();
  for (const t of TICKERS) {
    await page.goto(`http://localhost:${PORT}/ko/stock/${t}`, { waitUntil: 'load' });
    await page.waitForTimeout(150);
    const m = await page.evaluate(measure);
    n++;
    const tag = `${theme} ${w}px ${t}`;
    if (m.err) { bad.push(`${tag}: ${m.err}`); continue; }
    if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== theme) bad.push(`${tag}: 테마 적용 안 됨`);
    if (m.clips.length) bad.push(`${tag}: 커진 점이 잘림 — ${m.clips.join(', ')}`);
    if (m.hscroll) bad.push(`${tag}: 가로 스크롤`);
    if (Math.abs(m.bigW / m.restW - 1.6) > 0.02) bad.push(`${tag}: 최대 크기 ${m.bigW.toFixed(1)}px(평소 ${m.restW}px)`);
    if (Math.abs(m.dotFromStl) > 0.01 || Math.abs(m.venL - 14) > 0.01) bad.push(`${tag}: 점 자리 ${m.dotFromStl}px·글자 시작 ${m.venL}px(기대 0·14)`);
  }
  await ctx.close();
}
await browser.close();
srv.close();
console.log(bad.length ? `✗ ${bad.length}건\n${bad.join('\n')}` : `✓ 실시간 점: 최대 크기(×1.6)에서 잘림 없음·가로 스크롤 없음·점 자리와 글자 시작 위치 그대로 (${n}회: ${THEMES.join('·')} × ${WIDTHS.join('·')}px × ${TICKERS.join('·')})`);
process.exit(bad.length ? 1 : 0);
