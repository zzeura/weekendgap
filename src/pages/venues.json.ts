// Worker(cron)가 읽는 종목·거래소 목록. 배포마다 최신 universe를 반영한다.
import { liveStocks, listing } from '../lib/data';
import { LEVERAGED_RE, LEVERAGED_EXTRA } from '../config';

export function GET() {
  const xs = liveStocks.map((s) => ({ t: s.t, mkt: listing(s), kind: s.kind, head: s.head ?? s.headSym, bm: s.bm, ...(LEVERAGED_RE.test(s.en) || LEVERAGED_EXTRA.includes(s.t) ? { lev: 1 } : {}), venues: s.venues.map(({ ex, dex, sym }) => (dex ? { ex, dex, sym } : { ex, sym })) }));
  return new Response(JSON.stringify(xs), { headers: { 'content-type': 'application/json' } });
}
