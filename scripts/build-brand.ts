// 사이트 로고(심볼) 파일 생성: favicon.svg · favicon-32.png · apple-touch-icon.png · icon-192/512.png(maskable) · og.png
//   node scripts/build-brand.ts
// 심볼 = 차트의 "갭 상승". 짧은 가로 막대 두 개(왼쪽=금요일, 아래 / 오른쪽=지금, 위), 사이 빈 공간이 갭.
//   정사각 캔버스 100 기준: 막대 길이 38, 두께 13.3(길이의 35%), 세로 간격 20(두께의 1.5배), 가로 간격 6.65(두께의 0.5배), 양끝 둥글게, 가운데 배치
//   16·32px은 픽셀 격자에 맞춘 단순화 버전(16 격자: 길이 6, 두께 3, 세로 간격 4, 가로 간격 2)
import fs from 'node:fs';
import sharp from 'sharp';

export const BRAND = '#F5A524';
export const BG = '#0B0D10';
const GRAY_DARK = '#8B95A3'; // 어두운 배경 위
const GRAY_LIGHT = '#5B6573'; // 밝은 배경 위

const L = 38, T = L * 0.35, VG = T * 1.5, HG = T * 0.5;
const W = 2 * L + HG, H = 2 * T + VG;
const X0 = (100 - W) / 2, Y0 = (100 - H) / 2;
const f = (n: number) => +n.toFixed(2);
/** 100 캔버스 기준 막대 두 개(rect). left=회색(아래), right=앰버(위) */
export const bars = {
  left: { x: f(X0), y: f(Y0 + T + VG), w: L, h: f(T), r: f(T / 2) },
  right: { x: f(X0 + L + HG), y: f(Y0), w: L, h: f(T), r: f(T / 2) },
};
const rect = (b: typeof bars.left, fill: string, k = 1, dx = 0, dy = 0) =>
  `<rect x="${f(b.x * k + dx)}" y="${f(b.y * k + dy)}" width="${f(b.w * k)}" height="${f(b.h * k)}" rx="${f(b.r * k)}" fill="${fill}"/>`;

/** 크기 S 캔버스, 심볼을 scale 비율로 가운데에 */
function symbol(S: number, scale: number, gray: string) {
  const k = (S / 100) * scale, d = (S - 100 * k) / 2;
  return rect(bars.left, gray, k, d, d) + rect(bars.right, BRAND, k, d, d);
}
// 16 격자 단순화 버전
const small = (gray: string) =>
  `<rect x="1" y="10" width="6" height="3" rx="1.5" fill="${gray}"/><rect x="9" y="3" width="6" height="3" rx="1.5" fill="${BRAND}"/>`;

const OUT = new URL('../public/', import.meta.url);
const w = (name: string, b: Buffer | string) => fs.writeFileSync(new URL(name, OUT), b);

// favicon.svg: 탭 배경(밝음/어두움)에 맞춰 회색 막대 색을 바꾼다
w('favicon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><style>.g{fill:${GRAY_LIGHT}}@media (prefers-color-scheme:dark){.g{fill:${GRAY_DARK}}}</style>${small('x').replace('fill="x"', 'class="g"')}</svg>\n`);

const png = (svg: string, size: number) => sharp(Buffer.from(svg), { density: 72 * Math.max(1, 512 / size) }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();
// 32px PNG: 단순화 버전 ×2, 배경 투명. 회색은 밝은·어두운 탭 모두에서 보이는 중간값
w('favicon-32.png', await png(`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 16 16">${small('#747E8C')}</svg>`, 32));
// apple-touch-icon 180: 배경 꽉 참(iOS가 둥글게 자른다)
w('apple-touch-icon.png', await png(`<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><rect width="180" height="180" fill="${BG}"/>${symbol(180, 0.74, GRAY_DARK)}</svg>`, 180));
// 앱 아이콘(maskable): 배경 꽉 참, 심볼은 안전 영역(가운데 지름 80%) 안 → OS 마스크로 둥근 사각형이 된다
for (const S of [192, 512]) {
  w(`icon-${S}.png`, await png(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><rect width="${S}" height="${S}" fill="${BG}"/>${symbol(S, 0.66, GRAY_DARK)}</svg>`, S));
}
// OG 1200×630: 심볼 + 워드마크 + 부제
const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<rect width="1200" height="630" fill="${BG}"/>
<g transform="translate(150 175)">${symbol(280, 1, GRAY_DARK)}</g>
<text x="470" y="318" font-family="-apple-system,'Helvetica Neue',Arial,sans-serif" font-size="92" font-weight="800" letter-spacing="-2" fill="#E6EAF0">WeekendGap</text>
<text x="474" y="384" font-family="-apple-system,'Helvetica Neue',Arial,sans-serif" font-size="34" font-weight="600" fill="${GRAY_DARK}">Weekend &amp; Overnight stock prices</text>
</svg>`;
w('og.png', await sharp(Buffer.from(og)).png({ compressionLevel: 9 }).toBuffer());
console.log('brand: favicon.svg favicon-32.png apple-touch-icon.png icon-192.png icon-512.png og.png', bars);
