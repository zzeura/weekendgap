-- 기준가 종류: 'official' = 공식 정규장 종가(EOD 데이터 공급자), 'provisional' = 임시(선물 오라클·인덱스·1분봉)
ALTER TABLE closes ADD COLUMN kind TEXT NOT NULL DEFAULT 'provisional';
ALTER TABLE closes ADD COLUMN fetched_ts INTEGER;
