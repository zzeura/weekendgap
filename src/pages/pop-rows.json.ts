// 홈 "인기" 탭 행 HTML(언어별, 티커 → <li>). Pages 미들웨어가 KV 'popular' 순위로 홈 HTML에 끼워 넣을 때 읽는다(번들에 넣지 않음).
// 후보: 지수·레버리지/인버스 ETF가 아닌 지원 종목. kr = 한국 묶음 3개, fill = 거래대금 순 후보(앞 20개): 8줄 채우기(src/lib/popular.ts popLists)
import { liveStocks, snapshot, listing } from '../lib/data';
import { krBlock } from '../lib/popular';
import { rowData, rowHtml } from '../lib/home-row';
import { LEVERAGED_RE, LEVERAGED_EXTRA } from '../config';

export function GET() {
  const xs = liveStocks.filter((s) => s.kind !== 'index' && !LEVERAGED_RE.test(s.en) && !LEVERAGED_EXTRA.includes(s.t));
  const out = Object.fromEntries((['ko', 'en'] as const).map((l) => [l, Object.fromEntries(xs.map((s) => [s.t, rowHtml(s.t, rowData(s, l, snapshot.fx.rate), l)]))]));
  const cand = xs.map((s) => ({ t: s.t, mkt: listing(s), vol: s.vol }));
  const fill = [...cand].sort((a, b) => b.vol - a.vol || a.t.localeCompare(b.t)).slice(0, 20).map((x) => x.t);
  return new Response(JSON.stringify({ ...out, kr: krBlock(cand), fill }), { headers: { 'content-type': 'application/json' } });
}
