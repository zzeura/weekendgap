// IndexNow 알림: 직전 배포와 비교해 내용이 바뀐 공개 한국어 주소를 한 번에 묶어 엔진마다 1회 POST. 바뀐 게 없으면 보내지 않는다.
//   npm run indexnow            → 운영 /indexnow.json(이번 배포)과 .cache/indexnow/last.json(직전에 보낸 배포)을 비교해 전송
//   npm run indexnow -- --dry   → 보낼 주소만 출력
// main 배포 뒤 GitHub Actions(.github/workflows/indexnow.yml)가 한 번 돌린다. 실패해도 종료 코드 0(로그만): 배포 실패로 처리하지 않는다.
// 엔드포인트(2026-12-11 확인): indexnow.org/searchengines.json이 가리키는 각 엔진의 공식 meta.json "api" 값
//   네이버 https://searchadvisor.naver.com/indexnow/meta.json → https://searchadvisor.naver.com/indexnow
//   빙     https://www.bing.com/indexnow/meta.json            → https://www.bing.com/indexnow
// 형식(indexnow.org/documentation): POST JSON { host, key, keyLocation, urlList }(한 번에 최대 10,000개), 200 = 받음, 202 = 키 확인 대기
// 키는 공개 값(src/config.ts INDEXNOW_KEY, 파일 public/{키}.txt)
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { SITE, INDEXNOW_KEY } from '../src/config.ts';

const ENDPOINTS = [
  ['naver', 'https://searchadvisor.naver.com/indexnow'],
  ['bing', 'https://www.bing.com/indexnow'],
] as const;
const DRY = process.argv.includes('--dry');
const LAST = '.cache/indexnow/last.json';
const UA = 'WeekendGap-IndexNow/1.0';

async function main(): Promise<void> {
  const want = (process.env.WANT_BUILD || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' })).trim().slice(0, 12);
  // 배포 직후엔 새 정적 파일이 엣지에 아직 없어 404일 수 있다(2026-12-11 첫 실행에서 확인) → 30초 간격 최대 4번
  let r = await fetch(`${SITE}/indexnow.json`, { headers: { cookie: 'wg_internal=1', 'user-agent': UA }, signal: AbortSignal.timeout(20_000) });
  for (let i = 0; i < 3 && r.status === 404; i++) {
    await new Promise((f) => setTimeout(f, 30_000));
    r = await fetch(`${SITE}/indexnow.json?t=${Date.now()}`, { headers: { cookie: 'wg_internal=1', 'user-agent': UA }, signal: AbortSignal.timeout(20_000) });
  }
  if (!r.ok) { console.log(`indexnow: ${SITE}/indexnow.json ${r.status} → 보내지 않음`); return; }
  const next = (await r.json()) as Record<string, string>;
  const live = (await fetch(`${SITE}/ko`, { method: 'HEAD', headers: { cookie: 'wg_internal=1', 'user-agent': UA }, signal: AbortSignal.timeout(20_000) })).headers.get('x-wg-build') ?? '';
  if (!live.startsWith(want)) { console.log(`indexnow: 운영 빌드 ${live || '없음'} ≠ ${want} → 보내지 않음(배포 확인 뒤 다시)`); return; }
  const prev = fs.existsSync(LAST) ? (JSON.parse(fs.readFileSync(LAST, 'utf8')) as Record<string, string>) : null;
  const urls = Object.keys(next).filter((u) => !prev || prev[u] !== next[u]).sort();
  console.log(`indexnow: 공개 한국어 ${Object.keys(next).length}쪽, 직전 기록 ${prev ? `${Object.keys(prev).length}쪽` : '없음(첫 실행: 전체)'} → 바뀐 주소 ${urls.length}개`);
  for (const u of urls.slice(0, 20)) console.log(`  ${u}`);
  if (urls.length > 20) console.log(`  … 외 ${urls.length - 20}개`);
  const save = () => { fs.mkdirSync('.cache/indexnow', { recursive: true }); fs.writeFileSync(LAST, JSON.stringify(next)); };
  if (!urls.length) { save(); console.log('indexnow: 바뀐 주소 없음 → 보내지 않음'); return; }
  if (DRY) { console.log('indexnow: --dry → 보내지 않음'); return; }
  const host = new URL(SITE).host;
  const body = JSON.stringify({ host, key: INDEXNOW_KEY, keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`, urlList: urls.slice(0, 10_000) });
  let ok = 0;
  for (const [name, ep] of ENDPOINTS) {
    try {
      const res = await fetch(ep, { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8', 'user-agent': UA }, body, signal: AbortSignal.timeout(20_000) });
      const txt = (await res.text()).slice(0, 200).replace(/\s+/g, ' ');
      console.log(`indexnow: ${name} ${ep} → ${res.status}${txt ? ` ${txt}` : ''}`);
      if (res.status === 200 || res.status === 202) ok++;
    } catch (e) {
      console.log(`indexnow: ${name} ${ep} → 실패 ${(e as Error).message}`);
    }
  }
  // 한 곳이라도 받았으면 이번 목록을 기준으로 저장(IndexNow는 참여 엔진끼리 공유). 모두 실패면 다음 실행 때 다시 보낸다
  if (ok) save();
}

main().catch((e) => console.log(`indexnow: 오류 ${(e as Error).message} → 건너뜀`)).finally(() => process.exit(0));
