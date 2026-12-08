import { defineConfig } from 'astro/config';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { SITE } from './src/config.ts';

// 종목 로고 버전: public/icons/*.webp 내용 해시(8자). 아이콘 URL에 ?v=로 붙인다(src/lib/icon-color.ts).
// /icons/*는 1년 immutable 캐시라, 로고 파일이 바뀌면 이 값이 바뀌어 새 URL로 다시 받는다
function iconVersion() {
  const h = createHash('sha1');
  try {
    for (const f of fs.readdirSync('public/icons').filter((x) => x.endsWith('.webp')).sort()) h.update(f).update(fs.readFileSync(`public/icons/${f}`));
  } catch { /* 아이콘 폴더 없음 */ }
  return h.digest('hex').slice(0, 8);
}

export default defineConfig({
  site: SITE,
  trailingSlash: 'never',
  build: { format: 'file', inlineStylesheets: 'always' },
  compressHTML: true,
  devToolbar: { enabled: false },
  vite: { build: { assetsInlineLimit: 0 }, define: { __ICON_V__: JSON.stringify(iconVersion()) } },
});
