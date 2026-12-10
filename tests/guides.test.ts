// 안내 글 초안: 글자 수·소제목·표·근거, 금지 표현(투자 권유·수익 암시), 날짜에 묶인 숫자 없음
import { describe, it, expect } from 'vitest';
import { guides, guideLen, SRC } from '../src/lib/guides';

describe('안내 글 초안', () => {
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
});

// 근거 목록 문서 생성: WG_GUIDE_SOURCES=1 npx vitest run tests/guides.test.ts → docs/guide-sources.md
it.runIf(process.env.WG_GUIDE_SOURCES === '1')('docs/guide-sources.md 쓰기', async () => {
  const fs = await import('node:fs');
  const out = ['# 안내 글 근거 목록', '', '초안 5편(`src/lib/guides.ts`, 주소 `/ko/guide/…`, noindex·sitemap 제외·사이트 링크 없음)의 문장마다 근거. 이 파일은 `WG_GUIDE_SOURCES=1 npx vitest run tests/guides.test.ts`로 다시 만든다.', ''];
  for (const g of guides()) {
    out.push(`## ${g.title}`, '', `주소: /ko/guide/${g.slug} · ${guideLen(g)}자`, '', '| 문장 | 근거 |', '|---|---|');
    const rows = [...g.lead, ...g.sections.flatMap((x) => [...x.s, ...(x.table ? [[`(표) ${x.table.head.join(' · ')}: ${x.table.rows.map((r) => r.join(' ')).join(' / ')}`, x.table.src] as const] : [])])];
    for (const [t, k] of rows) out.push(`| ${t.replace(/\|/g, '\\|')} | ${[k].flat().map((x) => SRC[x as keyof typeof SRC]).join('<br>')} |`);
    out.push('');
  }
  out.push('## 미확인으로 뺀 문장', '', '- (무기한 선물) "주식 선물의 오라클 가격은 주식시장이 닫힌 주말에 멈춘다/계속 움직인다" — 하이퍼리퀴드·바이낸스 공식 문서에서 주말·휴장 중 주식 선물 오라클 동작을 찾지 못함.', '- (무기한 선물) 특정 dex(xyz 등)의 오라클 제공자 이름 — HIP-3 문서는 "시장을 연 배포자가 오라클 가격을 정한다"까지만 있고 dex별 제공자는 없음.', '- (미국 거래 시간) 서머타임 시작·끝 날짜("3월 둘째 일요일~11월 첫째 일요일") — 저장소는 IANA 시간대로 자동 계산할 뿐 날짜 규칙을 적어 두지 않음.', '- (미국 거래 시간) 프리마켓·애프터마켓은 거래가 적어 가격 변동이 크다 — 저장소·공식 출처로 확인하지 않음.', '- (한국 거래 시간) 넥스트레이드에서 거래할 수 있는 종목 범위 — 저장소에 없음(종목마다 다를 수 있음).', '- (월요일 시가) 실측 평균 오차 숫자 — data/close-check.json에 있지만 날짜마다 바뀌어 넣지 않음.', '');
  fs.writeFileSync('docs/guide-sources.md', out.join('\n'));
});
