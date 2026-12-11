// 지원 종목(universe) 생성: 모든 HIP-3 dex + Binance 주식 계약을 기초자산 티커로 묶는다.
//   node scripts/build-universe.ts
// 종료 코드: 0 성공 · 1 소스 호출 실패 · 2 종목 수 급감(20% 초과) → 파일을 쓰지 않는다
//          3 부분 성공: Binance 접근 불가(미국 IP 차단 등) → 이전 Binance 목록을 유지하고 나머지는 갱신
//
// 분류 규칙(근거는 2026-12 실제 응답):
//  - 미국 종목은 실제 상장이 확인될 때만 넣는다(HL·Binance 공통). 아래 중 하나:
//    (a) SEC company_tickers_exchange에 Nasdaq/NYSE/CBOE/TXSE 상장사로 있다
//    (b) SEC company_tickers_mf(펀드·ETF 클래스 티커)에 있다
//    (c) classify.listed(SEC 목록에 아직 없는 상장 ETF 등, 수동 확인)에 있다
//    거래소의 유형 표시(EQUITY / PREMARKET·Pre-IPO)는 판정에 쓰지 않는다. 표시와 무관하게 SEC(또는 KRX 매핑)에 있으면 정식 상장 주식,
//    어디에도 없으면 상장 전으로 보고 universe에서 완전히 뺀다(거래 중단 페이지로 남기지 않음 → 검색·sitemap에서도 빠진다).
//    (2026-12 확인: QNTX·BBX는 EQUITY 표시인데 미상장, SPCX(2026-06-12 상장)·ANT(2026-11-19 상장)는 정식 상장.)
//    매일 갱신 때 다시 판정하므로, 상장 전 계약이 상장해 SEC 목록에 오르면 그날부터 자동으로 포함된다.
//    단, data/classify.json의 exclude(원자재·FX·금리 등 티커 충돌)는 무조건 뺀다. 예: HL 'CL'은 원유인데 SEC 'CL'은 콜게이트.
//  - isDelisted인 HL 코인은 가격이 멈춰 있으므로 제외한다(예: io:AMD 584 vs xyz:AMD 447).
//  - 지수는 classify.index에 있는 것만(나스닥100·S&P500·코스피200).
//  - 한국 종목은 classify.kr 매핑으로 거래소별 이름을 묶는다(SAMSUNG ↔ SMSN).
//  - 같은 티커라도 마크 가격이 그룹 중앙값과 5% 넘게 다르면 다른 기초자산으로 보고 그 거래소를 뺀다.
import fs from 'node:fs';
import { binanceStockContracts, getJson, metaAndAssetCtxs, perpDexs, SEC_UA } from './lib/net.ts';
import { pickHead, headChangeText, kstDay, type HeadStreak } from './lib/head-pick.ts';

type Market = 'US' | 'KR';
interface Venue { ex: 'hl' | 'bn'; dex?: string; sym: string; fi?: number }
// mkt = 화면 섹션(한국/미국), lst = 상장 시장(기준가·거래 시간). lst가 없으면 mkt와 같다
// head = 헤드라인(메인) 거래소 심볼. 새 종목은 24h 거래대금 1위, 그 뒤엔 다른 거래소가 3일(서로 다른 날짜의 실행) 연속 30% 이상 앞설 때만 교체(scripts/lib/head-pick.ts)
// sw = 메인 교체 후보의 연속 기록(후보·연속 일수·마지막으로 센 날짜(KST)·그날들의 거래대금 비율). 없으면 0
// bm = 기준가 근사 방식(data/base-experiment.json 실험으로 채택). 메인 거래소와 무관하게 거래소 구성으로만 정한다
//   'hl'  HL xyz 1분봉(미국 16:00, 한국 15:35) — 서버·브라우저 모두 조회 가능
//   'bn'  Binance 체결가 1분봉(정규장이 끝난 순간: 미국 16:00 ET, 한국 15:30) — Binance가 서버를 막아 브라우저에서만 조회
//   'hlx' xyz도 Binance도 없는 종목: 다른 HL dex 1분봉(오차 미측정)
interface Stock { t: string; en: string; mkt: Market; lst?: Market; kind: 'stock' | 'etf' | 'index'; theme: string; added: string; code?: string; head?: string; sw?: HeadStreak; bm?: 'hl' | 'bn' | 'hlx'; venues: Venue[] }

const DATA = new URL('../data/', import.meta.url);
const readJson = <T>(f: string, fallback: T): T => {
  try { return JSON.parse(fs.readFileSync(new URL(f, DATA), 'utf8')) as T; } catch { return fallback; }
};
const writeJson = (f: string, v: unknown) => fs.writeFileSync(new URL(f, DATA), JSON.stringify(v, null, 1) + '\n');

const classify = readJson<any>('classify.json', {});
const themes = readJson<Record<string, string>>('themes.json', {});
// bnChecked = 바이낸스 exchangeInfo를 실제로 받아 목록을 만든 마지막 시각(ISO). 접속 못 한 날은 이전 값 유지 → 관리 화면·GitHub 작업이 멈춤 감지
const prev = readJson<{ baseline?: string; bnChecked?: string; stocks: Stock[] }>('universe.json', { stocks: [] });
const retired = readJson<Record<string, string>>('retired.json', {});
const today = new Date().toISOString().slice(0, 10);
// 기준선: 처음 생성한 날. 이날 잡힌 종목은 '새로 추가'로 보지 않는다
const baseline = prev.baseline ?? today;

const EXCLUDE = new Set<string>(classify.exclude.list);
const KR: Record<string, { en: string; hl: string[]; bn: string[]; code?: string; kind: Stock['kind']; lst?: Market }> =
  Object.fromEntries(Object.entries(classify.kr).filter(([k]) => !k.startsWith('_'))) as any;
const INDEX: Record<string, { t: string; en: string; mkt: Market }> =
  Object.fromEntries(Object.entries(classify.index).filter(([k]) => !k.startsWith('_'))) as any;
const ETF_NAMES: Record<string, string> = classify.names; // 영문명 지정(ETF·표기 보정)
const LISTED_MANUAL = new Set<string>(classify.listed.list); // SEC 목록에 없는 상장 종목(수동 확인)

/** SEC 이름 다듬기: 전부 대문자면 단어 첫 글자만 대문자로, 법인 접미사 제거 */
function prettyName(s: string): string {
  let n = s.trim();
  if (n === n.toUpperCase()) {
    n = n.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase())
      .replace(/\b(Ai|Etf|Adr|Ads|Us|Usa|Ii|Iii|Nv|Sa|Plc|Ag|Se)\b/g, (m) => m.toUpperCase());
  }
  n = n.replace(/\s*\/\s*[A-Za-z]{2,4}\s*\/?$/, '').replace(/\s*&\s*$/, '');
  return n.replace(/,?\s+(Inc\.?|Corp\.?|Corporation|Co\.?|Ltd\.?|Limited|Holdings?|Hldgs|N\.?V\.?|S\.?A\.?|plc|Group)$/i, '')
    .replace(/,?\s+(Inc\.?|Corp\.?|Corporation|Ltd\.?)$/i, '').trim();
}

async function main() {
  // 1) 소스 수집
  const dexes = await perpDexs();
  const hl: { dex: string; coin: string; base: string; mark: number; vol: number }[] = [];
  for (const d of dexes) {
    for (const a of await metaAndAssetCtxs(d.name)) {
      if (a.isDelisted || !a.ctx) continue;
      hl.push({ dex: d.name, coin: a.name, base: a.name.split(':')[1], mark: Number(a.ctx.markPx), vol: Number(a.ctx.dayNtlVlm) });
    }
  }
  // Binance는 미국 IP(GitHub Actions 등)에서 451로 막힐 수 있다 → 이전 universe의 Binance 계약을 그대로 쓴다
  let binanceOk = true;
  let bn: Awaited<ReturnType<typeof binanceStockContracts>>;
  try {
    bn = await binanceStockContracts();
  } catch (e) {
    binanceOk = false;
    console.warn(`! Binance 접근 불가(${(e as Error).message}) → 이전 Binance 목록 유지`);
    const krBn = new Map(Object.entries(KR).flatMap(([t, k]) => k.bn.map((b) => [t, b] as const)));
    bn = prev.stocks.flatMap((s) => s.venues.filter((v) => v.ex === 'bn').map((v) => ({
      symbol: v.sym, baseAsset: s.mkt === 'KR' ? (krBn.get(s.t) ?? s.t) : s.t, quoteAsset: 'USDT', status: 'TRADING',
      contractType: 'TRADIFI_PERPETUAL', underlyingType: s.mkt === 'KR' ? 'KR_EQUITY' : 'EQUITY', fi: v.fi ?? 8,
    })));
  }
  const secEx = await getJson<{ data: [number, string, string, string | null][] }>(
    'https://www.sec.gov/files/company_tickers_exchange.json', { headers: { 'User-Agent': SEC_UA } });
  const secMf = await getJson<{ data: [number, string, string, string][] }>(
    'https://www.sec.gov/files/company_tickers_mf.json', { headers: { 'User-Agent': SEC_UA } });
  const LISTED = new Set(['Nasdaq', 'NYSE', 'CBOE', 'TXSE']);
  const sec = new Map(secEx.data.filter((r) => r[3] && LISTED.has(r[3])).map((r) => [r[2].replace('-', '.'), r[1]]));
  const fund = new Set(secMf.data.map((r) => r[3]));
  if (hl.length < 50 || (binanceOk && bn.length < 50) || sec.size < 3000) throw new Error(`source too small: hl=${hl.length} bn=${bn.length} sec=${sec.size}`);

  // 2) 분류·그룹
  const groups = new Map<string, Stock>();
  const prices = new Map<string, number>(); // sym → mark (일관성 검사용)
  const add = (t: string, base: Omit<Stock, 'venues' | 'added' | 'theme'>, v: Venue, mark: number) => {
    let g = groups.get(t);
    if (!g) groups.set(t, (g = { ...base, theme: '', added: '', venues: [] }));
    if (!g.venues.some((x) => x.sym === v.sym)) g.venues.push(v);
    prices.set(v.sym, mark);
  };
  const krByHl = new Map<string, string>(), krByBn = new Map<string, string>();
  for (const [t, k] of Object.entries(KR)) {
    k.hl.forEach((x) => krByHl.set(x, t));
    k.bn.forEach((x) => krByBn.set(x, t));
  }
  const skipped = new Set<string>();
  const preIpo = new Set<string>(); // 주식 계약이지만 상장이 확인되지 않은 종목
  const isListed = (t: string) => sec.has(t) || fund.has(t) || LISTED_MANUAL.has(t);

  for (const b of bn) {
    const mark = 0; // Binance 가격 일관성은 HL과 함께 아래에서 검사
    const krT = krByBn.get(b.baseAsset);
    if (krT) {
      const k = KR[krT];
      add(krT, { t: krT, en: k.en, mkt: 'KR', kind: k.kind, ...(k.lst ? { lst: k.lst } : {}), ...(k.code ? { code: k.code } : {}) }, { ex: 'bn', sym: b.symbol, fi: b.fi }, mark);
      continue;
    }
    if (!['EQUITY', 'PREMARKET'].includes(b.underlyingType) || EXCLUDE.has(b.baseAsset)) { skipped.add(`bn:${b.baseAsset}`); continue; }
    const t = b.baseAsset;
    if (!isListed(t)) { preIpo.add(t); continue; }
    const en = ETF_NAMES[t] ?? (sec.get(t) ? prettyName(sec.get(t)!) : t);
    add(t, { t, en, mkt: 'US', kind: fund.has(t) || /\bETF\b|\b[23]X\b|Trust/i.test(en) ? 'etf' : 'stock' }, { ex: 'bn', sym: b.symbol, fi: b.fi }, mark);
  }
  for (const h of hl) {
    const v: Venue = { ex: 'hl', dex: h.dex, sym: h.coin };
    const idx = INDEX[h.coin];
    if (idx) { add(idx.t, { t: idx.t, en: idx.en, mkt: idx.mkt, kind: 'index' }, v, h.mark); continue; }
    const krT = krByHl.get(h.base);
    if (krT) {
      const k = KR[krT];
      add(krT, { t: krT, en: k.en, mkt: 'KR', kind: k.kind, ...(k.lst ? { lst: k.lst } : {}), ...(k.code ? { code: k.code } : {}) }, v, h.mark);
      continue;
    }
    const t = h.base;
    if (EXCLUDE.has(t) || !isListed(t)) { (preIpo.has(t) ? preIpo : skipped).add(preIpo.has(t) ? t : h.coin); continue; }
    const en = ETF_NAMES[t] ?? (sec.get(t) ? prettyName(sec.get(t)!) : t);
    add(t, { t, en, mkt: 'US', kind: fund.has(t) || /\bETF\b|\b[23]X\b|Trust/i.test(en) ? 'etf' : 'stock' }, v, h.mark);
  }

  // 3) 가격 일관성: Binance 마크를 받아 그룹 중앙값과 5% 넘게 다르면 그 거래소 제외
  if (binanceOk) {
    const prem = await getJson<{ symbol: string; markPrice: string }[]>('https://fapi.binance.com/fapi/v1/premiumIndex');
    for (const p of prem) if (prices.has(p.symbol)) prices.set(p.symbol, Number(p.markPrice));
  }
  for (const g of groups.values()) {
    const ps = g.venues.map((v) => prices.get(v.sym) ?? 0).filter((x) => x > 0).sort((a, b) => a - b);
    if (ps.length < 2) continue;
    const med = ps[Math.floor(ps.length / 2)];
    // 가격을 모르는 거래소(예: Binance 접근 불가로 0)는 판단하지 않고 유지한다
    const keep = g.venues.filter((v) => !(prices.get(v.sym)! > 0) || Math.abs(prices.get(v.sym)! / med - 1) <= 0.05);
    const dropped = g.venues.filter((v) => !keep.includes(v)).map((v) => v.sym);
    if (dropped.length) console.warn(`! ${g.t}: 가격 불일치로 제외 ${dropped.join(', ')}`);
    g.venues = keep;
  }

  // 3b) 헤드라인(메인) 거래소: scripts/lib/head-pick.ts. 거래대금은 이번 실행에서 새로 받은 것만(Binance를 못 보면 Binance 심볼은 없음 → 그 종목은 판단 안 함)
  const vol = new Map<string, number>(hl.map((h) => [h.coin, h.vol]));
  if (binanceOk) {
    for (const x of await getJson<{ symbol: string; quoteVolume: string }[]>('https://fapi.binance.com/fapi/v1/ticker/24hr')) vol.set(x.symbol, Number(x.quoteVolume));
  }
  const day = kstDay(Date.now());
  const changes: string[] = [];
  for (const g of groups.values()) {
    const ps = prev.stocks.find((s) => s.t === g.t);
    const p = pickHead(g.venues, ps?.head, ps?.sw, vol, day);
    g.head = p.head;
    if (p.sw) g.sw = p.sw; else delete g.sw;
    if (p.change && p.change.why !== 'new') changes.push(headChangeText(g.t, p.change));
    g.bm = g.venues.some((v) => v.dex === 'xyz') ? 'hl' : g.venues.some((v) => v.ex === 'bn') ? 'bn' : 'hlx';
  }

  // 4) 이전 universe와 병합: 추가일 유지, 사라진 종목은 retired.json에 날짜 기록(페이지는 유지)
  const prevMap = new Map(prev.stocks.map((s) => [s.t, s]));
  const next: Stock[] = [];
  for (const g of groups.values()) {
    if (!g.venues.length) continue;
    g.added = prevMap.get(g.t)?.added ?? today;
    g.theme = themes[g.t] ?? (g.mkt === 'KR' ? 'korea' : g.kind === 'index' ? 'index' : 'etc');
    g.venues.sort((a, b) => (a.ex === b.ex ? a.sym.localeCompare(b.sym) : a.ex === 'hl' ? -1 : 1));
    if (retired[g.t]) delete retired[g.t]; // 다시 상장되면 해제
    next.push(g);
  }
  const live = new Set(next.map((s) => s.t));
  for (const s of prev.stocks) {
    if (live.has(s.t) || (prev as any)._mock) continue;
    if (s.mkt === 'US' && preIpo.has(s.t)) { delete retired[s.t]; continue; } // 프리IPO: 페이지도 남기지 않는다
    retired[s.t] ??= today;
    next.push(s); // 페이지 유지(거래 중단 배너 + 과거 적중률)
  }

  // 5) 안전장치: 활성 종목이 이전보다 20% 넘게 줄면 쓰지 않는다
  const prevLive = (prev as any)._mock ? 0 : prev.stocks.filter((s) => !readJson<Record<string, string>>('retired.json', {})[s.t]).length;
  if (prevLive && live.size < prevLive * 0.8) {
    console.error(`✗ 활성 종목 급감: ${prevLive} → ${live.size}. 파일을 쓰지 않습니다.`);
    process.exit(2);
  }

  next.sort((a, b) => (a.mkt === b.mkt ? a.t.localeCompare(b.t) : a.mkt === 'KR' ? -1 : 1));
  const bnChecked = binanceOk ? new Date().toISOString() : prev.bnChecked;
  writeJson('universe.json', { baseline, ...(bnChecked ? { bnChecked } : {}), stocks: next });
  writeJson('retired.json', retired);
  writeJson('dexes.json', Object.fromEntries(dexes.map((d) => [d.name, d.fullName])));

  const us = next.filter((s) => s.mkt === 'US' && !retired[s.t]).length;
  const kr = next.filter((s) => s.mkt === 'KR' && !retired[s.t]).length;
  console.log(`universe: US ${us} · KR ${kr} · retired ${Object.keys(retired).length} · dexes ${dexes.map((d) => d.name).join(',')}`);
  console.log(`skipped(비주식·미분류): ${[...skipped].sort().join(' ')}`);
  console.log(`프리IPO·상장 미확인(제외): ${[...preIpo].sort().join(' ') || '없음'}`);
  const streaks = next.filter((s) => s.sw && !retired[s.t]).map((s) => `${s.t}→${s.sw!.to} ${s.sw!.n}일(${s.sw!.r.join('·')})`);
  console.log(`메인 교체 후보(연속): ${streaks.join(' ') || '없음'}`);
  // "메인 교체: " 줄은 커밋 메시지에 그대로 들어간다(scripts/mac-refresh.sh, .github/workflows/refresh-symbols.yml)
  for (const c of changes) console.log(`메인 교체: ${c}`);
  if (!binanceOk) process.exit(3);
}

main().catch((e) => { console.error('✗ build-universe 실패:', e?.message ?? e); process.exit(1); });
