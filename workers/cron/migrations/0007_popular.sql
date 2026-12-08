-- 홈 "인기" 탭: 종목 페이지 방문자 수(일별 집계, 날짜는 KST)
-- pop_seen: IP 해시(날짜 소금) 기준 종목당 하루 1회만 세기 위한 기록. 14일 뒤 삭제(cron pruneSubmissions)
-- pop_daily: 일별 종목 방문자 수. 14일 뒤 삭제
CREATE TABLE IF NOT EXISTS pop_seen (
  date TEXT NOT NULL,
  t TEXT NOT NULL,
  h TEXT NOT NULL,
  PRIMARY KEY (date, t, h)
);
CREATE TABLE IF NOT EXISTS pop_daily (
  date TEXT NOT NULL,
  t TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, t)
);
