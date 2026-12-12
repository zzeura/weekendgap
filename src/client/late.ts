// 첫 화면과 무관한 상시 감시: 첫 가격 표시 뒤(또는 3초 뒤) 유휴 시간에 라우터와 함께 불러온다(src/client/router-boot.ts → 라우터보다 먼저 실행).
// common.ts에 있던 코드를 그대로 옮긴 것(동작 같음): 내부 접속 표시, 오래 열어 둔 탭의 새 배포 알아채기.
// 첫 페인트의 내부 접속 표시는 <head> 인라인 __wgP, 배포 직후 핵심 파일 실패 새로고침은 <head> 인라인 __wgReload가 맡는다(일찍 있어야 해서)
import { applyInternalParam } from '../lib/internal';
import { watchInternalMark } from './internal-mark';

const w = window as any;
/** 5분 넘게 숨김 = store.ts HIDDEN_CLOSE_MS(소켓을 닫는 기준)와 같은 값(tests/late-hide.test.ts가 확인). store를 import하지 않는 것은
 *  이 파일이 라우터와 함께 따로 불러와지는 묶음이라, store를 끌어오면 첫 화면 묶음이 다시 쪼개져 커지기 때문 */
export const LONG_HIDE_MS = 5 * 60_000;

// 내부 접속 표시(?wg_internal=1/0): 쿠키·localStorage 저장 후 주소에서 쿼리 제거(src/lib/internal.ts)
watchInternalMark(); // 푸터 "· 내부 접속": pageshow·탭 복귀·이동마다 다시 확인
// 첫 진입은 <head> 인라인 스크립트가 이미 처리했다. 여기서는 사이트 내 이동으로 쿼리가 붙은 주소에 온 경우만
document.addEventListener('astro:page-load', () => {
  if (!location.search.includes('wg_internal=')) return;
  let ls: Storage | null = null;
  try { ls = localStorage; } catch { /* 저장소 불가 */ }
  const next = applyInternalParam(location.href, { setCookie: (c) => { document.cookie = c; }, ls });
  if (next !== null) { history.replaceState(history.state, '', next); w.__wgP?.(); }
});

// ── 오래 열어 둔 탭이 새 배포를 알아챔(옛 HTML·CSS·JS가 오류 없이 계속 도는 경우: 2026-12-12 아이폰 사파리 재현).
// 라우터보다 먼저 실행되므로 사이트 안 이동은 처음부터 확인된다. 숨김 시각은 이 파일이 실행된 뒤부터 잰다(실행 때 이미 숨김이면 그때부터).
// 기준 = 지금 돌고 있는 코드의 빌드 값(<head> 인라인 window.__wgB, src/layouts/Base.astro). 새로고침 규칙은 window.__wgReload 하나(같은 빌드 값 1회·60초).
//  1) 사이트 안 이동: 라우터가 받은 새 HTML의 meta wg-build가 다르면 화면 교체 대신 그 주소로 전체 이동(라우터가 location.href, 추가 요청 없음)
//  2) 5분 넘게(LONG_HIDE_MS = store.ts HIDDEN_CLOSE_MS) 숨겼다 복귀: /version.txt(정적·no-cache·Functions 안 거침) 1회 → 다르면 새로고침. 짧은 숨김은 확인 안 함, 실패는 조용히
//  검색 입력 중(검색창 포커스·검색 화면 열림)이면 끝날 때까지 미룬다. 로컬 빌드('dev')·관리 화면은 끔. 가격·구독 흐름은 건드리지 않는다
function staleWatch() {
  const B = w.__wgB as string | undefined, rl = w.__wgReload as ((k?: string, nav?: boolean) => boolean) | undefined;
  if (!B || B === 'dev' || !rl || location.pathname.startsWith('/admin')) return;
  document.addEventListener('astro:before-preparation', (e) => {
    const ev = e as Event & { loader: () => Promise<void>; newDocument: Document };
    const load = ev.loader;
    ev.loader = async () => {
      await load();
      const nb = ev.newDocument?.querySelector<HTMLMetaElement>('meta[name="wg-build"]')?.content;
      if (!ev.defaultPrevented && nb && nb !== B && rl(nb, true)) ev.preventDefault();
    };
  });
  const typing = () => document.activeElement?.id === 'q' || !!document.querySelector('.hd.sx,.hd.sopen');
  const reload = (v: string) => { if (typing()) setTimeout(reload, 1000, v); else rl(v); };
  let hidAt = document.hidden ? Date.now() : 0, busy = false;
  const back = () => {
    const long = hidAt > 0 && Date.now() - hidAt > LONG_HIDE_MS;
    hidAt = 0;
    if (!long || busy) return;
    busy = true;
    fetch('/version.txt', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((v) => {
      v = v.trim();
      if (/^[\w-]{1,40}$/.test(v) && v !== 'dev' && v !== B) reload(v);
    }).catch(() => {}).finally(() => { busy = false; });
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) hidAt ||= Date.now(); else back(); });
  addEventListener('pagehide', () => { hidAt ||= Date.now(); });
  addEventListener('pageshow', (e) => { if (e.persisted) back(); });
}
staleWatch();
