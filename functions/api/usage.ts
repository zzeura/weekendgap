// POST /api/usage — 이용 패턴(방문 하나의 숫자 요약, src/lib/usage.ts UsageSignal). 브라우저가 방문이 끝날 때 sendBeacon 1회(src/client/usage.ts).
// 처리는 functions/_usage.ts(테스트용 분리): 내부·로봇 제외 → 값 검증(정해진 구간·종류만, 종목은 목록에 있는 것만) → cron Worker의 Presence DO가
// 그날 방문 합계(visit_daily와 같은 행, 90일 보관)에 숫자만 더한다. IP·User-Agent·식별자는 저장하지도 넘기지도 않는다
import { handleUsage, type UsageEnv } from '../_usage';

export const onRequestPost: PagesFunction<UsageEnv & { ASSETS: Fetcher }> = ({ request, env, waitUntil }) => handleUsage(request, env, waitUntil);
