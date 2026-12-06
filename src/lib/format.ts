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

/** 변화액: 기준 가격과 같은 소수 자릿수로(1달러 미만 변화도 $0.64처럼 2자리) */
export const usdLike = (v: number, ref: number) => `$${n(ref < 1 ? 4 : 2, ref < 1 ? 4 : 2).format(v)}`;

/** 지수: 통화 없이 포인트 */
export const pts = (v: number) => n(2, 2).format(v);

/** 원화: 정수 + '원' */
export const krw = (v: number, lang: Lang = 'ko') =>
  lang === 'ko' ? `${n(0, 0).format(Math.round(v))}원` : `₩${n(0, 0).format(Math.round(v))}`;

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
