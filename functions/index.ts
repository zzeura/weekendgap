// 루트(/) → Accept-Language로 /ko 또는 /en. 기본 ko. (q 값이 가장 높은 언어를 고른다)
export const onRequestGet: PagesFunction = ({ request }) => {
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
    headers: { location: `${url.origin}/${best}`, vary: 'Accept-Language', 'cache-control': 'private, max-age=0' },
  });
};
