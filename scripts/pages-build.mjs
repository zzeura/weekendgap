// Cloudflare Pages 빌드 명령(npm run build:pages).
// 1) universe 갱신: Deploy Hook으로 불렸을 때 새 상장 종목을 바로 반영한다.
//    실패(1)·급감(2)이면 커밋된 data/universe.json으로 계속, Binance 차단(3)은 부분 갱신 그대로 사용.
// 2) 스냅샷(실패해도 이전 값 유지) 3) astro build 4) 성능 예산 검사(초과 시 빌드 실패)
import { spawnSync } from 'node:child_process';

const run = (cmd, args) => spawnSync(cmd, args, { stdio: 'inherit' }).status ?? 1;

const u = run('node', ['scripts/build-universe.ts']);
if (u === 1 || u === 2) {
  console.warn(`! build-universe 종료 코드 ${u} → 커밋된 universe로 빌드합니다`);
  run('git', ['checkout', '--', 'data/universe.json', 'data/retired.json', 'data/dexes.json']);
}
run('node', ['scripts/build-snapshot.ts']);
const b = run('npx', ['astro', 'build']);
if (b !== 0) process.exit(b);
process.exit(run('node', ['scripts/check-budget.mjs']));
