// 서버(Pages Functions) 전용 — 클라이언트 번들(src/lib/internal.ts)에 넣지 않으려고 따로 둔다
/**
 * 서버(Pages Functions)용: 이 요청을 집계에서 뺄지. 내부 표시 쿠키(?wg_internal=1·관리 화면·자동화 브라우저가 심음),
 * 미리보기 배포(*.pages.dev)·로컬. 집계 API(인기 방문·텔레메트리·검색 실패어)가 맨 앞에서 부른다
 */
export function internalReq(req: Request): boolean {
  const h = new URL(req.url).hostname;
  return /(?:^|;\s*)wg_internal=1(?:;|$)/.test(req.headers.get('cookie') ?? '') || h.endsWith('.pages.dev') || h === 'localhost' || h === '127.0.0.1';
}
