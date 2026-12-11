// 헤더 로고 글자·설치 안내의 언어별 이름(한국어 "주말갭", 영문 "WeekendGap"). 실제 빌드 화면의 폭별 배치·aria-label은 check:home-rows header
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { BRAND } from '../src/lib/seo';

describe('언어별 이름', () => {
  it('로고 글자와 aria-label은 언어별 이름(seo.ts BRAND 한 곳)', () => {
    expect(BRAND).toEqual({ ko: '주말갭', en: 'WeekendGap' });
    const h = fs.readFileSync('src/components/Header.astro', 'utf8');
    expect(h).toMatch(/<a class="logo"[^>]*aria-label=\{BRAND\[lang\]\}/);
    // 한국어: Pretendard ExtraBold 글자 외곽선 SVG(인라인, 글자색 그대로) + 검색엔진용 화면 밖 글자. 영문: 글자 그대로
    expect(h).toContain(`<svg class="logo-ko" viewBox="23 77 2501 897" role="img" aria-label={BRAND.ko}><path fill="currentColor" d={LOGO_KO} /></svg><span class="vh">{BRAND.ko}</span>`);
    expect(h).toContain(`: <span class="logo-tx">{BRAND[lang]}</span>`);
    expect(h.split('---')[2]).not.toMatch(/WeekendGap/); // 마크업에 영문 이름을 직접 쓰지 않는다
    // 한국어 글자는 모든 폭에서, 영문은 640px 이상에서만(global.css)
    const css = fs.readFileSync('src/styles/global.css', 'utf8');
    expect(css).toMatch(/\.logo-tx\{display:none[^}]*\}\.logo-ko\{display:block;[^}]*height:16px/);
    expect(css).toMatch(/\.vh\{position:absolute;width:1px;height:1px;overflow:hidden;clip:/); // 화면에서만 숨김(display:none 아님)
  });

  it('로고 SVG는 주어진 외곽선 그대로(모양 변경 없음), 웹폰트 없음', () => {
    const h = fs.readFileSync('src/components/Header.astro', 'utf8');
    const d = h.match(/const LOGO_KO = '([^']+)'/)![1];
    // 받은 외곽선(Pretendard ExtraBold, SIL OFL 1.1) 그대로
    expect(d).toBe('M841 567H23V679H359V974H499V679H841ZM769 122H97V231H349C333 309 248 391 61 412L112 523C272 503 378 438 433 351C486 438 593 503 754 523L806 412C615 391 531 309 518 231H769Z M1602 77H1461V523H1602V359H1718V244H1602ZM1346 116H911V493H1346ZM1050 228H1207V383H1050ZM1602 556H1000V663H1461V708H1001V964H1625V855H1140V809H1602Z M2524 78H2391V271H2324V94H2192V555H2324V382H2391V561H2524ZM2140 130H1790V243H1993C1975 354 1901 435 1744 494L1813 596C2041 505 2140 357 2140 130ZM2047 596H1907V960H2524V596H2385V671H2047ZM2047 850V779H2385V850Z');
    expect(fs.readFileSync('src/styles/global.css', 'utf8')).not.toMatch(/@font-face/);
  });
  afterEach(() => vi.unstubAllGlobals());
  for (const [lang, want] of [['ko', '홈 화면에 주말갭 추가'], ['en', 'Add WeekendGap to Home Screen']] as const) {
    it(`설치 안내(${lang}): ${want}`, async () => {
      vi.resetModules();
      let bar: { innerHTML: string } | null = null;
      vi.stubGlobal('window', { __wgInstall: { prompt() {} } });
      vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
      vi.stubGlobal('matchMedia', () => ({ matches: false }));
      vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/131' });
      vi.stubGlobal('document', {
        documentElement: { lang }, body: { style: {}, appendChild: (x: typeof bar) => { bar = x; } }, querySelector: () => null,
        createElement: () => ({ innerHTML: '', className: '', setAttribute() {}, addEventListener() {}, offsetHeight: 40 }),
      });
      const { showInstall } = await import('../src/client/pwa');
      showInstall();
      expect(bar!.innerHTML).toContain(`<span>${want}</span>`);
    });
  }
});
