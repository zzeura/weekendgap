-- 한국 상장 종목 FX 중립: 기준가와 함께 그 시점 환율(원/달러)을 고정해 둔다(원화 기준가 = px × fx, src/lib/format.ts rateFor)
ALTER TABLE closes ADD COLUMN fx REAL;
-- 정확도: 개장 전 추정값 = 체결가 1분봉 종가(예전 마크가). 한국은 08:59 화면 표시 원화가·등락률 스냅샷, 비교값 출처(open_src), 종목 종류(지수 구분)
ALTER TABLE predictions ADD COLUMN est_krw REAL;
ALTER TABLE predictions ADD COLUMN est_pct REAL;
ALTER TABLE predictions ADD COLUMN open_src TEXT;
ALTER TABLE predictions ADD COLUMN kind TEXT;
