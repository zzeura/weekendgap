// 색인 점검(수동): 로컬 빌드(dist)의 sitemap·robots·canonical·hreflang·구조화 데이터·404를 확인해 docs/seo-check.md에 표로 쓴다.
//   WG_SKIP_REFRESH=1 npm run build:pages && node scripts/check-seo.mjs            → dist만
//   node scripts/check-seo.mjs --live                                             → 운영 404 상태 코드·대표 주소 이동도 확인(요청 8회, wg_internal 쿠키)
// 거래소 호출 없음. 운영 확인은 CLAUDE.md 규칙대로 wg_internal=1 표시.
import fs from 'node:fs';
import path from 'node:path';
import { unreachable, HOSTS } from './lib/reach.mjs';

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
const ent = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const meta = (h, re) => { const v = h.match(re)?.[1]; return v == null ? null : ent(v); };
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
// 다음 웹마스터도구 인증 줄(src/config.ts DAUM_WEBMASTER_TOKEN): 글자 그대로 정확히 한 번, 맨 아래 줄
const DAUM_LINE = '#DaumWebMasterTool:24cde5d26f8cbf9e4038f067316d7bd880e8ad9fbea3bc2036e386b13000551e:B5EkreSpcB4xXMZcGTwTDQ==';
const daumN = rb.split('\n').filter((l) => l === DAUM_LINE).length;
rows.push(['robots.txt: 다음 인증 줄(정확히 1번·맨 아래)', ok(daumN === 1 && rb.split(DAUM_LINE).length === 2 && rb.trimEnd().split('\n').at(-1) === DAUM_LINE), `${daumN}번`]);
// 안내 글(/ko/guide 목록 + 글): 색인 대상(noindex 없음)·sitemap 포함·canonical 자기 주소·글마다 Article(headline·publisher)
const guideUrls = pub.filter((p) => p.url === `${SITE}/ko/guide` || p.url.startsWith(`${SITE}/ko/guide/`));
const ldOf = (p) => [...p.h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).flatMap((x) => x['@graph'] ?? [x]);
const guideBad = guideUrls.filter((p) => p.noindex || !inSm.has(p.url) || p.canonical !== p.url
  || (p.url !== `${SITE}/ko/guide` && !ldOf(p).some((x) => x['@type'] === 'Article' && x.headline && x.publisher?.name))).map((p) => p.f);
rows.push([`안내 글 공개: 목록 + ${guideUrls.length - 1}편(색인·sitemap·canonical·Article)`, ok(guideUrls.length >= 2 && !guideBad.length), guideBad.slice(0, 3).join(', ') || '모두 정상']);
const guideIn = [['ko.html', 'href="/ko/guide"'], ['ko/methodology.html', '<p><a href="/ko/guide">'], ['ko/stock/NVDA.html', 'href="/ko/guide/us-stock-hours"'], ['ko/stock/SMSN.html', 'href="/ko/guide/kr-stock-hours"'], ['ko/stock/EWY.html', 'href="/ko/guide/us-stock-hours"']]
  .filter(([f, want]) => !fs.existsSync(path.join(DIST, f)) || !rd(f).includes(want)).map(([f]) => f)
  .concat(pub.filter((p) => p.url.startsWith(`${SITE}/en`) && /href="\/ko\/guide/.test(p.h)).slice(0, 3).map((p) => `${p.f}(영문에 링크)`));
rows.push(['안내 글로 들어오는 링크(푸터·가격 안내·종목 거래 시간 표)', ok(!guideIn.length), guideIn.join(', ') || '푸터(한국어)·가격 안내 끝·종목 거래 시간 표(상장 시장 기준, EWY=미국) 모두 있음, 영문 없음']);
// 안내 글 초안(/ko/draft/…): noindex·sitemap 제외·다른 페이지에서 링크 없음(src/lib/guides.ts guideDrafts)
const drafts = pages.filter((p) => p.url.startsWith(`${SITE}/ko/draft/`));
const draftBad = drafts.filter((p) => !p.noindex || inSm.has(p.url)).map((p) => p.f)
  .concat(pages.filter((p) => /href="\/ko\/draft/.test(p.h)).slice(0, 3).map((p) => `${p.f}(초안에 링크)`));
rows.push([`안내 글 초안 ${drafts.length}편: noindex·sitemap 제외·링크 없음`, ok(!draftBad.length), draftBad.slice(0, 3).join(', ') || drafts.map((p) => p.url.replace(SITE, '')).join(', ')]);
// 검색어 반복: 본문 문장(소개 = h-about 섹션, 질문과 답 = .faq card, 메타 설명)에 "야선"·"바이낸스"가 한 페이지 5번 넘게 나오면 경고.
// 화면 라벨(거래소 이름 표시·ⓘ·카드 제목·푸터 출처)과 거래 시간 표·"이 가격의 출처"는 세지 않는다
// (2026-12-11: 보이는 글 전체를 세어 라벨 때문에 종목 페이지마다 경고가 나던 것). 소개·FAQ가 없는 페이지(가격 안내·안내 글)는 메타 설명만
const TERMS = ['야선', '바이낸스'], TERM_MAX = 5;
/** 여는 태그 open부터 짝이 맞는 닫는 태그(tag)까지의 안쪽 HTML(같은 태그 중첩까지 맞춤) */
const blocksOf = (h, open, tag) => {
  const out = [];
  for (let i = h.indexOf(open); i >= 0; i = h.indexOf(open, i + 1)) {
    let depth = 0, j = h.length;
    const re = new RegExp(`<\\/?${tag}\\b[^>]*>`, 'g');
    re.lastIndex = i;
    for (let m; (m = re.exec(h));) { depth += m[0][1] === '/' ? -1 : 1; if (depth === 0) { j = m.index; break; } }
    out.push(h.slice(i + open.length, j));
  }
  return out;
};
const bodyOf = (h) => [...blocksOf(h, '<section class="sec" aria-labelledby="h-about">', 'section'), ...blocksOf(h, '<div class="faq card">', 'div')].join(' ');
const textOf = (p) => `${p.desc ?? ''} ${ent(bodyOf(p.h).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' '))}`;
const termOver = [], termMax = Object.fromEntries(TERMS.map((t) => [t, 0]));
for (const p of pub.filter((x) => !x.noindex)) {
  const tx = textOf(p);
  for (const t of TERMS) { const n = tx.split(t).length - 1; termMax[t] = Math.max(termMax[t], n); if (n > TERM_MAX) termOver.push(`${p.f} ${t}×${n}`); }
}
rows.push([`검색어 반복: ${TERMS.join('·')} 페이지당 ${TERM_MAX}번 이하(색인 페이지)`, termOver.length ? '⚠' : '✓', termOver.length ? `${termOver.length}건: ${termOver.slice(0, 5).join(', ')}` : `최대 ${TERMS.map((t) => `${t} ${termMax[t]}번`).join(', ')}`]);
rows.push(['robots.txt: /api/·/admin/ 막힘', ok(/Disallow: \/api\//.test(rb) && /Disallow: \/admin\//.test(rb)), rb.split('\n').filter((l) => l.startsWith('Disallow')).join(' · ')]);

// ── canonical·hreflang(짝: ko ↔ en, x-default = ko)
const badCan = pub.filter((p) => p.canonical !== p.url).map((p) => p.f);
// 한 언어에만 있는 페이지(src/layouts/Base.astro oneLang, 예: /ko/samsung-skhynix): hreflang 없음이 정상
const ONE_LANG = { has: (u) => u === `${SITE}/ko/samsung-skhynix` || u === `${SITE}/ko/guide` || u.startsWith(`${SITE}/ko/guide/`) || u.startsWith(`${SITE}/ko/draft/`) }; // 안내 글·초안도 한국어만
const badAlt = pub.filter((p) => !ONE_LANG.has(p.url)).filter((p) => {
  const sub = p.url.replace(/^https:\/\/weekendgap\.com\/(ko|en)/, '');
  return p.alt.ko !== `${SITE}/ko${sub}` || p.alt.en !== `${SITE}/en${sub}` || p.alt['x-default'] !== `${SITE}/ko${sub}`;
}).map((p) => p.f);
const byUrl = new Map(pub.map((p) => [p.url, p]));
const noPair = pub.filter((p) => !ONE_LANG.has(p.url)).filter((p) => !byUrl.has(p.alt.ko) || !byUrl.has(p.alt.en)).map((p) => p.f);
rows.push([`canonical = 자기 주소(${pub.length}쪽)`, ok(!badCan.length), badCan.slice(0, 5).join(', ') || '모두 일치']);
rows.push(['hreflang ko·en·x-default', ok(!badAlt.length), badAlt.slice(0, 5).join(', ') || '모두 있음']);
rows.push(['hreflang 짝 페이지가 실제로 있음', ok(!noPair.length), noPair.slice(0, 5).join(', ') || '모두 있음']);
const noTitle = pub.filter((p) => !p.title || !p.desc).map((p) => p.f);
rows.push(['title·description 있음', ok(!noTitle.length), noTitle.slice(0, 5).join(', ') || '모두 있음']);
const dupT = Object.entries(pub.filter((p) => !p.noindex).reduce((a, p) => (a[p.title] = (a[p.title] ?? 0) + 1, a), {})).filter(([, n]) => n > 1);
rows.push(['색인 페이지 title 중복 없음', ok(!dupT.length), dupT.slice(0, 3).map(([t, n]) => `${t} ×${n}`).join(', ') || '없음']);
const dupD = Object.entries(pub.filter((p) => !p.noindex).reduce((a, p) => (a[p.desc] = (a[p.desc] ?? 0) + 1, a), {})).filter(([, n]) => n > 1);
rows.push(['색인 페이지 메타 설명 중복 없음', ok(!dupD.length), dupD.slice(0, 3).map(([t, n]) => `${t.slice(0, 40)}… ×${n}`).join(', ') || '없음']);
// 영문(noindex)도 같은 문구가 두 페이지 이상이면 표시만(색인 대상이 아니라 실패로 치지 않음)
const enDup = Object.entries(pub.filter((p) => p.noindex).reduce((a, p) => (a[p.title] = (a[p.title] ?? 0) + 1, a), {})).filter(([, n]) => n > 1);
rows.push(['noindex 페이지 title 중복(참고)', enDup.length ? '⚠' : '✓', enDup.slice(0, 3).map(([t, n]) => `${t} ×${n}`).join(', ') || '없음']);

// ── 공유 미리보기(og·twitter): 모든 공개 페이지에 og:title·og:description·og:image·twitter:card, title·description과 같은 글자,
//    og:image는 종목 페이지 = /og/{lang}/{티커}.png(빌드 때 만든 가격 없는 이미지), 그 밖 = /og.png. og:url = canonical
const ogOf = (h, k) => meta(h, new RegExp(`<meta property="${k}" content="([^"]*)"`));
const ogErr = [];
for (const p of pub) {
  const im = ogOf(p.h, 'og:image'), st = p.url.match(/\/(ko|en)\/stock\/([^/]+)$/);
  const wantIm = st ? `${SITE}/og/${st[1]}/${st[2]}.png` : `${SITE}/og.png`;
  if (ogOf(p.h, 'og:title') !== p.title || ogOf(p.h, 'og:description') !== p.desc) ogErr.push(`${p.f}: og 제목·설명`);
  else if (im !== wantIm) ogErr.push(`${p.f}: og:image ${im}`);
  else if (!/<meta name="twitter:card" content="summary_large_image"/.test(p.h)) ogErr.push(`${p.f}: twitter:card`);
  else if (p.canonical && ogOf(p.h, 'og:url') !== p.canonical) ogErr.push(`${p.f}: og:url`);
  else if (st && !fs.existsSync(path.join(DIST, 'og', st[1], `${st[2]}.png`))) ogErr.push(`${p.f}: og 이미지 파일 없음`);
}
rows.push([`공유 미리보기 og·twitter(${pub.length}쪽)`, ok(!ogErr.length), ogErr.slice(0, 5).join(', ') || '모두 맞음(종목 = 종목별 이미지, 그 밖 = 기본 이미지, 이미지에 가격 없음: scripts/build-og.ts)']);

// ── 같이 보는 종목: 모든 종목 페이지에 링크 5개(사람이 정한 칩 + 자동으로 고른 글자 링크, src/lib/related.ts)
const relPages = pub.filter((p) => /\/stock\/[^/]+$/.test(p.url));
const relBad = relPages.filter((p) => {
  const sec = p.h.match(/<section[^>]*id="rel"[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? '';
  return [...sec.matchAll(/<a class="chip" href="\/(ko|en)\/stock\/[^"]+"/g)].length !== 5;
}).map((p) => p.f);
rows.push([`같이 보는 종목 링크 5개(종목 ${relPages.length}쪽)`, ok(!relBad.length), relBad.length ? `${relBad.length}쪽: ${relBad.slice(0, 5).join(', ')}` : '모두 5개']);

// ── 이동 경로(홈 > 미국주식/한국주식 > 종목): 화면 nav.crumb와 BreadcrumbList가 같은 칸 수·글자
const crumbErr = [];
const crumbPages = pub.filter((p) => /\/stock\/|\/(us|kr|samsung-skhynix)$|\/ko\/guide(\/|$)/.test(p.url));
for (const p of crumbPages) {
  const nav = p.h.match(/<nav class="crumb"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
  const names = nav ? [...nav.matchAll(/<li>(?:<a [^>]*>|<span [^>]*>)([^<]*)</g)].map((m) => ent(m[1])) : [];
  const bl = [...p.h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).flatMap((x) => x['@graph'] ?? [x]).find((x) => x['@type'] === 'BreadcrumbList');
  const ln = bl?.itemListElement?.map((x) => x.name) ?? [];
  if (!names.length || names.join('>') !== ln.join('>') || bl.itemListElement.at(-1).item !== p.url) crumbErr.push(`${p.f}: ${names.join('>')} / ${ln.join('>')}`);
}
rows.push([`이동 경로 표시·BreadcrumbList(${crumbPages.length}쪽)`, ok(!crumbErr.length), crumbErr.slice(0, 3).join(', ') || '모두 같음(본문 아래쪽, 가격 영역 위치·높이 그대로)']);

// ── 헤더·푸터 링크 글자(빈 글자·"여기" 같은 뜻 없는 글자 없음), 로고 이미지 alt
const linkErr = [];
for (const f of ['ko.html', 'ko/stock/SMSN.html', 'en.html']) {
  const h = rd(f);
  for (const part of [h.match(/<header[\s\S]*?<\/header>/)?.[0] ?? '', h.match(/<footer[\s\S]*?<\/footer>/)?.[0] ?? '']) {
    for (const m of part.matchAll(/<a ([^>]*)>([\s\S]*?)<\/a>/g)) {
      const txt = m[2].replace(/<[^>]+>/g, '').trim(), aria = m[1].match(/aria-label="([^"]+)"/)?.[1];
      if (!txt && !aria || /^(여기|클릭|here|click)$/i.test(txt)) linkErr.push(`${f}: ${m[1].slice(0, 40)}`);
    }
  }
}
rows.push(['헤더·푸터 링크 글자', ok(!linkErr.length), linkErr.slice(0, 3).join(', ') || '모두 글자 또는 aria-label 있음']);
const imgs = [...rd('ko/stock/SMSN.html').matchAll(/<span class="ic[^"]*"[^>]*aria-hidden="true"><img [^>]*alt="([^"]*)"/g)];
rows.push(['종목 로고 이미지 alt', '참고', `로고는 바로 옆에 종목 이름 글자가 있는 장식 이미지라 alt=""·aria-hidden(화면 낭독기가 이름을 두 번 읽지 않게). 삼성전자 페이지 로고 ${imgs.length}개 모두 이 형식`]);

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
// 운영에 닿지 않는 환경(클라우드 세션 등)이면 운영 확인 줄은 "건너뜀"으로만 적는다(✓로 적지 않음)
const liveOk = LIVE && !(await unreachable([HOSTS.site])).length;
if (LIVE && !liveOk) rows.push(['운영 확인(404·대표 주소 이동)', '건너뜀', `이 환경에서는 ${HOSTS.site}에 접속할 수 없어 건너뜀`]);
if (liveOk) {
  const opt = { redirect: 'manual', headers: { cookie: 'wg_internal=1', 'user-agent': 'weekendgap-seo-check' } };
  for (const [u, want, note] of [['/ko/no-such-page-xyz', 404, '없는 일반 주소'], ['/ko/stock/ZZZZQX', 404, '목록에 없는 종목 주소(미들웨어 → 404 페이지)'], ['/ko/stock/AAPL', 200, '정상 종목']]) {
    const r = await fetch(`${SITE}${u}`, opt).catch(() => null);
    rows.push([`운영 ${u}`, ok(r?.status === want), `${note}: 상태 ${r?.status ?? '실패'}(기대 ${want})`]);
  }
  // 대표 주소로 한 번에 이동하는지(http→https, www→대표 도메인, 끝 슬래시): 첫 응답이 301/308이고 Location이 대표 주소 그대로
  for (const [u, want] of [['http://weekendgap.com/ko', `${SITE}/ko`], ['https://www.weekendgap.com/ko/stock/SMSN', `${SITE}/ko/stock/SMSN`], ['http://www.weekendgap.com/ko', `${SITE}/ko`], [`${SITE}/ko/`, `${SITE}/ko`], [`${SITE}/ko/stock/SMSN/`, `${SITE}/ko/stock/SMSN`]]) {
    const r = await fetch(u, opt).catch(() => null);
    const loc = r?.headers.get('location') ?? '';
    const abs = loc ? new URL(loc, u).href : '';
    rows.push([`운영 이동 ${u}`, ok(!!r && [301, 308].includes(r.status) && abs === want), `${r?.status ?? '실패'} → ${abs || '(Location 없음)'}(기대 ${want}, 한 번에)`]);
  }
}
rows.push(['없어진 종목 주소', '참고', '거래 중단 종목은 정적 페이지 유지 + 배너, 30일 뒤 noindex·sitemap 제외(data/retired.json, 지금 0개). 선물이 없는 상장 종목은 미들웨어가 "선물 없음" 페이지(noindex, 신규 상장이면 실시간)로, 목록에 없는 주소는 404'])

const md = `# 색인 점검 (${new Date().toISOString().slice(0, 10)})

\`node scripts/check-seo.mjs${LIVE ? ' --live' : ''}\` 결과(로컬 빌드 dist 기준${liveOk ? ', 404는 운영 확인' : ''}). 공개 페이지 ${pub.length}쪽(한국어 ${pub.filter((p) => p.url.startsWith(`${SITE}/ko`)).length}·영문 ${enAll}), sitemap ${locs.length}개.

| 항목 | 결과 | 비고 |
|---|---|---|
${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}
`;
fs.writeFileSync('docs/seo-check.md', md);
console.log(md);
process.exit(rows.some((r) => r[1] === '✗') ? 1 : 0); // ⚠(경고)는 실패로 치지 않는다
