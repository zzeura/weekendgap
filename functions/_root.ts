// 루트(/) → Accept-Language로 /ko 또는 /en. 기본 ko. (q 값이 가장 높은 언어를 고른다)
// 쿼리는 유지한다(?wg_internal=1 같은 표시가 리다이렉트에서 사라지지 않게). 테스트에서 부르도록 PagesFunction 타입 없이 둔다
export function rootRedirect(request: Request): Response {
  const header = request.headers.get('accept-language') ?? '';
  let best: 'ko' | 'en' = 'ko';
  let bestQ = -1;
  for (const part of header.split(',')) {
    const [tag, ...params] = part.trim().toLowerCase().split(';');
    const q = Number(params.find((p) => p.trim().startsWith('q='))?.split('=')[1] ?? 1);
    const lang = tag.startsWith('ko') ? 'ko' : tag.startsWith('en') ? 'en' : null;
    if (lang && q > bestQ) { best = lang; bestQ = q; }
  }
  const url = new URL(request.url);
  return new Response(null, {
    status: 302,
    headers: { location: `${url.origin}/${best}${url.search}`, vary: 'Accept-Language', 'cache-control': 'private, max-age=0' },
  });
}
