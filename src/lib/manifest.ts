// 웹 앱 매니페스트(홈 화면에 추가). 홈 화면 이름은 '위켄드갭'(영문 페이지는 'WeekendGap').
// 종목 페이지는 그 종목 전용 매니페스트를 연결한다: start_url = 그 종목 페이지 →
//   안드로이드 크롬에서 종목 페이지에서 설치하면 그 종목 페이지로 열린다. id도 종목마다 달라 종목별로 따로 설치된다.
//   iOS 사파리는 '홈 화면에 추가'할 때 보고 있던 페이지 주소를 쓴다(매니페스트와 무관하게 이미 그 종목으로 열림).
import type { Lang } from './format';

export function manifest(lang: Lang, start: string, id: string) {
  const ko = lang === 'ko';
  return {
    id,
    name: ko ? '위켄드갭' : 'WeekendGap',
    short_name: ko ? '위켄드갭' : 'WeekendGap',
    description: ko ? '주말에도 미국·한국 주식 선물 가격을 실시간으로' : 'Live weekend & overnight stock futures prices',
    lang,
    start_url: start,
    scope: '/',
    display: 'standalone',
    background_color: '#141311',
    theme_color: '#141311',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
export const manifestHref = (lang: Lang, t?: string) => (t ? `/m/${lang}/${t}.webmanifest` : `/m/${lang}.webmanifest`);
