# Cloudflare에서 아시아 위치로 바이낸스에 접속되는지 (2026-12-11 시험)

**결론: 안 된다.** Cloudflare에서 나가는 요청은 실행 위치(서울·오사카·홍콩·유럽·남미 등)와 방식(Worker 본체·Durable Object 위치 힌트·지역 지정 배치)에 상관없이 바이낸스 앞단(AWS CloudFront)에서 **403 "Request blocked"**로 막힌다. 맥 예약 작업을 유지한다.

## 시험 방법
- 저장소 밖 임시 폴더에 시험용 Worker(`wg-probe-…`, 임의 토큰 경로에서만 응답)를 wrangler 4.171.0으로 배포. 운영 Worker·Pages·D1·KV는 건드리지 않음.
- 요청 1번에 거래소 호출 1번. 각 시도마다 실행 위치(요청을 받은 colo, 실제로 밖으로 나간 위치 = 그 자리에서 `cloudflare.com/cdn-cgi/trace`의 colo), 상태 코드, 걸린 시간, 응답 앞부분을 기록.
- 바이낸스 호출: `GET /fapi/v1/time`만 **총 10회**(200이 나온 방식이 없어 exchangeInfo·klines·24hr는 부르지 않음).

## 결과

| 방식 | 요청 받은 곳 | 실제 실행(나간) 위치 | 상태 | 시간 | 응답 |
|---|---|---|---|---|---|
| a) Worker 본체(기본 위치) | HKG 홍콩 | HKG | 403 | 39ms | CloudFront 오류 페이지(919B) |
| b) Durable Object `apac` | NRT | **KIX 오사카** | 403 | 51ms | `403 Forbidden`(118B) |
| c) DO `oc` | NRT | AKL 오클랜드 | 403 | 148ms | CloudFront 오류 페이지 |
| c) DO `me` | NRT | OTP 부쿠레슈티 | 403 | 84ms | 〃 |
| c) DO `weur` | NRT | AMS 암스테르담 | 403 | 33ms | 〃 |
| c) DO `eeur` | NRT | FRA 프랑크푸르트 | 403 | 43ms | 〃 |
| c) DO `sam` | NRT | MIA 마이애미 | 403 | 23ms | 〃 |
| c) DO `afr` | NRT | MAD 마드리드 | 403 | 32ms | 〃 |
| d) 지역 지정 배치 `placement = { mode = "targeted", region = "aws:ap-northeast-2" }`(서울) | HKG | **ICN 서울**(응답 헤더 `cf-placement: remote-ICN`) | 403 | 28ms | 〃 |
| d) 같은 방식, 차단 문구 확인용 1회 | HKG | ICN | 403 | 21ms | 아래 |

차단 응답(d 두 번째): `ERROR: The request could not be satisfied. 403 ERROR … Request blocked. We can't connect to the server for this app or website at this time…`, 헤더 `via: … cloudfront.net (CloudFront)`, `x-amz-cf-pop: ICN57-P6`, `x-cache: Error from cloudfront`. 곧 **바이낸스 쪽 CloudFront(WAF)가 Cloudflare 출구 IP를 막는 것**이고 위치 문제가 아니다(451 지역 차단이 아님). 같은 시각 맥(한국 가정 회선)에서는 정상(맥 예약 작업 20:20 실행 117회 모두 성공). README "Binance와 서버 IP"의 2026-12-06 실측(Workers는 서울 실행도 403)과 같다.

- Smart Placement(`mode = "smart"`)는 트래픽을 보고 위치를 정해 한 번 호출로는 강제할 수 없고, 지역 지정(서울)도 막혔으므로 따로 시험하지 않음.
- **2단계(5분 간격 3회 안정성, cron 예약 실행, 하이퍼리퀴드 같은 위치 확인)는 200이 나온 방식이 없어 조건대로 하지 않음.**

## 남는 대안

| 대안 | 비용 | 수고 | 위험 |
|---|---|---|---|
| **맥 예약 작업 유지(지금)** | 0 | 이미 설치·검증됨. 맥이 꺼져 있으면 그날 반영이 늦음 → 3일 넘으면 GitHub 이슈·관리 화면 경고(멈춤 감지 있음) | 맥을 오래 끄면 멈춤. 집 회선 IP라 차단 가능성 낮음 |
| 서울 지역 소형 서버(같은 스크립트 + cron, `docs/mac-refresh.md` 절차) | 대략 월 몇 달러 수준의 가장 작은 VM(무료 등급이 있는 곳도 있음). 공식 가격표는 오늘 확인 안 함 | 서버 준비·Node·저장소·push 권한(이 저장소만 쓰기 토큰)·비밀값 복사, OS 업데이트 관리 | **클라우드 IP도 바이낸스가 막을 수 있음**(Cloudflare가 막힌 것처럼). 쓰기 전에 그 서버에서 `/fapi/v1/time` 1회로 확인 필요. 서버가 늘면 관리할 곳도 늚 |

제안: 맥 유지. 맥을 며칠 넘게 끌 일이 생길 때만 서울 서버를 그때 만들어 먼저 `/fapi/v1/time`으로 확인하고, 돌아오면 지운다(`docs/mac-refresh.md`).

## 바이낸스 공식 문서에서 확인한 것(약관 관련)
- USDⓈ-M 선물 일반 정보(https://developers.binance.com/docs/derivatives/usds-margined-futures/general-info): "The limits on the API are based on the IPs, not the API keys." 한도를 넘기면 429, 429 뒤에도 계속 보내면 "automated IP ban (HTTP status 418)", 반복 시 "from 2 minutes to 3 days". "HTTP `403` return code is used when the WAF Limit (Web Application Firewall) has been violated." 정확한 분당 가중치 한도는 `exchangeInfo`의 `rateLimits`에 있다고만 적혀 있음(이 문서에 숫자 없음). 하루 수백 회 공개 시세 조회 자체를 금지하는 문장은 이 문서에 없음.
- 이용약관(https://www.binance.com/en/terms)·금지 이용 정책(https://www.binance.com/en/about-legal/prohibited-use-policy): 페이지 본문을 읽어 오지 못해 **시세의 제3자·상업적 표시, 서버 측 자동 호출, 접속 지역 제한에 관한 조항은 확인 못 함**.

## 정리
- 시험용 Worker `wg-probe-…`와 그 Durable Object: `wrangler delete`로 삭제. `wrangler deployments list`·`versions list` → "This Worker does not exist on your account [10007]", 시험 주소 404. (DO는 스크립트와 함께 지워짐. DO 네임스페이스만 따로 나열하는 wrangler 명령은 없어 그 목록은 직접 보지 못함.)
- 운영 Worker(weekendgap-cron)·Pages·D1·KV·사이트 코드: 바꾼 것 없음.
