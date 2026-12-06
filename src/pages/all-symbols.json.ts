// 2단계 검색 인덱스: 미국(SEC)·한국(DART) 상장 종목 전체. 첫 입력 때 지연 로드한다.
import all from '../../data/all-symbols.json';

export function GET() {
  return new Response(JSON.stringify(all), { headers: { 'content-type': 'application/json' } });
}
