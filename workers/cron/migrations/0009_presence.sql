-- 실시간 접속 세기 5분 기록(관리 화면 /admin/live 전용, 개인정보 없음). cron이 5분마다 1행(하루 288행), 14일 뒤 삭제.
-- n = 그 순간 동시 접속(WebSocket 연결 수), top = 지금 보고 있는 경로 상위 10 [[경로, 수], ...],
-- refs = 오늘(KST) 유입 경로 누적 {"google": n, ...}, peak/peak_ts = 오늘 최고 동시 접속과 그 시각
CREATE TABLE IF NOT EXISTS presence_5m (
  ts INTEGER PRIMARY KEY,
  n INTEGER NOT NULL,
  top TEXT NOT NULL,
  refs TEXT NOT NULL,
  peak INTEGER NOT NULL,
  peak_ts INTEGER NOT NULL
);
