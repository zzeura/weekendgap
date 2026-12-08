// 종목 아이콘 수집: universe 전 종목 로고를 64×64 WebP로 public/icons/<티커>.webp에 저장한다.
//   node scripts/build-icons.ts            # 없는 것만(Actions는 신규 종목만 추가)
//   node scripts/build-icons.ts --force    # 전부 다시(원본은 .cache/logos에 캐시)
//   node scripts/build-icons.ts --sheet <png>   # 확인용 한 장 이미지(로컬 전용, 저장소에 넣지 않음)
// 소스: logo.dev (LOGO_DEV_TOKEN). 약관상 받은 로고 저장 가능, 무료 플랜 상업 사이트는 출처 링크 필수(푸터).
// 표시 틀: 둥근 사각형(반경 22%). 로고마다 가장자리 픽셀로 분류해 맞춘다.
//   - full: 가장자리가 불투명 단색(배경이 꽉 찬 로고) → 틀에 꽉 채움(cover, 여백 0)
//   - trim: 투명 배경 → 내용 영역(bounding box)만 잘라 틀 안에 여백 12%로 키워 넣음(흰 배경 위에 표시)
//   - 흰 배경에서 거의 안 보이는 로고 → 대체 아이콘(티커 첫 글자, CSS)
import fs from 'node:fs';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { loadEnv } from './lib/env.ts';
import { sleep } from './lib/net.ts';

loadEnv();
const token = process.env.LOGO_DEV_TOKEN;
const force = process.argv.includes('--force');
const sheetAt = process.argv.indexOf('--sheet');
const DIR = new URL('../public/icons/', import.meta.url);
const RAW = new URL('../.cache/logos/', import.meta.url);
const SIZE = 64, PAD = 0.12, MAX_BYTES = 6 * 1024;

const universe = JSON.parse(fs.readFileSync(new URL('../data/universe.json', import.meta.url), 'utf8')) as { stocks: { t: string }[] };
const domains = JSON.parse(fs.readFileSync(new URL('../data/icon-domains.json', import.meta.url), 'utf8')) as Record<string, string>;
// 수동 지정: 로고 매칭이 확인되지 않은 종목은 대체 아이콘으로 고정(매일 갱신에도 유지)
const overrides = JSON.parse(fs.readFileSync(new URL('../data/icon-overrides.json', import.meta.url), 'utf8')) as { fallback: string[] };
const FORCE_FALLBACK = new Set(overrides.fallback);
fs.mkdirSync(DIR, { recursive: true });
fs.mkdirSync(RAW, { recursive: true });

/** 원본(128px) 받기: 캐시 → logo.dev. 429는 기다렸다 재시도, 로고 없음은 404 */
async function fetchRaw(t: string): Promise<Buffer | null> {
  const key = domains[t] ? `d_${domains[t]}` : `t_${t}`;
  const cache = new URL(`${key.replace(/[^a-zA-Z0-9._-]/g, '_')}.img`, RAW);
  if (fs.existsSync(cache)) return fs.statSync(cache).size ? fs.readFileSync(cache) : null;
  if (!token) return null;
  const path = domains[t] ? encodeURIComponent(domains[t]) : `ticker/${encodeURIComponent(t)}`;
  const url = `https://img.logo.dev/${path}?token=${token}&size=128&format=png&fallback=404`;
  let r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  for (let i = 0; r.status === 429 && i < 5; i++) {
    await sleep(Number(r.headers.get('retry-after')) * 1000 || 15_000);
    r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  }
  await sleep(700); // IP당 분당 100회 한도 아래로
  if (r.status === 404) { fs.writeFileSync(cache, ''); return null; }
  if (!r.ok) throw new Error(`${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(cache, b);
  return b;
}

type Kind = 'full' | 'trim' | 'none';
/** 가장자리 픽셀 분류 */
async function classify(img: Buffer): Promise<Kind> {
  const { data, info } = await sharp(img).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const px = (x: number, y: number) => { const i = (y * w + x) * 4; return [data[i], data[i + 1], data[i + 2], data[i + 3]]; };
  const edge: number[][] = [];
  for (let x = 0; x < w; x++) { edge.push(px(x, 0), px(x, h - 1)); }
  for (let y = 1; y < h - 1; y++) { edge.push(px(0, y), px(w - 1, y)); }
  const transparent = edge.filter((p) => p[3] < 32).length / edge.length;
  if (transparent > 0.5) return 'trim';
  const opaque = edge.filter((p) => p[3] > 224);
  const mean = [0, 1, 2].map((c) => opaque.reduce((a, p) => a + p[c], 0) / Math.max(1, opaque.length));
  const sd = Math.sqrt(opaque.reduce((a, p) => a + [0, 1, 2].reduce((s, c) => s + (p[c] - mean[c]) ** 2, 0), 0) / Math.max(1, opaque.length * 3));
  // 불투명하고 가장자리 색이 고르면 배경이 꽉 찬 로고. 흰 배경을 깔고 그린 로고(가장자리가 흰색)는 투명 로고처럼 다룬다
  const white = mean.every((m) => m > 240);
  if (sd < 18 && !white) return 'full';
  return 'trim';
}

/** 흰 배경 위 유색(어두운) 픽셀 비율 */
async function ink(img: Buffer): Promise<number> {
  const { data, info } = await sharp(img).resize(SIZE, SIZE, { fit: 'contain', background: '#fff' }).flatten({ background: '#fff' }).raw().toBuffer({ resolveWithObject: true });
  let n = 0;
  for (let i = 0; i < data.length; i += info.channels) if (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2] < 215) n++;
  return n / (info.width * info.height);
}

async function render(img: Buffer, kind: Kind): Promise<Buffer> {
  let base: sharp.Sharp;
  if (kind === 'full') {
    base = sharp(img).resize(SIZE, SIZE, { fit: 'cover' });
  } else {
    // 흰색·투명 가장자리를 잘라 내용만 남기고, 여백 12%를 두고 가운데 정렬
    const flat = await sharp(img).ensureAlpha().toBuffer();
    let trimmed: Buffer;
    try { trimmed = await sharp(flat).trim({ background: '#ffffff00', threshold: 18 }).toBuffer(); } catch { trimmed = flat; }
    try { trimmed = await sharp(trimmed).trim({ background: '#ffffff', threshold: 18 }).toBuffer(); } catch { /* 그대로 */ }
    const inner = Math.round(SIZE * (1 - 2 * PAD));
    const logo = await sharp(trimmed).resize(inner, inner, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } }).toBuffer();
    base = sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0 } } })
      .composite([{ input: logo, gravity: 'center' }]);
  }
  let q = 85, out: Buffer;
  do { out = await base.clone().webp({ quality: q }).toBuffer(); q -= 12; } while (out.length > MAX_BYTES && q > 30);
  return out;
}

const result: Record<string, { kind: Kind | 'fallback'; hash?: string }> = {};
let errors = 0; // 예외(네트워크·변환 실패) 수: 하나라도 있으면 끝에서 종료 코드 1(실패를 삼키지 않음, 받은 아이콘은 저장된 상태)
for (const { t } of universe.stocks) {
  const out = new URL(`${t}.webp`, DIR);
  if (FORCE_FALLBACK.has(t)) {
    if (fs.existsSync(out)) fs.unlinkSync(out);
    result[t] = { kind: 'fallback' };
    continue;
  }
  if (!force && fs.existsSync(out)) continue;
  try {
    const raw = await fetchRaw(t);
    if (!raw || (await ink(raw)) < 0.01) {
      result[t] = { kind: 'fallback' };
      if (fs.existsSync(out)) fs.unlinkSync(out);
      continue;
    }
    const kind = await classify(raw);
    fs.writeFileSync(out, await render(raw, kind));
    result[t] = { kind, hash: crypto.createHash('sha1').update(raw).digest('hex').slice(0, 10) };
  } catch (e) {
    errors++;
    console.warn(`· ${t}: ${(e as Error).message}`);
  }
}

const count = (k: string) => Object.values(result).filter((r) => r.kind === k).length;
console.log(`icons: full ${count('full')} · trim ${count('trim')} · fallback ${count('fallback')} (${Object.entries(result).filter(([, r]) => r.kind === 'fallback').map(([t]) => t).join(' ')})`);
// 같은 원본을 쓰는 종목(운용사 로고 공유 또는 매칭 오류 의심)
const byHash = new Map<string, string[]>();
for (const [t, r] of Object.entries(result)) if (r.hash) byHash.set(r.hash, [...(byHash.get(r.hash) ?? []), t]);
const shared = [...byHash.values()].filter((g) => g.length > 1);
if (shared.length) console.log(`같은 로고: ${shared.map((g) => g.join(',')).join(' | ')}`);

if (sheetAt > 0) {
  const files = universe.stocks.map((s) => s.t).filter((t) => fs.existsSync(new URL(`${t}.webp`, DIR)));
  const cols = 16, cell = 84;
  const comp: sharp.OverlayOptions[] = [];
  for (let i = 0; i < files.length; i++) {
    const x = (i % cols) * cell, y = Math.floor(i / cols) * (cell + 14);
    // 실제 표시와 같게: 흰 둥근 사각형 위에 아이콘
    const mask = Buffer.from(`<svg width="64" height="64"><rect width="64" height="64" rx="14" ry="14" fill="#fff"/></svg>`);
    const icon = await sharp(mask).composite([{ input: fs.readFileSync(new URL(`${files[i]}.webp`, DIR)) }, { input: Buffer.from(`<svg width="64" height="64"><rect width="64" height="64" rx="14" ry="14"/></svg>`), blend: 'dest-in' }]).png().toBuffer();
    comp.push({ input: icon, left: x + 10, top: y + 6 });
    comp.push({ input: Buffer.from(`<svg width="${cell}" height="14"><text x="${cell / 2}" y="11" font-size="10" fill="#ccc" text-anchor="middle" font-family="sans-serif">${files[i]}</text></svg>`), left: x, top: y + 72 });
  }
  const rows = Math.ceil(files.length / cols);
  await sharp({ create: { width: cols * cell, height: rows * (cell + 14), channels: 3, background: '#0B0D10' } }).composite(comp).png().toFile(process.argv[sheetAt + 1]);
  console.log(`sheet: ${process.argv[sheetAt + 1]}`);
}

if (errors) {
  console.error(`! build-icons: ${errors}개 종목에서 오류`);
  process.exitCode = 1;
}
