// 목록에서 지금 화면에 보이는 행만 체결 스트림으로(src/client/rows.ts). 순수 로직: 보이는 종목 집합이 바뀌면 짧게 모았다가 한 번에 구독·해제.
// 빠른 스크롤 중에는 바뀔 때마다 타이머를 다시 걸어 마지막 집합만 반영한다(구독·해제가 연달아 나가지 않게). 실제 소켓 해제는 스토어가 10초 뒤.
export const LIVE_ROWS_MS = 300, LIVE_ROWS_MAX = 40;

export interface LiveSync { update(visible: Iterable<string>): void; flush(): void; current(): Set<string>; dispose(): void }

export function liveSync(o: {
  sub: (t: string) => void; unsub: (t: string) => void; ok: (t: string) => boolean;
  delay?: number; max?: number; setT?: (f: () => void, ms: number) => number; clearT?: (id: number) => void;
}): LiveSync {
  const delay = o.delay ?? LIVE_ROWS_MS, max = o.max ?? LIVE_ROWS_MAX;
  const setT = o.setT ?? ((f, ms) => window.setTimeout(f, ms)), clearT = o.clearT ?? ((id) => clearTimeout(id));
  const cur = new Set<string>();
  let want: Set<string> | null = null, t = 0;
  const flush = () => {
    if (t) clearT(t);
    t = 0;
    if (!want) return;
    const w = want;
    want = null;
    for (const x of [...cur]) if (!w.has(x)) { cur.delete(x); o.unsub(x); }
    for (const x of w) if (!cur.has(x)) { cur.add(x); o.sub(x); }
  };
  return {
    update(visible) {
      want = new Set([...visible].filter(o.ok).slice(0, max));
      if (t) clearT(t);
      t = setT(flush, cur.size ? delay : 0); // 처음(아무것도 구독 안 함)은 바로: 첫 화면 체결 즉시
    },
    flush,
    current: () => cur,
    dispose() { if (t) clearT(t); t = 0; want = null; for (const x of cur) o.unsub(x); cur.clear(); },
  };
}
