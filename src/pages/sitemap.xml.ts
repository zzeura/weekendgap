// sitemap.xml: /ko 전 페이지(시장 묶음 /us·/kr 포함) + 종목 페이지(거래 중단 30일 경과 종목·미지원 페이지 제외). /en은 EN_INDEXABLE일 때만.
// lastmod: 시세 페이지(홈·목록·묶음·종목·지수)는 빌드 커밋 시각과 스냅샷 시각 중 늦은 값(src/lib/build-date.ts, 종목 JSON-LD dateModified와 같음),
//   글 페이지(약관·개인정보처리방침·가격 안내·정확도 기록)는 그 페이지 파일의 마지막 커밋 날짜
// (얕은 클론 등으로 git 기록을 못 읽으면 lastmod를 생략한다 — 틀린 날짜보다 없는 편이 낫다)
import { execFileSync } from 'node:child_process';
import { stocks } from '../lib/data';
import { liveModifiedDate, gitModified, GUIDE_FILES } from '../lib/build-date';
import { guides } from '../lib/guides';
import { SITE, EN_INDEXABLE } from '../config';
import { SK_PATH, GUIDE_PATH } from '../lib/seo';

const DOCS: Record<string, string[]> = {
  '/accuracy': ['src/components/pages/Accuracy.astro'],
  '/methodology': ['src/components/pages/Methodology.astro', 'data/close-check.json'],
  '/privacy': ['src/components/pages/Privacy.astro'],
  '/terms': ['src/components/pages/Terms.astro'],
};
function gitDate(files: string[]): string | null {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cs', '--', ...files], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(out) ? out : null;
  } catch { return null; }
}

export function GET() {
  const langs = EN_INDEXABLE ? ['ko', 'en'] : ['ko'];
  const data = liveModifiedDate();
  const live = ['', '/stocks', '/us', '/kr', ...stocks.filter((s) => !s.retiredNoindex).map((s) => `/stock/${s.t}`)];
  const pages: [string, string | null][] = [...live.map((p) => [p, data] as [string, string]), ...Object.entries(DOCS).map(([p, f]) => [p, gitDate(f)] as [string, string | null])];
  // 한국어에만 있는 페이지(삼전닉스·안내 글): ko 주소만, hreflang 대체 링크 없음
  // 안내 글(/ko/guide 목록 + 글 5편): lastmod = 글 내용 파일의 마지막 커밋 날짜(글 JSON-LD dateModified와 같은 값)
  const gmod = gitModified(GUIDE_FILES)?.slice(0, 10) ?? null;
  const koOnly = ([[SK_PATH, data], [GUIDE_PATH, gmod], ...guides().map((g) => [`${GUIDE_PATH}/${g.slug}`, gmod])] as [string, string | null][])
    .map(([p, mod]) => `<url><loc>${SITE}/ko${p}</loc>${mod ? `<lastmod>${mod}</lastmod>` : ''}</url>`);
  const urls = pages.flatMap(([p, mod]) => langs.map((l) => {
    const alt = ['ko', 'en'].map((x) => `<xhtml:link rel="alternate" hreflang="${x}" href="${SITE}/${x}${p}"/>`).join('');
    return `<url><loc>${SITE}/${l}${p}</loc>${mod ? `<lastmod>${mod}</lastmod>` : ''}${EN_INDEXABLE ? alt : ''}</url>`;
  }));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join('')}${koOnly.join('')}</urlset>\n`;
  return new Response(xml, { headers: { 'content-type': 'application/xml' } });
}
