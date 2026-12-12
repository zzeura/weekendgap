# WeekendGap(주말갭) — 작업 규칙

주말·야간 해외 무기한선물 가격으로 미국·한국 주식/ETF/지수의 참고가를 보여 주는 사이트(Astro 정적 + Cloudflare Pages Functions + cron Worker + D1/KV). 자세한 구조·출처는 README.md.

## 절대 원칙
- **원칙 순서: 정확 > 빠름 > 쾌적 > 효율**. 효율(호출·구독·코드 줄이기)이 앞의 셋을 해치면 적용하지 않는다(`npm run check:calls`로 전후 비교).
- **무료 구조**: 브라우저 → 거래소 WebSocket 직결. 중계 서버 도입 금지.
- **가격은 WebSocket만**: REST로 가격 조회 금지(유일한 예외: Binance 첫 값용 페이지 진입 1회·탭당 60초 캐시 — 목록은 `/fapi/v1/ticker/price` 전 종목(`store.ts` seedBn), 종목 상세는 `/fapi/v1/ticker/24hr?symbol=` 1개(`seed24.ts`, 거래대금 포함) + 최근 집계 체결 100건 `/fapi/v1/aggTrades?symbol=&limit=100`(weight 20, 최신 1건 = 가격·체결 시각·마지막 체결 ID, 전체 = "실시간 거래" 카드 체결 6줄, `seed24.ts` seedLast, 진입마다 캐시 없이 1회·같은 종목 5초 중복 합치기. `ticker/price`의 time은 실측 평균 2.8초·최대 7초 늦어 쓰지 않음; aggTrades는 메인 거래소만, 메인이 아닌 Binance 거래소는 ticker/24hr만 = 첫 값 lastPrice·체결 시각 없음). 숨김 복귀(아래 짧은 숨김 규칙)·체결 스트림 고장 보정도 이 호출. 체결 스트림은 체결이 있어야 오기 때문. 호가(bookTicker)는 화면에 없어 REST·스트림 모두 부르지 않음(2026-12-12 카드 호가 제거)). Hyperliquid는 REST 없음(카드도 trades 구독만). 오래된 값·localStorage 값·서버 저장값을 가격으로 표시 금지. 첫 실시간 값 전에는 스켈레톤.
- **이름**: 한국어 "주말갭", 영문·도메인 "WeekendGap"(예전 한글 이름 "위켄드갭"은 가격 안내 소개 한 곳과 홈 JSON-LD alternateName에만). 제목·설명·종목 소개 문장은 `src/lib/seo.ts` 한 곳에서.
- **체결 줄은 거래소 원본 기록 기준**. 거래소 웹 화면의 묶음 표시와 맞추지 않음(방향·가격이 다른 체결을 합치면 사실과 달라짐). 같은 순간·같은 가격·같은 방향만 한 줄(`src/lib/tape.ts` mergeRows).
- **대표 가격 = 메인 거래소의 마지막 체결가**(메인 = 처음엔 24h 거래대금 1위, 그 뒤엔 아래 연속 3일 30% 규칙으로만 교체), 체결 시각과 같은 체결 한 쌍. 마크 가격은 화면에 쓰지 않음(예외: Hyperliquid는 구독 직후 최근 체결을 준다는 공식 문서 근거가 없어 아직 activeAssetCtx 마크가 — `src/lib/feedplan.ts`). 차트·"실시간 거래" 카드도 같은 거래소. 거래소 혼합 금지. 메인은 종목 목록을 만들 때만 정한다(`scripts/lib/head-pick.ts`): 새 종목은 거래대금 1위, 그 뒤엔 후보가 직전 메인보다 24h 거래대금 30% 이상 앞선 상태가 **서로 다른 날짜(KST)의 실행 3번 연속**일 때만 교체(하루 1번만 셈, 한 번이라도 못 채우면 0, 연속 기록은 `universe.json` 종목의 `sw`). 그 종목의 모든 거래소 거래대금을 이번 실행에서 새로 받았을 때만 판단(GitHub·Cloudflare 실행은 바이낸스가 낀 종목을 판단하지 않음). 즉시 교체는 메인 계약이 목록에서 빠졌거나(상장폐지·거래 중지) 새로 받은 거래대금이 0일 때만. 교체는 커밋 본문 "메인 교체: …". 기준가 방식(`bm`)은 메인과 무관하게 거래소 구성으로 정한다(xyz 상장이면 HL 1분봉, 아니면 바이낸스 — 공식 종가에 더 가까웠던 실측 근거, 2026-12-11 사용자 결정으로 유지. 그래서 메인 바이낸스·기준가 HL인 종목은 등락률에 거래소 간 차이가 섞일 수 있고, 가격 안내 기준가 절에 적어 둠). 방문 중엔 값이 없을 때만 다음 순위로.
- **바이낸스 웹소켓 한도는 공식 문서(USDⓈ-M Websocket Market Streams) 기준으로 분기마다 확인**. 2026-12 기준: 연결 1개 24시간 유효(만료 시 끊김), 서버 ping 3분마다·10분 안에 pong 없으면 끊김, 연결당 들어오는 메시지 초당 10개(ping·pong·구독 메시지 포함, 넘으면 끊김·반복 시 IP 차단), 연결당 스트림 최대 1024개, 경로는 /market·/public·/private(bookTicker·depth는 /public, aggTrade·ticker·markPrice는 /market). IP당 연결 수 한도는 선물 문서에서 확인 못 함(현물은 IP당 5분 300회 연결 시도). 스토어는 구독 변경을 250ms로 묶고 앱 ping은 5초마다 1건.
- **구독 스트림(`src/lib/feedplan.ts`)**: 종목 메인 = `<sym>@aggTrade` + `<sym>@ticker`(거래대금·고장 감시), 메인이 아닌 Binance 거래소 = 같은 두 스트림만(REST aggTrades·카드 체결 없음, 메인으로 바뀌면 메인 수준으로 올림), 목록 행 = 화면 근처만 `<sym>@miniTicker` + 지금 화면에 보이는 행만 `<sym>@aggTrade`(체결 즉시, 300ms 모아 구독·해제, 상한 40, `src/lib/live-rows.ts`). /public(`@bookTicker` 호가)은 쓰지 않는다. `@markPrice`(마크·펀딩)는 구독하지 않는다(펀딩비는 화면에 없음). HL = activeAssetCtx(markPx·거래대금만 씀) + 카드 trades.
- **미리 구독(`src/client/common.ts`)**: 종목 링크 마우스 올림·마우스 누르기 시작은 웹소켓 구독만(level `pre`). 마우스가 같은 링크 위에 80ms 이상 머물면 진입 REST(`warm`, 스치듯 지나가면 없음). 터치 누르기 시작은 값이 없을 때만 REST(손 떼기까지 기다리면 첫 가격이 늦어짐). 실제 이동(라우터가 가로챈 클릭)이면 도착 페이지를 기다리지 않고 진입 REST(`store.ts` warm, 도착 페이지 호출과 5초 중복 합치기).
- **짧은 숨김(`store.ts`, `src/lib/bn-subs.ts` hideContinuous)**: 15초 안에 돌아오면 구독 유지(메시지는 저장소에 받고 화면 갱신만 멈춤), 복귀 때 재구독·REST 없음. 단 그 사이 수신이 정말 이어졌을 때만(재연결 없음·수신 공백 8초 이하 — iOS처럼 숨김 중 얼면 공백). 아니면, 또 15초가 넘으면 지금처럼 구독 해제·복귀 때 REST 보정. HL 카드 구독(trades)도 같은 규칙
- **바이낸스 REST 최소화**(IP 밴 위험): 개발 중 반복 호출·새로고침 테스트 금지. 운영 스크립트 예외: 맥 예약 작업의 기준가 계산(`scripts/mac-base.ts`, `scripts/mac-refresh.sh`가 부름) — 바이낸스 방식(bm=bn) 종목의 직전 마감 1분봉 `/fapi/v1/klines?interval=1m&limit=2`(weight 1)을 **종목당 마감마다 최대 1회**(실패 시 1번 재시도), 0.6초 간격 직렬(분당 한도 5% 미만), 서버에 공식·군중 확정 값이 있으면 안 부름, 418/429면 즉시 멈추고 해제 시각까지 안 부름. 결과는 `data/mac-base.json` 커밋(가격 아님: 기준가), 없으면 방문자 브라우저 계산이 그대로. 418/429 차단 상태(`src/lib/exrest.ts`)를 지킨다. 로컬 빌드 확인은 `WG_SKIP_REFRESH=1 npm run build:pages`(거래소 REST 안 부름).
- 공식 시세(KRX·NXT·미국 거래소) 표시 금지. Nasdaq/Yahoo/Naver/증권사 비공식 API 금지. 데이터 출처는 이용 약관(상업적 이용) 먼저 확인.
- **종목 로고는 Logo.dev API로만 수집**(`scripts/build-icons.ts`: `GET api.logo.dev/v2/brands/logo` + 비밀 키 `LOGO_DEV_SECRET_KEY`, etag는 `data/icon-etags.json`). 이미지 CDN(`img.logo.dev`)에서 받아 보관 금지(fair use 위반). 조회 1회 2크레딧·무료 플랜 월 500크레딧이라 `--refresh`·`--force`는 사람이 결정. 푸터 "Logos provided by Logo.dev" 링크 유지.
- **운영 사이트를 자동으로 여는 모든 도구는 wg_internal 표시 필수**(쿠키 `wg_internal=1` + localStorage `wg:internal`=`1`, Playwright는 `scripts/lib/internal.ts`의 `markInternal(context)`를 페이지 열기 전에, curl은 `-b wg_internal=1`). 사람 브라우저는 `weekendgap.com/?wg_internal=1` 한 번(해제 `=0`). /admin/live 숫자는 실제 접속자(내부 제외) 기준.
- 텔레메트리는 개인정보 없이, IP는 해시만·14일 뒤 삭제. 쓰기 많은 기록은 KV가 아니라 D1(KV 무료 쓰기 1,000회/일). cron KV 쓰기는 값이 바뀔 때만.
- 범위: 주식·ETF·지수 선물(원자재·환율 선물 제외).

## 코드 규칙
- **등락·병기 통화는 화면 표시값 기준 공용 함수**: `src/lib/format.ts`의 `move` / `moveOf` / `pricePair`. 등락률·금액·색·화살표를 따로 계산하지 않는다. 한국 원화는 KRX 호가 단위 반올림.
- **장 시간·개장 문구는 `src/lib/market-session.ts` 함수만**(종목 상세 전용 문구는 같은 함수로 계산하는 `market-session-stock.ts`, 하드코딩된 KST 시각 금지). 휴장·특수일은 `src/lib/holidays.ts` 한 곳. 확인 못 한 값은 추측하지 말고 TODO 주석.
- **화면 문구는 `src/lib/copy.ts`**(검색창 문구만 `src/lib/copy-search.ts`: 첫 화면 묶음에 안 섞이게, copy.ts가 다시 내보냄): 일상어, 해요체(약관·개인정보처리방침 본문 예외). 전문 용어는 ⓘ 설명·가격 안내 페이지 안에서만. ⓘ 설명 문구는 `src/lib/terms.ts`(팝업과 함께 지연 로드).
- 기준가는 "지금 기준 직전 정규장 마감"의 값만(미국 16:00 ET, 한국 15:30 추정 종가 · "종가 · 추정").
- 가격 스토어(`src/client/store.ts`): 엔드포인트당 소켓 1개, 첫 값 즉시·이후 rAF당 1회, 숨김 탭에선 화면 갱신 정지(15초 넘으면 구독·수신도 정지, 위 짧은 숨김 규칙). 주기 작업은 `src/client/clock.ts`(숨김 시 정지).
- 사이트 내 이동(Astro ClientRouter, `src/components/LazyRouter.astro`가 첫 가격 뒤 지연 로딩 — 첫 페이지 초기화를 라우터의 첫 `astro:page-load`에 기대지 말 것): 페이지 초기화는 `onPage`(`src/client/page.ts`), 정리 함수 반환.
- **Astro 업그레이드 시 `src/client/router.ts`를 Astro 원본 ClientRouter(`node_modules/astro/components/ClientRouter.astro`의 스크립트)와 동기화**한다(지연 로딩용으로 옮겨 둔 사본).
- **JS 예산 26KB**(gzip, 페이지별, `scripts/check-budget.mjs`가 빌드에서 검사, 2026-12-12 기준 최대 24.5KB). 첫 가격과 무관한 코드는 동적 import. 데이터는 인라인 JS가 아니라 `application/json` 태그로(문구도 그 페이지 언어만 — 예: 종목 상세 `#qd`의 `c`).
  - 기능을 넣을 때 **처음 받는 묶음**에는 첫 가격·체결·차트를 그리는 코드, 그리기 전에 정해야 하는 것(테마·통화·탭·순서 — `<head>` 인라인), 누르자마자 반응해야 하는 작은 처리만. 그 밖(상시 감시·안내·편집·설명·공유 등)은 **나중에**: 누를 때 import, 늘 필요하면 `src/client/late.ts`(첫 가격 뒤 유휴 시간, 라우터보다 먼저).
  - 첫 묶음 공용 파일에 한 페이지 전용 함수를 넣지 않는다(공용 청크에 섞여 다른 페이지도 받게 됨: 예 `market-session-stock.ts`). 나중 묶음이 첫 묶음 모듈(store 등)을 새로 import하면 청크가 쪼개져 커질 수 있으니 빌드 크기를 확인.

## 테스트
- 필수: `npm test`(장 상태·문구, 관심종목 상태 등), `npm run typecheck`, `npm run build:pages`. 호출·구독·속도를 바꾸면 `npm run check:calls`(가짜 거래소로 시나리오별 REST·구독·콜백·첫 가격 시각, 전후 비교). 장 시간 로직을 바꾸면 `tests/market-session.test.ts`에 경계 시각 테스트 추가.
- 불필요한 테스트·스크린샷은 하지 않는다. 화면 검사는 Playwright 수치(넘침·겹침 등)만.

## 배포
- **push 전 테스트 통과 필수**: `.githooks/pre-push`가 typecheck + test를 돌려 실패하면 push를 막는다(`--no-verify`로만 우회, 쓰지 말 것). Pages 빌드(`build:pages`)·cron 배포(`cron:ci`)도 `npm test`가 먼저 통과해야 진행된다.
- **main에 바로 push**(Cloudflare Pages가 main을 배포). 커밋 메시지 끝에 Co-Authored-By 줄.
- **배포 확인은 `scripts/wait-deploy.sh [경로...]`**: 응답 헤더 `x-wg-build`(빌드 커밋 SHA)가 HEAD와 같아질 때까지 **최대 10분**. 넘으면 기다리지 말고 상태만 보고(빌드 실패는 GitHub 커밋 check-run "Cloudflare Pages"로 확인).
- **D1 마이그레이션·cron Worker는 main push 시 Workers Builds가 자동 배포**(`npm run cron:ci` = 마이그레이션 `--remote` → Worker 배포). 맥은 필요 없다. 결과는 Cloudflare 대시보드 Workers Builds 로그로 확인.
- **작업 환경**(자세히 `docs/cloud-env.md`, 클라우드 준비는 `bash scripts/cloud-setup.sh` 한 줄):

| 환경 | 할 수 있는 것 | 못 하는 것 |
|---|---|---|
| 맥 | 전부(데이터 갱신 `npm run refresh`, 측정, 운영 확인 — 운영은 wg_internal 표시). **바이낸스 새 계약 반영과 바이낸스 방식 기준가 계산(`data/mac-base.json`)은 맥 예약 작업만 한다**(launchd `com.weekendgap.refresh`, 매일 07:30 KST·매시간 확인(기준가: 미국 07:30 이후·한국 16:00 이후 마감마다 1번), `scripts/mac-refresh.sh` → 바뀌면 test·typecheck 후 main push, 설치·해제 `npm run mac:schedule`/`mac:unschedule`, 로그 `~/Library/Logs/weekendgap-refresh.log`, 자세히 `docs/mac-refresh.md`) | |
| 클라우드 세션 | 코드·`npm test`·typecheck·`WG_SKIP_REFRESH=1` 빌드·`check:calls`(가짜 거래소)·main push(Pages·Workers Builds 자동 배포) | 바이낸스·weekendgap.com 접속: 측정 스크립트와 wait-deploy는 시작 때 접속을 확인해 "이 환경에서는 {주소}에 접속할 수 없어 건너뜀"으로 끝난다(통과 아님, wait-deploy는 종료 코드 3) |
| GitHub Actions | 매일 06:00 KST refresh-symbols: **하이퍼리퀴드·미국 상장(SEC) 목록**·로고·상장 거래소 갱신(바이낸스 계약은 451이라 직전 목록 유지), 바이낸스 목록 확인 시각(`data/universe.json` `bnChecked`)이 3일 넘으면 알림 이슈 1건. IndexNow, Node 문법 검사 | 바이낸스 접속(새 바이낸스 계약 반영 불가 → 맥 담당) |
| 폰 | 운영 화면·관리 화면 확인 | |

- 비밀값(API 키·Deploy Hook 등)은 `.env`·Worker secret·GitHub Secrets에만. 저장소·로그·문서에 넣지 않는다.
