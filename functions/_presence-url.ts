// 서버(Pages Functions) 전용: /api/presence가 cron Worker로 넘길 주소(테스트용으로 분리, Cloudflare 타입 없음)
import { isBotUA } from './_bot';

/** cron으로 넘길 주소: 경로는 늘 /presence. 쿠키 wg_internal=1이면 c=1(내부 이중 확인, 쿠키 자체는 넘기지 않음), 알려진 로봇 UA면 b=1 */
export function presenceUrl(request: Request): string {
  const q = new URLSearchParams();
  if (/(?:^|;\s*)wg_internal=1(?:;|$)/.test(request.headers.get('cookie') ?? '')) q.set('c', '1');
  if (isBotUA(request.headers.get('user-agent'))) q.set('b', '1');
  const s = q.toString();
  return `https://cron/presence${s ? `?${s}` : ''}`;
}
