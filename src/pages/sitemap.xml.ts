// sitemap.xml: /ko 전 페이지 + 종목 페이지(거래 중단 30일 경과 종목·미지원 페이지 제외). /en은 EN_INDEXABLE일 때만.
import { stocks } from '../lib/data';
import { SITE, EN_INDEXABLE } from '../config';

export function GET() {
  const langs = EN_INDEXABLE ? ['ko', 'en'] : ['ko'];
  const paths = ['', '/stocks', '/accuracy', '/methodology', '/privacy', '/terms', ...stocks.filter((s) => !s.retiredNoindex).map((s) => `/stock/${s.t}`)];
  const today = new Date().toISOString().slice(0, 10);
  const urls = paths.flatMap((p) => langs.map((l) => {
    const alt = ['ko', 'en'].map((x) => `<xhtml:link rel="alternate" hreflang="${x}" href="${SITE}/${x}${p}"/>`).join('');
    return `<url><loc>${SITE}/${l}${p}</loc><lastmod>${today}</lastmod>${EN_INDEXABLE ? alt : ''}</url>`;
  }));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join('')}</urlset>\n`;
  return new Response(xml, { headers: { 'content-type': 'application/xml' } });
}
