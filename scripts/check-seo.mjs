// 색인 점검(수동): 로컬 빌드(dist)의 sitemap·robots·canonical·hreflang·구조화 데이터·404를 확인해 docs/seo-check.md에 표로 쓴다.
//   WG_SKIP_REFRESH=1 npm run build:pages && node scripts/check-seo.mjs            → dist만
//   node scripts/check-seo.mjs --live                                             → 운영 404 상태 코드도 확인(요청 3회, wg_internal 쿠키)
// 거래소 호출 없음. 운영 확인은 CLAUDE.md 규칙대로 wg_internal=1 표시.
import fs from 'node:fs';
import path from 'node:path';

const DIST = 'dist', SITE = 'https://weekendgap.com';
const LIVE = process.argv.includes('--live');
const rd = (f) => fs.readFileSync(path.join(DIST, f), 'utf8');
const rows = []; // [항목, 결과, 비고]
const ok = (b) => (b ? '✓' : '✗');

// ── 페이지 수집(dist/{ko,en}/**/*.html, /ko.html·/en.html = 홈)
function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(path.join(DIST, dir), { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p)); else if (e.name.endsWith('.html')) out.push(p);
  }
  return out;
}
const files = ['ko.html', 'en.html', ...walk('ko'), ...walk('en')];
const urlOf = (f) => `${SITE}/${f.replace(/\.html$/, '').replace(/\/index$/, '')}`;
const meta = (h, re) => h.match(re)?.[1] ?? null;
const pages = files.map((f) => {
  const h = rd(f);
  return {
    f, url: urlOf(f), h,
    noindex: /<meta name="robots" content="noindex/.test(h),
    canonical: meta(h, /<link rel="canonical" href="([^"]+)"/),
    alt: Object.fromEntries([...h.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map((m) => [m[1], m[2]])),
    title: meta(h, /<title>([^<]*)<\/title>/),
    desc: meta(h, /<meta name="description" content="([^"]*)"/),
  };
});
const tpl = (p) => /\/nofutures$/.test(p.url); // 미들웨어가 쓰는 템플릿(path 없음, noindex)
const pub = pages.filter((p) => !tpl(p));

// ── sitemap
const sm = rd('sitemap.xml');
const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?/g)].map((m) => ({ loc: m[1], mod: m[2] ?? null }));
const inSm = new Set(locs.map((x) => x.loc));
const indexable = pub.filter((p) => !p.noindex);
const missing = indexable.filter((p) => !inSm.has(p.url)).map((p) => p.url);
const noidxIn = pub.filter((p) => p.noindex && inSm.has(p.url)).map((p) => p.url);
const extra = locs.filter((x) => !pub.some((p) => p.url === x.loc)).map((x) => x.loc);
const mods = locs.reduce((a, x) => (a[x.mod ?? '(없음)'] = (a[x.mod ?? '(없음)'] ?? 0) + 1, a), {});
const enNoindex = pub.filter((p) => p.url.startsWith(`${SITE}/en`) && p.noindex).length, enAll = pub.filter((p) => p.url.startsWith(`${SITE}/en`)).length;
rows.push(['sitemap: 색인 가능한 공개 페이지가 모두 들어 있음', ok(!missing.length), `${locs.length}개 URL, 빠진 것 ${missing.length}${missing.length ? `: ${missing.slice(0, 5).join(', ')}` : ''}`]);
rows.push(['sitemap: noindex 페이지가 없음', ok(!noidxIn.length), noidxIn.slice(0, 5).join(', ') || '없음']);
rows.push(['sitemap: 실제로 없는 주소가 없음', ok(!extra.length), extra.slice(0, 5).join(', ') || '없음']);
rows.push(['sitemap: 묶음 페이지(/ko/us·/ko/kr) 포함', ok(inSm.has(`${SITE}/ko/us`) && inSm.has(`${SITE}/ko/kr`)), '']);
rows.push(['sitemap: lastmod', ok(!mods['(없음)'] || mods['(없음)'] < locs.length), Object.entries(mods).map(([k, v]) => `${k} ${v}개`).join(', ') + ' (시세 페이지 = 빌드 커밋 시각과 스냅샷 시각 중 늦은 날짜, 글 페이지 = 파일 마지막 커밋 날짜)']);
// lastmod 신선도: 7일 넘게 오래된 값이 있으면 경고(시세 페이지 날짜가 스냅샷에 묶여 멈춘 경우 등)
const STALE_DAYS = 7, nowDay = Date.parse(new Date().toISOString().slice(0, 10));
const stale = locs.filter((x) => x.mod && (nowDay - Date.parse(x.mod)) / 86_400_000 > STALE_DAYS);
const staleBy = stale.reduce((a, x) => (a[x.mod] = (a[x.mod] ?? 0) + 1, a), {});
rows.push([`sitemap: lastmod가 ${STALE_DAYS}일 넘게 오래된 주소 없음`, stale.length ? '⚠' : '✓', stale.length ? `${stale.length}개: ${Object.entries(staleBy).map(([k, v]) => `${k} ${v}개`).join(', ')}(글 페이지는 내용이 안 바뀌었으면 정상)` : '없음']);
// 종목 페이지 JSON-LD dateModified 날짜 = sitemap lastmod
const modOf = new Map(locs.map((x) => [x.loc, x.mod]));
const mismatch = pages.filter((p) => /\/ko\/stock\//.test(p.url) && modOf.has(p.url)).filter((p) => {
  const dm = p.h.match(/"dateModified":"([^"]+)"/)?.[1];
  return !dm || dm.slice(0, 10) !== modOf.get(p.url);
}).map((p) => p.f);
rows.push(['종목 페이지 JSON-LD dateModified = sitemap lastmod', ok(!mismatch.length), mismatch.slice(0, 5).join(', ') || '모두 같음']);
rows.push(['영문 페이지', enNoindex === enAll ? '참고' : '✓', `영문 ${enAll}쪽 중 noindex ${enNoindex}쪽(src/config.ts EN_INDEXABLE = false라 sitemap에서도 빠짐. 의도된 설정)`]);

// ── robots
const rb = rd('robots.txt');
rows.push(['robots.txt: sitemap 주소', ok(rb.includes(`Sitemap: ${SITE}/sitemap.xml`)), '']);
rows.push(['robots.txt: /api/·/admin/ 막힘', ok(/Disallow: \/api\//.test(rb) && /Disallow: \/admin\//.test(rb)), rb.split('\n').filter((l) => l.startsWith('Disallow')).join(' · ')]);

// ── canonical·hreflang(짝: ko ↔ en, x-default = ko)
const badCan = pub.filter((p) => p.canonical !== p.url).map((p) => p.f);
const badAlt = pub.filter((p) => {
  const sub = p.url.replace(/^https:\/\/weekendgap\.com\/(ko|en)/, '');
  return p.alt.ko !== `${SITE}/ko${sub}` || p.alt.en !== `${SITE}/en${sub}` || p.alt['x-default'] !== `${SITE}/ko${sub}`;
}).map((p) => p.f);
const byUrl = new Map(pub.map((p) => [p.url, p]));
const noPair = pub.filter((p) => !byUrl.has(p.alt.ko) || !byUrl.has(p.alt.en)).map((p) => p.f);
rows.push([`canonical = 자기 주소(${pub.length}쪽)`, ok(!badCan.length), badCan.slice(0, 5).join(', ') || '모두 일치']);
rows.push(['hreflang ko·en·x-default', ok(!badAlt.length), badAlt.slice(0, 5).join(', ') || '모두 있음']);
rows.push(['hreflang 짝 페이지가 실제로 있음', ok(!noPair.length), noPair.slice(0, 5).join(', ') || '모두 있음']);
const noTitle = pub.filter((p) => !p.title || !p.desc).map((p) => p.f);
rows.push(['title·description 있음', ok(!noTitle.length), noTitle.slice(0, 5).join(', ') || '모두 있음']);
const dupT = Object.entries(pub.filter((p) => !p.noindex).reduce((a, p) => (a[p.title] = (a[p.title] ?? 0) + 1, a), {})).filter(([, n]) => n > 1);
rows.push(['색인 페이지 title 중복 없음', ok(!dupT.length), dupT.slice(0, 3).map(([t, n]) => `${t} ×${n}`).join(', ') || '없음']);

// ── 구조화 데이터(종목 페이지 WebPage + FAQPage, 홈 WebSite)
const ld = (h) => [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => { try { return JSON.parse(m[1]); } catch { return 'ERR'; } });
const stockPages = pub.filter((p) => /\/stock\//.test(p.url));
const ldErr = [];
for (const p of stockPages) {
  const xs = ld(p.h);
  if (!xs.length || xs.includes('ERR')) { ldErr.push(`${p.f}: JSON 오류`); continue; }
  const g = xs.flatMap((x) => x['@graph'] ?? [x]);
  const wp = g.find((x) => x['@type'] === 'WebPage');
  const fq = g.find((x) => x['@type'] === 'FAQPage');
  if (!wp?.name || !wp?.url && !wp?.description) ldErr.push(`${p.f}: WebPage name/description`);
  if (!fq || !fq.mainEntity?.length || fq.mainEntity.some((q) => q['@type'] !== 'Question' || !q.name || q.acceptedAnswer?.['@type'] !== 'Answer' || !q.acceptedAnswer?.text)) ldErr.push(`${p.f}: FAQPage 필드`);
}
rows.push([`종목 페이지 구조화 데이터(${stockPages.length}쪽: WebPage·FAQPage 필수 필드)`, ok(!ldErr.length), ldErr.slice(0, 5).join(', ') || '누락 없음']);
const home = ld(rd('ko.html')).flatMap((x) => x['@graph'] ?? [x]).find((x) => x['@type'] === 'WebSite');
rows.push(['홈 WebSite: name·alternateName·url', ok(home?.name === '주말갭' && Array.isArray(home?.alternateName) && home?.url), home ? `name ${home.name}, alternateName ${JSON.stringify(home.alternateName)}` : '없음']);

// ── 검색 엔진 소유 확인 메타(홈 <head>에 정확히 한 번)
const homeHead = rd('ko.html').split('</head>')[0];
const nv = [...homeHead.matchAll(/<meta name="naver-site-verification" content="([^"]+)"/g)];
rows.push(['네이버 소유 확인 메타(홈 <head>에 1번)', ok(nv.length === 1), nv.length ? `${nv.length}번, content ${nv[0][1]}` : '없음(src/config.ts NAVER_SITE_VERIFICATION 비어 있음)']);

// ── 404
const nf = rd('404.html');
rows.push(['404.html: 있음·noindex', ok(/noindex/.test(nf)), 'Cloudflare Pages가 없는 주소에 404.html을 404 상태로 준다']);
if (LIVE) {
  const opt = { redirect: 'manual', headers: { cookie: 'wg_internal=1', 'user-agent': 'weekendgap-seo-check' } };
  for (const [u, want, note] of [['/ko/no-such-page-xyz', 404, '없는 일반 주소'], ['/ko/stock/ZZZZQX', 404, '목록에 없는 종목 주소(미들웨어 → 404 페이지)'], ['/ko/stock/AAPL', 200, '정상 종목']]) {
    const r = await fetch(`${SITE}${u}`, opt).catch(() => null);
    rows.push([`운영 ${u}`, ok(r?.status === want), `${note}: 상태 ${r?.status ?? '실패'}(기대 ${want})`]);
  }
}
rows.push(['없어진 종목 주소', '참고', '거래 중단 종목은 정적 페이지 유지 + 배너, 30일 뒤 noindex·sitemap 제외(data/retired.json, 지금 0개). 선물이 없는 상장 종목은 미들웨어가 "선물 없음" 페이지(noindex, 신규 상장이면 실시간)로, 목록에 없는 주소는 404'])

const md = `# 색인 점검 (${new Date().toISOString().slice(0, 10)})

\`node scripts/check-seo.mjs${LIVE ? ' --live' : ''}\` 결과(로컬 빌드 dist 기준${LIVE ? ', 404는 운영 확인' : ''}). 공개 페이지 ${pub.length}쪽(한국어 ${pub.filter((p) => p.url.startsWith(`${SITE}/ko`)).length}·영문 ${enAll}), sitemap ${locs.length}개.

| 항목 | 결과 | 비고 |
|---|---|---|
${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}
`;
fs.writeFileSync('docs/seo-check.md', md);
console.log(md);
process.exit(rows.some((r) => r[1] === '✗') ? 1 : 0); // ⚠(경고)는 실패로 치지 않는다
