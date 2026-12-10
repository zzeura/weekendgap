// 스크립트 문법 검사(CI): 실제 Node 버전(.nvmrc)으로 스냅샷·종목 목록 생성 스크립트와 그 스크립트가 불러오는 저장소 안 .ts/.mjs 파일을
// 모두 `node --check`(Node 타입 제거 방식: 매개변수 속성·enum 같은 TS 전용 문법이면 실패)하고, 확장자 없는 상대 경로 import(ESM에서 못 찾음)를 잡는다.
// 실행은 하지 않는다(거래소 호출 없음). 타입 검사는 tsc(npm run typecheck)가 따로 한다.
//   node scripts/check-node-syntax.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ENTRIES = fs.readdirSync('scripts').filter((f) => /^(build-|check-|official-|indexnow|compare-).*\.(ts|mjs)$/.test(f)).map((f) => path.join('scripts', f));
const seen = new Set(), errs = [];
const IMPORT = /(?:^|\n)\s*(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
function visit(f) {
  if (seen.has(f)) return;
  seen.add(f);
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(IMPORT)) {
    if (/^\s*(import|export)\s+type\s/.test(m[0])) continue; // 타입만 불러오는 줄은 Node가 지운다
    const s = m[1] ?? m[2];
    if (!s.startsWith('.')) continue;
    const p = path.normalize(path.join(path.dirname(f), s));
    if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { errs.push(`${f}: import '${s}' — 파일이 없음(Node ESM은 확장자까지 적어야 함)`); continue; }
    if (/\.(ts|mjs|js)$/.test(p)) visit(p);
  }
}
ENTRIES.forEach(visit);
for (const f of seen) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) errs.push(`${f}: ${(r.stderr || r.stdout).split('\n').filter((l) => /Error|\^/.test(l)).slice(0, 2).join(' ')}`);
}
console.log(`node ${process.version}: 스크립트 ${ENTRIES.length}개 + 불러오는 파일 → ${seen.size}개 검사`);
if (errs.length) { console.error(errs.map((e) => `✗ ${e}`).join('\n')); process.exit(1); }
console.log('✓ 문법·import 경로 문제 없음');
