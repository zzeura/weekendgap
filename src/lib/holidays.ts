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
 // 직접 작성한 2026~2027 휴장일. NYSE 공지(nyse.com/markets/hours-calendars)와 KRX 공지(open.krx.co.kr 휴장일)로 매년 12월에 확인해 갱신한다. special은 정규장 시간이 바뀌는 날(조기 폐장/지연 개장)이다.
 "US": {
  "tz": "America/New_York",
  "open": "09:30",
  "close": "16:00",
  "closed": {
   "2026-01-01": 0, // New Year's Day
   "2026-01-19": 0, // Martin Luther King Jr. Day
   "2026-02-16": 0, // Washington's Birthday
   "2026-04-03": 0, // Good Friday
   "2026-05-25": 0, // Memorial Day
   "2026-06-19": 0, // Juneteenth
   "2026-07-03": 0, // Independence Day (observed)
   "2026-09-07": 0, // Labor Day
   "2026-11-26": 0, // Thanksgiving Day
   "2026-12-25": 0, // Christmas Day
   "2027-01-01": 0, // New Year's Day
   "2027-01-18": 0, // Martin Luther King Jr. Day
   "2027-02-15": 0, // Washington's Birthday
   "2027-03-26": 0, // Good Friday
   "2027-05-31": 0, // Memorial Day
   "2027-06-18": 0, // Juneteenth (observed)
   "2027-07-05": 0, // Independence Day (observed)
   "2027-09-06": 0, // Labor Day
   "2027-11-25": 0, // Thanksgiving Day
   "2027-12-24": 0, // Christmas Day (observed)
  },
  "special": {
   "2026-11-27": {
    "close": "13:00",
    "afterEnd": "17:00", // Day after Thanksgiving
   },
   "2026-12-24": {
    "close": "13:00",
    "afterEnd": "17:00", // Christmas Eve
   },
   "2027-11-26": {
    "close": "13:00",
    "afterEnd": "17:00", // Day after Thanksgiving
   }
  }
 },
 "KR": {
  "tz": "Asia/Seoul",
  "open": "09:00",
  "close": "15:30",
  "closed": {
   "2026-01-01": 0, // 신정
   "2026-02-16": 0, // 설날 연휴
   "2026-02-17": 0, // 설날
   "2026-02-18": 0, // 설날 연휴
   "2026-03-02": 0, // 삼일절 대체공휴일
   "2026-05-01": 0, // 노동절
   "2026-05-05": 0, // 어린이날
   "2026-05-25": 0, // 부처님오신날 대체공휴일
   "2026-06-03": 0, // 전국동시지방선거
   "2026-08-17": 0, // 광복절 대체공휴일
   "2026-09-24": 0, // 추석 연휴
   "2026-09-25": 0, // 추석
   "2026-10-05": 0, // 개천절 대체공휴일
   "2026-10-09": 0, // 한글날
   "2026-12-25": 0, // 성탄절
   "2026-12-31": 0, // 연말 휴장일
   "2027-01-01": 0, // 신정
   "2027-02-08": 0, // 설날 연휴
   "2027-02-09": 0, // 설날 대체공휴일
   "2027-03-01": 0, // 삼일절
   "2027-05-05": 0, // 어린이날
   "2027-05-13": 0, // 부처님오신날
   "2027-08-16": 0, // 광복절 대체공휴일
   "2027-09-14": 0, // 추석 연휴
   "2027-09-15": 0, // 추석
   "2027-09-16": 0, // 추석 연휴
   "2027-10-04": 0, // 개천절 대체공휴일
   "2027-10-11": 0, // 한글날 대체공휴일
   "2027-12-27": 0, // 성탄절 대체공휴일
   "2027-12-31": 0, // 연말 휴장일
  },
  "special": {
   "2026-01-02": {
    "open": "10:00",
    "noPre": true, // 새해 첫 거래일 1시간 지연 개장
   },
   "2026-11-19": {
    "open": "10:00",
    "close": "16:30",
    "noPre": true, // 수능일 1시간 지연
   },
   "2027-01-04": {
    "open": "10:00",
    "noPre": true, // 새해 첫 거래일 1시간 지연 개장
   },
   "2027-11-18": {
    "open": "10:00",
    "close": "16:30",
    "noPre": true, // 수능일 1시간 지연(예정)
   }
  }
 }
};
