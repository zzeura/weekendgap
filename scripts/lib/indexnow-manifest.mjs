// IndexNow용 내용 목록(dist/indexnow.json): 공개 한국어 페이지(canonical이 있고 noindex가 아닌 것) 주소 → 내용 해시.
// 해시는 "바뀐 HTML"을 가르기 위한 것이라 배포마다 달라지는 값은 뺀다: <script>·<style> 전체, 태그, 모든 숫자(스냅샷 가격·날짜·빌드 ID).
// 그래서 문장·제목·설명·링크 글자가 바뀌었을 때만 해시가 바뀐다. scripts/pages-build.mjs가 astro build 뒤에 만든다
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.html') ? [path.join(d, e.name)] : []));

export function contentKey(html) {
  const desc = (html.match(/<meta name="description" content="([^"]*)"/) ?? [])[1] ?? '';
  const body = html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<a [^>]*href="([^"]*)"[^>]*>/g, ' [$1] ').replace(/<[^>]+>/g, ' ');
  return `${desc}\n${body}`.replace(/[0-9]/g, '').replace(/\s+/g, ' ').trim();
}

export function buildManifest(dist = 'dist') {
  const out = {};
  const dir = path.join(dist, 'ko');
  if (!fs.existsSync(dir)) return out;
  for (const f of walk(dir)) {
    const h = fs.readFileSync(f, 'utf8');
    if (/<meta name="robots" content="noindex/.test(h)) continue;
    const url = (h.match(/<link rel="canonical" href="([^"]+)"/) ?? [])[1];
    if (!url || !url.includes('/ko')) continue;
    out[url] = crypto.createHash('sha256').update(contentKey(h)).digest('hex').slice(0, 16);
  }
  return out;
}

export function writeManifest(dist = 'dist') {
  const m = buildManifest(dist);
  fs.writeFileSync(path.join(dist, 'indexnow.json'), JSON.stringify(m));
  return Object.keys(m).length;
}
