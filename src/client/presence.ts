// 접속 세기(동적 import, common.ts가 첫 실시간 가격 뒤 유휴 시간에 부른다): /api/presence WebSocket 1개(탭당 1개, 사이트 내 이동에도 유지).
// 보내는 값은 지금 경로({p})와, 탭의 첫 연결 때만 첫 방문 유입 도메인({r}: referrer 호스트, 같은 사이트·없음은 '')뿐.
// 내부 표시(?wg_internal=1, src/lib/internal.ts) 여부를 모든 메시지에 i(1/0)로 붙인다(매번 새로 읽음: 사이트 내 이동 뒤에도 유지).
// 서버는 연결 때 쿠키도 본다. 해제(1→0)되면 쿠키 없이 다시 연결해 서버가 바로 실제 접속자로 다시 센다.
// 사람을 식별하는 값은 만들지도 보내지도 않는다(서버도 IP를 저장하지 않는다: workers/cron/src/presence.ts).
// 탭이 5분 넘게 숨겨지면 닫고, 다시 보이면 다시 연결. 실패해도 페이지 동작과 무관(조용히 몇 번만 재시도).
import { INTERNAL_LS, isInternal } from '../lib/internal';
let ws: WebSocket | null = null;
let started = false, hidT = 0, retryT = 0, tries = 0;
const HIDE_MS = 5 * 60_000;

function firstRef(): string | null {
  // 탭(sessionStorage)당 한 번만 보낸다: 다시 연결해도 유입이 두 번 세지지 않게
  try {
    if (sessionStorage.getItem('wg:pr')) return null;
    sessionStorage.setItem('wg:pr', '1');
  } catch { return null; }
  try {
    const h = document.referrer ? new URL(document.referrer).hostname : '';
    return h && h !== location.hostname ? h.slice(0, 80) : '';
  } catch { return ''; }
}

const path = () => location.pathname.slice(0, 80);
let lastI: 0 | 1 = 0;
function internalNow(): 0 | 1 {
  let ls: string | null = null;
  try { ls = localStorage.getItem(INTERNAL_LS); } catch { /* 저장소 불가 */ }
  return isInternal(document.cookie, ls) ? 1 : 0;
}
function send(o: { p: string; r?: string }) {
  if (ws?.readyState !== WebSocket.OPEN) return;
  lastI = internalNow();
  ws.send(JSON.stringify({ ...o, i: lastI }));
}
/** 사이트 내 이동마다: 경로 + 내부 여부. 해제(1→0)면 다시 연결(서버가 연결 때 본 쿠키 값도 새로) */
function beat() {
  if (lastI === 1 && internalNow() === 0 && ws) {
    const s = ws; ws = null; s.onclose = null; s.close(1000);
    tries = 0; connect();
    return;
  }
  send({ p: path() });
}

function connect() {
  if (ws || document.hidden) return;
  try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/presence`); } catch { ws = null; return; }
  const me = ws;
  me.onopen = () => { tries = 0; const r = firstRef(); send(r === null ? { p: path() } : { p: path(), r }); };
  me.onclose = () => {
    if (ws !== me) return;
    ws = null;
    // 서버가 아직 없거나(배포 전) 끊김: 30초·1분·2분 뒤 최대 3번까지만
    if (!document.hidden && tries < 3) { clearTimeout(retryT); retryT = window.setTimeout(connect, 30_000 * 2 ** tries++); }
  };
  me.onerror = () => { /* onclose에서 처리 */ };
}

/** bfcache 복원·탭 복귀: Safari는 숨김/보관 중 소켓을 onclose 없이 닫기도 한다 → 닫힌 소켓은 버리고 다시 연결.
 *  내부 여부는 send()가 매번 새로 읽으므로 새 연결의 첫 하트비트부터 맞다 */
function revive() {
  if (document.hidden) return;
  if (ws && ws.readyState >= 2) { const s = ws; ws = null; s.onclose = null; }
  if (!ws) { tries = 0; connect(); }
}

export function startPresence() {
  if (started || !('WebSocket' in window)) return;
  started = true;
  connect();
  // 사이트 내 이동: 경로 + 내부 여부(같은 소켓, 해제됐으면 다시 연결)
  document.addEventListener('astro:page-load', beat);
  document.addEventListener('visibilitychange', () => {
    clearTimeout(hidT);
    if (document.hidden) {
      hidT = window.setTimeout(() => { const s = ws; ws = null; s?.close(1000); }, HIDE_MS);
    } else revive();
  });
  addEventListener('pageshow', (e) => { if ((e as PageTransitionEvent).persisted) revive(); });
}
