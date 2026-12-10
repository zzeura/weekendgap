// 점검(수동, 맥에서): 거래소 주식·ETF·지수 선물 목록과 사이트 목록(data/universe.json)을 비교한다.
//   node scripts/check-coverage.ts [--prev=docs/coverage-2026-12-07.md]   → 표를 출력(docs/coverage-{날짜}.md는 사람이 판단을 붙여 저장)
// 호출: Binance /fapi/v1/exchangeInfo 1회, Hyperliquid perpDexs 1회 + dex별 metaAndAssetCtxs 1회(500ms 간격). 응답은 .cache/coverage/{날짜}/에 저장해
//       같은 날 다시 돌리면 재사용(같은 요청 반복 없음). 418/429면 바로 중단.
// "이전"= 지금 커밋된 universe.json의 거래소 계약 + 이전 점검 문서에 적힌 제외 계약(코드 글자 그대로 찾음).
import fs from 'node:fs';
import path from 'node:path';
import { requireReach, HOSTS } from './lib/reach.mjs';

await requireReach([HOSTS.bn, HOSTS.hl], '목록 비교');

const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const CACHE = `.cache/coverage/${day}`;
const PREV = process.argv.find((a) => a.startsWith('--prev='))?.slice(7) ?? 'docs/coverage-2026-12-07.md';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function cached<T>(key: string, get: () => Promise<Response>): Promise<T> {
  const f = path.join(CACHE, `${key}.json`);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  await sleep(500);
  const r = await get();
  if (r.status === 418 || r.status === 429) throw new Error(`${key}: HTTP ${r.status} → 중단`);
  if (!r.ok) throw new Error(`${key}: HTTP ${r.status}`);
  const d = await r.json();
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(f, JSON.stringify(d));
  return d as T;
}
const hl = <T>(key: string, body: object) => cached<T>(key, () => fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));

interface BnS { symbol: string; baseAsset: string; quoteAsset: string; status: string; contractType: string; underlyingType: string; underlyingSubType?: string[] }
const ex = await cached<{ symbols: BnS[] }>('bn-exchangeInfo', () => fetch('https://fapi.binance.com/fapi/v1/exchangeInfo'));
const dexes = (await hl<({ name: string; fullName: string } | null)[]>('hl-perpDexs', { type: 'perpDexs' })).filter((d): d is { name: string; fullName: string } => !!d?.name);
const hlAll: { dex: string; coin: string; delisted: boolean; vol: number }[] = [];
for (const d of dexes) {
  const [meta, ctx] = await hl<[{ universe: { name: string; isDelisted?: boolean }[] }, { dayNtlVlm: string }[]]>(`hl-meta-${d.name}`, { type: 'metaAndAssetCtxs', dex: d.name });
  meta.universe.forEach((a, i) => hlAll.push({ dex: d.name, coin: a.name, delisted: !!a.isDelisted, vol: +(ctx[i]?.dayNtlVlm ?? 0) }));
}

const uni: { stocks: { t: string; kind: string; venues: { ex: string; sym: string }[] }[] } = JSON.parse(fs.readFileSync('data/universe.json', 'utf8'));
const inUni = new Map<string, string>();
for (const s of uni.stocks) for (const v of s.venues) inUni.set(v.sym, s.t);
const prevDoc = fs.existsSync(PREV) ? fs.readFileSync(PREV, 'utf8') : '';
const named = (sym: string) => { const base = sym.includes(':') ? sym.split(':')[1] : sym; return new RegExp(`(^|[^A-Z0-9])(${sym.replace(/[:]/g, '[:]')}|${base})([^A-Z0-9]|$)`).test(prevDoc); };

const tradifi = ex.symbols.filter((s) => s.contractType === 'TRADIFI_PERPETUAL');
const byType: Record<string, number> = {};
for (const s of tradifi) byType[s.underlyingType] = (byType[s.underlyingType] ?? 0) + 1;
const hlActive = hlAll.filter((x) => !x.delisted);
const perDex: Record<string, number> = {};
for (const x of hlActive) perDex[x.dex] = (perDex[x.dex] ?? 0) + 1;

console.log(`날짜 ${day} · Binance TRADIFI_PERPETUAL ${tradifi.length}: ${JSON.stringify(byType)}`);
console.log(`Hyperliquid 활성 dex: ${JSON.stringify(perDex)} (dex 전체: ${dexes.map((d) => d.name).join(',')})`);
console.log(`사이트 ${uni.stocks.length}종목`);

console.log('\n## 새 계약 후보(universe에도 이전 문서에도 없음)');
for (const s of tradifi) if (!inUni.has(s.symbol) && (!named(s.symbol) || (s as BnS & { onboardDate: number }).onboardDate > Date.parse('2026-12-07'))) console.log(`bn ${s.symbol} ${s.underlyingType} ${s.status} ${s.quoteAsset} 상장 ${new Date((s as BnS & { onboardDate: number }).onboardDate).toISOString().slice(0, 10)}`);
for (const x of hlActive) if (!inUni.has(x.coin) && !named(x.coin)) console.log(`hl ${x.coin} vol=${Math.round(x.vol)}`);

console.log('\n## 없어진 계약(universe에 있는데 지금 거래 중 아님)');
const bnTrading = new Set(tradifi.filter((s) => s.status === 'TRADING').map((s) => s.symbol));
const hlLive = new Set(hlActive.map((x) => x.coin));
for (const s of uni.stocks) for (const v of s.venues) {
  const ok = v.ex === 'bn' ? bnTrading.has(v.sym) : hlLive.has(v.sym);
  if (!ok) console.log(`${s.t} ${v.ex}:${v.sym} ${v.ex === 'bn' ? tradifi.find((x) => x.symbol === v.sym)?.status ?? '목록에 없음' : hlAll.find((x) => x.coin === v.sym) ? 'delisted' : '목록에 없음'}`);
}

console.log('\n## 삼성SDS(018260) 찾기');
const sds = [...tradifi.map((s) => `bn ${s.symbol} ${s.baseAsset} ${s.underlyingType}`), ...hlAll.map((x) => `hl ${x.coin}${x.delisted ? ' (delisted)' : ''}`)].filter((x) => /SDS|018260/i.test(x));
console.log(sds.length ? sds.join('\n') : '없음');
