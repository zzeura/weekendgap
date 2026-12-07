-- 연결 통계를 방문 10% 표본·하루 1행(넓은 표)으로: 표본 방문 1회당 이 표 1행 + fp_daily(첫 가격 종류별) 행만 쓴다
CREATE TABLE IF NOT EXISTS ws_daily (
  date TEXT PRIMARY KEY,
  visits INTEGER NOT NULL DEFAULT 0,
  hl_attempt INTEGER NOT NULL DEFAULT 0, hl_fail INTEGER NOT NULL DEFAULT 0, hl_reconnect INTEGER NOT NULL DEFAULT 0,
  bn_attempt INTEGER NOT NULL DEFAULT 0, bn_fail INTEGER NOT NULL DEFAULT 0, bn_reconnect INTEGER NOT NULL DEFAULT 0
);
