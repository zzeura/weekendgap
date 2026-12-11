// 안내 글(공개): 공개 상태·sitemap·목록 페이지·메타 설명, 글자 수·소제목·표·근거, 금지 표현(투자 권유·수익 암시), 날짜에 묶인 숫자 없음
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { guides, guideDrafts, guideLen, SRC, UNVERIFIED } from '../src/lib/guides';
import { guideDesc, guideTitle, guideIndexTitle, guideIndexDesc, guideIndexH1 } from '../src/lib/seo';
import { GUIDE_COPY } from '../src/lib/copy';
import { GET as sitemap } from '../src/pages/sitemap.xml';

describe('안내 글 공개 상태', () => {
  const gs = guides();
  const page = fs.readFileSync('src/pages/ko/guide/[slug].astro', 'utf8');
  const index = fs.readFileSync('src/pages/ko/guide/index.astro', 'utf8');
  it('글·목록 페이지에 noindex 없음, 한국어만(oneLang), Article·BreadcrumbList', () => {
    for (const src of [page, index]) { expect(src).not.toMatch(/\bnoindex\b/); expect(src).toMatch(/\boneLang\b/); expect(src).toContain('crumbJsonLd'); }
    expect(page).toContain("'@type': 'Article'");
  });
  it('sitemap에 목록 + 글 5편(ko만)', async () => {
    const xml = await sitemap().text();
    expect(xml).toContain('<loc>https://weekendgap.com/ko/guide</loc>');
    for (const g of gs) expect(xml).toContain(`<loc>https://weekendgap.com/ko/guide/${g.slug}</loc>`);
    expect(xml).not.toContain('/en/guide');
  });
  it('목록 페이지 제목·h1·설명', () => {
    expect(guideIndexH1).toBe('주말·야간 주식 시세 안내');
    expect(guideIndexTitle).toBe('주말·야간 주식 시세 안내 | 주말갭');
    expect([...guideIndexDesc].length).toBeGreaterThanOrEqual(80);
    expect([...guideIndexDesc].length).toBeLessThanOrEqual(110);
  });
  it('글 제목 "{글 제목} | 주말갭", 메타 설명 = 첫 두 문장 80~110자, 서로 다름', () => {
    const ds = gs.map((g) => guideDesc(g.lead));
    gs.forEach((g, i) => {
      expect(guideTitle(g.title)).toBe(`${g.title} | 주말갭`);
      expect(ds[i]).toBe(`${g.lead[0][0]} ${g.lead[1][0]}`);
      expect([...ds[i]].length, g.slug).toBeGreaterThanOrEqual(80);
      expect([...ds[i]].length, g.slug).toBeLessThanOrEqual(110);
    });
    expect(new Set(ds).size).toBe(gs.length);
  });
  it('글 아래 링크: 거래 시간 글은 해당 시장 페이지, 나머지는 홈·가격 안내, 맨 아래 안내 한 줄', () => {
    expect(GUIDE_COPY.links('us-stock-hours').map((x) => x.href)).toEqual(['/ko/us']);
    expect(GUIDE_COPY.links('kr-stock-hours').map((x) => x.href)).toEqual(['/ko/kr', '/ko/samsung-skhynix']);
    expect(GUIDE_COPY.links('perpetual-futures').map((x) => x.href)).toEqual(['/ko', '/ko/methodology']);
    expect(gs.map((g) => g.slug)).toEqual(expect.arrayContaining([GUIDE_COPY.hoursSlug('US'), GUIDE_COPY.hoursSlug('KR')]));
    expect(GUIDE_COPY.disc).toBe('이 글은 투자 권유가 아니에요. 가격은 공식 시세가 아닌 해외 거래소 선물 가격이에요.');
  });
});

describe('안내 글', () => {
  const gs = guides();
  it('5편, 각 600~1,000자, 소제목 3~4개, 표 1개 이내', () => {
    expect(gs).toHaveLength(5);
    for (const g of gs) {
      console.log(`${g.slug}: ${guideLen(g)}자, 소제목 ${g.sections.length}`);
      expect(guideLen(g), g.slug).toBeGreaterThanOrEqual(600);
      expect(guideLen(g), g.slug).toBeLessThanOrEqual(1000);
      expect(g.sections.length).toBeGreaterThanOrEqual(3);
      expect(g.sections.length).toBeLessThanOrEqual(4);
      expect(g.sections.filter((x) => x.table).length).toBeLessThanOrEqual(1);
    }
  });
  it('모든 문장에 근거가 있고, 해요체로 끝남', () => {
    for (const g of gs) for (const [t, k] of [...g.lead, ...g.sections.flatMap((x) => x.s)]) {
      for (const x of [k].flat()) expect(SRC[x], t).toBeTruthy();
      expect(t, g.slug).toMatch(/요[.?]$/);
    }
  });
  it('투자 권유·수익 암시·경쟁사 이름 없음', () => {
    const all = JSON.stringify(gs);
    for (const w of ['매수하세요', '사세요', '수익을', '돈을 벌', '추천', '토스', '키움', '인베스팅', '야후']) expect(all, w).not.toContain(w);
    expect(all).not.toMatch(/20\d\d[-.년]/); // 특정 날짜
  });
  it('공개 글에는 미확인 근거 문장이 없음', () => {
    for (const g of gs) for (const [t, k] of [...g.lead, ...g.sections.flatMap((x) => x.s)]) expect([k].flat().some((x) => UNVERIFIED.includes(x)), t).toBe(false);
  });
});

describe('안내 글 초안(/ko/draft)', () => {
  const ds = guideDrafts();
  const page = fs.readFileSync('src/pages/ko/draft/[slug].astro', 'utf8');
  it('2편, 600~1,000자, 소제목 3~4개, 모든 문장 근거·해요체, 금지 표현 없음, 공개 글과 주소·제목이 다름', () => {
    expect(ds.map((g) => g.title)).toEqual(['야선이 뭔가요? 야간선물과 해외 24시간 선물의 차이', '월요일 시초가는 주말 선물 가격대로 열릴까요?']);
    for (const g of ds) {
      expect(guideLen(g), g.slug).toBeGreaterThanOrEqual(600);
      expect(guideLen(g), g.slug).toBeLessThanOrEqual(1000);
      expect(g.sections.length).toBeGreaterThanOrEqual(3);
      expect(g.sections.length).toBeLessThanOrEqual(4);
      for (const [t, k] of [...g.lead, ...g.sections.flatMap((x) => x.s)]) { for (const x of [k].flat()) expect(SRC[x], t).toBeTruthy(); expect(t, g.slug).toMatch(/요[.?]$/); }
    }
    const all = JSON.stringify(ds);
    for (const w of ['매수하세요', '사세요', '수익을', '돈을 벌', '추천', '토스', '키움', '인베스팅', '야후', '네이버']) expect(all, w).not.toContain(w);
    expect(all).toContain('갭상승');
    expect(all).toContain('갭하락');
    const pub = new Set(guides().flatMap((g) => [g.slug, g.title]));
    for (const g of ds) { expect(pub.has(g.slug)).toBe(false); expect(pub.has(g.title)).toBe(false); }
  });
  it('noindex·한국어만, sitemap에 없음, 사이트 소스 어디에서도 링크하지 않음', async () => {
    expect(page).toMatch(/\bnoindex\b/);
    expect(page).toMatch(/\boneLang\b/);
    const xml = await sitemap().text();
    expect(xml).not.toContain('/draft/');
    for (const g of ds) expect(xml).not.toContain(g.slug);
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
    const linkers = walk('src').filter((f) => /\.(astro|ts)$/.test(f) && !f.includes('/draft/') && f !== 'src/lib/guides.ts').filter((f) => /\/ko\/draft|['"`]\/draft\//.test(fs.readFileSync(f, 'utf8')));
    expect(linkers).toEqual([]);
  });
});

// 근거 목록 문서 생성: WG_GUIDE_SOURCES=1 npx vitest run tests/guides.test.ts → docs/guide-sources.md
it.runIf(process.env.WG_GUIDE_SOURCES === '1')('docs/guide-sources.md 쓰기', async () => {
  const fs = await import('node:fs');
  const out = ['# 안내 글 근거 목록', '', '공개 5편(`src/lib/guides.ts`, 목록 `/ko/guide`, 글 `/ko/guide/…`, 색인 대상·sitemap 포함)과 초안 2편(`/ko/draft/…`, 공개 안 함)의 문장마다 근거. 이 파일은 `WG_GUIDE_SOURCES=1 npx vitest run tests/guides.test.ts`로 다시 만든다.', ''];
  for (const g of guides()) {
    out.push(`## ${g.title}`, '', `주소: /ko/guide/${g.slug} · ${guideLen(g)}자`, '', '| 문장 | 근거 |', '|---|---|');
    const rows = [...g.lead, ...g.sections.flatMap((x) => [...x.s, ...(x.table ? [[`(표) ${x.table.head.join(' · ')}: ${x.table.rows.map((r) => r.join(' ')).join(' / ')}`, x.table.src] as const] : [])])];
    for (const [t, k] of rows) out.push(`| ${t.replace(/\|/g, '\\|')} | ${[k].flat().map((x) => SRC[x as keyof typeof SRC]).join('<br>')} |`);
    out.push('');
  }
  out.push('# 초안(공개 전, `/ko/draft/…`)', '', '`src/lib/guides.ts` guideDrafts(). noindex·sitemap 제외·사이트 어디에서도 링크하지 않음. 공개하려면 아래 "미확인" 문장을 공식 출처로 확인하거나 빼야 한다.', '');
  const unv: string[] = [];
  for (const g of guideDrafts()) {
    out.push(`## (초안) ${g.title}`, '', `주소: /ko/draft/${g.slug} · ${guideLen(g)}자 · noindex`, '', '| 문장 | 근거 |', '|---|---|');
    for (const [t, k] of [...g.lead, ...g.sections.flatMap((x) => x.s)]) {
      const ks = [k].flat();
      if (ks.some((x) => UNVERIFIED.includes(x))) unv.push(`- (${g.title}) "${t}" — ${ks.map((x) => SRC[x]).join(' / ')}`);
      out.push(`| ${t.replace(/\|/g, '\\|')} | ${ks.map((x) => SRC[x]).join('<br>')} |`);
    }
    out.push('');
  }
  out.push('## 초안의 미확인 문장', '', ...unv, '- (야선 글) 한국거래소 야간 거래의 운영 주체·시간·상품 — 2026-12-11 맥에서 공식 사이트 확인 시도: www.krx.co.kr·global.krx.co.kr은 스크립트로 그리는 페이지라 단순 요청엔 본문이 없고, 브라우저 자동화는 접근 거부 페이지(/contents/COM/AccessDenied.jsp)로 넘어가 확인 못 함. 숫자·상품명 없이 "한국거래소가 운영하는 야간 시간대의 선물 거래"로만 둠(사람이 공식 사이트에서 확인 필요).', '');
  out.push('## 미확인으로 뺀 문장', '', '- (무기한 선물) "주식 선물의 오라클 가격은 주식시장이 닫힌 주말에 멈춘다/계속 움직인다" — 하이퍼리퀴드·바이낸스 공식 문서에서 주말·휴장 중 주식 선물 오라클 동작을 찾지 못함.', '- (무기한 선물) 특정 dex(xyz 등)의 오라클 제공자 이름 — HIP-3 문서는 "시장을 연 배포자가 오라클 가격을 정한다"까지만 있고 dex별 제공자는 없음.', '- (미국 거래 시간) 서머타임 시작·끝 날짜("3월 둘째 일요일~11월 첫째 일요일") — 저장소는 IANA 시간대로 자동 계산할 뿐 날짜 규칙을 적어 두지 않음.', '- (미국 거래 시간) 프리마켓·애프터마켓은 거래가 적어 가격 변동이 크다 — 저장소·공식 출처로 확인하지 않음.', '- (한국 거래 시간) 넥스트레이드에서 거래할 수 있는 종목 범위 — 저장소에 없음(종목마다 다를 수 있음).', '- (월요일 시가) 실측 평균 오차 숫자 — data/close-check.json에 있지만 날짜마다 바뀌어 넣지 않음.', '');
  fs.writeFileSync('docs/guide-sources.md', out.join('\n'));
});
