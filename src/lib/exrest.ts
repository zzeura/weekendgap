// 거래소 REST 공통 호출(브라우저). 차트 캔들·기준가 추정 같은 부가 데이터, 그리고 Binance 첫 값 1회(store.ts seedBn, 전 종목 ticker/price)에만 쓴다.
//  - 418 / -1003(IP 차단): 응답의 해제 시각("banned until …")까지 그 거래소 REST를 전혀 부르지 않는다
//  - 429(한도 초과): Retry-After(없으면 60초) 동안 쉰다
//  - X-MBX-USED-WEIGHT-1m이 읽히고 한도(2400)의 75%를 넘으면 1분 쉰다
//  쉬는 시각은 localStorage(wg:ban:<거래소>)에 남겨 새로고침·다른 탭에서도 지킨다. 실시간 가격(WebSocket)은 영향 없음.
export type Ex = 'bn' | 'hl';
const store = (): Storage | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const key = (ex: Ex) => `wg:ban:${ex}`;

// 매개변수 속성(constructor(public …))은 쓰지 않는다: 빌드 스크립트(node 타입 제거 모드, scripts/build-snapshot.ts)가 이 파일을 읽는다
export class ExBlocked extends Error {
  ex: Ex; until: number; status: number;
  constructor(ex: Ex, until: number, status: number) { super(`${ex} REST paused until ${until} (${status})`); this.ex = ex; this.until = until; this.status = status; }
}

export const blockedUntil = (ex: Ex) => Number(store()?.getItem(key(ex)) ?? 0);
function block(ex: Ex, until: number) {
  if (until > blockedUntil(ex)) store()?.setItem(key(ex), String(until));
}

export async function exFetch(ex: Ex, url: string, init?: RequestInit): Promise<Response> {
  const b = blockedUntil(ex);
  if (b > Date.now()) throw new ExBlocked(ex, b, 0);
  return noteBan(ex, await fetch(url, init));
}
/** 응답의 한도·차단 신호를 기록(<head>에서 먼저 보낸 요청에도). 418/429면 ExBlocked */
export async function noteBan(ex: Ex, r: Response): Promise<Response> {
  const used = Number(r.headers.get('x-mbx-used-weight-1m'));
  if (ex === 'bn' && used > 1800) block(ex, Date.now() + 60_000);
  if (r.status === 418 || r.status === 429) {
    const body = await r.text().catch(() => '');
    const banned = Number(body.match(/banned until (\d{13})/)?.[1]);
    const ra = Number(r.headers.get('retry-after'));
    const until = banned || Date.now() + (ra || (r.status === 418 ? 600 : 60)) * 1000;
    block(ex, until);
    throw new ExBlocked(ex, until, r.status);
  }
  if (!r.ok) throw new Error(`${ex} ${r.status}`);
  return r;
}
