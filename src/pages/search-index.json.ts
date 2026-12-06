// 1단계 검색 인덱스: 주말 시세 지원 종목만(즉시 로드, 5KB 내외)
import { stocks } from '../lib/data';
import type { SearchItem } from '../lib/search';

const KRX_CODE: Record<string, string> = { SMSN: '005930', SKHX: '000660', HYUNDAI: '005380' };

export function GET() {
  const items: SearchItem[] = stocks
    .filter((s) => !s.retired)
    .map((s) => ({
      t: s.t, ko: s.ko, en: s.en, m: s.mkt, s: 1 as const,
      v: Math.round(s.vol),
      ...(s.liq === 'low' ? { l: 1 as const } : {}),
      ...(s.aliases.length ? { a: s.aliases } : {}),
      ...(KRX_CODE[s.t] ? { c: KRX_CODE[s.t] } : {}),
    }));
  return new Response(JSON.stringify(items), { headers: { 'content-type': 'application/json' } });
}
