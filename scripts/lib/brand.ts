// 로고·공유 이미지 공용: 색, 심볼(막대 두 개), 글꼴 설정.
// 심볼 = 차트의 "갭 상승". 짧은 가로 막대 두 개(왼쪽=금요일·낮은 회색 / 오른쪽=지금·높은 앰버), 사이 빈 공간이 갭.
//   100 캔버스 기준: 막대 길이 38, 두께 13.3(길이의 35%), 세로 간격 20, 가로 간격 6.65, 양끝 둥글게, 가운데 배치
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const INK = '#141311'; // 홈 화면 아이콘·공유 이미지 배경
export const LO = '#6E695F'; // 낮은 막대(회색)
export const LO_LIGHT = '#9AA0A8'; // 밝은 테마의 낮은 막대
export const HI = '#F5A524'; // 높은 막대(앰버)
export const TEXT = '#F2EFE8';
export const SUB = '#A39E93';

const L = 38, T = L * 0.35, VG = T * 1.5, HG = T * 0.5;
const W = 2 * L + HG, H = 2 * T + VG;
const X0 = (100 - W) / 2, Y0 = (100 - H) / 2;
const f = (n: number) => +n.toFixed(2);
const bars = {
  lo: { x: X0, y: Y0 + T + VG, w: L, h: T },
  hi: { x: X0 + L + HG, y: Y0, w: L, h: T },
};
const rect = (b: typeof bars.lo, fill: string, k: number, dx: number, dy: number) =>
  `<rect x="${f(b.x * k + dx)}" y="${f(b.y * k + dy)}" width="${f(b.w * k)}" height="${f(b.h * k)}" rx="${f((b.h * k) / 2)}" fill="${fill}"/>`;

/** 크기 S 캔버스 가운데에 심볼(scale = 캔버스 대비 비율). (x, y)로 옮길 수 있다 */
export function symbol(S: number, scale: number, lo = LO, x = 0, y = 0): string {
  const k = (S / 100) * scale, d = (S - 100 * k) / 2;
  return rect(bars.lo, lo, k, d + x, d + y) + rect(bars.hi, HI, k, d + x, d + y);
}

/** 16·32px 전용: 막대를 두껍게(16 격자에서 두께 4, 길이 5), 잉크 둥근 사각형 위 */
export const smallSvg = (bg = true) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${bg ? `<rect width="16" height="16" rx="3.5" fill="${INK}"/>` : ''}<rect x="2" y="9" width="5.5" height="4" rx="2" fill="${LO}"/><rect x="8.5" y="3" width="5.5" height="4" rx="2" fill="${HI}"/></svg>`;

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** sharp(librsvg)가 저장소의 Pretendard(OFL, fonts/)로 글자를 그리게 한다. sharp로 글자를 처음 그리기 전에 불러야 한다 */
export function useRepoFont(): string {
  const dir = path.resolve(new URL('../../fonts/', import.meta.url).pathname);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-fc-'));
  const conf = path.join(tmp, 'fonts.conf');
  fs.writeFileSync(conf, `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>${dir}</dir><cachedir>${tmp}</cachedir></fontconfig>`);
  process.env.FONTCONFIG_FILE = conf;
  return 'Pretendard';
}

/** 글자 폭 대략값(Pretendard Bold): 한글·전각 1em, 대문자·숫자 0.64em, 그 밖 0.55em */
export function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    w += c >= 0x1100 ? 1 : /[A-Z0-9]/.test(ch) ? 0.64 : ch === ' ' ? 0.27 : 0.55;
  }
  return w * size;
}
