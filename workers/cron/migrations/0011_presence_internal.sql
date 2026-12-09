-- 내부 접속(나·테스트 브라우저, ?wg_internal=1로 표시) 수를 따로 기록. 기존 n은 실제 접속자(내부 제외) 의미로 유지
ALTER TABLE presence_5m ADD COLUMN internal INTEGER NOT NULL DEFAULT 0;
