// 접속 세기 집계(순수 함수, 테스트용으로 분리)
// 소켓 attachment: p = 지금 경로, c = 연결 때 wg_internal 쿠키(서버 확인), h = 최신 메시지의 내부 여부(브라우저가 매번 보냄).
// 내부 = c 또는 h(둘 중 하나라도). 해제(=0)하면 브라우저가 쿠키 없이 다시 연결하므로 c도 새로 읽힌다(src/client/presence.ts).
export type Att = { p: string | null; c?: 1; h?: 0 | 1; i?: 1 /* 이전 형식(연결 때 ?i=1) */; vt?: number /* 마지막 방문 신호 시각(5분에 1회) */; b?: 1 /* 연결 때 알려진 로봇 User-Agent(Pages Function이 판별해 ?b=1만 넘김) */ };

export const isInt = (a: Att | null) => !!a && (a.c === 1 || a.h === 1 || a.i === 1);
/** 로봇 연결(내부가 아닌 것만): 실제 접속자·최고·유입·방문에 넣지 않고 "제외된 접속"으로만 센다 */
export const isBot = (a: Att | null) => !!a && a.b === 1 && !isInt(a);
export const cleanPath = (p: unknown) => (typeof p === 'string' && p.startsWith('/') ? p.split(/[?#]/)[0].slice(0, 80) : null);

/** 메시지({p, i}) → 새 attachment. i가 오면 최신 값으로 바로 재분류 */
export function applyMsg(a: Att | null, m: { p?: unknown; i?: unknown }): Att {
  const n: Att = { p: a?.p ?? null };
  if (a?.c || a?.i) n.c = 1;
  if (a?.vt) n.vt = a.vt;
  if (a?.b) n.b = 1;
  const p = cleanPath(m.p);
  if (p) n.p = p;
  if (m.i === 1 || m.i === 0) n.h = m.i;
  else if (a?.h !== undefined) n.h = a.h;
  return n;
}

/** attachment 목록 → 실제 접속자(내부·로봇 제외)·내부 접속자·로봇 접속·실제 접속자 기준 페이지 순위 */
export function countAtts(atts: (Att | null)[]) {
  let real = 0, internal = 0, bot = 0;
  const paths = new Map<string, number>();
  for (const a of atts) {
    if (isInt(a)) { internal++; continue; }
    if (isBot(a)) { bot++; continue; }
    real++;
    if (a?.p) paths.set(a.p, (paths.get(a.p) ?? 0) + 1);
  }
  const top = [...paths].sort((a, z) => z[1] - a[1]).slice(0, 10);
  return { real, internal, bot, top };
}
