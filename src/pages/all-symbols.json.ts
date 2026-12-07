// 2단계 검색 인덱스: 미국(SEC)·한국(KIND) 상장 종목 전체 + 검색 전용 한글 별명. 검색창 포커스(또는 첫 입력) 때만 로드한다.
// 형식: [티커(한국은 종목코드), 한글명, 영문명, 시장, 별명("a|b", 없으면 생략)]
import all from '../../data/all-symbols.json';
import us from '../../data/aliases.us.ko.json';

export function GET() {
  const A = (us as { a: Record<string, string[]> }).a;
  const rows = (all as [string, string, string, string][]).map((r) => (A[r[0]] ? [...r, A[r[0]].join('|')] : r));
  return new Response(JSON.stringify(rows), { headers: { 'content-type': 'application/json' } });
}
