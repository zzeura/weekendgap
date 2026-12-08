// 성능 예산 검사: 페이지별 클라이언트 JS 합계 ≤ 30KB(gzip), CSS ≤ 15KB(gzip). 넘으면 빌드 실패.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const DIST = 'dist';
// 2026-12: 첫 가격과 무관한 코드는 동적 import로 지연 로드하고 예산을 26KB로 낮췄다(페이지에 직접 실린 스크립트 + 정적 import만 합산)
const JS_BUDGET = 26 * 1024;
const SHOW = (process.argv.find((a) => a.startsWith('--pages=')) ?? '').slice(8).split(',').filter(Boolean);
const CSS_BUDGET = 15 * 1024;
const gz = (buf) => zlib.gzipSync(buf, { level: 9 }).length;
// 모듈별 크기 기준선(커밋됨): 예산을 넘으면 어떤 모듈이 얼마나 늘었는지 이것과 비교해 출력한다.
//   갱신: node scripts/check-budget.mjs --update-baseline (의도한 증가를 받아들일 때)
const BASELINE = 'scripts/budget-baseline.json';
const baseline = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : {};
/** 해시를 뺀 모듈 이름: _astro/rows.DzxND9U8.js → rows.js */
const modName = (rel) => path.basename(rel).replace(/\.[A-Za-z0-9_-]{8}\.js$/, '.js');
/** 인라인 스크립트 이름: 첫 식별자 몇 글자(같은 컴포넌트는 같은 이름) */
const inlineName = (code) => `inline:${code.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '').replace(/[^A-Za-z_]+/g, ' ').trim().split(' ').slice(0, 5).join(' ')}`;
const allMods = {};

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const files = walk(DIST);
const html = files.filter((f) => f.endsWith('.html'));
// 모듈 그래프: 파일 → 직접 import하는 청크. 페이지별로 모든 파일을 한 번씩만 합산한다(공유 청크 중복 계산 없음)
const depCache = new Map();
const depsOf = (rel) => {
  if (!depCache.has(rel)) {
    const src = fs.readFileSync(path.join(DIST, rel)).toString();
    depCache.set(rel, [...src.matchAll(/from"\.\/([^"]+\.js)"|import"\.\/([^"]+\.js)"/g)].map((m) => path.posix.join(path.posix.dirname(rel), m[1] || m[2])));
  }
  return depCache.get(rel);
};
const sizeCache = new Map();
const fileSize = (rel) => { if (!sizeCache.has(rel)) sizeCache.set(rel, gz(fs.readFileSync(path.join(DIST, rel)))); return sizeCache.get(rel); };
const collect = (rel, seen) => { if (seen.has(rel)) return; seen.add(rel); for (const d of depsOf(rel)) collect(d, seen); };

let fail = false;
let worst = { js: 0, css: 0, jsPage: '', cssPage: '' };
for (const f of html) {
  const s = fs.readFileSync(f, 'utf8');
  const seen = new Set();
  const parts = [];
  let js = 0;
  for (const m of s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const attrs = m[1];
    if (/type="application\/(ld\+)?json"/.test(attrs)) continue;
    const src = attrs.match(/src="\/([^"]+)"/);
    if (src) {
      if (/^https?:/.test(src[1])) continue;
      collect(src[1], seen);
    } else { const n = gz(Buffer.from(m[2])); js += n; parts.push([inlineName(m[2]), n]); }
  }
  for (const f2 of seen) { js += fileSize(f2); parts.push([modName(f2), fileSize(f2)]); }
  for (const [k, n] of parts) allMods[k] = Math.max(allMods[k] ?? 0, n);
  let css = 0;
  for (const m of s.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) css += gz(Buffer.from(m[1]));
  for (const m of s.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="\/([^"]+)"/g)) css += gz(fs.readFileSync(path.join(DIST, m[1])));
  if (SHOW.some((p) => f === path.join(DIST, p))) console.log(`page ${f.slice(DIST.length + 1)}: JS ${(js / 1024).toFixed(1)}KB`);
  if (js > worst.js) worst = { ...worst, js, jsPage: f };
  if (css > worst.css) worst = { ...worst, css, cssPage: f };
  if (js > JS_BUDGET) {
    console.error(`✗ JS ${(js / 1024).toFixed(1)}KB > ${JS_BUDGET / 1024}KB: ${f}`);
    if (!fail) {
      // 처음 넘은 페이지만 모듈별 내역(큰 순, 기준선 대비 증감)
      console.error('  모듈별 gzip 크기(기준선 대비):');
      for (const [k, n] of parts.sort((a, b) => b[1] - a[1])) {
        const b0 = baseline[k];
        const d = b0 === undefined ? '새 모듈' : n - b0 === 0 ? '±0' : `${n - b0 > 0 ? '+' : ''}${n - b0}B`;
        console.error(`    ${String(n).padStart(6)}B  ${d.padStart(8)}  ${k}`);
      }
    }
    fail = true;
  }
  if (css > CSS_BUDGET) { console.error(`✗ CSS ${(css / 1024).toFixed(1)}KB > 15KB: ${f}`); fail = true; }
}
// 홈 첫 화면 이미지: 서버가 그린 즉시 로드(<img> without loading=lazy) + 관심종목 즉시 로드 6개(가장 큰 아이콘 기준)
const IMG_BUDGET = 50 * 1024;
const iconDir = path.join(DIST, 'icons');
const iconSizes = fs.existsSync(iconDir) ? fs.readdirSync(iconDir).filter((f) => f.endsWith('.webp')).map((f) => fs.statSync(path.join(iconDir, f)).size) : [];
const maxIcon = Math.max(0, ...iconSizes);
for (const home of ['ko.html', 'en.html'].map((f) => path.join(DIST, f)).filter((f) => fs.existsSync(f))) {
  const s = fs.readFileSync(home, 'utf8');
  let bytes = 0;
  for (const m of s.matchAll(/<img\b([^>]*)>/g)) {
    if (/loading="lazy"/.test(m[1])) continue;
    const src = m[1].match(/src="\/([^"]+)"/)?.[1];
    if (src && fs.existsSync(path.join(DIST, src))) bytes += fs.statSync(path.join(DIST, src)).size;
  }
  bytes += 6 * maxIcon;
  console.log(`home images (eager, ${path.basename(home)}): ${(bytes / 1024).toFixed(1)}KB / 50KB`);
  if (bytes > IMG_BUDGET) { console.error(`✗ 홈 첫 화면 이미지 ${(bytes / 1024).toFixed(1)}KB > 50KB`); fail = true; }
}
if (process.argv.includes('--update-baseline')) {
  fs.writeFileSync(BASELINE, JSON.stringify(Object.fromEntries(Object.entries(allMods).sort()), null, 1) + '\n');
  console.log(`baseline 갱신: ${BASELINE}`);
} else {
  // 기준선보다 500B 넘게 커진 모듈은 통과해도 알린다(예산 초과 전에 원인 파악)
  const grown = Object.entries(allMods).filter(([k, n]) => baseline[k] !== undefined && n - baseline[k] > 500);
  for (const [k, n] of grown) console.warn(`! ${k}: ${baseline[k]}B → ${n}B (+${n - baseline[k]}B)`);
}
console.log(`budget: ${html.length} pages · max JS ${(worst.js / 1024).toFixed(1)}KB gzip (${worst.jsPage}) · max CSS ${(worst.css / 1024).toFixed(1)}KB gzip (${worst.cssPage})`);
if (fail) process.exit(1);
