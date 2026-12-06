// 2단계 검색 인덱스(data/all-symbols.json): 미국·한국 상장 종목 전체. 첫 입력 때 지연 로드한다.
//   node scripts/build-all-symbols.ts
// 종료 코드: 0 성공 · 1 소스 호출 실패 · 2 목록 급감(20% 초과) → 파일을 쓰지 않는다.
//
// 소스
//  - 미국: SEC company_tickers_exchange.json (User-Agent 필수). Nasdaq/NYSE/CBOE/TXSE만, OTC 제외.
//    SEC 목록에서 사라진 티커는 다음 실행 때 자연히 빠진다(매번 전체를 새로 만든다).
//  - 한국: KRX KIND 상장법인목록(키 없음, 현재 상장사만, 코스피·코스닥) = 상장 여부의 기준.
//    DART_API_KEY가 있으면 DART corpCode.xml에서 영문명을 붙인다.
//    DART corpCode는 공시 대상 "법인" 목록이라 상장폐지 뒤에도 stock_code가 남을 수 있다.
//    (키가 없어 이번 작업에서 실데이터로 확인하지 못했다. README 참고) 어느 쪽이든 안전하도록
//    한국 종목은 항상 KIND 상장 목록과의 교집합만 남긴다 → DART에 남은 상폐 종목은 걸러진다.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { fetchRetry, getJson, SEC_UA } from './lib/net.ts';

const DATA = new URL('../data/', import.meta.url);
const OUT = new URL('all-symbols.json', DATA);
const GZIP_BUDGET = 150 * 1024;

// .env 읽기(의존성 없이)
try {
  for (const line of fs.readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
} catch { /* .env 없음 */ }

const namesKo = JSON.parse(fs.readFileSync(new URL('names.ko.json', DATA), 'utf8')) as Record<string, string>;

function prettyName(s: string): string {
  let n = s.trim();
  if (n === n.toUpperCase()) n = n.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
  n = n.replace(/\s*\/\s*[A-Za-z]{2,4}\s*\/?$/, '').replace(/\s*&\s*$/, '');
  return n.replace(/,?\s+(Inc\.?|Corp\.?|Corporation|Co\.?|Ltd\.?|Limited|Holdings?|N\.?V\.?|S\.?A\.?|plc)$/i, '').trim();
}

/** 압축 형식: [티커, 한글명, 영문명, 시장]. 빈 이름은 '' */
type Row = [string, string, string, 'US' | 'KR'];

async function us(): Promise<Row[]> {
  const r = await getJson<{ data: [number, string, string, string | null][] }>(
    'https://www.sec.gov/files/company_tickers_exchange.json', { headers: { 'User-Agent': SEC_UA } });
  const LISTED = new Set(['Nasdaq', 'NYSE', 'CBOE', 'TXSE']);
  const seen = new Set<string>();
  const rows: Row[] = [];
  for (const [, name, ticker, ex] of r.data) {
    // 우선주(BAC-PL 등)·특수 클래스 제외, 클래스주(BRK.B)는 유지
    if (!ex || !LISTED.has(ex) || !/^[A-Z]{1,5}(\.[A-Z])?$/.test(ticker) || seen.has(ticker)) continue;
    seen.add(ticker);
    rows.push([ticker, namesKo[ticker] ?? '', prettyName(name), 'US']);
  }
  return rows;
}

/** KRX KIND 상장법인목록(EUC-KR HTML 표) → { 종목코드: 회사명 } */
async function kindListed(): Promise<Map<string, string>> {
  const buf = Buffer.from(await (await fetchRetry('https://kind.krx.co.kr/corpgeneral/corpList.do?method=download&searchType=13')).arrayBuffer());
  const html = new TextDecoder('euc-kr').decode(buf);
  const map = new Map<string, string>();
  for (const tr of html.split(/<tr>/i).slice(2)) {
    const td = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1].replace(/<[^>]+>/g, '').trim());
    const [name, market, code] = td;
    if (!name || !/^[0-9A-Z]{6}$/.test(code ?? '')) continue;
    if (market !== '유가' && market !== '유가증권' && market !== '코스닥') continue; // 코넥스 제외
    map.set(code, name);
  }
  return map;
}

/** DART corpCode.xml(zip) → { 종목코드: 영문명 } */
async function dartEnglish(key: string): Promise<Map<string, string>> {
  const zip = Buffer.from(await (await fetchRetry(`https://opendart.fss.or.kr/api/corpCode.xml?crtfc_key=${encodeURIComponent(key)}`)).arrayBuffer());
  // zip 안의 단일 파일(CORPCODE.xml)을 의존성 없이 푼다: 로컬 파일 헤더 → deflate 데이터
  if (zip.readUInt32LE(0) !== 0x04034b50) throw new Error(`DART 응답이 zip이 아님: ${zip.subarray(0, 200).toString()}`);
  const method = zip.readUInt16LE(8), nameLen = zip.readUInt16LE(26), extraLen = zip.readUInt16LE(28);
  let size = zip.readUInt32LE(18);
  const start = 30 + nameLen + extraLen;
  if (size === 0) { // 데이터 디스크립터 사용 시 중앙 디렉터리에서 크기를 읽는다
    const cd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    size = zip.readUInt32LE(cd + 20);
  }
  const raw = zip.subarray(start, start + size);
  const xml = (method === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8');
  const map = new Map<string, string>();
  for (const m of xml.matchAll(/<list>([\s\S]*?)<\/list>/g)) {
    const code = m[1].match(/<stock_code>\s*([0-9A-Z]{6})\s*<\/stock_code>/)?.[1];
    const en = m[1].match(/<corp_eng_name>([^<]*)<\/corp_eng_name>/)?.[1]?.trim();
    if (code && en) map.set(code, en);
  }
  return map;
}

async function kr(): Promise<{ rows: Row[]; dart: boolean; dartOnlyDelisted: number }> {
  const listed = await kindListed();
  if (listed.size < 2000) throw new Error(`KIND 상장 목록이 너무 작음: ${listed.size}`);
  const key = process.env.DART_API_KEY;
  let en = new Map<string, string>();
  let dartOnlyDelisted = 0;
  if (key) {
    en = await dartEnglish(key);
    // 근거 기록: DART에는 stock_code가 있는데 KIND 상장 목록에 없는 코드 수(= 상폐 등으로 남은 코드)
    dartOnlyDelisted = [...en.keys()].filter((c) => !listed.has(c)).length;
  }
  const rows: Row[] = [...listed].map(([code, name]) => [code, name, prettyName(en.get(code) ?? ''), 'KR']);
  return { rows, dart: !!key, dartOnlyDelisted };
}

async function main() {
  const prev: Row[] = (() => { try { return JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { return []; } })();
  const u = await us();
  const k = await kr();
  if (u.length < 4000) throw new Error(`SEC 목록이 너무 작음: ${u.length}`);
  const rows = [...u, ...k.rows];

  const prevValid = Array.isArray(prev[0]) ? prev.length : 0; // 목업(객체 형식)은 비교 대상 아님
  if (prevValid && rows.length < prevValid * 0.8) {
    console.error(`✗ 전체 종목 급감: ${prevValid} → ${rows.length}. 파일을 쓰지 않습니다.`);
    process.exit(2);
  }
  const json = JSON.stringify(rows);
  const gz = zlib.gzipSync(json, { level: 9 }).length;
  if (gz > GZIP_BUDGET) throw new Error(`all-symbols gzip ${(gz / 1024).toFixed(0)}KB > 150KB`);
  fs.writeFileSync(OUT, json);
  console.log(`all-symbols: US ${u.length} · KR ${k.rows.length} (영문명 ${k.dart ? 'DART' : '없음: DART_API_KEY 미설정'}${k.dart ? ` · DART에만 남은 상폐 코드 ${k.dartOnlyDelisted}개 제외` : ''}) · gzip ${(gz / 1024).toFixed(0)}KB`);
}

main().catch((e) => { console.error('✗ build-all-symbols 실패:', e?.message ?? e); process.exit(1); });
