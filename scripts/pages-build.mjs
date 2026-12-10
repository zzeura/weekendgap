// Cloudflare Pages 빌드 명령(npm run build:pages).
// 1) universe 갱신: Deploy Hook으로 불렸을 때 새 상장 종목을 바로 반영한다.
//    실패(1)·급감(2)이면 커밋된 data/universe.json으로 계속, Binance 차단(3)은 부분 갱신 그대로 사용.
// 2) 스냅샷(실패해도 이전 값 유지) 3) astro build 4) 성능 예산 검사(초과 시 빌드 실패)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { writeManifest } from './lib/indexnow-manifest.mjs';

const run = (cmd, args) => spawnSync(cmd, args, { stdio: 'inherit' }).status ?? 1;

// WG_SKIP_REFRESH=1: 로컬 확인용. 거래소 REST(universe·스냅샷 갱신)를 부르지 않고 커밋된 데이터로만 빌드한다(바이낸스 반복 호출 방지)
if (process.env.WG_SKIP_REFRESH !== '1') {
  const u = run('node', ['scripts/build-universe.ts']);
  if (u === 1 || u === 2) {
    console.warn(`! build-universe 종료 코드 ${u} → 커밋된 universe로 빌드합니다`);
    run('git', ['checkout', '--', 'data/universe.json', 'data/retired.json', 'data/dexes.json']);
  }
  run('node', ['scripts/build-snapshot.ts']);
}
// 배포마다 다른 빌드 ID → Functions 미들웨어의 엣지 캐시 키(새 배포 직후 옛 HTML이 나가지 않게)
const id = `${(process.env.CF_PAGES_COMMIT_SHA || 'local').slice(0, 12)}-${Date.now().toString(36)}`;
fs.writeFileSync('functions/_build.ts', `// 빌드 ID: scripts/pages-build.mjs가 배포마다 덮어쓴다(미들웨어 캐시 키). 로컬 기본값은 'dev'\nexport const BUILD_ID = '${id}';\n`);
const b = run('npx', ['astro', 'build']);
if (b !== 0) process.exit(b);
// IndexNow 내용 목록(dist/indexnow.json): 배포 뒤 scripts/indexnow.ts가 직전 배포 목록과 비교한다
console.log(`indexnow.json: 공개 한국어 ${writeManifest('dist')}쪽`);
// 종목별 공유 미리보기 이미지(dist/og). 종목 페이지 og:image가 가리키므로 실패하면 빌드 실패
const og = run('node', ['scripts/build-og.ts']);
if (og !== 0) process.exit(og);
process.exit(run('node', ['scripts/check-budget.mjs']));
