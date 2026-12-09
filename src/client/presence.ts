// 접속 세기(동적 import, common.ts가 첫 실시간 가격 뒤 유휴 시간에 부른다): /api/presence WebSocket 1개(탭당 1개, 사이트 내 이동에도 유지).
// 보내는 값은 지금 경로({p})와, 탭의 첫 연결 때만 첫 방문 유입 도메인({r}: referrer 호스트, 같은 사이트·없음은 '')뿐.
// 내부 표시(?wg_internal=1, src/lib/internal.ts)된 브라우저는 연결 주소에 ?i=1을 붙여 실제 접속자와 따로 세게 한다.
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
function send(o: object) { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o)); }

function connect() {
  if (ws || document.hidden) return;
  let ls: string | null = null;
  try { ls = localStorage.getItem(INTERNAL_LS); } catch { /* 저장소 불가 */ }
  const q = isInternal(document.cookie, ls) ? '?i=1' : '';
  try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/presence${q}`); } catch { ws = null; return; }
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

export function startPresence() {
  if (started || !('WebSocket' in window)) return;
  started = true;
  connect();
  // 사이트 내 이동: 경로만 보낸다(같은 소켓)
  document.addEventListener('astro:page-load', () => send({ p: path() }));
  document.addEventListener('visibilitychange', () => {
    clearTimeout(hidT);
    if (document.hidden) {
      hidT = window.setTimeout(() => { const s = ws; ws = null; s?.close(1000); }, HIDE_MS);
    } else if (!ws) { tries = 0; connect(); }
  });
}
