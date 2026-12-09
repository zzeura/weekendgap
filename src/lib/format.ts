// 숫자/시간 표시. 서버 렌더링과 클라이언트 갱신이 같은 함수를 써서 글자 폭이 흔들리지 않게 한다.
export type Lang = 'ko' | 'en';

const nf = new Map<string, Intl.NumberFormat>();
function n(min: number, max: number): Intl.NumberFormat {
  const k = `${min}:${max}`;
  let f = nf.get(k);
  if (!f) nf.set(k, (f = new Intl.NumberFormat('en-US', { minimumFractionDigits: min, maximumFractionDigits: max })));
  return f;
}

/** USD 가격: 1 미만은 소수 4자리, 그 외 2자리 */
export const usd = (px: number) => `$${n(px < 1 ? 4 : 2, px < 1 ? 4 : 2).format(px)}`;

/** 달러 가격의 소수 자릿수: $1 이상 2자리, 미만 4자리 */
export const usdDigits = (px: number) => (px < 1 ? 4 : 2);
/** 소수 d자리 반올림(화면에 보이는 값) */
export const roundTo = (v: number, d: number) => { const k = 10 ** d; return Math.round(v * k) / k; };
/** 변화액: 기준 가격과 같은 소수 자릿수로(가격이 $1 이상이면 2자리, 미만이면 4자리) */
export const usdLike = (v: number, ref: number) => `$${n(usdDigits(ref), usdDigits(ref)).format(v)}`;
/**
 * 등락 금액(달러): 화면에 보이는 가격끼리의 차이. 현재가·기준가를 각자 표시 자릿수로 반올림한 뒤 빼고,
 * 현재가와 같은 자릿수로 표시한다(부호 제외 절댓값 문자열과 부호 판단용 값을 돌려준다)
 */
export function usdDiff(px: number, base: number): { v: number; text: string } {
  const d = usdDigits(px);
  const v = roundTo(roundTo(px, d) - roundTo(base, usdDigits(base)), d);
  return { v, text: usdLike(Math.abs(v), px) };
}

/** 지수: 통화 없이 포인트 */
export const pts = (v: number) => n(2, 2).format(v);

/** 원화: ₩ + 정수 */
export const krw = (v: number, _lang: Lang = 'ko') => `₩${n(0, 0).format(Math.round(v))}`;

/**
 * KRX 호가가격단위(유가증권·코스닥 공통, 2023-01-25 시행. 한국투자증권 안내·찾기쉬운생활법령(업무규정 시행세칙)으로 확인):
 * 2천 미만 1원 / 2천~5천 5원 / 5천~2만 10원 / 2만~5만 50원 / 5만~20만 100원 / 20만~50만 500원 / 50만 이상 1,000원
 */
export function krxTick(v: number): number {
  return v < 2_000 ? 1 : v < 5_000 ? 5 : v < 20_000 ? 10 : v < 50_000 ? 50 : v < 200_000 ? 100 : v < 500_000 ? 500 : 1_000;
}
/** 원화 가격을 호가 단위로 반올림한 값 */
export const krxRound = (v: number) => { const t = krxTick(v); return Math.round(v / t) * t; };
/** 한국 종목 원화 표시(호가 단위 반올림) */
export const krwTick = (v: number) => krw(krxRound(v));

/** 등락률: +1.23% / −0.45% (마이너스는 폭이 같은 U+2212) */
export function pct(r: number | null, digits = 2): string {
  if (r === null || !Number.isFinite(r)) return '—';
  const v = r * 100;
  const s = n(digits, digits).format(Math.abs(v));
  if (Number(s) === 0) return `${s}%`;
  return `${v > 0 ? '+' : '−'}${s}%`;
}

/** 등락률(화살표): ▲4.95% / ▼1.23% / 0.00% */
export function pctArrow(r: number | null, digits = 2): string {
  if (r === null || !Number.isFinite(r)) return '—';
  const s = n(digits, digits).format(Math.abs(r * 100));
  if (Number(s) === 0) return `${s}%`;
  return `${r > 0 ? '▲' : '▼'}${s}%`;
}

/** 등락 방향. 소수 둘째 자리로 반올림해 0이면 flat(회색, 화살표 없음) */
export const dir = (r: number | null) =>
  r === null || !Number.isFinite(r) || Math.abs(r * 100) < 0.005 ? 'flat' : r > 0 ? 'up' : 'down';

/**
 * 등락(사이트 공용, 종목 페이지·홈 목록·지수 타일·전체 목록·움직인 종목·차트 툴팁 모두 이 함수로):
 * %·금액·색·화살표를 모두 "화면에 보이는 가격"과 "화면에 보이는 기준가"끼리 계산한다.
 *  - 단위는 종목의 본래 통화: 한국 상장 = 원화(KRX 호가 단위로 반올림한 값끼리), 미국 상장 = 달러(표시 자릿수 $1 이상 2자리·미만 4자리로 반올림한 값끼리),
 *    지수 = 포인트(소수 2자리). $|원 토글은 큰 가격 표시만 바꾸고 %는 그대로(본래 통화 기준).
 *  - 표시 가격 = 표시 기준가면, 또는 표시 %가 0.00%로 반올림되면(예: 원값 +0.004%) r 0, 'flat'(중립 회색), "0.00%"(화살표 없음), 금액 없음.
 *  - 색은 이 dir 하나로만: 등락 숫자·종목 차트 선·홈 스파크라인 모두(차트 첫 점·원값 비교 금지).
 * px·base는 본래 통화 값으로 넘긴다(한국 상장은 달러 × 환율).
 */
export type Unit = 'usd' | 'krw' | 'pts';
export type Dir = 'up' | 'down' | 'flat';
/** 방향 → 색 변수(숫자 class .up/.down/.flat과 같은 변수: global.css). 캔버스 차트가 쓴다 */
export const toneVar = (d: Dir) => (d === 'up' ? '--up' : d === 'down' ? '--down' : '--mu');
export interface Move { r: number; dir: Dir; pct: string; sign: '+' | '−' | ''; amt: string }
// 화면 문자열과 똑같이 반올림(Intl 포맷 결과를 다시 숫자로): 31.215 → 화면 $31.21 → 31.21
const fmtNum = (v: number, d: number) => Number(n(d, d).format(v).replace(/,/g, ''));
const shownVal = (v: number, u: Unit) => (u === 'krw' ? krxRound(v) : fmtNum(v, u === 'usd' ? usdDigits(v) : 2));
export function move(px: number, base: number, u: Unit): Move {
  const p = shownVal(px, u), b = shownVal(base, u);
  const d = u === 'krw' ? p - b : roundTo(p - b, u === 'usd' ? Math.max(usdDigits(px), usdDigits(base)) : 2);
  if (d === 0 || !(b > 0)) return { r: 0, dir: 'flat', pct: `${n(2, 2).format(0)}%`, sign: '', amt: '' };
  const r = d / b, up = d > 0;
  const pc = n(2, 2).format(Math.abs(r * 100));
  if (Number(pc) === 0) return { r: 0, dir: 'flat', pct: `${pc}%`, sign: '', amt: '' }; // 화면 0.00% → 중립(숫자·차트 같은 색)
  const a = Math.abs(d);
  return {
    r, dir: up ? 'up' : 'down',
    pct: `${up ? '▲' : '▼'}${pc}%`,
    sign: up ? '+' : '−',
    amt: u === 'krw' ? krw(a) : u === 'usd' ? usdLike(a, px) : pts(a),
  };
}
/**
 * 한국 상장 종목 FX 중립: 원화 환산에 "지금 환율"이 아니라 기준가와 함께 고정한 기준 시점 환율(bfx)을 쓴다.
 *  - 등락률 = 지금 선물가(USD) ÷ 기준 시점 선물가(USD) − 1 (환율 없음: 같은 bfx로 양쪽을 곱하므로 비율 그대로)
 *  - 원화 표시가 = 기준가(USD × bfx, 원화) × (1 + 등락률) = 지금 선물가 × bfx → KRX 호가 단위 반올림
 *  - 지금 환율이 바뀌어도 원화가·등락률은 그대로. 달러 보조 표시는 지금 USD 가격 그대로(pricePair)
 * 미국 상장·지수는 지금 환율(원화 병기만 바뀐다). bfx가 없으면(기준가 없음·옛 기록) 지금 환율
 */
export const rateFor = (lst: string, rate: number, bfx?: number | null) => (lst === 'KR' && bfx && bfx > 0 ? bfx : rate);
/** 종목의 본래 통화로 등락: kind·상장시장·환율로 단위를 고른다(한국 상장은 rate에 rateFor(…, bfx)를 넘긴다) */
export const moveOf = (kind: string, lst: string, px: number, base: number, rate: number): Move =>
  kind === 'index' ? move(px, base, 'pts') : lst === 'KR' ? move(px * rate, base * rate, 'krw') : move(px, base, 'usd');

/**
 * 가격 두 통화 표시 [달러, 원화](사이트 공용: 큰 가격·병기·거래소별 가격·스티키 작은 가격·차트 툴팁·기준가·목록 행).
 * 본래 통화로 먼저 "화면에 보이는 값"을 정하고, 다른 통화는 그 표시값에서 환산한다(반올림 전 원값 × 환율이 아님):
 *  - 미국 상장: 달러 표시값($1 이상 2자리, 미만 4자리) × 환율 → 1원 단위 반올림
 *  - 한국 상장: 원화 = 가격 × 환율(rateFor: 기준 시점 고정 환율) → KRX 호가 단위, 달러 = 지금 USD 가격 그대로(표시 자릿수)
 *  - 지수: 포인트(소수 2자리) 둘 다
 * 원값이 $31.6512 ↔ $31.6489로 흔들려도 화면이 $31.65면 원화도 그대로: 큰 가격이나 환율이 바뀔 때만 바뀐다.
 * px는 달러(거래소 가격).
 */
export function pricePair(kind: string, lst: string, px: number, rate: number): [string, string] {
  if (kind === 'index') { const t = pts(px); return [t, t]; }
  if (lst === 'KR') return [usd(shownVal(px, 'usd')), krw(krxRound(px * rate))];
  const u = shownVal(px, 'usd');
  return [usd(u), krw(u * rate)];
}

/** 거래대금 축약: $1.2M, $850K, 12억 원 */
export function compactUsd(v: number): string {
  if (!(v > 0)) return '$0';
  if (v >= 1e9) return `$${n(1, 1).format(v / 1e9)}B`;
  if (v >= 1e6) return `$${n(1, 1).format(v / 1e6)}M`;
  if (v >= 1e3) return `$${n(0, 0).format(v / 1e3)}K`;
  return `$${n(0, 0).format(v)}`;
}

const WD_KO = ['일', '월', '화', '수', '목', '금', '토'];
const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const weekday = (wd: number, lang: Lang) => (lang === 'ko' ? `${WD_KO[wd]}요일` : WD_EN[wd]);

/** "n초 전", "n분 전" */
export function ago(ms: number, lang: Lang): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (lang === 'ko') {
    if (s < 60) return `${s}초 전`;
    if (s < 3600) return `${Math.floor(s / 60)}분 전`;
    return `${Math.floor(s / 3600)}시간 전`;
  }
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}

/** 남은 시간: "1일 3시간", "2시간 15분", "12분" */
export function until(ms: number, lang: Lang): string {
  const m = Math.max(0, Math.ceil(ms / 60_000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60;
  if (lang === 'ko') {
    if (d) return `${d}일 ${h}시간`;
    if (h) return `${h}시간 ${mi}분`;
    return `${mi}분`;
  }
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${mi}m`;
  return `${mi}m`;
}

/** 스켈레톤 자리 글자: 숫자를 0으로 바꿔 같은 모양·폭만 남긴다(오래된 값을 화면·DOM에 남기지 않음). 실제 값이 오면 교체 */
export const mask = (s: string) => s.replace(/\d/g, '0').replace(/[▲▼]/g, '▲');
