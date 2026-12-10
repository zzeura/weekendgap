// 이동 경로(홈 > 시장 > 종목): 화면 nav(src/components/Crumbs.astro)와 BreadcrumbList 구조화 데이터를 같은 목록에서 만든다
import { SITE } from '../config';
import { CRUMB_COPY } from './copy';
import type { Lang } from './format';

export interface Crumb { name: string; path: string }
/** 마지막 칸 = 지금 페이지. mkt를 주면 "홈 > 미국주식/한국주식 > …" */
export function crumbs(lang: Lang, mkt: 'US' | 'KR' | null, last: Crumb | null): Crumb[] {
  const c = CRUMB_COPY[lang];
  const out: Crumb[] = [{ name: c.home, path: `/${lang}` }];
  if (mkt) out.push({ name: mkt === 'US' ? c.us : c.kr, path: `/${lang}/${mkt === 'US' ? 'us' : 'kr'}` });
  if (last) out.push(last);
  return out;
}
export const crumbJsonLd = (xs: Crumb[]) => ({
  '@type': 'BreadcrumbList',
  itemListElement: xs.map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: x.name, item: `${SITE}${x.path}` })),
});
