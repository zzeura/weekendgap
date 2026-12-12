// 이용 패턴 모으기(src/client/presence.ts가 정적 import → 접속 세기와 같은 지연 로드 청크). 규칙·형식은 src/lib/usage.ts.
// 방문 하나 동안 숫자만 sessionStorage('wg:us')에 두고, 방문이 끝날 때(화면을 처음 떠날 때·탭 닫기) sendBeacon 1회(/api/usage).
// 페이지 이동 중에는 서버에 아무것도 보내지 않는다. 내부(이 기기 제외·wg_internal·자동 접속)면 보내지 않는다(서버도 한 번 더 거름).
// 보낸 값은 내부가 아니면 오늘 기록(wg:vlog u, 소급 제외용)에 남긴다.
// 검색 사용·검색으로 고른 종목은 검색창(src/client/search-ui.ts)이 sessionStorage 'wg:usq'(입력함)·'wg:usp'(고른 종목)로 남긴 표시를 여기서 읽는다
import { USAGE_SS, usBegin, usLoad, usPage, usVis, usSignal, usShouldSend, usageKind, type UsageState, type UsageSignal } from '../lib/usage';

let st: UsageState | null = null;
let navAt = 0;
let hooks: { internal: () => boolean; sent: (u: UsageSignal) => void } | null = null;

const ss = (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const ssDel = (k: string) => { try { sessionStorage.removeItem(k); } catch { /* 저장소 불가 */ } };
const save = () => { try { if (st) sessionStorage.setItem(USAGE_SS, JSON.stringify(st)); } catch { /* 저장소 불가 */ } };
const kindNow = () => usageKind(location.pathname, !!document.getElementById('nf'));
const visible = () => document.visibilityState === 'visible';
/** 검색창 표시 읽기(읽으면 지움) */
function takeSearch(): string | undefined {
  if (!st) return undefined;
  if (ss('wg:usq')) { st.s = 1; ssDel('wg:usq'); }
  const p = ss('wg:usp');
  if (p) ssDel('wg:usp');
  return p && /^[A-Z0-9.]{1,12}$/.test(p) ? p : undefined;
}

function send(now: number) {
  if (!st || st.sent) return;
  takeSearch();
  const u = usSignal(st, now);
  st.sent = 1; save();
  if (hooks?.internal()) return;
  try { if (!navigator.sendBeacon?.('/api/usage', JSON.stringify(u))) return; } catch { return; }
  hooks?.sent(u);
}
function leave() {
  const now = Date.now();
  if (!st) return;
  usVis(st, now, false);
  if (usShouldSend(st, now, navAt)) send(now); else save();
}

/**
 * 접속 세기(presence.ts)가 화면을 볼 때(열기·돌아옴)마다 부른다. started = 이번에 방문이 새로 시작됨(visit.ts visitStart의 신호가 나옴).
 * 첫 호출(이 문서): 새 방문이면 새로, 아니면 같은 탭에서 이어지는 방문(새 문서로 이동)이면 이 페이지를 한 장 더한다
 */
export function usageCheck(started: boolean, opened: boolean) {
  const now = Date.now();
  if (started) {
    if (st && !st.sent && opened) send(now); // 이 탭의 지난 방문이 못 보낸 채 남았으면(드묾) 먼저 보낸다
    ssDel('wg:usq'); ssDel('wg:usp');
    st = usBegin(now, visible(), kindNow());
  } else if (opened) {
    st = usLoad(ss(USAGE_SS), now);
    if (st) { usVis(st, now, visible()); usPage(st, now, kindNow(), takeSearch()); }
  } else if (st && !st.sent) usVis(st, now, true);
  save();
}

export function startUsage(h: { internal: () => boolean; sent: (u: UsageSignal) => void }) {
  hooks = h;
  // 사이트 안 이동(라우터): 페이지 한 장 + 이동 종류. 서버 요청 없음
  document.addEventListener('astro:after-swap', () => {
    navAt = 0;
    if (!st || st.sent) return;
    const now = Date.now();
    usPage(st, now, kindNow(), takeSearch());
    save();
  });
  // 같은 사이트 링크 누름(라우터가 아직 없으면 새 문서로 이동): 이어지는 이동이라 끝으로 보지 않는다
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || a.target || e.defaultPrevented || (e as MouseEvent).metaKey || (e as MouseEvent).ctrlKey || (e as MouseEvent).shiftKey) return;
    try { if (new URL(a.href).origin === location.origin) navAt = Date.now(); } catch { /* 무시 */ }
  }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
  addEventListener('pagehide', leave);
}
