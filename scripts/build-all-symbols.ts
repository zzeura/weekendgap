// 2단계 검색 인덱스(data/all-symbols.json): 미국·한국 상장 종목 전체. 첫 입력 때 지연 로드한다.
//   node scripts/build-all-symbols.ts
// 종료 코드: 0 성공 · 1 소스 호출 실패 · 2 목록 급감(20% 초과) → 파일을 쓰지 않는다.
//
// 소스
//  - 미국: SEC company_tickers_exchange.json (User-Agent 필수). Nasdaq/NYSE/CBOE/TXSE만, OTC 제외.
//    SEC 목록에서 사라진 티커는 다음 실행 때 자연히 빠진다(매번 전체를 새로 만든다).
//  - 한국: OpenDART 고유번호 파일 + 기업개황 corp_cls(Y·K)로 현재 상장사만(아래 kr() 참고). KIND는 쓰지 않는다.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { fetchRead, getJson, SEC_UA } from './lib/net.ts';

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
    'https://www.sec.gov/files/company_tickers_exchange.json', { headers: { 'User-Agent': SEC_UA } }, { timeoutMs: 90_000 });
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

// ── 한국: OpenDART만 사용(KIND 의존 제거, 2026-12). 이름·종목코드만 쓰고 가격은 쓰지 않는다. 출처: 금융감독원 OpenDART
//  1) corpCode.xml(고유번호 파일): 고유번호·정식 회사명·영문명·종목코드
//  2) 종목코드가 있는 회사마다 company.json(기업개황)의 corp_cls로 현재 상장 시장 확인: Y=유가증권, K=코스닥만 남긴다(N 코넥스·E 기타 제외)
//     corpCode에는 상장폐지 뒤에도 종목코드가 남을 수 있어 2)로 거른다.
//  키: 환경변수 DART_API_KEY(로컬 .env, GitHub Secrets). 키는 로그·오류 메시지에 남기지 않는다(redact).
//  하루 호출 한도(20,000) 안: corpCode 1회 + 상장사 수(약 2,800)회.
const redact = (e: unknown, key: string) => String((e as Error)?.message ?? e).split(key).join('***').replace(/crtfc_key=[^&\s]+/g, 'crtfc_key=***');

async function dartCorpCodes(key: string): Promise<{ code: string; corp: string; name: string; en: string }[]> {
  // 고유번호 파일은 수 MB zip: 해외(GitHub Actions 미국 러너)에서는 받는 데 30초가 넘을 수 있어 본문까지 2분, 2회(최대 약 4분)
  const t0 = Date.now();
  const zip = Buffer.from(await fetchRead(`https://opendart.fss.or.kr/api/corpCode.xml?crtfc_key=${encodeURIComponent(key)}`, (r) => r.arrayBuffer(), {}, { tries: 2, timeoutMs: 120_000 }));
  console.log(`DART corpCode.xml: ${(zip.length / 1e6).toFixed(1)}MB, ${((Date.now() - t0) / 1000).toFixed(1)}초`);
  // zip 안의 단일 파일(CORPCODE.xml)을 의존성 없이 푼다
  if (zip.readUInt32LE(0) !== 0x04034b50) throw new Error(`DART 응답이 zip이 아님(키·한도 확인): ${zip.subarray(0, 120).toString().replace(/[^\x20-\x7e가-힣]/g, '')}`);
  const method = zip.readUInt16LE(8), nameLen = zip.readUInt16LE(26), extraLen = zip.readUInt16LE(28);
  let size = zip.readUInt32LE(18);
  const start = 30 + nameLen + extraLen;
  if (size === 0) { const cd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])); size = zip.readUInt32LE(cd + 20); }
  const raw = zip.subarray(start, start + size);
  const xml = (method === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8');
  const out: { code: string; corp: string; name: string; en: string }[] = [];
  for (const m of xml.matchAll(/<list>([\s\S]*?)<\/list>/g)) {
    const code = m[1].match(/<stock_code>\s*([0-9A-Z]{6})\s*<\/stock_code>/)?.[1];
    if (!code) continue;
    out.push({
      code,
      corp: m[1].match(/<corp_code>\s*(\d{8})\s*<\/corp_code>/)?.[1] ?? '',
      name: m[1].match(/<corp_name>([^<]*)<\/corp_name>/)?.[1]?.trim() ?? '',
      en: m[1].match(/<corp_eng_name>([^<]*)<\/corp_eng_name>/)?.[1]?.trim() ?? '',
    });
  }
  return out;
}

async function kr(): Promise<{ rows: Row[]; dropped: number }> {
  const key = process.env.DART_API_KEY;
  if (!key) throw new Error('DART_API_KEY가 없습니다(.env 또는 GitHub Secrets). 한국 목록은 OpenDART만 사용합니다');
  try {
    const all = await dartCorpCodes(key);
    if (all.length < 2000) throw new Error(`DART 종목코드 보유 회사가 너무 적음: ${all.length}`);
    const rows: Row[] = [];
    let i = 0, done = 0, dropped = 0, errs = 0, stop: Error | null = null;
    const t0 = Date.now();
    // 상장사 수(약 2,800)만큼 부르므로 전체에 제한 시간을 둔다(2026-12-11 GitHub 미국 러너: 고유번호 파일은 6.6초에 받았지만 이 반복이
    // 20분 넘게 끝나지 않아 작업이 취소됨 — 요청당 30초×3회라 느린 응답이 이어지면 끝이 없었다). 넘으면 'timeout' 오류 → 아래 main이
    // 이전 한국 목록을 유지한 부분 갱신(종료 코드 3)으로 끝낸다. 요청당 10초·2회, 진행 상황은 500회마다 한 줄
    const budget = Number(process.env.DART_BUDGET_MS) || 6 * 60_000;
    const worker = async () => {
      while (!stop && i < all.length) {
        const c = all[i++];
        const j = await getJson<{ status: string; corp_cls?: string }>(`https://opendart.fss.or.kr/api/company.json?crtfc_key=${encodeURIComponent(key)}&corp_code=${c.corp}`, {}, { tries: 2, timeoutMs: 10_000 }).catch(() => { errs++; return null; });
        done++;
        if (j?.status === '020') { stop = new Error('DART 일일 호출 한도 초과'); break; }
        if (j?.status === '000' && (j.corp_cls === 'Y' || j.corp_cls === 'K')) rows.push([c.code, c.name, prettyName(c.en), 'KR']);
        else dropped++;
        const ms = Date.now() - t0;
        if (done % 500 === 0) console.log(`DART company.json 진행: ${done}/${all.length}, ${(ms / 1000).toFixed(0)}초, 오류 ${errs}`);
        // 제한 시간 초과, 또는 100회 뒤 이 속도로는 제한 시간 안에 못 끝남(예상 시간이 제한의 1.5배 초과), 또는 오류 5% 초과 → 바로 멈춤
        if (ms > budget) stop = new Error(`DART 기업개황 조회 제한 시간(${budget / 1000}초) 초과 timeout: ${done}/${all.length}`);
        else if (done >= 100 && (ms / done) * all.length > budget * 1.5) stop = new Error(`DART 기업개황 조회가 너무 느림 timeout: ${done}회 ${(ms / 1000).toFixed(0)}초 → 예상 ${((ms / done) * all.length / 60_000).toFixed(0)}분`);
        else if (done >= 100 && errs > done * 0.05) stop = new Error(`DART 기업개황 조회 오류가 많음(fetch failed): ${errs}/${done}`);
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    if (stop) throw stop;
    console.log(`DART company.json: ${all.length}회, ${((Date.now() - t0) / 1000).toFixed(0)}초, 오류 ${errs}`);
    if (errs > all.length * 0.05) throw new Error(`DART 기업개황 조회 오류가 많음: ${errs}/${all.length}`);
    rows.sort((a, z) => a[0].localeCompare(z[0]));
    return { rows, dropped };
  } catch (e) {
    throw new Error(redact(e, key));
  }
}

async function main() {
  const prev: Row[] = (() => { try { return JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { return []; } })();
  const u = await us();
  // DART에 닿지 못하면(해외 IP인 GitHub Actions에서 고유번호 파일이 2분×2회 안에 안 받아짐, 2026-12-10 — 또는 기업개황 조회가 제한 시간을 넘김, 2026-12-11) 이전 한국 목록을 그대로 쓰고
  // 미국만 갱신한 뒤 종료 코드 3(부분 갱신, Binance 접근 불가와 같은 처리). 키가 없거나 한도 초과는 지금처럼 실패(1)
  let partial = false;
  const k = await kr().catch((e: Error) => {
    const prevKr = prev.filter((r) => Array.isArray(r) && r[3] === 'KR');
    const net = /timeout|aborted|fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|socket/i.test(e.message);
    if (!net || prevKr.length < 2000) throw e;
    console.warn(`! DART 접근 불가(${e.message}) → 이전 한국 목록 ${prevKr.length}개 유지, 미국만 갱신`);
    partial = true;
    return { rows: prevKr, dropped: 0 };
  });
  if (u.length < 4000) throw new Error(`SEC 목록이 너무 작음: ${u.length}`);
  if (k.rows.length < 2000) throw new Error(`한국 상장사가 너무 적음: ${k.rows.length}`);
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
  if (partial) { console.log(`all-symbols(부분 갱신): US ${u.length} · KR ${k.rows.length}(이전 목록) · gzip ${(gz / 1024).toFixed(0)}KB`); process.exit(3); }
  console.log(`all-symbols: US ${u.length} · KR ${k.rows.length}(OpenDART, 종목코드는 있으나 유가·코스닥이 아닌 ${k.dropped}개 제외) · gzip ${(gz / 1024).toFixed(0)}KB`);
}

main().catch((e) => { console.error('✗ build-all-symbols 실패:', e?.message ?? e); process.exit(1); });
