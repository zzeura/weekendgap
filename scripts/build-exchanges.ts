// 종목 페이지 "TICKER · 상장 거래소"용: universe 종목 → 상장 거래소 이름(data/exchanges.json).
//   node scripts/build-exchanges.ts
// 미국: SEC company_tickers_exchange.json(공공 정보, 출처 표기 권장). ETF는 SEC 거래소 표기가 없으면 비워 둔다(추측하지 않음).
// 한국: classify.json의 KR 매핑 + 아래 KRX 시장 구분(KIND 상장법인목록에서 확인한 값만, 이름·코드·시장만 사용).
import fs from 'node:fs';
import { getJson, SEC_UA } from './lib/net.ts';

const DATA = new URL('../data/', import.meta.url);
const u = JSON.parse(fs.readFileSync(new URL('universe.json', DATA), 'utf8')) as { stocks: { t: string; mkt: string; lst?: string; kind: string; code?: string }[] };
const KRX: Record<string, string> = { '005930': '코스피', '000660': '코스피', '005380': '코스피', '009150': '코스피', '042700': '코스피', '066570': '코스피', '035420': '코스피', '069500': '코스피' };
const NAME: Record<string, string> = { Nasdaq: '나스닥', NYSE: 'NYSE', CBOE: 'Cboe', TXSE: 'TXSE' };
const r = await getJson<{ data: [number, string, string, string | null][] }>('https://www.sec.gov/files/company_tickers_exchange.json', { headers: { 'User-Agent': SEC_UA } });
const sec = new Map(r.data.map(([, , t, ex]) => [t, ex]));
const out: Record<string, string> = {};
for (const s of u.stocks) {
  if (s.kind === 'index') continue;
  if ((s.lst ?? s.mkt) === 'KR') { if (s.code && KRX[s.code]) out[s.t] = KRX[s.code]; continue; }
  const ex = sec.get(s.t);
  if (ex && NAME[ex]) out[s.t] = NAME[ex];
}
fs.writeFileSync(new URL('exchanges.json', DATA), JSON.stringify(out, null, 0) + '\n');
console.log(`exchanges: ${Object.keys(out).length}/${u.stocks.length}`);
