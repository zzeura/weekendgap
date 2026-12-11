// robots.txt(src/pages/robots.txt.ts): 다음 웹마스터도구 인증 줄이 글자 그대로 한 번, 맨 아래 줄
import { describe, it, expect } from 'vitest';
import { robotsTxt } from '../src/pages/robots.txt';

const DAUM = '#DaumWebMasterTool:24cde5d26f8cbf9e4038f067316d7bd880e8ad9fbea3bc2036e386b13000551e:B5EkreSpcB4xXMZcGTwTDQ==';

describe('robots.txt', () => {
  const rb = robotsTxt();
  const lines = rb.split('\n');
  it('다음 인증 줄: 정확히 한 번, 앞뒤 공백 없이 한 줄, 맨 아래', () => {
    expect(lines.filter((l) => l === DAUM)).toHaveLength(1);
    expect(rb.split(DAUM)).toHaveLength(2);
    expect(rb.trimEnd().split('\n').at(-1)).toBe(DAUM);
    expect(rb.endsWith(`${DAUM}\n`)).toBe(true);
  });
  it('기존 줄 유지', () => {
    for (const l of ['User-agent: *', 'Allow: /', 'Disallow: /api/', 'Disallow: /admin/', 'Sitemap: https://weekendgap.com/sitemap.xml']) expect(lines).toContain(l);
  });
});
