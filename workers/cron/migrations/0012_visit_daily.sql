-- 방문 합계(날짜 KST별 1행, 관리 화면 /admin/live 전용). Presence Durable Object가 5분마다 그날 합계(JSON, workers/cron/src/visit-agg.ts VisitAgg)를 덮어쓴다.
-- 개인을 구분하는 값 없음(숫자 합계만). 90일 뒤 cron이 지운다
CREATE TABLE IF NOT EXISTS visit_daily (
  date TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  ts INTEGER NOT NULL
);
