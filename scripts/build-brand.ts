// 사이트 로고 파일 생성(커밋한다): favicon.svg · favicon-16/32.png · apple-touch-icon.png · icon-192/512.png · icon-maskable-192/512.png · og.png
//   node scripts/build-brand.ts
// 홈 화면 아이콘: 잉크(#141311) 둥근 사각형 + 회색(#6E695F) 낮은 막대 + 앰버(#F5A524) 높은 막대(scripts/lib/brand.ts)
// 파비콘: 16·32px 전용으로 막대를 두껍게 한 버전
import fs from 'node:fs';
import sharp from 'sharp';
import { INK, TEXT, SUB, symbol, smallSvg, useRepoFont } from './lib/brand.ts';

const FONT = useRepoFont();
const OUT = new URL('../public/', import.meta.url);
const w = (name: string, b: Buffer | string) => fs.writeFileSync(new URL(name, OUT), b);
const png = (svg: string, size: number) =>
  sharp(Buffer.from(svg), { density: 72 * Math.max(1, 512 / size) }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();
const sq = (S: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">${body}</svg>`;

// 파비콘(탭): 잉크 사각형 위 두꺼운 막대 → 밝은·어두운 탭 모두에서 같은 모양
w('favicon.svg', smallSvg() + '\n');
w('favicon-16.png', await png(smallSvg().replace('viewBox', 'width="16" height="16" viewBox'), 16));
w('favicon-32.png', await png(smallSvg().replace('viewBox', 'width="32" height="32" viewBox'), 32));
// iOS 홈 화면 180: 배경 꽉 참(iOS가 둥글게 자른다)
w('apple-touch-icon.png', await png(sq(180, `<rect width="180" height="180" fill="${INK}"/>${symbol(180, 0.72)}`), 180));
for (const S of [192, 512]) {
  // any: 둥근 사각형(모서리 투명)
  w(`icon-${S}.png`, await png(sq(S, `<rect width="${S}" height="${S}" rx="${S * 0.22}" fill="${INK}"/>${symbol(S, 0.72)}`), S));
  // maskable: 배경 꽉 참, 심볼은 안전 영역(가운데 지름 80%) 안
  w(`icon-maskable-${S}.png`, await png(sq(S, `<rect width="${S}" height="${S}" fill="${INK}"/>${symbol(S, 0.6)}`), S));
}
// 공유 미리보기(사이트 기본) 1200×630. 가격은 넣지 않는다
const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<rect width="1200" height="630" fill="${INK}"/>
<g>${symbol(200, 1, undefined, 82, 96)}</g>
<text x="100" y="390" font-family="${FONT}" font-size="104" font-weight="700" letter-spacing="-3" fill="${TEXT}">WeekendGap</text>
<text x="104" y="470" font-family="${FONT}" font-size="42" font-weight="700" fill="${SUB}">주말에도 미국·한국 주식 선물 가격을 실시간으로</text>
<text x="104" y="560" font-family="${FONT}" font-size="30" font-weight="700" fill="#F5A524">weekendgap.com</text>
</svg>`;
w('og.png', await sharp(Buffer.from(og)).png({ compressionLevel: 9, palette: true }).toBuffer());
console.log('brand: favicon.svg favicon-16/32.png apple-touch-icon.png icon-192/512.png icon-maskable-192/512.png og.png');
