// 빌드 시점: public/icons/<티커>.webp가 있는 종목 집합.
// 번들된 코드의 import.meta.url은 빌드 산출 위치를 가리키므로 프로젝트 루트(cwd) 기준으로 찾는다.
import fs from 'node:fs';
import path from 'node:path';

let set: Set<string> | null = null;
function load(): Set<string> {
  if (!set) {
    try {
      set = new Set(fs.readdirSync(path.join(process.cwd(), 'public', 'icons')).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5)));
    } catch {
      set = new Set();
    }
  }
  return set;
}
export const hasIcon = (t: string) => load().has(t);
export const iconCount = () => load().size;
