// 종목 아이콘 수집: universe 전 종목의 로고를 64×64 WebP로 public/icons/<티커>.webp에 저장한다.
//   node scripts/build-icons.ts           # 없는 것만 받는다(Actions는 신규 종목만 추가)
//   node scripts/build-icons.ts --force   # 전부 다시
// 소스: logo.dev (LOGO_DEV_TOKEN, publishable key). 약관상 모든 플랜에서 받은 로고를 저장할 수 있고,
// 무료 Community 플랜을 상업 사이트에서 쓰면 "Logos provided by Logo.dev" 링크를 보이게 둬야 한다(푸터에 표시).
// 런타임에는 외부 로고 서버를 부르지 않는다. 못 구한 종목은 CSS 대체 아이콘(티커 첫 글자)으로 표시된다.
import fs from 'node:fs';
import sharp from 'sharp';
import { loadEnv } from './lib/env.ts';
import { sleep } from './lib/net.ts';

loadEnv();
const token = process.env.LOGO_DEV_TOKEN;
const force = process.argv.includes('--force');
const DIR = new URL('../public/icons/', import.meta.url);
const MAX_BYTES = 6 * 1024; // 홈 첫 화면 이미지 예산(50KB)을 지키기 위한 장당 상한

if (!token) {
  console.warn('! LOGO_DEV_TOKEN이 없어 아이콘 수집을 건너뜁니다(대체 아이콘으로 표시됨)');
  process.exit(0);
}
const universe = JSON.parse(fs.readFileSync(new URL('../data/universe.json', import.meta.url), 'utf8')) as { stocks: { t: string }[] };
const domains = JSON.parse(fs.readFileSync(new URL('../data/icon-domains.json', import.meta.url), 'utf8')) as Record<string, string>;
fs.mkdirSync(DIR, { recursive: true });

let ok = 0, miss = 0, skip = 0;
const missing: string[] = [];
for (const { t } of universe.stocks) {
  const out = new URL(`${t}.webp`, DIR);
  if (!force && fs.existsSync(out)) { skip++; continue; }
  const path = domains[t] ? encodeURIComponent(domains[t]) : `ticker/${encodeURIComponent(t)}`;
  // fallback=404: 로고가 없으면 모노그램 대신 404 → 우리 CSS 대체 아이콘을 쓴다
  const url = `https://img.logo.dev/${path}?token=${token}&size=128&format=webp&fallback=404`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (r.status === 404) { miss++; missing.push(t); continue; }
    if (!r.ok) throw new Error(`${r.status}`);
    const src = Buffer.from(await r.arrayBuffer());
    let q = 82, buf: Buffer;
    do {
      buf = await sharp(src).resize(64, 64, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } }).webp({ quality: q }).toBuffer();
      q -= 12;
    } while (buf.length > MAX_BYTES && q > 30);
    fs.writeFileSync(out, buf);
    ok++;
  } catch (e) {
    console.warn(`· ${t}: ${(e as Error).message}`);
    miss++; missing.push(t);
  }
  await sleep(150); // 분당 500회 한도 아래로
}
console.log(`icons: 새로 받음 ${ok} · 기존 ${skip} · 없음 ${miss}${missing.length ? ` (${missing.join(' ')})` : ''}`);
