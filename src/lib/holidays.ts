// NYSE·KRX 휴장일·조기 폐장·지연 개장(2026~2027, 직접 작성). 새 연도는 여기에 추가한다.
// 세션 예외(src/lib/market-session.ts가 읽는다):
//  - US afterEnd: 조기 폐장일(13:00 ET) 애프터 종료 17:00 ET.
//    NYSE 공지(nyse.com/markets/hours-calendars, 2026): "NYSE Arca Equities ... late trading sessions will close at 5:00 p.m."
//    Nasdaq 공지(nasdaqtrader.com Trader News ETA2025-99): 조기 폐장일 "Nasdaq Day Session 1:00 p.m. / Nasdaq Extended Session 5:00 p.m."
//    (2026년 조기 폐장일 개별 공지가 나오면 같은지 다시 확인)
//  - KR noPre: NXT 프리마켓(08:00~08:50)을 열지 않는 날. 수능일은 보도(2026-11, 뉴닉 등)로 확인.
//    TODO: 새해 첫 거래일(지연 개장) NXT 프리마켓 운영 여부는 확인하지 못해 '열지 않음'으로 둔다(열림으로 잘못 표시하지 않도록).
//  - KR 애프터 시작 = 정규장 종료 + 10분(평소 15:40). TODO: 수능일 NXT 애프터 시작은 보도마다 16:30/16:40으로 달라,
//    두 보도가 모두 열려 있다고 보는 16:40(종료+10분)부터 표시한다. 2027 수능일(11/18)은 예정일.
//  - 2028년은 2027년 12월에 거래소 공지로 추가한다(TODO).
// JSON 대신 TS 모듈: Node 스크립트·브라우저·Worker·Pages Functions(빌드 도구가 JSON import 속성을 못 읽음) 모두에서 같은 방식으로 import 된다.
export default {
 "_note": "직접 작성한 2026~2027 휴장일. NYSE 공지(nyse.com/markets/hours-calendars)와 KRX 공지(open.krx.co.kr 휴장일)로 매년 12월에 확인해 갱신한다. special은 정규장 시간이 바뀌는 날(조기 폐장/지연 개장)이다.",
 "US": {
  "tz": "America/New_York",
  "open": "09:30",
  "close": "16:00",
  "closed": {
   "2026-01-01": "New Year's Day",
   "2026-01-19": "Martin Luther King Jr. Day",
   "2026-02-16": "Washington's Birthday",
   "2026-04-03": "Good Friday",
   "2026-05-25": "Memorial Day",
   "2026-06-19": "Juneteenth",
   "2026-07-03": "Independence Day (observed)",
   "2026-09-07": "Labor Day",
   "2026-11-26": "Thanksgiving Day",
   "2026-12-25": "Christmas Day",
   "2027-01-01": "New Year's Day",
   "2027-01-18": "Martin Luther King Jr. Day",
   "2027-02-15": "Washington's Birthday",
   "2027-03-26": "Good Friday",
   "2027-05-31": "Memorial Day",
   "2027-06-18": "Juneteenth (observed)",
   "2027-07-05": "Independence Day (observed)",
   "2027-09-06": "Labor Day",
   "2027-11-25": "Thanksgiving Day",
   "2027-12-24": "Christmas Day (observed)"
  },
  "special": {
   "2026-11-27": {
    "close": "13:00",
    "afterEnd": "17:00",
    "label": "Day after Thanksgiving"
   },
   "2026-12-24": {
    "close": "13:00",
    "afterEnd": "17:00",
    "label": "Christmas Eve"
   },
   "2027-11-26": {
    "close": "13:00",
    "afterEnd": "17:00",
    "label": "Day after Thanksgiving"
   }
  }
 },
 "KR": {
  "tz": "Asia/Seoul",
  "open": "09:00",
  "close": "15:30",
  "closed": {
   "2026-01-01": "신정",
   "2026-02-16": "설날 연휴",
   "2026-02-17": "설날",
   "2026-02-18": "설날 연휴",
   "2026-03-02": "삼일절 대체공휴일",
   "2026-05-01": "노동절",
   "2026-05-05": "어린이날",
   "2026-05-25": "부처님오신날 대체공휴일",
   "2026-06-03": "전국동시지방선거",
   "2026-08-17": "광복절 대체공휴일",
   "2026-09-24": "추석 연휴",
   "2026-09-25": "추석",
   "2026-10-05": "개천절 대체공휴일",
   "2026-10-09": "한글날",
   "2026-12-25": "성탄절",
   "2026-12-31": "연말 휴장일",
   "2027-01-01": "신정",
   "2027-02-08": "설날 연휴",
   "2027-02-09": "설날 대체공휴일",
   "2027-03-01": "삼일절",
   "2027-05-05": "어린이날",
   "2027-05-13": "부처님오신날",
   "2027-08-16": "광복절 대체공휴일",
   "2027-09-14": "추석 연휴",
   "2027-09-15": "추석",
   "2027-09-16": "추석 연휴",
   "2027-10-04": "개천절 대체공휴일",
   "2027-10-11": "한글날 대체공휴일",
   "2027-12-27": "성탄절 대체공휴일",
   "2027-12-31": "연말 휴장일"
  },
  "special": {
   "2026-01-02": {
    "open": "10:00",
    "noPre": true,
    "label": "새해 첫 거래일 1시간 지연 개장"
   },
   "2026-11-19": {
    "open": "10:00",
    "close": "16:30",
    "noPre": true,
    "label": "수능일 1시간 지연"
   },
   "2027-01-04": {
    "open": "10:00",
    "noPre": true,
    "label": "새해 첫 거래일 1시간 지연 개장"
   },
   "2027-11-18": {
    "open": "10:00",
    "close": "16:30",
    "noPre": true,
    "label": "수능일 1시간 지연(예정)"
   }
  }
 }
};
