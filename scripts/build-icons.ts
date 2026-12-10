// 종목 아이콘 수집: universe 전 종목 로고를 64×64 WebP로 public/icons/<티커>.webp에 저장한다.
//   node scripts/build-icons.ts              # 아이콘·기록이 없는 종목만(Actions는 신규 종목만 추가)
//   node scripts/build-icons.ts --refresh    # 받은 종목도 다시 조회, etag가 바뀐 것만 다시 받음
//   node scripts/build-icons.ts --force      # etag 무시하고 전부 다시 받음
//   --max <n>      한 번 실행에 API 조회 상한(기본 200, 크레딧 보호)
//   --sheet <png>  확인용 한 장 이미지(로컬 전용, 저장소에 넣지 않음)
// 소스: Logo.dev API(자체 보관용 공식 경로, docs: platform/self-hosting).
//   GET https://api.logo.dev/v2/brands/logo?domain=|ticker=  (Authorization: Bearer <비밀 키 sk_>)
//   → JSON { data: { url(임시 서명 다운로드 URL, 약 24시간), etag } } → url에 size·format을 붙여 내려받는다.
//   이미지 CDN(img.logo.dev)에서 받아 사본을 만드는 것은 fair use 위반이라 쓰지 않는다.
//   비밀 키는 환경 변수 LOGO_DEV_SECRET_KEY로만 읽는다(.env·GitHub Secrets). 없으면 내려받기를 건너뛴다.
// 비용(docs: platform/credits): 로고 조회 2크레딧, 같은 브랜드 도메인은 24시간에 한 번만 과금, 404(브랜드 없음)·202(색인 중)는 무료,
//   단 "브랜드는 있는데 로고 없음"(404)은 과금. 다운로드 URL 받기는 과금 없음·CDN 요청에도 안 셈.
//   Community 플랜: 월 $5(500크레딧 ≈ 로고 250회), 분당 100회, 동시 5개 → 요청 사이 700ms·순차 실행.
// etag: data/icon-etags.json(커밋). 로고 버전 식별자라 같으면 다시 받지 않는다(조회 자체는 크레딧을 쓴다).
// 출처 표기: 무료 플랜 상업 사이트는 "Logos provided by Logo.dev" 링크 필수(푸터, 아이콘이 하나라도 있으면 자동 표시).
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
const secret = process.env.LOGO_DEV_SECRET_KEY;
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const force = process.argv.includes('--force');
const refresh = force || process.argv.includes('--refresh');
const MAX_LOOKUPS = Number(arg('--max') ?? 200);
const sheetAt = process.argv.indexOf('--sheet');
const DIR = new URL('../public/icons/', import.meta.url);
const ETAGS = new URL('../data/icon-etags.json', import.meta.url);
const SIZE = 64, PAD = 0.12, MAX_BYTES = 6 * 1024;
const API = 'https://api.logo.dev/v2/brands/logo';
const GAP_MS = 700; // 분당 100회 한도 아래로

const universe = JSON.parse(fs.readFileSync(new URL('../data/universe.json', import.meta.url), 'utf8')) as { stocks: { t: string }[] };
const domains = JSON.parse(fs.readFileSync(new URL('../data/icon-domains.json', import.meta.url), 'utf8')) as Record<string, string>;
// 수동 지정: 로고 매칭이 확인되지 않은 종목은 대체 아이콘으로 고정(매일 갱신에도 유지)
const overrides = JSON.parse(fs.readFileSync(new URL('../data/icon-overrides.json', import.meta.url), 'utf8')) as { fallback: string[] };
const FORCE_FALLBACK = new Set(overrides.fallback);
fs.mkdirSync(DIR, { recursive: true });

/** 종목별 기록. etag가 있으면 그 버전을 받아 둔 것, status가 있으면 로고 없음(대체 아이콘) */
type Entry = { src: string; etag?: string; status?: 'not_found' | 'no_logo' | 'faint'; at: string };
const store = (fs.existsSync(ETAGS) ? JSON.parse(fs.readFileSync(ETAGS, 'utf8')) : {}) as { _note?: string; icons?: Record<string, Entry> };
const etags: Record<string, Entry> = store.icons ?? {};
const today = new Date().toISOString().slice(0, 10);

const srcOf = (t: string) => (domains[t] ? `domain=${domains[t]}` : `ticker=${t}`);

class OutOfCredits extends Error {}
type Lookup = { status: 'ok'; url: string; etag: string } | { status: 'not_found' | 'no_logo' | 'pending' };
let lookups = 0, lastAt = 0;
const seen = new Map<string, Promise<Lookup>>(); // 같은 도메인(운용사 로고 공유)은 실행당 1번만 조회

/** API 조회(크레딧 사용). 202(색인 중)는 Retry-After 뒤 재시도(무료, 최대 5분), 429는 RateLimit-Reset만큼 대기 */
function lookup(src: string): Promise<Lookup> {
  if (!seen.has(src)) seen.set(src, doLookup(src));
  return seen.get(src)!;
}
async function doLookup(src: string): Promise<Lookup> {
  const [k, v] = src.split('=');
  const url = `${API}?${k}=${encodeURIComponent(v)}`;
  const started = Date.now();
  for (let attempt = 0; ; attempt++) {
    const wait = lastAt + GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastAt = Date.now();
    lookups++;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(30_000) });
    if (r.status === 200) {
      const { data } = (await r.json()) as { data: { url: string; etag: string } };
      return { status: 'ok', url: data.url, etag: data.etag };
    }
    if (r.status === 404) {
      const body = (await r.json().catch(() => ({}))) as { data?: { status?: string } };
      // not_found = 브랜드 없음(무료). 그 밖의 404 = 브랜드는 있는데 로고 없음(과금)
      return { status: body.data?.status === 'not_found' ? 'not_found' : 'no_logo' };
    }
    if (r.status === 202) {
      if (Date.now() - started > 4.5 * 60_000 || attempt >= 6) return { status: 'pending' };
      await sleep((Number(r.headers.get('retry-after')) || 30) * 1000);
      continue;
    }
    if (r.status === 429 && attempt < 5) {
      const reset = Number(r.headers.get('ratelimit-reset'));
      await sleep(r.headers.get('ratelimit-remaining') === '0' && reset > 0 ? reset * 1000 : 5_000 * (attempt + 1));
      continue;
    }
    if (r.status === 402) throw new OutOfCredits('API 크레딧 부족(402)');
    if (r.status >= 500 && attempt < 2) { await sleep(3_000); continue; }
    // 오류 본문의 code만 남긴다(키·URL은 로그에 남기지 않음)
    const code = ((await r.json().catch(() => ({}))) as { error?: { code?: string } }).error?.code ?? '';
    throw new Error(`API ${r.status} ${code}`.trim());
  }
}

/** 임시 다운로드 URL에서 원본(128px PNG)을 받는다. URL 서명이 자격 증명이라 키를 보내지 않고, 로그에도 남기지 않는다 */
async function download(signed: string): Promise<Buffer> {
  const u = new URL(signed);
  u.searchParams.set('size', '128');
  u.searchParams.set('format', 'png');
  const r = await fetch(u, { signal: AbortSignal.timeout(30_000) });
  if (!r.ok || !r.headers.get('content-type')?.startsWith('image/')) throw new Error(`download ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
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
let skippedCap = 0, unchanged = 0;
const fallbackTo = (t: string, out: URL, status: NonNullable<Entry['status']>, src: string) => {
  result[t] = { kind: 'fallback' };
  if (fs.existsSync(out)) fs.unlinkSync(out);
  etags[t] = { src, status, at: today };
};
if (!secret) console.log('build-icons: LOGO_DEV_SECRET_KEY가 없어 로고 내려받기를 건너뜁니다(기존 아이콘 유지).');
for (const { t } of universe.stocks) {
  const out = new URL(`${t}.webp`, DIR);
  if (FORCE_FALLBACK.has(t)) {
    if (fs.existsSync(out)) fs.unlinkSync(out);
    result[t] = { kind: 'fallback' };
    continue;
  }
  if (!secret) continue;
  const src = srcOf(t);
  const prev = etags[t]?.src === src ? etags[t] : undefined; // 조회 기준(도메인·티커)이 바뀌면 기록 무시
  // 기본: 아이콘 파일도 로고 없음 기록도 없는 종목만. --refresh/--force: 전부
  if (!refresh && (fs.existsSync(out) || prev?.status)) continue;
  if (!seen.has(src) && lookups >= MAX_LOOKUPS) { skippedCap++; continue; }
  try {
    const hit = await lookup(src);
    if (hit.status === 'pending') { console.warn(`· ${t}: 색인 중(다음 실행에 다시)`); continue; }
    if (hit.status !== 'ok') { fallbackTo(t, out, hit.status, src); continue; }
    // etag가 같고 파일이 있으면 받지 않음(--force는 무시하고 받음)
    if (!force && prev?.etag === hit.etag && fs.existsSync(out)) { unchanged++; continue; }
    const raw = await download(hit.url);
    if ((await ink(raw)) < 0.01) { fallbackTo(t, out, 'faint', src); continue; }
    const kind = await classify(raw);
    fs.writeFileSync(out, await render(raw, kind));
    etags[t] = { src, etag: hit.etag, at: today };
    result[t] = { kind, hash: crypto.createHash('sha1').update(raw).digest('hex').slice(0, 10) };
  } catch (e) {
    if (e instanceof OutOfCredits) { console.error(`! ${e.message}: 남은 종목은 다음 달 크레딧 갱신 뒤에`); errors++; break; }
    errors++;
    console.warn(`· ${t}: ${(e as Error).message}`);
  }
}

// 기록 저장(종목 순 정렬, universe에서 빠진 종목도 남겨 둔다: 다시 상장되면 재사용)
const sorted = Object.fromEntries(Object.entries(etags).sort(([a], [b]) => a.localeCompare(b)));
const next = JSON.stringify({ _note: store._note ?? 'build-icons가 Logo.dev API로 받은 로고의 etag(같으면 다시 받지 않음). status = 로고 없음(not_found 브랜드 없음, no_logo 로고 없음, faint 흰 배경에서 안 보임 → 대체 아이콘)', icons: sorted }, null, 1) + '\n';
if (!fs.existsSync(ETAGS) || fs.readFileSync(ETAGS, 'utf8') !== next) fs.writeFileSync(ETAGS, next);
if (secret) console.log(`API 조회 ${lookups}회(상한 ${MAX_LOOKUPS})${skippedCap ? ` · 상한으로 건너뜀 ${skippedCap}개` : ''}${unchanged ? ` · etag 같아 유지 ${unchanged}개` : ''}`);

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
