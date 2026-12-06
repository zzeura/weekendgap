-- 정규장 종가(기준가). Worker가 폐장 직후 HL oraclePx(없으면 Binance indexPrice)를 기록한다.
CREATE TABLE IF NOT EXISTS closes (
  t    TEXT    NOT NULL,          -- 사이트 티커 (IONQ, SMSN ...)
  mkt  TEXT    NOT NULL,          -- US | KR
  date TEXT    NOT NULL,          -- 거래일(시장 현지, YYYY-MM-DD)
  ts   INTEGER NOT NULL,          -- 폐장 시각(UTC ms)
  px   REAL    NOT NULL,
  src  TEXT    NOT NULL,          -- 'hl:oracle:<coin>' | 'bn:index:<symbol>'
  PRIMARY KEY (t, date)
);
CREATE INDEX IF NOT EXISTS closes_ts ON closes (ts);

-- 적중률: 휴장 후 첫 거래일의 "주말 예상가"(개장 5분 전 대표가)와 "실제 시초가"(개장 5분 후 oraclePx)
CREATE TABLE IF NOT EXISTS predictions (
  t       TEXT    NOT NULL,
  mkt     TEXT    NOT NULL,
  date    TEXT    NOT NULL,       -- 휴장 후 첫 거래일(시장 현지)
  base    REAL,                   -- 직전 정규장 종가
  est     REAL,                   -- 개장 5분 전 대표가
  est_ts  INTEGER,
  open    REAL,                   -- 개장 5분 후 oraclePx
  open_ts INTEGER,
  PRIMARY KEY (t, date)
);
CREATE INDEX IF NOT EXISTS predictions_date ON predictions (date);
