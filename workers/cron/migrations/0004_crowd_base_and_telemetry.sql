-- Binance 방식 종목 기준가 크라우드 제출(서로 다른 IP 2건 이상이 0.01% 이내로 일치하면 closes에 확정)
CREATE TABLE IF NOT EXISTS base_submissions (
  t        TEXT    NOT NULL,   -- 사이트 티커
  close_ts INTEGER NOT NULL,   -- 정규장 마감 시각(UTC ms)
  ip       TEXT    NOT NULL,   -- IP 해시(원문 IP는 저장하지 않음)
  px       REAL    NOT NULL,
  ts       INTEGER NOT NULL,   -- 제출 시각
  PRIMARY KEY (t, close_ts, ip)
);
CREATE INDEX IF NOT EXISTS base_submissions_ip ON base_submissions (ip, ts);

-- WebSocket 연결 통계(일별 합계만): metric = attempt | fail | reconnect
CREATE TABLE IF NOT EXISTS telemetry_daily (
  date   TEXT    NOT NULL,     -- UTC YYYY-MM-DD
  ex     TEXT    NOT NULL,     -- hl | bn
  metric TEXT    NOT NULL,
  n      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, ex, metric)
);
