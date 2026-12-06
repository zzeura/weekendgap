// 성능 예산 검사: 페이지별 클라이언트 JS 합계 ≤ 30KB(gzip), CSS ≤ 15KB(gzip). 넘으면 빌드 실패.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const DIST = 'dist';
const JS_BUDGET = 30 * 1024;
const CSS_BUDGET = 15 * 1024;
const gz = (buf) => zlib.gzipSync(buf, { level: 9 }).length;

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
const jsCache = new Map();
const jsSize = (rel) => {
  if (!jsCache.has(rel)) {
    const f = path.join(DIST, rel);
    // 모듈이 import하는 청크까지 재귀로 합산
    const src = fs.readFileSync(f);
    let total = gz(src);
    jsCache.set(rel, total);
    const deps = [...src.toString().matchAll(/from"\.\/([^"]+\.js)"|import"\.\/([^"]+\.js)"/g)].map((m) => m[1] || m[2]);
    for (const d of deps) total += jsSize(path.posix.join(path.posix.dirname(rel), d));
    jsCache.set(rel, total);
  }
  return jsCache.get(rel);
};

let fail = false;
let worst = { js: 0, css: 0, jsPage: '', cssPage: '' };
for (const f of html) {
  const s = fs.readFileSync(f, 'utf8');
  const seen = new Set();
  let js = 0;
  for (const m of s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const attrs = m[1];
    if (/type="application\/(ld\+)?json"/.test(attrs)) continue;
    const src = attrs.match(/src="\/([^"]+)"/);
    if (src) {
      if (/^https?:/.test(src[1]) || seen.has(src[1])) continue;
      seen.add(src[1]);
      // 모듈 그래프 중복 제거를 위해 단순 합산(공유 청크는 페이지당 1회만 계산)
      js += jsSize(src[1]);
    } else js += gz(Buffer.from(m[2]));
  }
  let css = 0;
  for (const m of s.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) css += gz(Buffer.from(m[1]));
  for (const m of s.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="\/([^"]+)"/g)) css += gz(fs.readFileSync(path.join(DIST, m[1])));
  if (js > worst.js) worst = { ...worst, js, jsPage: f };
  if (css > worst.css) worst = { ...worst, css, cssPage: f };
  if (js > JS_BUDGET) { console.error(`✗ JS ${(js / 1024).toFixed(1)}KB > 30KB: ${f}`); fail = true; }
  if (css > CSS_BUDGET) { console.error(`✗ CSS ${(css / 1024).toFixed(1)}KB > 15KB: ${f}`); fail = true; }
}
console.log(`budget: ${html.length} pages · max JS ${(worst.js / 1024).toFixed(1)}KB gzip (${worst.jsPage}) · max CSS ${(worst.css / 1024).toFixed(1)}KB gzip (${worst.cssPage})`);
if (fail) process.exit(1);
