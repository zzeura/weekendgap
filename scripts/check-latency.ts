// 측정(수동, 맥에서): 거래소 체결 시각(T) → 화면에 그려진 시각의 지연. 종목 상세와 홈 첫 화면에서 각각 60초.
//   WG_SKIP_REFRESH=1 npm run build:pages && npm run check:latency [--sec=60] [--bn=NVDA] [--hl=SPX] [--site=https://weekendgap.com]
// - 기본: 로컬 dist를 띄우고 실제 거래소 웹소켓에 붙는다(운영 사이트를 열지 않음). --site를 주면 그 사이트를 연다(운영이면 markInternal).
//   페이지 진입당 Binance REST는 사이트 규칙 그대로(목록 ticker/price 1회, 종목 상세 ticker/24hr·aggTrades·bookTicker 각 1회). 새로고침 반복 없음
// - 브라우저의 WebSocket을 감싸 메시지마다 (심볼, 거래소 시각 T, 받은 시각)을 기록하고, 가격 글자(DOM)가 바뀐 순간 그 심볼의 가장 최근 메시지와 짝지어
//   지연 = 그려진 시각 − T(체결 시각). 같은 메시지로 두 번 세지 않는다. DOM이 바뀐 프레임에 그려진다(rAF 안 갱신)
//   T: Binance aggTrade T(체결 시각), miniTicker E(이벤트 시각, 체결 시각 아님), Hyperliquid trades time. Hyperliquid Mark(activeAssetCtx)는 시각이 없어 "받은 → 그림"만
// - 시계: 이 맥과 표준 시각의 차이를 sntp(time.apple.com)로 재서 보정(거래소 시계는 표준 시각과 같다고 가정). 실패하면 보정 없이 적는다
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { markInternal } from './lib/internal.ts';
import { requireReach, HOSTS } from './lib/reach.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const SEC = +arg('sec', '60'), BN = arg('bn', 'NVDA'), HL = arg('hl', 'SPX'), SITE = arg('site', ''), OUT = arg('json', '');
const ROOT = 'dist', PORT = 4402;
// 실제 거래소 웹소켓(+ --site면 그 사이트)에 닿지 않는 환경(클라우드 세션 등)이면 측정하지 않고 건너뜀
await requireReach([HOSTS.bnWs, HOSTS.hl, ...(SITE ? [SITE] : [])], '지연 측정');

// ── 시계 보정(초 → ms). sntp 출력 예: "+0.012345 +/- 0.020000 time.apple.com 17.253.x.x"
let offMs = 0, offNote = '보정 없음(sntp 실패)';
try {
  const o = execFileSync('sntp', ['time.apple.com'], { encoding: 'utf8', timeout: 10_000 });
  const m = o.match(/([+-]\d+\.\d+)\s+\+\/-\s+(\d+\.\d+)/);
  if (m) { offMs = +m[1] * 1000; offNote = `이 맥 시계 + ${offMs.toFixed(1)}ms = 표준 시각(±${(+m[2] * 1000).toFixed(0)}ms, sntp time.apple.com)`; }
} catch { /* 보정 없이 */ }
console.log(`시계: ${offNote}`);

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png' };
const srv = SITE ? null : http.createServer((q, r) => {
  if (q.url!.startsWith('/api/')) { r.writeHead(q.url!.startsWith('/api/base') ? 200 : 204, { 'content-type': 'application/json' }); return r.end(q.url!.startsWith('/api/base') ? '{"base":{}}' : ''); }
  const f = path.join(ROOT, decodeURIComponent(q.url!.split('?')[0]));
  for (const c of [f, `${f}.html`, path.join(f, 'index.html')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) { r.writeHead(200, { 'content-type': TYPES[path.extname(c)] ?? 'application/octet-stream' }); return fs.createReadStream(c).pipe(r); }
  r.writeHead(404); r.end();
}).listen(PORT);
const BASE = SITE || `http://localhost:${PORT}`;

// 페이지 안: 웹소켓 메시지 기록 + 가격 글자 변화 감시
function probe() {
  const W = window as any;
  const recs: Record<string, { T: number; rx: number; k: string; id: number }> = {};
  let id = 0;
  const now = () => performance.timeOrigin + performance.now();
  const rec = (sym: string, T: number, k: string) => { recs[sym] = { T, rx: now(), k, id: ++id }; };
  const O = W.WebSocket;
  W.WebSocket = class extends O {
    constructor(u: string, p?: string) {
      super(u, p);
      this.addEventListener('message', (e: MessageEvent) => {
        let m: any; try { m = JSON.parse(e.data); } catch { return; }
        const d = m.data;
        if (m.stream && d) {
          if (d.e === 'aggTrade') rec(d.s, +d.T, 'aggTrade');
          else if (d.e === '24hrMiniTicker' && !(recs[d.s]?.k === 'aggTrade' && now() - recs[d.s].rx < 30_000)) rec(d.s, +d.E, 'miniTicker');
        } else if (m.channel === 'trades' && Array.isArray(d) && d.length) rec(d[0].coin, Math.max(...d.map((x: any) => x.time)), 'trades');
        else if (m.channel === 'activeAssetCtx' && d?.coin) rec(d.coin, 0, 'mark');
      });
    }
  };
  W.__lat = { samples: [] as unknown[], watch(sel: string, sym: string, label: string) {
    let lastId = 0;
    const attach = () => {
      const el = document.querySelector(sel);
      if (!el) return setTimeout(attach, 100);
      new MutationObserver(() => {
        const r = recs[sym], t = now();
        if (!r || r.id === lastId) return;
        lastId = r.id;
        W.__lat.samples.push({ label, sym, k: r.k, paint: t, T: r.T, rx: r.rx });
      }).observe(el, { subtree: true, childList: true, characterData: true });
    };
    attach();
  } };
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
if (SITE.includes('weekendgap.com')) await markInternal(ctx);
await ctx.addInitScript(probe);
try { await ctx.addInitScript(() => { localStorage.setItem('wg:intro', '1'); }); } catch { /* 무시 */ }

type S = { label: string; sym: string; k: string; paint: number; T: number; rx: number };
const pct = (a: number[], p: number) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))]; };
const out: Record<string, unknown>[] = [];

function headOf(html: string, t: string): string | null {
  const m = html.match(/id="hv">(.*?)<\/script>/s);
  if (!m) return null;
  const r = JSON.parse(m[1]).q[t];
  return r ? r[5] : null;
}

async function run(url: string, targets: { sel: string; t: string }[], label: string) {
  const page = await ctx.newPage();
  await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
  const html = await page.content();
  for (const x of targets) {
    let head: string | null = headOf(html, x.t);
    if (!head) { const q = html.match(/id="qd">(.*?)<\/script>/s); if (q) { const d = JSON.parse(q[1]); const v = d.venues.find((v: any) => v.sym === d.head) ?? d.venues[0]; head = `${v.ex}:${v.sym}`; } }
    const sym = head!.slice(head!.indexOf(':') + 1);
    await page.evaluate(([sel, sym, l]: string[]) => (window as any).__lat.watch(sel, sym, l), [x.sel, sym, `${label} ${x.t}`]);
  }
  await page.waitForTimeout(SEC * 1000);
  const ss: S[] = await page.evaluate(() => (window as any).__lat.samples);
  await page.close();
  for (const x of targets) {
    const a = ss.filter((s) => s.label === `${label} ${x.t}`);
    const withT = a.filter((s) => s.T > 0);
    const lat = withT.map((s) => s.paint + offMs - s.T);
    const net = withT.map((s) => s.rx + offMs - s.T);
    const draw = a.map((s) => s.paint - s.rx);
    const kinds = [...new Set(a.map((s) => s.k))].join('+') || '–';
    out.push({ where: label, t: x.t, kinds, n: a.length, med: pct(lat, 0.5), p95: pct(lat, 0.95), netMed: pct(net, 0.5), drawMed: pct(draw, 0.5), drawP95: pct(draw, 0.95) });
  }
}

const L = (u: string) => `/ko${u}`;
await run(L(''), [{ sel: `.wr[data-t="${BN}"] .px, [data-t="${BN}"] .px`, t: BN }, { sel: `[data-t="${HL}"] .px`, t: HL }], '홈');
await run(L(`/stock/${BN}`), [{ sel: '#px', t: BN }], '상세');
await run(L(`/stock/${HL}`), [{ sel: '#px', t: HL }], '상세');
await browser.close();
srv?.close();

const f = (v: unknown) => (typeof v === 'number' ? Math.round(v).toString() : '–');
console.log(`\n${SITE || 'local dist'} · ${new Date().toISOString()} · ${SEC}초씩 · ${offNote}`);
console.log('| 화면 | 종목 | 메시지 | 표본 | 체결→그림 중앙값(ms) | 95%(ms) | 체결→수신 중앙값 | 수신→그림 중앙값 | 수신→그림 95% |');
console.log('|---|---|---|---:|---:|---:|---:|---:|---:|');
for (const r of out) console.log(`| ${r.where} | ${r.t} | ${r.kinds} | ${r.n} | ${f(r.med)} | ${f(r.p95)} | ${f(r.netMed)} | ${f(r.drawMed)} | ${f(r.drawP95)} |`);
if (OUT) fs.writeFileSync(OUT, JSON.stringify({ at: Date.now(), offMs, offNote, rows: out }, null, 1));
