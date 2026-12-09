// 접속 세기 집계(순수 함수, 테스트용으로 분리): 소켓 attachment 목록 → 실제 접속자(내부 제외)·내부 접속자·실제 접속자 기준 페이지 순위
export type Att = { p: string | null; i?: 1 };

export function countAtts(atts: (Att | null)[]) {
  let real = 0, internal = 0;
  const paths = new Map<string, number>();
  for (const a of atts) {
    if (a?.i) { internal++; continue; }
    real++;
    if (a?.p) paths.set(a.p, (paths.get(a.p) ?? 0) + 1);
  }
  const top = [...paths].sort((a, z) => z[1] - a[1]).slice(0, 10);
  return { real, internal, top };
}
