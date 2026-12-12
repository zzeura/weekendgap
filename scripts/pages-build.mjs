// Cloudflare Pages 빌드 명령(npm run build:pages).
// 1) universe 갱신: Deploy Hook으로 불렸을 때 새 상장 종목을 바로 반영한다.
//    실패(1)·급감(2)이면 빌드 실패(옛 목록으로 배포하지 않음, 2026-12-11부터). Binance 차단(3)은 정한 부분 갱신(이전 Binance 목록 유지) → 로그·관리 화면에 남김.
// 2) 스냅샷: 실패하면 빌드 실패(옛 스냅샷으로 배포하지 않음) 3) astro build 4) 성능 예산 검사(초과 시 빌드 실패)
// 빌드 상태는 dist/admin/build-status.json(관리 화면 "데이터 상태")에 남긴다
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { writeManifest } from './lib/indexnow-manifest.mjs';
import { closesAround } from '../src/lib/mac-base.ts';

const run = (cmd, args) => spawnSync(cmd, args, { stdio: 'inherit' }).status ?? 1;

/** 관리 화면 "데이터 상태"용(dist/admin/build-status.json, Access 뒤): 종목 목록 기준일·스냅샷 시각·바이낸스 목록 확인 시각·맥 기준가 계산·마지막 자동 갱신 결과·이번 빌드의 부분 갱신 */
function writeStatus(st) {
  const rd = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const snap = rd('data/snapshot.json');
  const git = (args) => { const r = spawnSync('git', args, { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() || null : null; };
  const out = {
    ...st,
    universeDate: git(['log', '-1', '--format=%cs', '--', 'data/universe.json']), // 얕은 클론이면 null
    snapshotTs: snap?.ts ?? null,
    bnChecked: rd('data/universe.json')?.bnChecked ?? null, // 바이낸스 목록 마지막 확인(맥 예약 작업 scripts/mac-refresh.sh가 갱신)
    refresh: rd('data/refresh-status.json'), // refresh-symbols 워크플로가 매번 커밋(성공·부분 갱신 기록)
    // 맥 예약 작업의 기준가 계산(scripts/mac-base.ts → data/mac-base.json): 시장별 마지막 마감·종목 수
    macBase: Object.fromEntries(Object.entries(rd('data/mac-base.json') ?? {}).map(([k, v]) => [k, { close: v.close, date: v.date, n: v.n, at: v.at }])),
    macUsCloses: closesAround('US', Date.now()), // 경고 색 판단용(관리 화면이 market.ts를 싣지 않게)
  };
  fs.mkdirSync('dist/admin', { recursive: true });
  fs.writeFileSync('dist/admin/build-status.json', JSON.stringify(out));
}

// WG_SKIP_REFRESH=1: 로컬 확인용. 거래소 REST(universe·스냅샷 갱신)를 부르지 않고 커밋된 데이터로만 빌드한다(바이낸스 반복 호출 방지)
const status = { at: new Date().toISOString(), mode: process.env.WG_SKIP_REFRESH === '1' ? 'skip' : 'run', universe: null, snapshot: null, partial: [] };
if (process.env.WG_SKIP_REFRESH !== '1') {
  const u = run('node', ['scripts/build-universe.ts']);
  status.universe = u;
  if (u === 1 || u === 2) {
    console.error(`✗ build-universe 종료 코드 ${u}(1=소스 실패, 2=20% 넘게 감소) → 옛 종목 목록으로 배포하지 않고 빌드를 멈춥니다`);
    process.exit(1);
  }
  if (u === 3) { console.warn('! build-universe 부분 갱신(3): Binance에 닿지 못해 이전 Binance 목록 유지'); status.partial.push('universe:binance'); }
  const sn = run('node', ['scripts/build-snapshot.ts']);
  status.snapshot = sn;
  if (sn !== 0) { console.error('✗ build-snapshot 실패 → 옛 스냅샷으로 배포하지 않고 빌드를 멈춥니다'); process.exit(1); }
}
// 배포마다 다른 빌드 ID → Functions 미들웨어의 엣지 캐시 키(새 배포 직후 옛 HTML이 나가지 않게), 응답 헤더 x-wg-build(scripts/wait-deploy.sh),
// 그리고 같은 값을 WG_BUILD로 astro build에 넘겨 HTML(meta wg-build)·/version.txt에 심는다(오래 열어 둔 탭이 새 배포를 알아챔, src/lib/build.ts).
// Cloudflare Pages 빌드(CF_PAGES=1)에서만 쓴다: 로컬 빌드가 커밋된 파일을 바꾸면 미커밋 변경이 남아 맥 예약 작업(mac-refresh.sh)이 그날 일을 건너뛴다
if (process.env.CF_PAGES === '1') {
  const id = `${(process.env.CF_PAGES_COMMIT_SHA || 'local').slice(0, 12)}-${Date.now().toString(36)}`;
  process.env.WG_BUILD = id; // 아래 astro build(자식 프로세스)가 물려받는다
  fs.writeFileSync('functions/_build.ts', `// 빌드 ID: scripts/pages-build.mjs가 배포마다 덮어쓴다(미들웨어 캐시 키). 로컬 기본값은 'dev'\nexport const BUILD_ID = '${id}';\n`);
}
const b = run('npx', ['astro', 'build']);
if (b !== 0) process.exit(b);
writeStatus(status);
// IndexNow 내용 목록(dist/indexnow.json): 배포 뒤 scripts/indexnow.ts가 직전 배포 목록과 비교한다
console.log(`indexnow.json: 공개 한국어 ${writeManifest('dist')}쪽`);
// 종목별 공유 미리보기 이미지(dist/og). 종목 페이지 og:image가 가리키므로 실패하면 빌드 실패
const og = run('node', ['scripts/build-og.ts']);
if (og !== 0) process.exit(og);
process.exit(run('node', ['scripts/check-budget.mjs']));
