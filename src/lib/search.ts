// 검색 매칭/정렬. 서버 호출 없이 브라우저에서만 돈다.
// 정렬 키: 지원 종목 우선 → 매칭 등급(티커 완전일치 > 접두어 > 포함 > 초성) → 거래대금.

export interface SearchItem {
  t: string; // 티커
  ko?: string; // 한글명
  en?: string; // 영문명
  m: 'US' | 'KR'; // 시장
  s?: 1; // 1 = 주말 시세 지원 종목
  v?: number; // 24h 거래대금(USD), 지원 종목만
  l?: 1; // 1 = 유동성 낮음
  a?: string[]; // 별칭
  i?: 1; // 1 = 로고 아이콘 있음(지원 종목만)
  c?: string; // 한국 종목코드(지원 종목 SMSN ↔ 전체 목록 005930 중복 제거용)
  h?: string; // 헤드라인 거래소("bn:IONQUSDT"), 지원 종목만: 미리 구독용
}

export interface Prepared extends SearchItem {
  _t: string; _ko: string; _en: string; _a: string[]; _cho: string[];
}

const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';

/** 한글 음절을 초성으로 바꾼다. 한글이 아닌 글자는 그대로 둔다(SK하이닉스 → skㅎㅇㄴㅅ) */
export function choseong(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    out += c >= 0xac00 && c <= 0xd7a3 ? CHO[Math.floor((c - 0xac00) / 588)] : ch;
  }
  return out;
}

/** 검색용 정규화: NFC, 소문자, 공백·구두점 제거 */
export const norm = (s: string) =>
  s.normalize('NFC').toLowerCase().replace(/[\s.,·'’&()\-_/]+/g, '');

/** 입력에 한글 자모(초성)가 있으면 초성 검색 대상 */
const hasJamo = (q: string) => /[ㄱ-ㅎ]/.test(q);

export function prepare(x: SearchItem): Prepared {
  const _ko = norm(x.ko ?? '');
  const _a = (x.a ?? []).map(norm);
  return {
    ...x,
    _t: x.t.toLowerCase(),
    _ko,
    _en: norm(x.en ?? ''),
    _a,
    _cho: [choseong(_ko), ..._a.map(choseong)].filter(Boolean),
  };
}

/** 매칭 등급. 0=티커 완전일치, 1=접두어, 2=포함, 3=초성, -1=불일치 */
export function tier(p: Prepared, q: string): number {
  if (!q) return -1;
  if (p._t === q || (p.c && p.c === q)) return 0;
  const fields = [p._t, p._ko, p._en, ...p._a];
  if (fields.some((f) => f && f.startsWith(q))) return 1;
  if (fields.some((f) => f && f.includes(q))) return 2;
  if (hasJamo(q) && p._cho.some((c) => c.includes(q))) return 3;
  return -1;
}

export function search(items: Prepared[], raw: string, limit = 8): Prepared[] {
  const q = norm(raw);
  if (!q) return [];
  const hits: { p: Prepared; k: number }[] = [];
  for (const p of items) {
    const k = tier(p, q);
    if (k >= 0) hits.push({ p, k });
  }
  hits.sort(
    (a, b) =>
      (b.p.s ?? 0) - (a.p.s ?? 0) ||
      a.k - b.k ||
      (b.p.v ?? 0) - (a.p.v ?? 0) ||
      a.p.t.length - b.p.t.length ||
      (a.p.t < b.p.t ? -1 : 1),
  );
  // 같은 티커가 지원/전체 목록 양쪽에 있으면 지원 쪽만 남긴다
  const seen = new Set<string>();
  const out: Prepared[] = [];
  for (const { p } of hits) {
    const key = p.c ?? p.t; // KR 코드(숫자)와 미국 티커는 겹치지 않는다
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
    if (out.length === limit) break;
  }
  return out;
}
