// 헤더 로고 글자·설치 안내의 언어별 이름(한국어 "주말갭", 영문 "WeekendGap"). 실제 빌드 화면의 폭별 배치·aria-label은 check:home-rows header
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { BRAND } from '../src/lib/seo';

describe('언어별 이름', () => {
  it('로고 글자와 aria-label은 언어별 이름(seo.ts BRAND 한 곳)', () => {
    expect(BRAND).toEqual({ ko: '주말갭', en: 'WeekendGap' });
    const h = fs.readFileSync('src/components/Header.astro', 'utf8');
    expect(h).toMatch(/<a class="logo"[^>]*aria-label=\{BRAND\[lang\]\}/);
    expect(h).toMatch(/class:list=\{\['logo-tx', \{ 'logo-ko': lang === 'ko' \}\]\}>\{BRAND\[lang\]\}<\/span>/);
    expect(h.split('---')[2]).not.toMatch(/WeekendGap/); // 마크업에 영문 이름을 직접 쓰지 않는다
    // 한국어 글자는 모든 폭에서, 영문은 640px 이상에서만(global.css)
    const css = fs.readFileSync('src/styles/global.css', 'utf8');
    expect(css).toMatch(/\.logo-tx\{display:none[^}]*\}\.logo-ko\{display:inline\}/);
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
