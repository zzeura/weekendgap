// 종목별 공유 미리보기 이미지 1200×630(빌드 시 자동 생성, 커밋하지 않음): dist/og/{ko|en}/{티커}.png
//   node scripts/build-og.ts   (astro build 뒤, scripts/pages-build.mjs가 부른다)
// 내용: 종목 아이콘 · 이름 · 티커 · "주말·야간 선물 가격 실시간으로 확인하기". 가격은 넣지 않는다(공유 뒤 시간이 지나면 틀린 값이 되므로)
import fs from 'node:fs';
import sharp from 'sharp';
import { INK, TEXT, SUB, HI, symbol, esc, textWidth, useRepoFont } from './lib/brand.ts';
import { iconColor, iconLetter } from '../src/lib/icon-color.ts';

const FONT = useRepoFont();
const root = new URL('../', import.meta.url);
const read = (p: string) => JSON.parse(fs.readFileSync(new URL(p, root), 'utf8'));
const universe = read('data/universe.json') as { stocks: { t: string; en: string }[] };
const names = read('data/names.ko.json') as Record<string, string>;
const TAG = { ko: '주말·야간 선물 가격 실시간으로 확인하기', en: 'Live weekend & overnight futures prices' };

const ICON = 168, IX = 96, IY = 214;
const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${ICON}" height="${ICON}"><rect width="${ICON}" height="${ICON}" rx="${ICON * 0.22}"/></svg>`);

async function icon(t: string): Promise<sharp.OverlayOptions | null> {
  const p = new URL(`public/icons/${t}.webp`, root);
  if (!fs.existsSync(p)) return null;
  const img = await sharp(fs.readFileSync(p)).resize(ICON, ICON, { fit: 'contain', background: '#FFFFFF' }).flatten({ background: '#FFFFFF' })
    .composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  return { input: img, left: IX, top: IY };
}

function svg(t: string, name: string, lang: 'ko' | 'en', hasIcon: boolean) {
  const maxW = 1200 - (IX + ICON + 48) - 80;
  let size = 76;
  while (size > 44 && textWidth(name, size) > maxW) size -= 4;
  let shown = name;
  while (textWidth(shown, size) > maxW && shown.length > 2) shown = shown.slice(0, -2) + '…';
  const tx = IX + ICON + 48;
  const letter = hasIcon ? '' : `<rect x="${IX}" y="${IY}" width="${ICON}" height="${ICON}" rx="${ICON * 0.22}" fill="${iconColor(t)}"/><text x="${IX + ICON / 2}" y="${IY + ICON / 2 + 30}" text-anchor="middle" font-family="${FONT}" font-size="88" font-weight="700" fill="#FFFFFF">${esc(iconLetter(t))}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<rect width="1200" height="630" fill="${INK}"/>
${symbol(56, 1, undefined, 88, 64)}<text x="156" y="104" font-family="${FONT}" font-size="34" font-weight="700" letter-spacing="-1" fill="${TEXT}">WeekendGap</text>
${letter}
<text x="${tx}" y="${IY + 88}" font-family="${FONT}" font-size="${size}" font-weight="700" letter-spacing="-1" fill="${TEXT}">${esc(shown)}</text>
<text x="${tx}" y="${IY + 150}" font-family="${FONT}" font-size="40" font-weight="700" fill="${SUB}">${esc(t)}</text>
<text x="96" y="530" font-family="${FONT}" font-size="46" font-weight="700" fill="${HI}">${esc(TAG[lang])}</text>
</svg>`;
}

const out = new URL('dist/og/', root);
let n = 0;
const t0 = Date.now();
const jobs: [lang: 'ko' | 'en', t: string, name: string][] = [];
for (const lang of ['ko', 'en'] as const) {
  fs.mkdirSync(new URL(`${lang}/`, out), { recursive: true });
  for (const s of universe.stocks) jobs.push([lang, s.t, lang === 'ko' ? names[s.t] ?? s.en : s.en]);
}
// 동시에 8개씩
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let j = jobs.shift(); j; j = jobs.shift()) {
    const [lang, t, name] = j;
    const ic = await icon(t);
    const img = await sharp(Buffer.from(svg(t, name, lang, !!ic))).composite(ic ? [ic] : []).png({ compressionLevel: 9, palette: true }).toBuffer();
    fs.writeFileSync(new URL(`${lang}/${t}.png`, out), img);
    n++;
  }
}));
console.log(`og: ${n} images (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
