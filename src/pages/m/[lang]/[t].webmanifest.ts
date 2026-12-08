import type { APIRoute } from 'astro';
import { manifest } from '../../../lib/manifest';
import { stocks } from '../../../lib/data';
import type { Lang } from '../../../lib/format';

export const getStaticPaths = () => (['ko', 'en'] as const).flatMap((lang) => stocks.map((s) => ({ params: { lang, t: s.t } })));
export const GET: APIRoute = ({ params }) => {
  const start = `/${params.lang}/stock/${params.t}`;
  return new Response(JSON.stringify(manifest(params.lang as Lang, start, start)), { headers: { 'content-type': 'application/manifest+json' } });
};
