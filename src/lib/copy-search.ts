// 검색창 문구(빈 검색창·결과·검색 화면 취소·최근 검색 지우기). 화면 문구 규칙은 copy.ts와 같고 copy.ts가 다시 내보낸다.
// 따로 둔 이유: copy.ts는 종목 페이지 첫 화면 묶음에 들어가 있어, 여기 문구가 거기 섞이면 검색을 열지 않아도 첫 화면 JS가 늘어난다
export const SEARCH_COPY = {
  ko: { un: '선물 없음', none: '찾는 종목이 없어요', recent: '최근 검색', cancel: '취소', clear: '지우기', clearLabel: '최근 검색 지우기', popV: '지금 많이 보는 종목', popD: '많이 찾는 종목', low: '거래 적음', hint: '초성으로도 찾을 수 있어요 · ㅇㅇㅋ → 아이온큐' },
  en: { un: 'No futures', none: 'No match', recent: 'Recent', cancel: 'Cancel', clear: 'Clear', clearLabel: 'Clear recent searches', popV: 'Trending now', popD: 'Popular', low: 'Thin trading', hint: 'Type a name or ticker · e.g. IONQ' },
};
