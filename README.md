# WeekendGap

미국 개별주와 한국 주요 종목의 **주말·야간 참고 시세**를 가장 빠르고 정직하게 보여 주는 사이트. https://weekendgap.com

- **속도**: 정적 HTML(Astro) + 바닐라 TS. 클라이언트 JS 30KB·CSS 15KB(gzip) 예산을 넘으면 빌드가 실패합니다. 웹폰트 없음, CLS 0.
- **정확성**: 출처·시각·기준가 항상 표시, 거래소 교차 확인(괴리·호가·유동성 배지), 적중률 기록 공개.
- **심플**: 로그인·커뮤니티·AI 기능 없음.

## 구조

```
src/
  config.ts            사이트 설정(EN_INDEXABLE, ADS_ENABLED, 임계값 등)
  lib/                 순수 로직(브라우저·빌드·Worker 공용)
    market.ts          정규장 시간·서머타임·휴장일 → 기준가 시각
    price.ts           대표가(거래대금 가중 중앙값)·괴리·유동성·갭·펀딩·스프레드
    search.ts          검색 매칭/정렬(티커 > 접두어 > 포함 > 초성, 별칭)
    data.ts            universe + 스냅샷 → 페이지 뷰 모델
  client/              브라우저 스크립트(아일랜드)
    feed.ts            거래소 WebSocket 직접 연결(HL 1개 + Binance /market·/public)
    stock.ts home.ts live-list.ts search-ui.ts spark.ts(canvas) …
  components/ pages/   ko/en 페이지(/ko 1차, /en은 noindex)
data/
  universe.json        지원 종목(기초자산 티커 → 거래소 심볼)   ← build-universe
  all-symbols.json     전체 검색 목록 [티커, 한글명, 영문명, 시장] ← build-all-symbols
  snapshot.json        빌드 시점 시세(첫 페인트용)              ← build-snapshot
  names.ko.json aliases.ko.json themes.json classify.json holidays.json retired.json dexes.json
scripts/               위 생성기 + check-budget.mjs + pages-build.mjs
functions/             Cloudflare Pages Functions: / 언어 리다이렉트, /api/base, /api/accuracy
workers/cron/          cron Worker(5분마다): 종가·적중률 기록(D1), 환율 캐시(KV), 신규 종목 감지 → Deploy Hook
tests/                 필수 단위 테스트(기준가 시각, 대표가/괴리, 검색 정렬)
```

## 데이터 출처 (모두 무료·키 없음, 2026-12 실제 응답으로 확인)

| 용도 | 출처 | 비고 |
|---|---|---|
| 시세 | Hyperliquid HIP-3 `POST /info` (`perpDexs`, `metaAndAssetCtxs`, `candleSnapshot`, `l2Book`), WS `allMids{dex}`·`activeAssetCtx`·`bbo` | dex 10개 중 활성 주식은 xyz·io·para. `isDelisted` 코인은 제외 |
| 시세 | Binance USDⓈ-M: `contractType=TRADIFI_PERPETUAL` + `underlyingType ∈ {EQUITY, KR_EQUITY}` | WS는 `/market/stream`(markPrice·ticker)과 `/public/stream`(bookTicker)로 나뉨. 레거시 `/stream`은 markPrice를 보내지 않음 |
| 환율 | ECB 기준환율(Frankfurter) → 실패 시 Upbit KRW-USDT("USDT 기준(김프 포함)") | 주말엔 금요일 환율이 맞음 |
| 미국 전체 종목 | SEC `company_tickers_exchange.json` (User-Agent 필수, `SEC_USER_AGENT`로 변경 가능) | Nasdaq/NYSE/CBOE/TXSE |
| 한국 전체 종목 | KRX KIND 상장법인목록(현재 상장사) + DART `corpCode.xml`(영문명, `DART_API_KEY` 필요) | 아래 참고 |

실시간 가격은 **방문자 브라우저 → 거래소 직접 연결**입니다(서버 중계 없음). Binance에 연결할 수 없으면 Binance 값만 조용히 빼고 Hyperliquid로 계산합니다.

### 한국 전체 목록과 상장폐지
- `DART_API_KEY`가 없으면 KIND 목록만으로 한글명·종목코드를 만들고 영문명은 비웁니다.
- DART corpCode는 공시 대상 법인 목록이라 상장폐지 뒤에도 `stock_code`가 남을 수 있습니다. **키가 없어 이번 작업에서는 실데이터로 확인하지 못했습니다.** 그래서 어느 경우든 한국 종목은 항상 **KIND 현재 상장 목록과의 교집합**만 남깁니다. 키를 넣고 `npm run symbols`를 돌리면 "DART에만 남은 상폐 코드 N개 제외"가 로그에 찍히므로 그 수로 확인할 수 있습니다.

### 가격 = 헤드라인 단일 거래소
종목마다 universe 빌드 시점 24h 거래대금 1위 거래소(`head`)의 마크가를 그대로 보여 줍니다(가중 중앙값 폐기). 연결이 끊기면 다음 순위로 임시 전환하고 "(임시)"를 표시합니다. 차트·지표·등락·목록·관심종목·검색·적중률 모두 같은 기준입니다. Binance 헤드라인 종목은 서버가 값을 못 받으므로 HTML 가격을 흐리게 보내고 브라우저가 로드 즉시 REST(premiumIndex) 1회로 채운 뒤 WS로 이어 갑니다. Hyperliquid 헤드라인 종목은 cron Worker가 1분마다 D1 `live`에 쓴 최신가로 Pages Function(`functions/_middleware.ts`, HTMLRewriter)이 HTML 가격을 바꿔 보냅니다(엣지 캐시 60초, 5분 넘게 오래되면 정적 값).

### 기준가 근사(선물 기준 추정)
`data/base-experiment.json`: 2026-12-01~04 실험(로컬 PC, 공식 종가는 비교용으로만 Nasdaq 공개 데이터 조회). 채택: 미국 16:00·한국 15:35의 HL xyz 1분봉, xyz가 없으면 Binance 인덱스 1분봉(브라우저 계산). 화면에 "선물 기준 추정, 공식 종가와 ±x.xx% 이내"(실측 최대 오차, `src/config.ts`의 `BASE_ERR_MAX`).

### 기준가(정규장 종가) 원칙과 공급자
기준가는 **공식 정규장 종가**, 주말·야간 가격만 무기한선물에서 가져옵니다. 선물 값(HL 오라클·1분봉, Binance 인덱스)은 공식 종가와 평균 0.1~0.2%, 최대 1.1% 달랐습니다(2026-12-04, 미국 21종목 비교). 그래서:

- Worker가 16:30 ET 이후 EOD 공급자(`EOD_PROVIDER`, 기본 `tiingo`)에서 공식 종가를 받아 D1에 `kind='official'`로 저장하고, 실패하면 다음 개장 전까지 5분마다 재시도합니다(실행당 40종목). 다 모이면 Deploy Hook으로 1회 재배포합니다.
- 공식 값을 못 받은 종목(지수·한국 포함)은 폐장 시점 선물 값을 쓰고 화면에 **"임시 기준가(선물 기준)"**로 표시합니다.
- 키: `.env`의 `EOD_API_KEY`(스크립트), Worker secret `EOD_API_KEY`(`npx wrangler secret put EOD_API_KEY -c workers/cron/wrangler.toml`).
- 검증·백필: `node scripts/official-closes.ts --date 2026-12-04 --only IONQ --verify IONQ=30.99` → 통과하면 `--apply`로 해당 일 D1 값을 공식 종가로 교체.
- **라이선스**: 조사한 무료 플랜(Tiingo, Massive/Polygon, Alpha Vantage, FMP, Twelve Data, EODHD) 중 공개 웹사이트 표시를 허용하는 곳은 없었습니다. 운영 표시에는 공급자의 재배포/상업 라이선스가 필요합니다. 한국(KRX) 종가도 KRX 정보이용계약 없이는 게시할 수 없어 현재는 임시 기준가로 둡니다.

### 종목 아이콘
- `scripts/build-icons.ts`가 logo.dev에서 64×64 WebP로 받아 `public/icons/<티커>.webp`에 저장합니다(없는 것만, `--force`로 전체). 런타임에 외부 로고 서버를 부르지 않습니다.
- logo.dev 약관: 모든 플랜에서 받은 로고 저장 가능. 무료 Community 플랜을 상업 사이트에서 쓰면 "Logos provided by Logo.dev" 링크가 보여야 합니다(아이콘이 하나라도 있으면 푸터에 자동 표시).
- 키: `LOGO_DEV_TOKEN`(publishable key, `.env`·GitHub Secrets). 로고가 없는 종목은 티커 첫 글자 원형 대체 아이콘(CSS, 이미지 요청 없음).
- 홈 첫 화면 즉시 로드 이미지는 50KB 이하로 빌드 시 검사합니다(장당 6KB 상한으로 재인코딩).

### Binance와 서버 IP (2026-12-06 실측)
| 실행 환경 | 위치 | exchangeInfo / premiumIndex / indexPriceKlines |
|---|---|---|
| 로컬 PC | 한국 | 200 / 200 / 200 |
| GitHub Actions | 미국 버지니아 | 451 (restricted location) |
| Cloudflare Pages 빌드 | 미국 | 451 |
| cron Worker fetch | HKG·NRT, 리전 힌트 적용 시 ICN | 403 (CloudFront 차단 페이지) |
| cron Worker scheduled | MAD(실행 위치 비고정) | 403 |

Cloudflare Workers는 아시아에서 실행해도(리전 힌트로 서울 ICN 실행 확인) 403이라, 위치가 아니라 Workers 외부 요청 IP 자체가 막힙니다. 실행 위치 지정(`[placement]`)은 fetch 핸들러에만 적용되고 cron에는 적용되지 않습니다. 그래서 서버 쪽은 Binance 없이 동작하도록 설계했습니다:
- `build-universe`는 Binance 실패 시 이전 Binance 목록을 유지하고 종료 코드 3(부분 성공)을 냅니다.
- `build-snapshot`은 Binance 실패 시 이전 스냅샷 값을 유지합니다.
- 기준가는 ① Worker D1 기록 → ② 빌드 시 1분 캔들 → ③ 방문자 브라우저가 1분 캔들 직접 조회 순으로 채웁니다.

### 거래소 호출 원칙 (2026-12-06 Binance IP 차단 이후)
- 가격·지수가·펀딩·호가·거래대금은 **WebSocket으로만** 받는다(REST 0회). 거래소 REST는 부가 데이터에만: 종목 페이지 차트 캔들 1회(Binance weight 1, 15분 캐시), 기준가 추정(weight 1)
- 418/429를 받으면 해제 시각까지 그 거래소 REST를 부르지 않는다(`src/lib/exrest.ts`, localStorage `wg:ban:<거래소>`)
- **Binance 방식 기준가 크라우드 확정**: 서버는 Binance에 막혀 있으므로 브라우저가 구한 값(indexPriceKlines, 직전 마감 시각)을 `POST /api/base/submit`으로 모은다. 같은 종목·마감 시각에 **서로 다른 IP 2건 이상이 0.01% 이내로 일치**하면 D1 `closes`에 확정(`src=crowd:bn:index:*`, 이미 있으면 덮어쓰지 않음)하고 `/api/base`에 반영. IP당 분당 20건, 현재 마감 시각이 아니면 거부, IP는 해시로만 저장(14일 후 삭제)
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
6. **cron Worker**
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

## 운영 스위치 (`src/config.ts`)
- `EN_INDEXABLE`: `true`로 바꾸면 /en의 noindex가 풀리고 sitemap에 들어갑니다.
- `ADS_ENABLED` + `ADSENSE_CLIENT`: AdSense 승인 후. 슬롯은 홈 1개, 종목 1개(고정 높이 → CLS 0). 종목 FAQ 아래 두 번째 자리는 `ADS_STOCK_SLOT2`. `public/ads.txt`에 pub-ID 한 줄 추가.
- `CF_ANALYTICS_TOKEN`: Cloudflare Web Analytics(외부 스크립트는 이것만 허용).

## 휴장일
`data/holidays.json`에 2026~2027년 NYSE·KRX 휴장일, 조기 폐장, 지연 개장(새해 첫 거래일·수능일)을 직접 적었습니다. 매년 12월에 거래소 공지로 다음 해를 추가하세요(2027 수능일은 예정일).

## 상장폐지(거래 중단) 처리
- 선물이 사라진 지원 종목은 `data/retired.json`에 날짜가 기록되고, 페이지는 "현재 주말 거래 중단(YYYY-MM-DD부터)" 배너와 과거 적중률만 보여 줍니다. 30일 뒤 sitemap에서 빠지고 noindex가 됩니다.
- SEC/KIND 목록에서 사라진 종목은 다음 갱신 때 전체 검색 목록에서 빠집니다.
