// OpenDART 전환 점검: 새 all-symbols(한국)와 git에 커밋된 이전 목록(KIND 기반)을 비교해 누락·추가·이름 차이를 출력한다.
//   node scripts/build-all-symbols.ts && node scripts/compare-kr-names.ts
import fs from 'node:fs';
import { execSync } from 'node:child_process';
type Row = [string, string, string, string];
const cur = (JSON.parse(fs.readFileSync(new URL('../data/all-symbols.json', import.meta.url), 'utf8')) as Row[]).filter((r) => r[3] === 'KR');
const old = (JSON.parse(execSync('git show HEAD:data/all-symbols.json', { maxBuffer: 1 << 26 }).toString()) as Row[]).filter((r) => r[3] === 'KR');
const a = new Map(old.map((r) => [r[0], r[1]])), b = new Map(cur.map((r) => [r[0], r[1]]));
const gone = [...a].filter(([c]) => !b.has(c)), added = [...b].filter(([c]) => !a.has(c));
const diff = [...b].filter(([c, n]) => a.has(c) && a.get(c) !== n);
console.log(`이전 ${a.size} → OpenDART ${b.size}`);
console.log(`누락 ${gone.length}: ${gone.slice(0, 40).map(([c, n]) => `${c} ${n}`).join(', ')}`);
console.log(`추가 ${added.length}: ${added.slice(0, 40).map(([c, n]) => `${c} ${n}`).join(', ')}`);
console.log(`이름 다름 ${diff.length}: ${diff.slice(0, 40).map(([c, n]) => `${c} ${a.get(c)}→${n}`).join(', ')}`);
// universe 한국 매핑(코드)이 새 목록에 있는지
const u = JSON.parse(fs.readFileSync(new URL('../data/universe.json', import.meta.url), 'utf8')) as { stocks: { t: string; code?: string; kind: string }[] };
for (const s of u.stocks) if (s.code && s.kind === 'stock' && !b.has(s.code)) console.log(`! universe ${s.t}(${s.code})가 OpenDART 상장 목록에 없음`);
