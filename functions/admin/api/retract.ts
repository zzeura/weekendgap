// POST /admin/api/retract: 관리 화면 소급 제외. 관리 화면을 연 브라우저가 오늘 내부가 아닌 상태로 보냈던 방문 신호 요약
// (localStorage wg:vlog, src/lib/visit.ts VisitLog)을 받아 오늘 합계에서 뺀다. 공개 경로(/api/*·presence 연결)로는 받지 않는다.
// 인증: Cloudflare Access(_middleware.ts가 먼저 + 여기서 한 번 더, 실패 = 본문 없는 404) + 같은 사이트에서 연 요청(Origin)만.
// 검증·같은 날 한 번만·0 아래 금지는 Presence DO(workers/cron/src/visit-agg.ts cleanRetract·retract)가 한다. 본문은 그대로 서비스 바인딩으로만 넘긴다.
import { handleRetract, type RetractEnv } from '../../_retract';

export const onRequestPost: PagesFunction<RetractEnv & { CRON?: Fetcher }> = ({ request, env }) => handleRetract(request, env);
