// late.ts(새 배포 확인)의 "5분 넘게 숨김" 기준이 store.ts HIDDEN_CLOSE_MS(소켓을 닫는 기준)와 같은 값인지.
// late.ts는 첫 화면 묶음을 쪼개지 않으려고 store를 import하지 않고 값을 따로 둔다 → 한쪽만 바뀌지 않게 소스에서 비교
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

const num = (file: string, name: string) => {
  const m = fs.readFileSync(file, 'utf8').match(new RegExp(`${name} = ([\\d_]+) \\* ([\\d_]+)`));
  return m ? Number(m[1].replace(/_/g, '')) * Number(m[2].replace(/_/g, '')) : NaN;
};

describe('새 배포 확인의 긴 숨김 기준', () => {
  it('late.ts LONG_HIDE_MS = store.ts HIDDEN_CLOSE_MS', () => {
    const store = num('src/client/store.ts', 'HIDDEN_CLOSE_MS'), late = num('src/client/late.ts', 'LONG_HIDE_MS');
    expect(store).toBe(300_000);
    expect(late).toBe(store);
  });
});
