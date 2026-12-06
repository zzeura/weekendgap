-- HL 헤드라인 종목의 최신 마크가(1분마다 한 행 JSON으로 덮어쓴다: D1 쓰기 1회/분).
-- Pages Function이 읽어 정적 HTML 가격을 교체한다(첫 화면 깜빡임 방지). KV는 무료 쓰기 한도(1,000/일) 때문에 쓰지 않는다.
CREATE TABLE IF NOT EXISTS live (
  id   INTEGER PRIMARY KEY CHECK (id = 1),
  ts   INTEGER NOT NULL,
  json TEXT    NOT NULL   -- { "티커": [마크가, 오라클가] }
);
-- 적중률 예상가의 출처(헤드라인 거래소가 Binance면 서버가 접근할 수 없어 HL 값으로 기록한다)
ALTER TABLE predictions ADD COLUMN est_src TEXT;
