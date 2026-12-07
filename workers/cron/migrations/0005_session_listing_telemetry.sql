-- 2026-12 개편: 정확도 비교 시점 구분, 첫 가격 텔레메트리, 못 찾은 검색어, 선물 없는 종목 방문 수, 바이낸스 신규 상장 크라우드 확인
-- 정확도 비교 기준: 'regular' = 정규장 개장 5분 후(기존·한국), 'day' = 미국 주간거래 시작 5분 후(월 10:05 KST, 서머타임 09:05)
ALTER TABLE predictions ADD COLUMN basis TEXT NOT NULL DEFAULT 'regular';

-- 첫 가격까지 시간(ms): 10% 샘플을 일별 합계·구간 수로만 저장(개인정보 없음, 공개 페이지 노출 없음)
CREATE TABLE IF NOT EXISTS fp_daily (
  date  TEXT NOT NULL, ex TEXT NOT NULL, kind TEXT NOT NULL, mode TEXT NOT NULL,
  n     INTEGER NOT NULL DEFAULT 0, sum_ms INTEGER NOT NULL DEFAULT 0,
  b250  INTEGER NOT NULL DEFAULT 0, b500 INTEGER NOT NULL DEFAULT 0, b1000 INTEGER NOT NULL DEFAULT 0, b2000 INTEGER NOT NULL DEFAULT 0, bmax INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, ex, kind, mode)
);

-- 결과 0건 검색어(일별 집계, 별명 보강용)
CREATE TABLE IF NOT EXISTS search_miss (date TEXT NOT NULL, q TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (date, q));

-- 선물 없는 종목 페이지 방문 수(일별)
CREATE TABLE IF NOT EXISTS nofut_visits (date TEXT NOT NULL, t TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (date, t));

-- 바이낸스 신규 상장 보고(브라우저) → 서로 다른 IP 2곳 이상이면 확정. IP는 해시만, 14일 뒤 삭제
CREATE TABLE IF NOT EXISTS listing_reports (t TEXT NOT NULL, sym TEXT NOT NULL, ip TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (t, sym, ip));
CREATE INDEX IF NOT EXISTS listing_reports_ip ON listing_reports (ip, ts);
CREATE TABLE IF NOT EXISTS listings_confirmed (t TEXT PRIMARY KEY, ex TEXT NOT NULL, sym TEXT NOT NULL, ts INTEGER NOT NULL);
