// 홈 "인기" 탭 순위(순수 함수: cron Worker와 테스트가 같이 쓴다)
//  - 종목 페이지 방문자 수(브라우저당·종목당 하루 1회, 서버도 IP 해시 기준 종목당 하루 1회)를 D1 pop_daily(date KST, t, n)에 일별 집계
//  - 점수 = 오늘×1 + 어제×0.5 + 그저께×0.25. 지수·레버리지/인버스 ETF 제외, 한 시장(미국/한국) 최대 4개, 상위 5개
//  - 사흘 합계 방문자 30명 미만이면 기본 목록
export const POP_N = 5, POP_PER_MKT = 4, POP_MIN_VISITORS = 30;
export const POP_WEIGHTS = [1, 0.5, 0.25];

export interface PopStock { t: string; mkt: 'US' | 'KR'; kind?: string; lev?: 0 | 1 }

/** days[0] = 오늘, days[1] = 어제, days[2] = 그저께: 티커 → 방문자 수 */
export function popularRank(days: Record<string, number>[], stocks: PopStock[], defaults: string[]): string[] {
  const by = new Map(stocks.map((s) => [s.t, s]));
  let total = 0;
  const score = new Map<string, number>();
  days.slice(0, 3).forEach((d, i) => {
    for (const [t, n] of Object.entries(d)) {
      total += n;
      score.set(t, (score.get(t) ?? 0) + n * POP_WEIGHTS[i]);
    }
  });
  if (total < POP_MIN_VISITORS) return defaults;
  const out: string[] = [];
  const per: Record<string, number> = {};
  for (const [t] of [...score].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    const s = by.get(t);
    if (!s || s.kind === 'index' || s.lev) continue;
    if ((per[s.mkt] ?? 0) >= POP_PER_MKT) continue;
    per[s.mkt] = (per[s.mkt] ?? 0) + 1;
    out.push(t);
    if (out.length >= POP_N) break;
  }
  return out.length ? out : defaults;
}

/** KST 날짜 문자열(YYYY-MM-DD), off일 전 */
export function kstDate(now: number, off = 0): string {
  return new Date(now + 9 * 3_600_000 - off * 86_400_000).toISOString().slice(0, 10);
}

// ── 홈 인기 탭 8줄(2026-12-11): 한국 묶음 3개(삼성전자·SK하이닉스·거래대금 1위 한국 종목) + 인기 순위(최대 5개), 중복 제외, 모자라면 거래대금 순.
//    두 순서는 같은 종목들의 순서만 다르다: 한국 먼저(한국 정규장이 아닐 때 = 평일 저녁·밤·주말·한국 휴장일) = 한국 묶음 → 인기,
//    미국 먼저(한국 정규장 중) = 인기 → 한국 묶음. 서버(빌드·미들웨어)는 미국 먼저 순서로 그리고 한국 먼저 순서를 ul#pop data-kr에 두면,
//    홈 첫 그리기 전 인라인 스크립트(HomePage.astro)가 시각을 보고 순서만 바꾼다
export const POP_ROWS = 8, POP_KR = 3;
export const KR_LEAD = ['SMSN', 'SKHX'];
export interface VolStock { t: string; mkt: 'US' | 'KR'; vol: number }
/** 한국 묶음: 삼성전자·SK하이닉스 + 나머지 한국 종목 중 거래대금 1위(후보는 지수·레버리지 제외한 목록) */
export function krBlock(xs: VolStock[]): string[] {
  const has = new Set(xs.map((x) => x.t));
  const lead = KR_LEAD.filter((t) => has.has(t));
  const rest = xs.filter((x) => x.mkt === 'KR' && !lead.includes(x.t)).sort((a, b) => b.vol - a.vol || a.t.localeCompare(b.t)).map((x) => x.t);
  return [...lead, ...rest].slice(0, POP_KR);
}
/** 두 순서(같은 종목, 순서만 다름). pop = 인기 순위(또는 기본 목록), kr = krBlock, fill = 거래대금 순 후보, ok = 그릴 수 있는 종목인지.
 *  인기 순서 = pop 뒤에 거래대금 순(부족할 때 채움). 미국 먼저 = 인기 5 → 한국 묶음(중복 제외) → 인기 순서 나머지,
 *  한국 먼저 = 한국 묶음 → 인기 순서(중복 제외). 둘 다 n줄 */
export function popLists(pop: string[], kr: string[], fill: string[], ok: (t: string) => boolean = () => true, n = POP_ROWS): { us: string[]; kr: string[] } {
  const P = [...new Set([...pop, ...fill].filter(ok))], K = [...new Set(kr.filter(ok))];
  const us = [...new Set([...P.slice(0, POP_N), ...K, ...P])].slice(0, n);
  const krf = [...new Set([...K, ...P])].slice(0, n);
  return { us, kr: krf };
}
/** 홈 인라인 스크립트와 같은 판단(테스트용): 지금 한국 먼저인지. w = 한국 정규장 [시작, 끝](ms), until = 목록이 판단할 수 있는 끝 */
export function krFirst(now: number, w: [number, number][], until: number): boolean {
  if (now > until) return true; // 목록이 오래됨: 한국 먼저
  return !w.some(([a, b]) => now >= a && now < b);
}
/** 홈 인라인 스크립트로 넘기는 한국 정규장 목록(작게): B = from 날의 한국 자정(ms), O·C = 가장 흔한 시작·끝(자정부터 분),
 *  M = 거래일 비트(B부터 d일째 = 1<<d), X = 시작·끝이 O·C와 다른 날 {d: [시작, 끝]}, E = 판단할 수 있는 끝(B부터 분, from + days일) */
export function krWire(from: number, w: [number, number][], days = 14): { B: number; O: number; C: number; M: number; X: Record<number, [number, number]>; E: number } {
  const KST = 9 * 3_600_000, B = Math.floor((from + KST) / 86_400_000) * 86_400_000 - KST;
  const parts = w.map(([a, z]) => { const d = Math.floor((a - B) / 86_400_000), o = (a - B) / 60_000 - d * 1440; return [d, o, o + (z - a) / 60_000]; }).filter(([d]) => d < 31);
  const mode = (i: number) => { const c = new Map<number, number>(); for (const p of parts) c.set(p[i], (c.get(p[i]) ?? 0) + 1); return [...c].sort((x, y) => y[1] - x[1])[0]?.[0] ?? 0; };
  const O = mode(1), C = mode(2), X: Record<number, [number, number]> = {};
  let M = 0;
  for (const [d, o, c] of parts) { M |= 1 << d; if (o !== O || c !== C) X[d] = [o, c]; }
  return { B, O, C, M, X, E: Math.round((from - B) / 60_000) + days * 1440 };
}
/** 홈 첫 그리기 전 인라인 스크립트(HomePage.astro): krWire 값을 글자로 넣어 krFirst와 같은 판단 → window.__wgKF, 한국 먼저면 코스피200 타일을 맨 앞으로 */
export function krScript(k: ReturnType<typeof krWire>): string {
  return `!function(){var n=(Date.now()-${k.B})/6e4,d=n/1440|0,m=n-d*1440,s=${JSON.stringify(k.X)}[d]||[${k.O},${k.C}],x=document.querySelector('#home .ix'),t=x.querySelector('[data-t=KR200]');(window.__wgKF=n>${k.E}||!(${k.M}>>d&1)||m<s[0]||m>=s[1])&&t&&x.prepend(t)}()`;
}

/** 검색창 인기 목록(/api/popular): 홈 인기 탭과 같은 순서를 n개까지 길게(최근 검색을 빼고 채우기 위해). kf = 한국 먼저(한국 정규장이 아닐 때) */
export function searchPopList(pop: string[], kr: string[], fill: string[], ok: (t: string) => boolean, kf: boolean, n: number): string[] {
  const pl = popLists(pop, kr, fill, ok, n);
  return kf ? pl.kr : pl.us;
}
