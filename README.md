# WeekendGap(주말갭)

미국 개별주와 한국 주요 종목의 **주말·야간 참고 시세**를 가장 빠르고 정직하게 보여 주는 사이트. https://weekendgap.com

- **속도**: 정적 HTML(Astro) + 바닐라 TS. 클라이언트 JS 30KB·CSS 15KB(gzip) 예산을 넘으면 빌드가 실패합니다. 웹폰트 없음, CLS 0.
- **정확성**: 출처·시각·기준가 항상 표시, 거래소 교차 확인(괴리·호가·유동성 배지), 적중률 기록 공개.
- **심플**: 로그인·커뮤니티·AI 기능 없음.

## 2026-12 개편 요약

### 장 상태(세션 모델) — `src/lib/market-session.ts`
`marketStatus(market, now)` → `{ open, session, label, nextOpen, nextSessionStarts[] }`. 홈·종목·지수·FAQ·정확도 페이지의 모든 시간 문구는 이 함수만 씁니다(하드코딩된 KST 시각 없음). 단위 테스트: `tests/market-session.test.ts`(필수).
- 미국(ET 정의, KST는 Intl/IANA로 날짜별 변환 → 서머타임 자동): 거래일 D = 주간거래 (D-1) 20:00~04:00 · 프리 04:00~09:30 · 정규 09:30~16:00 · 애프터 16:00~20:00. 20:00 ET 구간은 다음 거래일 소속, D가 휴장이면 전날 저녁부터 전부 닫힘. 국내 증권사 주간거래(대체거래소, 20:00 ET~)와 거래소 야간 세션(21:00 ET~)은 화면에서 "주간거래" 하나로. 조기 폐장일 애프터 종료는 NYSE 공지로 확인한 17:00 ET(Nasdaq은 미확인 TODO).
- 한국(KST): NXT 프리 08:00~08:50 · 정규 09:00~15:30 · 애프터 15:40~20:00. 틈은 "곧 정규장(09:00)"·"곧 애프터(15:40)".
- 문구: 열림 "미국 · 정규장"/"미국 · 주간거래 중", 닫힘 "미국 · 마감 · 월 10:00 열림"(24시간 이내면 "3시간 12분 뒤 열림"), "휴장"은 공휴일만.

### 화면 구조
- 홈: 헤더(로고·검색·테마) → 장 상태 2칸 → 지수 타일 3칸(S&P500·나스닥100·코스피200, 한국 정규장이 닫혀 있으면 코스피200 먼저) → 요약 한 줄("레버리지 제외 N개 · 상승 n · 하락 n": 새 요청 없이 첫 값 REST 전 종목 최근 체결가와 기준가로 센 진입 시점 값, 메인이 Binance이고 기준가가 있는 종목만 = N, `src/lib/updown.ts`) → 인기·관심·최근 탭(인기 8줄 = 한국 묶음 3 + 인기 5, 장이 닫힌 시장 먼저, `src/lib/popular.ts`; 56px 스파크라인) → 주말에 많이 움직인 종목(첫 값 REST 전 종목 최근 체결가와 기준가로 순위, 상위 5개만 행 구독, 레버리지·인버스 제외) → 광고 1자리 → 많이 찾는 종목 칩(구독 없음) → 전체 종목 보기(`/ko/stocks`, 화면 근처 행만 구독, 화면 밖은 해제).
- 종목·지수(`/ko/stock/<티커>`): 상단 바(뒤로·로고·검색·테마, 스크롤 시 작은 가격) → 이름 줄(공유·☆) → 상태 줄 → 가격 44(다른 통화 병기·$|원) → 기준 문장(추정 · 체결 시각 ⓘ) → 최근 24시간 범위 → 차트(1일/1주/1개월, 헤드라인 거래소, 탭별 15분 캐시) → 거래소별 가격 → 다음 거래 → 정확도 한 줄 → 광고 → 같이 보는 종목(`data/related.json`) → FAQ(FAQPage) → 면책. 데스크톱은 오른쪽 360px 2단.
- 선물 없는 종목: 정적 파일을 만들지 않고 `functions/_middleware.ts`가 `/ko/nofutures` 템플릿으로 서버 렌더링(엣지 캐시 5분, 기본 noindex, 색인 허용 목록 `data/nofut-index.json`, 방문 수 D1 `nofut_visits`).
- 한국 종목: 원화 기본, KRX 호가 단위 반올림(`krxTick`), 등락률은 달러끼리, 등락 금액은 화면 숫자끼리.

### 2026-12-08 가격·종목 페이지 묶음
- 종목 페이지: 상단 바는 뒤로·로고·검색·테마만. ☆는 이름 줄(공유 옆), $|원 토글은 큰 가격 줄 오른쪽. 큰 가격 옆에 다른 통화를 작게 병기.
- 가격 자릿수: $1 이상 2자리·미만 4자리. 등락 금액은 화면에 보이는 가격끼리의 차이(`usdDiff`, 원화는 원·호가 단위 반올림끼리). 숫자 색 깜빡임 없음.
- 기준 문장: 항상 요일("월요일 종가 $x 대비", 한국도 같은 형식 "월요일 종가 ₩x 대비 · 추정") + 끝에 마지막 체결 시각(KST, 새 값이 올 때만 갱신).
- 본장(미국·한국 정규장) 중에는 가격 아래 "지금은 정규장 거래 중 · 이 가격은 해외 선물 기준이에요".
- "최근 24시간 저 — 고" 범위 막대(현재 위치 점): 이미 받은 차트 캔들 + 실시간 값(추가 요청 없음). 주말 고가·저가 줄은 없앰.
- 차트 기준선 라벨: 선이 지나가지 않는 위/아래로 자동 이동, 둘 다 겹치면 카드 배경색 띠.
- 펀딩비: 화면에 표시하지 않는다(2026-12 제거, `@markPrice` 구독도 안 함). 선물가가 현물과 달라지는 이유로서의 개념 설명만 가격 안내 페이지에.
- 진단: `?debug=1`이면 구석 패널(환율·출처, 기준가 출처 확정/서버/추정, 마지막 체결, 스트림 연결·구독 수). `src/client/debug.ts`는 그때만 동적 import.
- 기준가: cron은 지수를 먼저, 마감 후 45분(9회)까지 재시도. 홈은 페이지를 연 채 마감이 지나면 새 마감 기준으로 바꾸고, 지수 타일도 관심종목처럼 브라우저 계산(HL 1분봉)으로 채움. 마감 30초(빌드는 60초) 안에는 1분봉 미확정이라 계산하지 않음.
- 빌드 예산: 초과 시 모듈별 gzip 크기와 `scripts/budget-baseline.json` 대비 증감 출력(의도한 증가는 `node scripts/check-budget.mjs --update-baseline`). 종목 수에 비례하는 데이터는 모두 JSON(`<script type=application/json>`, 정적 .json)으로, Functions `/api/base/submit`도 universe를 번들 대신 `/venues.json`에서 읽음.

### 디자인 토큰 — `src/styles/global.css`
다크 기본(bg #141311, card #1D1C19, line #2F2D28, text #F3F0EA, brand #F5A524, up #F2584B, down #5B95F7, live #4CC38A), 화이트 토글(헤더 버튼, localStorage `wg:theme`, 첫 페인트 전 인라인 적용). 그림자·그라데이션 없음, 웹폰트 없음, 숫자 tabular-nums. 모든 텍스트 색은 배경 대비 4.5:1 이상으로 계산해 맞춤(아이콘 대체 글자 배경 포함).

### 첫 가격 최적화와 측정
- `src/client/store.ts`: 공용 가격 스토어. Astro ClientRouter(첫 가격 뒤 지연 로딩: `src/components/LazyRouter.astro` + `src/client/router.ts`, 그 전 클릭은 일반 이동)로 사이트 내 이동 시 소켓·메모리 값 유지, 구독 해제는 10초 지연. `src/components/EarlyWs.astro`: `<head>` 맨 앞에서 헤드라인 거래소만 연결(Binance는 결합 스트림 URL에 구독을 넣어 /market 하나). 대표가 = 거래소 화면 헤더 값(`src/lib/feedplan.ts`): Binance 최근 체결가(종목 페이지 `aggTrade` + `ticker`의 c, 첫 값은 REST 1회(목록 `ticker/price` 전 종목, 상세 `ticker/24hr` 1종목·거래대금 포함, 탭당 60초 캐시); 목록은 화면 근처 행만 `<sym>@miniTicker`의 c, 구독 변경은 250ms로 묶어 초당 한도 안에서), Hyperliquid `markPx`(웹 헤더 "Mark"). 움직인 종목 순위는 첫 값 REST 결과로. Binance 마크가는 펀딩·`?debug=1`에만. 한국 상장 FX 중립: 기준가와 함께 그 시점 환율(D1 `closes.fx`, `/api/base`의 `fx`)을 고정해 원화 = 가격 × 기준 환율(`src/lib/format.ts` `rateFor`).
- 종목 링크 pointerdown/hover 시 미리 구독. pagehide에서 소켓 정리, bfcache 복원 시 즉시 재연결.
- 측정: 첫 가격까지 ms를 10% 샘플로 `POST /api/telemetry/fp` → D1 `fp_daily`(거래소·첫 스트림 종류 mark/mid/depth/memory·진입 방식 entry/nav별 건수·합계·구간 수). 조회: `npx wrangler d1 execute weekendgap --remote -c workers/cron/wrangler.toml --command "SELECT ex,kind,mode,SUM(n),SUM(sum_ms)/SUM(n) avg FROM fp_daily GROUP BY 1,2,3"`. 공개 페이지에는 노출하지 않음.

### 신규 상장 감지
- 하이퍼리퀴드: cron Worker가 5분마다 xyz·io·para meta를 KV `hl:coins`와 비교(바뀔 때만 쓰기). SEC 상장 미국 티커인 새 코인은 KV `hl:new`에 기록 → 동적 라우트가 즉시 실시간 페이지, Deploy Hook으로 다음 빌드 때 정적 페이지 승격.
- 바이낸스(서버 접근 불가): 선물 없는 종목 페이지를 연 브라우저가 exchangeInfo를 하루 1회(localStorage `wg:bnx` 24h)만 조회. `TRADIFI_PERPETUAL` + `EQUITY` + 심볼 = 티커+USDT(baseAsset = 티커) + TRADING이면 실시간 모드로 바꾸고 `POST /api/listing/report`. 서로 다른 IP 2곳 이상이면 D1 `listings_confirmed`에 확정(IP 해시, 분당 5건, 14일 뒤 삭제) → 동적 라우트가 바이낸스 실시간 모드로 기본 동작. 한국 종목코드는 매핑 규칙이 없어 자동 감지하지 않음.
- 확인 방법: `npx wrangler d1 execute weekendgap --remote -c workers/cron/wrangler.toml --command "SELECT * FROM listings_confirmed"`, `npx wrangler kv key get hl:new --namespace-id abd7a6106ac24227898fe2f1a2d5c2e2 --remote`.

### 주간 수동 갱신(매주 월요일)
1. `listings_confirmed`·`hl:new` 확인 → 정식 반영이 필요하면 로컬에서 `npm run refresh`(universe·전체 목록·스냅샷, 바이낸스 REST 1회씩) 후 커밋.
2. `SELECT q, SUM(n) FROM search_miss GROUP BY q ORDER BY 2 DESC LIMIT 50` → 별명 보강(`data/aliases.us.ko.json`, 지원 종목은 `data/aliases.ko.json`).
3. `SELECT t, SUM(n) FROM nofut_visits GROUP BY t ORDER BY 2 DESC LIMIT 30` → 색인 허용이 필요한 종목을 `data/nofut-index.json`에.
4. `data/related.json`(같이 보는 종목) 점검.

### 데이터 출처별 라이선스 확인(2026-12-07)
| 출처 | 용도 | 확인 결과 |
|---|---|---|
| SEC company_tickers(_exchange) | 미국 종목 이름·티커·거래소 | sec.gov 정보는 공공 정보로 허락 없이 복사·재배포 가능(출처 표기 요청) → 사용 |
| KRX KIND 상장법인목록 | (2026-12까지 사용) | 이용약관 원문을 확인하지 못해 **사용 중단**, OpenDART로 전환 |
| 공공데이터포털 금융위원회_KRX상장종목정보 | (후보) | 공공누리 제4유형(상업적 이용 금지·변경 금지) → **사용하지 않음** |
| OpenDART corpCode + 기업개황 | 한국 종목 이름·코드·영문명(현재 상장: corp_cls Y·K) | 약관에 상업 이용·재가공 금지 조항 없음(저작권 금감원, 공공데이터법 준용). 이름·코드만 사용, 출처 표기. 키는 `DART_API_KEY`(.env·GitHub Secrets) |
| Nasdaq Trader 상장 파일 | (ETF 후보) | 사용하지 않음(ETF는 SEC company_tickers_mf로 충분) |
| Hyperliquid·Binance 공개 API/WS | 선물 가격 | 기존 방식 유지(브라우저 직결) |
| Logo.dev API | 종목 로고(자체 보관) | 문서(Self-hosting·Fair use)대로 API로 받아 보관, 식별 용도만. 무료 플랜 상업 사이트는 푸터 "Logos provided by Logo.dev" 링크 필수 |

## 구조

```
src/
  config.ts            사이트 설정(EN_INDEXABLE, ADS_ENABLED, 임계값 등)
  lib/                 순수 로직(브라우저·빌드·Worker 공용)
    market.ts          정규장 시간·서머타임·휴장일 → 기준가 시각
    market-session.ts  장 상태·다음 개장(모든 화면 시간 문구)
    price.ts           대표가(거래대금 가중 중앙값)·괴리·유동성·스프레드
    search.ts          검색 매칭/정렬(티커 > 접두어 > 포함 > 초성, 별칭)
    data.ts            universe + 스냅샷 → 페이지 뷰 모델
  client/              브라우저 스크립트(아일랜드)
    store.ts           공용 가격 스토어(거래소 WebSocket 직결, 사이트 내 이동에도 유지)
    stock.ts home.ts rows.ts nofut.ts search-ui.ts spark.ts(canvas) …
  components/ pages/   ko/en 페이지(/ko 1차, /en은 noindex)
data/
  universe.json        지원 종목(기초자산 티커 → 거래소 심볼)   ← build-universe
  all-symbols.json     전체 검색 목록 [티커, 한글명, 영문명, 시장] ← build-all-symbols
  snapshot.json        빌드 시점 시세(첫 페인트용)              ← build-snapshot
  names.ko.json aliases.ko.json themes.json classify.json retired.json dexes.json
scripts/               위 생성기 + check-budget.mjs + pages-build.mjs
functions/             Cloudflare Pages Functions: / 언어 리다이렉트, /api/base, /api/accuracy, /api/popular(검색창 인기 종목: KV popular 순위, 엣지 60초)
workers/cron/          cron Worker(5분마다): 종가·적중률 기록(D1), 환율 캐시(KV), 신규 종목 감지 → Deploy Hook
tests/                 필수 단위 테스트(기준가 시각, 대표가/괴리, 검색 정렬)
```

## 데이터 출처 (모두 무료·키 없음, 2026-12 실제 응답으로 확인)

| 용도 | 출처 | 비고 |
|---|---|---|
| 시세 | Hyperliquid HIP-3 `POST /info` (`perpDexs`, `metaAndAssetCtxs`, `candleSnapshot`, `l2Book`), WS `allMids{dex}`·`activeAssetCtx`·`trades`·`l2Book` | dex 10개 중 활성 주식은 xyz·io·para. `isDelisted` 코인은 제외 |
| 시세 | Binance USDⓈ-M: `contractType=TRADIFI_PERPETUAL` + `underlyingType ∈ {EQUITY, KR_EQUITY}` | WS는 `/market`(aggTrade·ticker·miniTicker·markPrice·kline)과 `/public`(bookTicker·depth)으로 나뉨(레거시 경로는 2026-04-23 종료). 이 사이트는 `/market`의 aggTrade·ticker·miniTicker + `/public` bookTicker(카드 호가)만 씀 |
| 환율 | 하이퍼리퀴드 `xyz:KRW` 오라클(공식 API meta에 상장·비상장폐지일 때만) → ECB 기준환율(Frankfurter) → Upbit KRW-USDT(마지막 대체, "USDT 기준(김프 포함)") | trade[XYZ] 한국 종목 오라클이 "실시간 USD/KRW"로 환산(docs.trade.xyz). 비공식 API(두나무)는 2026-12-08에 뺌. 주말엔 금요일 마지막 값 |
| 미국 전체 종목 | SEC `company_tickers_exchange.json` (User-Agent 필수, `SEC_USER_AGENT`로 변경 가능) | Nasdaq/NYSE/CBOE/TXSE |
| 한국 전체 종목 | OpenDART `corpCode.xml` + `company.json`(corp_cls Y·K = 현재 유가·코스닥 상장), `DART_API_KEY` 필요 | 출처: 금융감독원 OpenDART |

실시간 가격은 **방문자 브라우저 → 거래소 직접 연결**입니다(서버 중계 없음). Binance에 연결할 수 없으면 Binance 값만 조용히 빼고 Hyperliquid로 계산합니다.

### 한국 전체 목록과 상장폐지
- `DART_API_KEY`가 없으면 `npm run symbols`가 실패하고 이전 파일을 그대로 둡니다(한국 목록은 OpenDART만 사용).
- corpCode에는 상장폐지 뒤에도 종목코드가 남을 수 있어, 회사마다 기업개황의 `corp_cls`가 Y(유가)·K(코스닥)인 것만 남깁니다. 전환 직후 차이는 `node scripts/compare-kr-names.ts`로 확인.
- 키는 로그·오류 메시지에서 가립니다(`***`).

### 가격 = 헤드라인 단일 거래소
종목마다 메인 거래소(`head`)의 가격만 크게 보여 줍니다. 메인은 universe 빌드 때 정합니다: 새 종목은 24h 거래대금 1위, 그 뒤엔 다른 거래소가 서로 다른 날짜(KST)의 실행 3번 연속 30% 이상 앞설 때만 교체(`scripts/lib/head-pick.ts`, 연속 기록 `sw`, 모든 거래소 값을 새로 받은 실행에서만 판단, 상장폐지·거래대금 0이면 즉시). 기준가 방식(`bm`)은 메인과 무관(xyz 상장이면 HL 1분봉, 아니면 바이낸스): 메인 바이낸스·기준가 HL인 종목(2026-12 기준 88개)은 등락률에 거래소 간 차이가 섞일 수 있고, 가격 안내에 밝혀 둠. 차트·등락·목록·관심종목도 같은 거래소(섞지 않음). 메인 거래소 값이 없거나 접속 불가면 다음 거래대금 순위 거래소로 전환하고 상태 줄 거래소명·차트도 바꿉니다.
가격은 **WebSocket으로만** 받습니다. 서버가 HTML 가격을 바꾸던 D1 `live` 기록·미들웨어는 2026-12에 없앴습니다. 첫 실시간 값 전에는 스켈레톤입니다.

### 기준가 근사(선물 기준 추정)
`data/base-experiment.json`: 2026-12-01~04 실험(로컬 PC, 공식 종가는 비교용으로만 Nasdaq 공개 데이터 조회). 채택: 정규장이 끝난 순간(미국 16:00 ET·한국 15:30)의 HL xyz 체결 1분봉, xyz가 없으면 Binance 체결가 1분봉(브라우저 계산). 화면 표기는 "종가 · 추정", ⓘ·가격 안내의 오차는 `data/close-check.json`의 실측 평균(아래).
지금 Binance 방식은 체결가 1분봉(`src/lib/base.ts`). 지수 가격(`indexPriceKlines`)으로 바꿀지 2026-12-10에 10거래일 재검증했으나 뚜렷한 개선이 없고 한국 환산 오차가 커서 유지(`docs/close-source-check.md`). 주 1회 수동 점검: `npm run check:close`(검증 출력에만 공식 종가 사용, 응답은 `.cache/close-check/`에 캐시). 이 점검이 `data/close-check.json`(지금 방식의 평균 오차, 종가 값 없음)을 갱신하면 종목 페이지 기준가 ⓘ의 "최근 N거래일 실제 종가와 평균 ±x%"가 다음 빌드부터 바뀝니다(`src/lib/base-err.ts`). 한국 환율 출처 비교(ECB·매매기준율·15:30 종가·업비트)도 같은 문서에 있습니다.

### 기준가(정규장 종가) 원칙과 공급자
공식 종가 공급자가 연결돼 있으면 그 값이 기준가로 우선합니다(지금은 키가 없어 꺼져 있고, 기준가는 정규장이 끝난 순간의 선물 가격 = 추정). 선물 값은 공식 종가와 다릅니다(최근 실측: `docs/close-source-check.md`, `data/close-check.json`). 그래서:

- Worker가 16:30 ET 이후 EOD 공급자(`EOD_PROVIDER`, 기본 `tiingo`)에서 공식 종가를 받아 D1에 `kind='official'`로 저장하고, 실패하면 다음 개장 전까지 5분마다 재시도합니다(실행당 40종목). 다 모이면 Deploy Hook으로 1회 재배포합니다.
- 공식 값을 못 받은 종목(지수·한국 포함)은 폐장 시점 선물 값을 쓰고 화면에 **"임시 기준가(선물 기준)"**로 표시합니다.
- **현재 상태(2026-12): `EOD_API_KEY`가 없어 이 경로는 동작하지 않습니다**(코드는 그대로, D1에 `official` 기준가 없음). 키를 넣으면 다시 동작합니다.
- 키: `.env`의 `EOD_API_KEY`(스크립트), Worker secret `EOD_API_KEY`(`npx wrangler secret put EOD_API_KEY -c workers/cron/wrangler.toml`).
- 검증·백필: `node scripts/official-closes.ts --date 2026-12-04 --only IONQ --verify IONQ=30.99` → 통과하면 `--apply`로 해당 일 D1 값을 공식 종가로 교체.
- **라이선스**: 조사한 무료 플랜(Tiingo, Massive/Polygon, Alpha Vantage, FMP, Twelve Data, EODHD) 중 공개 웹사이트 표시를 허용하는 곳은 없었습니다. 운영 표시에는 공급자의 재배포/상업 라이선스가 필요합니다. 한국(KRX) 종가도 KRX 정보이용계약 없이는 게시할 수 없어 현재는 임시 기준가로 둡니다.

### 종목 아이콘
- `scripts/build-icons.ts`가 **Logo.dev API**로 로고를 받아 64×64 WebP로 `public/icons/<티커>.webp`에 저장합니다. 런타임에 외부 로고 서버를 부르지 않습니다.
  - 경로(Logo.dev 문서 Self-hosting): `GET https://api.logo.dev/v2/brands/logo?ticker=<티커>`(한국·ETF 운용사·지수는 `data/icon-domains.json`의 `domain=`), 헤더 `Authorization: Bearer <비밀 키>` → JSON의 임시 다운로드 `url`(약 24시간 유효)에 `size=128&format=png`를 붙여 받습니다. 이미지 CDN(`img.logo.dev`)에서 받아 사본을 만드는 것은 Logo.dev fair use 위반이라 쓰지 않습니다.
  - 키: `LOGO_DEV_SECRET_KEY`(비밀 키 `sk_`, `.env`·GitHub Secrets에만). 없으면 내려받기를 건너뛰고 기존 아이콘을 그대로 둡니다.
  - etag: `data/icon-etags.json`(커밋). 종목별 조회 기준·etag·날짜, 로고 없음(`status`)을 기록합니다. 기본 실행은 아이콘도 기록도 없는 종목만 조회하고, `--refresh`는 전부 조회해 etag가 바뀐 것만 다시 받고, `--force`는 etag를 무시하고 전부 다시 받습니다. `--max <n>`(기본 200)은 실행당 API 조회 상한입니다.
  - 비용(문서 API credits·Rate limits·Pricing, 2026-12): 로고 조회 2크레딧(1크레딧 = 1¢), 같은 브랜드 도메인은 24시간에 1번만 과금, 브랜드 없음(404 not_found)·색인 중(202)은 무료, 브랜드는 있지만 로고 없음(404)은 과금, 임시 URL 다운로드는 무료. Community(무료) 월 $5 크레딧(≈ 로고 250회), 분당 100회·동시 5개 → 순차·700ms 간격. 크레딧이 없으면 402로 멈춥니다.
  - `refresh-symbols` 워크플로(매일)가 신규 종목만 받아 커밋합니다(`LOGO_DEV_SECRET_KEY` Secret).
- 무료 Community 플랜을 상업 사이트에서 쓰면 "Logos provided by Logo.dev" 링크가 보여야 합니다(아이콘이 하나라도 있으면 모든 페이지 공용 푸터에 자동 표시). 로고 권리는 각 회사에 있고 종목 식별 용도로만 쓰며, 권리자 요청 시 삭제합니다(가격 안내 출처 항목).
- 로고가 없는 종목은 티커 첫 글자 원형 대체 아이콘(CSS, 이미지 요청 없음). 매칭이 의심스러운 종목은 `data/icon-overrides.json`의 `fallback`으로 고정합니다.
- 홈 첫 화면 즉시 로드 이미지는 50KB 이하로 빌드 시 검사합니다(장당 6KB 상한으로 재인코딩).

### Binance와 서버 IP (2026-12-06 실측)
| 실행 환경 | 위치 | exchangeInfo / premiumIndex / klines |
|---|---|---|
| 로컬 PC | 한국 | 200 / 200 / 200 |
| GitHub Actions | 미국 버지니아 | 451 (restricted location) |
| Cloudflare Pages 빌드 | 미국 | 451 |
| cron Worker fetch | HKG·NRT, 리전 힌트 적용 시 ICN | 403 (CloudFront 차단 페이지) |
| cron Worker scheduled | MAD(실행 위치 비고정) | 403 |

Cloudflare Workers는 아시아에서 실행해도(리전 힌트로 서울 ICN 실행 확인) 403이라, 위치가 아니라 Workers 외부 요청 IP 자체가 막힙니다. 실행 위치 지정(`[placement]`)은 fetch 핸들러에만 적용되고 cron에는 적용되지 않습니다. 그래서 서버 쪽은 Binance 없이 동작하도록 설계했습니다:
- `build-universe`는 Binance 실패 시 이전 Binance 목록을 유지하고 종료 코드 3(부분 성공)을 냅니다.
- `build-snapshot`은 Binance 실패 시 이전 스냅샷 값을 유지합니다.
- 기준가는 ① Worker D1 기록(공식·군중 확정) → ② 맥 예약 작업이 계산해 커밋한 바이낸스 방식 기준가(`data/mac-base.json`, `scripts/mac-base.ts`, 스냅샷 kind `mac`, 화면은 "추정") → ③ 빌드 시 1분 캔들 → ④ 방문자 브라우저가 1분 캔들 직접 조회 순으로 채웁니다. 맥이 돌지 않은 마감은 ②가 비어 ④가 지금처럼 채웁니다.

### 거래소 호출 원칙 (2026-12-06 Binance IP 차단 이후)
- 가격·호가·거래대금은 **WebSocket으로만** 받는다(REST 0회). 거래소 REST는 부가 데이터에만: 종목 페이지 차트 캔들 1회(Binance weight 1, 15분 캐시), 목록 행 스파크라인 캔들(화면에 보이는 행만 행당 1회, limit ≤ 99 = weight 1, 2~15분 캐시, `src/client/wl-spark.ts`), 기준가 추정(서버 기준가가 없을 때만, 홈 인기 탭은 화면 근처 행만, weight 1)
- 418/429를 받으면 해제 시각까지 그 거래소 REST를 부르지 않는다(`src/lib/exrest.ts`, localStorage `wg:ban:<거래소>`)
- **Binance 방식 기준가 맥 계산**: 맥 예약 작업(`scripts/mac-refresh.sh` → `scripts/mac-base.ts`)이 미국은 07:30 KST 이후, 한국은 16:00 KST 이후 직전 마감의 기준가를 브라우저와 같은 함수(`fetchBaseApprox`, 체결가 1분봉 limit 2 = weight 1)로 종목당 1회 계산해 `data/mac-base.json`으로 커밋·push → Pages 빌드가 스냅샷에 넣음(우선순위 공식 > 군중 확정 > 맥 > 그 밖, `src/lib/mac-base.ts`). 서버에 공식·군중 확정 값이 있는 종목은 부르지 않음. 스냅샷에 그 마감 기준가가 있으면 방문자 브라우저는 기준가 1분봉을 부르지 않음. 관리 화면 "데이터 상태" "미국 기준가 계산(맥)"(직전 미국 마감 4시간 뒤에도 없으면 경고 색)
- **Binance 방식 기준가 크라우드 확정**: 서버는 Binance에 막혀 있으므로 브라우저가 구한 값(체결가 `klines` 1분봉 종가, 직전 마감 시각, `kind:'last'`)을 `POST /api/base/submit`으로 모은다. 같은 종목·마감 시각에 **서로 다른 IP 2건 이상이 0.01% 이내로 일치**하면 D1 `closes`에 확정(`src=crowd:bn:last:*`, 옛 `crowd:bn:index:*`, 이미 있으면 덮어쓰지 않음)하고 `/api/base`에 반영. IP당 분당 20건, 현재 마감 시각이 아니면 거부, IP는 해시로만 저장(14일 후 삭제)
- 홈은 기준가가 빈 Binance 종목 중 **화면에 보이는 행만** 보충한다(페이지당 분당 10건, 간격 300ms, 차단 기록 시 중단)

### 중계 서버 전환 검토
WebSocket 연결 통계(거래소별 시도·실패·재연결)를 페이지를 떠날 때 `/api/telemetry`로 받아 D1 `telemetry_daily`에 일별 합계만 저장한다. cron이 매시 5분에 오늘 실패율을 보고 **5%를 넘으면 로그에 경고**를 남긴다(`npx wrangler tail weekendgap-cron`). 경고가 이어지면 아래를 검토한다.
- **Hyperliquid**: IP당 WebSocket 동시 연결 10개·분당 신규 연결 30개 한도가 있다. 같은 공인 IP를 쓰는 사용자(모바일망 CGNAT·회사망)가 많아지면 한도에 걸린다 → **Cloudflare Durable Objects 팬아웃**: DO 하나가 HL에 연결 1개로 필요한 구독을 받고, 방문자는 우리 도메인의 WebSocket(Hibernation API)으로 받는다. HL 입장에서는 데이터센터당 연결 몇 개뿐
- **Binance**: Cloudflare·미국 IP를 막으므로(403/451) DO로는 안 된다 → **한국·일본 소형 중계 서버**(VPS 1~2대)가 Binance에 연결해 받은 스트림을 방문자에게 팬아웃(WebSocket/SSE). 장애 시 지금처럼 브라우저 직접 연결로 되돌아가게 둔다
- 전환 전 확인: 실패가 특정 망(통신사)에 몰리는지, 유료 플랜(Workers Paid $5/월, DO 포함) 비용

## 로컬 개발

```bash
nvm use            # .nvmrc = 22.23.2 (Astro 6은 >=22.12)
npm ci
npm run dev        # http://localhost:4321/ko
npm test           # 필수 단위 테스트
npm run build      # 빌드 + 성능 예산 검사(초과 시 실패)
npm run refresh    # universe + 전체 검색 목록 + 스냅샷 재생성(네트워크 필요)
```

## 배포 순서 (Cloudflare)

1. **로그인**: `npx wrangler login`
2. **D1·KV 만들기** (2026-12-06 생성 완료, 두 wrangler.toml에 반영됨)
   - D1 `weekendgap` (APAC): `d72a8afa-1fa4-4028-a572-ea81ea9748c6`
   - KV `weekendgap`: `abd7a6106ac24227898fe2f1a2d5c2e2`
   - 새 계정에 다시 만들 때: `npx wrangler d1 create weekendgap`, `npx wrangler kv namespace create weekendgap` 후 출력된 ID로 두 파일의 `database_id`·`id`를 바꿉니다. 바인딩 이름은 코드가 쓰는 `DB`·`KV`를 유지합니다.
3. **D1 마이그레이션**: `npm run db:migrate`
4. **Pages 프로젝트** (Git 연동 권장: 대시보드 → Workers & Pages → Create → Pages → GitHub `zzeura/weekendgap`)
   - Build command: `npm run build:pages`
   - Build output: `dist`
   - **환경 변수 `NODE_VERSION=22.23.2`** (로컬과 같은 Node로 고정. 다르면 빌드가 깨질 수 있음)
   - Settings → Functions → Bindings: D1 `DB` = weekendgap, KV `KV` = weekendgap (wrangler.toml을 쓰면 자동)
   - Git 연동 없이 올릴 때: `npm run build:pages && npx wrangler pages deploy dist --project-name weekendgap`
5. **Deploy Hook**: Pages → Settings → Builds → Deploy hooks → 추가(브랜치 main) → URL 복사
6. **cron Worker** — **main push 시 cron도 Workers Builds로 자동 배포**(Worker → Settings → Build에 GitHub 연결, Deploy command `npm run cron:ci` = D1 마이그레이션 `--remote` → Worker 배포). 아래는 처음 한 번(비밀값)과 수동 배포가 필요할 때만:
   ```bash
   # workers/cron/wrangler.toml의 SITE_ORIGIN = https://weekendgap.com
   npx wrangler secret put PAGES_DEPLOY_HOOK -c workers/cron/wrangler.toml   # 5번 URL
   npm run cron:deploy
   ```

### GitHub Secrets (Settings → Secrets and variables → Actions)
- `DART_API_KEY` (선택): 한국 전체 목록 영문명. https://opendart.fss.or.kr 에서 발급
- `SEC_USER_AGENT` (선택): 예 `WeekendGap you@example.com`. 비우면 `WeekendGap admin@weekendgap.com`

`.github/workflows/refresh-symbols.yml`이 매일 21:00 UTC(06:00 KST)에 목록을 갱신하고, 바뀌었을 때만 `chore: refresh symbols YYYY-MM-DD`로 커밋합니다 → Pages 자동 배포. 소스 실패나 20% 넘는 감소면 커밋하지 않고 이슈를 만듭니다. Workflow permissions는 기본 설정에서 "Read and write"여야 합니다.

### 도메인
- 정식 주소: **https://weekendgap.com** (Pages → Custom domains에 `weekendgap.com`, `www.weekendgap.com` 연결)
- `www.weekendgap.com`·`weekendgap.pages.dev`로 들어오면 `functions/_middleware.ts`가 같은 경로의 `https://weekendgap.com`으로 301. 미리보기 배포(`<hash>.weekendgap.pages.dev`)는 리다이렉트하지 않습니다.
- 사이트 기준 주소는 `src/config.ts`의 `SITE`(canonical·hreflang·sitemap·robots·OG), cron Worker는 `workers/cron/wrangler.toml`의 `SITE_ORIGIN`. 바꾸면 `npm run cron:deploy`
- Google Search Console에 `https://weekendgap.com/sitemap.xml` 제출

## 실시간 접속 관리 화면 (/admin/live)
- 브라우저: 첫 실시간 가격 뒤 유휴 시간에 `/api/presence` WebSocket 1개(탭당, `src/client/presence.ts`). 보내는 값은 경로와 탭의 첫 유입 도메인뿐, 식별자·IP 저장 없음. 숨김 5분 뒤 닫고 다시 보이면 재연결.
- Pages Function → 서비스 바인딩 `CRON` → cron Worker의 Durable Object `Presence`(SQLite, Hibernation, `workers/cron/src/presence.ts`). cron이 5분마다 D1 `presence_5m`에 1행(하루 288행), 14일 뒤 삭제.
- `/admin/*`(관리 API `/admin/api/*` 포함): Cloudflare Access JWT(`Cf-Access-Jwt-Assertion`) 검증 통과 때만, 아니면 404(`functions/_access.ts`). Pages 비밀값 `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`가 비면 항상 404.
- cron Worker 자동 배포: Workers Builds(GitHub 연결)의 배포 명령 `npm run cron:ci` = D1 마이그레이션(--remote) → Worker 배포.

## 운영 스위치 (`src/config.ts`)
- `EN_INDEXABLE`: `true`로 바꾸면 /en의 noindex가 풀리고 sitemap에 들어갑니다.
- `ADS_ENABLED` + `ADSENSE_CLIENT`: AdSense 승인 후. 슬롯은 홈 1개, 종목 1개(고정 높이 → CLS 0). 종목 FAQ 아래 두 번째 자리는 `ADS_STOCK_SLOT2`. `public/ads.txt`에 pub-ID 한 줄 추가.
- `CF_ANALYTICS_TOKEN`: Cloudflare Web Analytics(외부 스크립트는 이것만 허용).

## 확인할 일(TODO)
- [ ] **수능일 NXT 애프터 시작**: 2026 보도가 16:30/16:40으로 엇갈려 16:40으로 둠 → **2027년 수능(11/18) 전** 거래소 공지로 재확인, `holidays.ts`·테스트 반영
- [ ] **새해 첫 거래일 NXT 프리마켓**: 운영 여부 미확인이라 '열지 않음'으로 둠 → **2027-01-04 전** 확인
- [ ] **2028년 휴장일·특수일**(NYSE·KRX·수능일): **2027년 12월**에 추가
- [ ] 2026 조기 폐장일 Nasdaq 개별 공지 확인(현재 2025 공지·NYSE 2026 공지 기준 애프터 17:00 ET)
- [ ] 정확도 10:05(주간거래) 방식 재적용 여부: 오라클 검증 결과(아래) 보고 결정
- [ ] 선물 없는 종목 페이지의 "같은 업종" 칩: 라이선스 확인된 업종 데이터 출처 찾기

## 휴장일·세션 예외
`src/lib/holidays.ts` 한 곳에 2026~2027년 NYSE·KRX 휴장일, 조기 폐장(+애프터 종료), 지연 개장(새해 첫 거래일·수능일, NXT 프리 없음)을 적었습니다. **2028년은 2027년 12월에 거래소 공지로 추가**(TODO). 확인하지 못한 값은 holidays.ts 주석의 TODO 참고.

## 상장폐지(거래 중단) 처리
- 선물이 사라진 지원 종목은 `data/retired.json`에 날짜가 기록되고, 페이지는 "현재 주말 거래 중단(YYYY-MM-DD부터)" 배너와 과거 적중률만 보여 줍니다. 30일 뒤 sitemap에서 빠지고 noindex가 됩니다.
- SEC/KIND 목록에서 사라진 종목은 다음 갱신 때 전체 검색 목록에서 빠집니다.

## 정확도 비교 시점과 HIP-3 오라클(2026-12-07 확인)
- 비교: 정규장 개장 5분 전 메인 거래소 선물가 vs 개장 5분 후 Hyperliquid oraclePx(미국 09:35 ET = 23:35 KST·서머타임 22:35, 한국 09:05). 2026-12-07에 바꿨던 "주간거래 시작 5분 후(10:05 KST)"는 되돌렸고, 그 방식 기록(basis='day')은 0건이며 생기면 별도 표시·평균 제외.
- trade.xyz(xyz) 공식 문서(docs.trade.xyz, Specification Index·US Stocks): 미국 주식 중 "24/5, Sunday 8:05 PM ET ~ Friday 8:00 PM ET" 외부 가격(프리·정규·애프터·**야간 8:05 PM~4:00 AM ET**)인 종목은 야간에도 외부 가격 반영, "Monday 9:30 AM ~ Friday 4:00 PM ET" 종목은 정규장만. 사이트의 xyz 미국 종목 중 76개가 24/5, 10개가 정규장만, 9개는 표에서 확인 불가. 야간 데이터의 원천(대체거래소 이름)은 문서에 없음.
- io(EntropyIO)·para(Paragon): 배포자 공식 문서를 찾지 못해 **불명**.
