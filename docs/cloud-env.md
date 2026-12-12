# 클라우드 작업 환경

클라우드 세션(Claude Code on the web 등)에서 이 저장소로 일할 때 필요한 것. 맥과 다른 점은 **바깥 접속이 막혀 있다**는 것뿐이고, 코드·빌드·테스트·호출 검사는 같다.

## 준비 (한 줄)

```sh
bash scripts/cloud-setup.sh
```

Node 버전 확인(.nvmrc 22.23.2, nvm이 있으면 전환) → `npm ci`(git hooks 연결 포함) → Playwright 1.65.2 + Chromium → typecheck·문법 검사·테스트·거래소 REST 없는 빌드(`WG_SKIP_REFRESH=1`)까지 돌려 확인한다. 비밀값은 필요 없다.

## 이 환경에서 되는 것 / 안 되는 것

| 작업 | 클라우드 | 비고 |
|---|---|---|
| 코드 수정·`npm test`·`npm run typecheck` | 됨 | |
| 빌드 `WG_SKIP_REFRESH=1 npm run build:pages` | 됨 | 거래소 REST 안 부름. 빌드 ID 파일(`functions/_build.ts`)은 Cloudflare 빌드에서만 바뀜 |
| `NODE_PATH="$(npm root -g)" npm run check:calls` 등 가짜 거래소 검사 | 됨 | check-calls·check-tape-nav·check-stock-layout·check-home-rows는 localhost + 가짜 거래소 |
| `git push` (main) | 됨 | Pages 빌드·Workers Builds(D1 마이그레이션 + cron Worker)가 자동 배포 |
| 배포 확인 `scripts/wait-deploy.sh` | 안 됨 | weekendgap.com에 닿지 않으면 "…접속할 수 없어 건너뜀", 종료 코드 3(배포 확인 아님) |
| 측정 `check:latency`·`check:hl-trades`·`check-coverage`·`check:close` | 안 됨 | 시작할 때 거래소에 닿는지 먼저 보고 "이 환경에서는 {주소}에 접속할 수 없어 건너뜀"(종료 코드 0, 통과 표시 없음) |
| `check:seo --live` | dist 검사만 | 운영 확인 줄은 "건너뜀"으로 적음 |
| 데이터 갱신 `npm run refresh`·로고·영문명 | 안 됨 | 바이낸스 접속·비밀값 필요. 맥 또는 GitHub Actions(refresh-symbols) |
| 운영 화면·관리 화면 확인 | 안 됨 | 맥·폰에서 |

접속 확인은 `scripts/lib/reach.mjs` 한 곳: 주소마다 1회(6초 제한). weekendgap.com은 `wg_internal=1` 쿠키, 바이낸스 REST는 공식 연결 확인 `GET /fapi/v1/ping`(weight 1), 나머지는 루트 주소 HEAD. 403·451·407·5xx·네트워크 오류는 "닿지 않음".

## 허용 도메인

**꼭 필요(준비·빌드·push)**

| 도메인 | 쓰는 곳 |
|---|---|
| github.com | git pull/push |
| registry.npmjs.org | `npm ci`, 전역 playwright 설치 |
| Playwright 브라우저 내려받기 주소 | `playwright install chromium` — 정확한 주소는 Playwright 버전마다 다를 수 있어 **미확인**. 설치가 막히면 오류 메시지에 나온 주소를 허용 목록에 추가 |

**있으면 측정까지 가능(없어도 됨)**

| 도메인 | 쓰는 곳 |
|---|---|
| fapi.binance.com, fstream.binance.com | 측정·목록 점검(바이낸스는 지역에 따라 403/451 — 허용해도 막힐 수 있음) |
| api.hyperliquid.xyz | 측정·목록 점검·HL 체결 검증 |
| weekendgap.com | wait-deploy, check:seo --live, check:latency --site |

데이터 갱신 스크립트가 쓰는 곳(클라우드에서 돌리지 않음, 참고): www.sec.gov, opendart.fss.or.kr, api.logo.dev, searchadvisor.naver.com·www.bing.com(IndexNow, GitHub Actions에서).

## 환경 변수·비밀값 이름

값은 어디에도 적지 않는다(`.env`·Worker secret·GitHub Secrets·Pages 비밀값에만). **클라우드 세션에는 아무것도 필요 없다.**

| 이름 | 종류 | 어디에 | 쓰는 곳 |
|---|---|---|---|
| `LOGO_DEV_SECRET_KEY` | 비밀 | 맥 `.env`, GitHub Secrets | scripts/build-icons.ts(로고 수집) |
| `DART_API_KEY` | 비밀(선택) | 맥 `.env`, GitHub Secrets | scripts/build-all-symbols.ts(한국 종목 영문명) |
| `SEC_USER_AGENT` | 설정(선택) | 맥 `.env`, GitHub Secrets | scripts/lib/net.ts(SEC 요청 User-Agent) |
| `EOD_API_KEY` | 비밀 | cron Worker secret, 맥 `.env` | 공식 종가(workers/cron, scripts/official-closes.ts) |
| `EOD_PROVIDER` | 설정 | wrangler.toml [vars], 맥 `.env` | 공식 종가 공급자(tiingo) |
| `PAGES_DEPLOY_HOOK` | 비밀 | cron Worker secret | cron이 Pages 다시 빌드 요청 |
| `SITE_ORIGIN` | 설정 | wrangler.toml [vars] | cron이 /venues.json 조회 |
| `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD` | 비밀 | Pages 비밀값 | /admin 접근 확인(functions/_access.ts) |
| `NODE_VERSION` | 설정 | Pages 환경 변수 | Pages 빌드 Node 22.23.2 고정 |
| `ECOS_API_KEY` | 비밀(선택) | 맥 `.env` | scripts/check-close-source.ts(없으면 공개 sample 키) |
| `BASE_API_URL` | 설정(선택) | 실행 때 | scripts/build-snapshot.ts 기준가 주소 바꾸기 |
| `WG_SKIP_REFRESH` | 실행 플래그 | 실행 때 | `=1`이면 빌드가 거래소 REST를 부르지 않음 |
| `WANT_BUILD` | 실행 플래그(선택) | 실행 때(없으면 git HEAD) | scripts/indexnow.ts가 기다릴 빌드 ID |
| `PUBLIC_AD_PREVIEW` | 실행 플래그 | 실행 때 | `=1`이면 광고 자리 점선 미리보기 |
| `WG_DIST`, `WG_PORT`, `WIDTHS`, `DBG` | 실행 플래그 | 실행 때 | 검사 스크립트 옵션 |
| `DEV_RUN` | 실행 플래그 | `wrangler dev --var` | cron 로컬 점검 /__run |

바인딩(비밀 아님, wrangler.toml·Pages 설정): `DB`(D1 weekendgap), `KV`, `PRESENCE`(Durable Object), Pages의 `CRON`(cron Worker 서비스 바인딩).
