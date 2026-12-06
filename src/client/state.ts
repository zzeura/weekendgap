// 페이지 안에서 공유하는 최신 등락률(검색 드롭다운이 로드된 가격을 보여 줄 때 사용)
export const liveChg = new Map<string, number>();

export const lang = (): 'ko' | 'en' => (document.documentElement.lang === 'en' ? 'en' : 'ko');
