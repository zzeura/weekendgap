-- 기준가 확보율(운영 확인용, 공개 표시 없음): 정규장 마감 30분·2시간 뒤에 서버 기준가가 있는 종목 수를 1행씩.
-- n = 그 시장 종목 수(지수 포함), have = 서버 기준가 있음(모든 종류), fb = 그중 대체 기준가(하이퍼리퀴드), crowd = 크라우드 확정
CREATE TABLE IF NOT EXISTS base_cover (
  date TEXT NOT NULL,
  mkt TEXT NOT NULL,
  after_min INTEGER NOT NULL,
  n INTEGER NOT NULL,
  have INTEGER NOT NULL,
  fb INTEGER NOT NULL,
  crowd INTEGER NOT NULL,
  ts INTEGER NOT NULL,
  PRIMARY KEY (date, mkt, after_min)
);
