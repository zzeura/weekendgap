// 접속 세기(동적 import, common.ts가 첫 실시간 가격 뒤 유휴 시간에 부른다): /api/presence WebSocket 1개(탭당 1개, 사이트 내 이동에도 유지).
// 보내는 값은 지금 경로({p})와, 탭의 첫 연결 때만 첫 방문 유입 도메인({r}: referrer 호스트, 같은 사이트·없음은 '')뿐.
// 내부 표시(?wg_internal=1, src/lib/internal.ts) 여부를 모든 메시지에 i(1/0)로 붙인다(매번 새로 읽음: 사이트 내 이동 뒤에도 유지).
// 서버는 연결 때 쿠키도 본다. 해제(1→0)되면 쿠키 없이 다시 연결해 서버가 바로 실제 접속자로 다시 센다.
// 사람을 식별하는 값은 만들지도 보내지도 않는다(서버도 IP를 저장하지 않는다: workers/cron/src/presence.ts).
// 탭이 5분 넘게 숨겨지면 닫고, 다시 보이면 다시 연결. 실패해도 페이지 동작과 무관(조용히 몇 번만 재시도).
// 방문 세기(2026-12-11): 방문이 새로 시작될 때만(페이지를 새로 열었거나 5분 넘게 안 보다가 다시 봄) 같은 연결로 {v}를 한 번 보낸다(새 요청 없음).
// 계산은 이 브라우저 localStorage에서만(src/lib/visit.ts), 서버는 날짜별 합계만. 자동 내부: 자동화 브라우저·localhost·*.pages.dev
// 화면이 실제로 보일 때(visibilityState = visible)만 방문으로 센다(숨긴 채 열린 탭은 처음 보일 때). 내부가 아닌 상태로 보낸 방문·유입은
// 오늘치 요약을 wg:vlog에 남긴다: 나중에 관리 화면이 이 기기를 제외로 표시할 때 그만큼 합계에서 뺀다(소급 제외, src/client/admin-visits.ts)
// 이용 패턴(2026-12-12, src/client/usage.ts): 같은 방문 정의로 숫자만 모아 방문이 끝날 때 sendBeacon 1회. 보낸 값도 wg:vlog(u)에 남긴다
import { INTERNAL_LS, isInternal } from '../lib/internal';
import { VISIT_LS, VLOG_LS, parseState, visitStart, visitTouch, pageKind, autoInternal, readLog, logAdd, visitGate, type VisitSignal } from '../lib/visit';
import { startUsage, usageCheck } from './usage';
import type { UsageSignal } from '../lib/usage';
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
  return isInternal(document.cookie, ls) || autoInternal(location.hostname, !!navigator.webdriver) ? 1 : 0;
}

// ── 방문 세기
let pendingV: VisitSignal | null = null; // 연결이 열리면 보낼 방문 신호(한 번)
let lsOk = true, touchT = 0, unmeasuredSent = false, deferred = false;
function readVs() { try { return parseState(localStorage.getItem(VISIT_LS)); } catch { lsOk = false; return null; } }
function writeVs(s: object) { try { localStorage.setItem(VISIT_LS, JSON.stringify(s)); } catch { lsOk = false; } }
/** 화면을 볼 때(열기·돌아옴). opened = 페이지를 새로 열었음(유입 도메인은 이때만) */
function visitCheck(opened0: boolean) {
  const g = visitGate(document.visibilityState === 'visible', opened0, deferred);
  deferred = g.deferred;
  if (!g.run) return;
  const opened = g.opened;
  const w = { ...pageKind(location.pathname), ...(opened ? { r: refHost() } : {}) };
  const prev = readVs();
  const { st, sig } = visitStart(prev, Date.now(), w);
  writeVs(st);
  let started = false;
  if (!lsOk) {
    // 저장소를 못 쓰면 페이지를 열 때 한 번만 "오늘 첫 방문(측정 불가)"으로
    if (opened && !unmeasuredSent) { unmeasuredSent = true; started = true; pendingV = { f: 1, n: 1, d7: 1, nw: 0, u: 1, ...w }; }
  } else if (sig) { pendingV = sig; started = true; }
  try { usageCheck(started, opened); } catch { /* 이용 패턴(src/client/usage.ts, 같은 방문 정의로 시작·이어짐): 실패해도 방문 세기와 무관 */ }
  flushV();
}
function refHost() {
  try { const h = document.referrer ? new URL(document.referrer).hostname : ''; return h && h !== location.hostname ? h.slice(0, 80) : ''; } catch { return ''; }
}
function flushV() {
  if (!pendingV || !ws || ws.readyState !== 1) return; // 1 = OPEN(가짜 WebSocket에도 안전하게 숫자로)
  const v = pendingV; pendingV = null;
  send({ p: path(), v });
  if (lastI === 0 && !v.u) logSent({ v });
}
/** 내부가 아닌 상태로 보낸 값의 오늘치 요약(소급 제외용, src/lib/visit.ts logAdd) */
function logSent(add: { v?: VisitSignal; pr?: string; u?: UsageSignal }) {
  try {
    const now = Date.now();
    const id = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(VLOG_LS, JSON.stringify(logAdd(readLog(localStorage.getItem(VLOG_LS), now), now, id, add)));
  } catch { /* 저장소 불가 */ }
}
function touch() { const s = readVs(); if (s) writeVs(visitTouch(s, Date.now())); }

function send(o: { p: string; r?: string; v?: VisitSignal }) {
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
  me.onopen = () => { tries = 0; const r = firstRef(); send(r === null ? { p: path() } : { p: path(), r }); if (r !== null && lastI === 0) logSent({ pr: r }); flushV(); };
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
  // 이용 패턴: 방문이 끝날 때 1회 전송. 내부 여부는 보낼 때 새로 읽고, 내부가 아니면 소급 제외용 오늘 기록에 남긴다
  try { startUsage({ internal: () => internalNow() === 1, sent: (u) => logSent({ u }) }); } catch { /* 무시 */ }
  visitCheck(true);
  connect();
  // 보는 동안 1분마다 "마지막으로 본 시각"(5분 규칙용, 이 브라우저에만)
  touchT = window.setInterval(() => { if (!document.hidden) touch(); }, 60_000);
  // 사이트 내 이동: 경로 + 내부 여부(같은 소켓, 해제됐으면 다시 연결)
  document.addEventListener('astro:page-load', beat);
  document.addEventListener('visibilitychange', () => {
    clearTimeout(hidT);
    if (document.hidden) {
      touch();
      hidT = window.setTimeout(() => { const s = ws; ws = null; s?.close(1000); }, HIDE_MS);
    } else { visitCheck(false); revive(); }
  });
  addEventListener('pageshow', (e) => { if ((e as PageTransitionEvent).persisted) { visitCheck(false); revive(); } });
  void touchT;
}
