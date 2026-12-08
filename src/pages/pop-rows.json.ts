// 홈 "인기" 탭 행 HTML(언어별, 티커 → <li>). Pages 미들웨어가 KV 'popular' 순위로 홈 HTML에 끼워 넣을 때 읽는다(번들에 넣지 않음).
// 후보: 지수·레버리지/인버스 ETF가 아닌 지원 종목
import { liveStocks, snapshot } from '../lib/data';
import { rowData, rowHtml } from '../lib/home-row';
import { LEVERAGED_RE, LEVERAGED_EXTRA } from '../config';

export function GET() {
  const xs = liveStocks.filter((s) => s.kind !== 'index' && !LEVERAGED_RE.test(s.en) && !LEVERAGED_EXTRA.includes(s.t));
  const out = Object.fromEntries((['ko', 'en'] as const).map((l) => [l, Object.fromEntries(xs.map((s) => [s.t, rowHtml(s.t, rowData(s, l, snapshot.fx.rate), l)]))]));
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
}
