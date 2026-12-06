// .env 읽기(의존성 없이). 이미 설정된 환경 변수가 우선한다.
import fs from 'node:fs';

export function loadEnv() {
  try {
    for (const line of fs.readFileSync(new URL('../../.env', import.meta.url), 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?([^"\n]*)"?\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  } catch { /* .env 없음 */ }
}
