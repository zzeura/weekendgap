# 맥 예약 작업: 바이낸스 종목 목록 갱신 + 바이낸스 방식 기준가 계산

GitHub Actions(미국 IP)와 Cloudflare는 바이낸스에 막혀 있어, **바이낸스 새 계약은 맥에서만 종목 목록에 들어간다**. 같은 이유로 바이낸스 1분봉으로 정하는 기준가(bm=bn)도 서버(cron)가 못 구해, 맥이 마감마다 미리 계산해 커밋한다(아래 "기준가 계산"). GitHub의 매일 작업(refresh-symbols, 06:00 KST)은 하이퍼리퀴드·미국 상장(SEC) 목록만 갱신하고 바이낸스 계약은 직전 목록을 그대로 둔다.

## 하는 일

`scripts/mac-refresh.sh`를 launchd(`~/Library/LaunchAgents/com.weekendgap.refresh.plist`)가 매일 07:30 KST와 매시간 돌린다. 목록 갱신은 하루 1번, 기준가 계산은 마감마다 1번(그 밖의 매시간 실행은 네트워크 없이 확인만 하고 조용히 끝).

1. main이 아니거나, 미커밋 변경·push 안 한 커밋이 있으면 그날은 건너뜀(로그에 이유).
2. `git pull --rebase` → 잠금 파일이 바뀌었으면 `npm ci`.
3. `npm run refresh`의 목록 단계(`build-universe`·`build-all-symbols`). 스냅샷은 커밋하지 않는 파일이라 돌리지 않는다. 거래소 호출은 하루 1회.
   - 메인 거래소: 다른 거래소가 서로 다른 날짜(KST) 3번 연속 30% 이상 앞설 때만 교체(`scripts/lib/head-pick.ts`). 바이낸스까지 새로 받는 실행은 맥뿐이라, 바이낸스가 낀 종목의 연속 일수는 맥 실행 날만 센다. 교체가 있으면 로그와 커밋 본문에 `메인 교체: RIVN RIVNUSDT → xyz:RIVN: 3일 연속 30% 이상 앞섬(후보÷메인 1.4·1.5·1.31)`, 후보 현황은 로그 `메인 교체 후보(연속): …`.
4. 기준가 계산 `node scripts/mac-base.ts`(아래). 실패해도 목록 갱신은 그대로 진행(그 마감은 방문자 브라우저가 지금처럼 계산).
5. `data/universe.json`·`retired.json`·`dexes.json`·`all-symbols.json`·`mac-base.json`이 바뀌었으면 `npm test`·typecheck 통과 후 커밋 `data: 종목 목록 갱신(맥)`(새 종목이 있으면 `— 새 종목: A, B`, 기준가도 바뀌었으면 `+ 기준가 계산(맥): …`) 또는 기준가만이면 `data: 기준가 계산(맥) — 미국 2026-12-10 97종목`·push. 바이낸스에 접속하면 `bnChecked`가 바뀌므로 정상이면 아침 커밋 1건 + 한국 기준가 커밋(16시대) 1건.
6. 실패하면 데이터 파일을 되돌리고 push하지 않음. 실패한 날이 연속 2일이면 GitHub 이슈 "맥 종목 갱신 연속 실패"(열려 있으면 댓글). push 전 rebase 충돌이면 이번 커밋을 버리고 그날은 건너뜀.

- 07:30에 잠자기였으면 깨어날 때, 꺼져 있었으면 켜진 뒤 1시간 안(매시간 확인)에 돈다.
- 로그: `~/Library/Logs/weekendgap-refresh.log`(30일치). 상태: `~/Library/Application Support/weekendgap-refresh/`(오늘 실행 기록·연속 실패 날짜·기준가 시도 기록 `base-state.json`).
- 설치 `npm run mac:schedule`, 해제 `npm run mac:unschedule`, 확인 `launchctl list | grep weekendgap`, 수동 실행 `bash scripts/mac-refresh.sh --now`.

## 기준가 계산(`scripts/mac-base.ts`)

- **대상**: 종목 목록에서 기준가 방식이 바이낸스(`bm: "bn"`)인 살아 있는 종목, 상장 시장별(미국·한국). 지금 미국 121개·한국 5개(지수·레버리지 포함).
- **때**: 직전 정규장 마감 30분 뒤부터 그 마감 1번. 마감 시각은 `src/lib/market.ts` `lastClose`(서머타임·휴장·조기 폐장, 브라우저와 같은 함수). 미국은 07:30 KST 첫 실행, 한국은 15:30 마감 → 16시대 매시간 실행.
- **계산**: 브라우저와 같은 `fetchBaseApprox`(`src/lib/base.ts`): 마감 1분봉 `GET /fapi/v1/klines?symbol=…&interval=1m&startTime=…&endTime=…&limit=2`(weight 1)의 종가.
- **호출 수**: 종목당 마감마다 최대 1회(실패하면 1번만 다시, 그래도 실패하면 건너뜀), 0.6초 간격으로 차례로 = 분당 100 weight 이하(한도 2400의 5% 미만). 미국 121종목이면 약 1분 20초.
- **부르지 않는 경우**: 마감 30분 전, 그 마감을 이미 시도함, 서버(`/api/base`, `wg_internal=1` 쿠키)에 그 마감의 공식·군중 확정 값이 있음(서버 대체값 `fallback`은 다시 계산), 같은 마감을 이미 계산한 종목(수동 재실행), 바이낸스 차단(418/429) 해제 전. `/api/base`를 못 읽으면 바이낸스도 부르지 않는다.
- **범위 확인**: 같은 마감의 서버 대체값(하이퍼리퀴드 1분봉) → 직전 서버 값 → 직전 맥 값 → 이전 스냅샷과 30% 넘게 다르면 기록하지 않고 로그(`! AAPL 범위 밖이라 기록 안 함`). 그 종목은 브라우저 계산으로.
- **환율**(한국 상장 고정 환율): 같은 마감의 서버 대체값에 있으면 그것, 없으면 `/api/base`의 지금 환율(서버 군중 확정과 같은 규칙).
- **결과**: `data/mac-base.json` `{US:{close,date,at,n,items:{티커:{px,src,fx}}},KR:{…}}`. Pages 빌드(`scripts/build-snapshot.ts`)가 스냅샷에 kind `mac`·src `mac:bn:last:…`로 넣는다. 우선순위 공식 > 군중 확정 > 맥 > 그 밖(이번 계산·이전 스냅샷·서버 대체값), `src/lib/mac-base.ts`. 화면은 다른 추정값과 같이 "종가 · 추정".
- **맥이 안 돈 날**: 그 마감의 값이 파일에 없으니 스냅샷에도 없고, 방문자 브라우저가 지금처럼 계산·제출(크라우드)한다. 그 경로는 지우지 않는다.
- 종료 코드: 0 끝, 3 바이낸스·사이트에 닿지 못함(시도 기록 안 남김 → 1시간 뒤 다시), 4 차단(해제 시각까지 안 부름). 로그 한 줄 예: `기준가(US, … 마감): 대상 121 · 서버 값 있음 3 · 이미 계산 0 · 계산 117 · 1분봉 없음 0 · 실패 1 · 범위 밖 0 · 바이낸스 호출 119` + `기준가 계산: 바이낸스 호출 119회(weight 119) · 78.3초`.
- 혼자 돌리기: `node scripts/mac-base.ts --now`(시도 기록 무시, 그래도 이미 계산한 종목·서버 값 있는 종목은 안 부름), `--due`(네트워크 없이 차례인지만).

## 멈춤 경고

- 관리 화면 "데이터 상태"의 "미국 기준가 계산(맥)": 배포된 `data/mac-base.json`의 마지막 미국 마감 날짜·종목 수. 직전 미국 마감 4시간 뒤에도 그 마감 값이 없으면 경고 색. "한국 기준가 계산(맥)"은 표시만.

- `data/universe.json`의 `bnChecked` = 바이낸스 목록을 실제로 받은 마지막 시각(접속 못 하면 이전 값 유지).
- 관리 화면 "데이터 상태"의 "바이낸스 목록 확인": 3일 넘으면 경고 색.
- GitHub refresh-symbols가 매일 이 값을 보고 3일 넘으면 이슈 "Binance 목록 확인 멈춤" 1건(열려 있으면 새로 열지 않음). 맥이 다시 돌면 이슈는 손으로 닫는다.

## 맥을 오래 꺼 둘 때의 대안: 서울 지역 서버

여행 등으로 며칠 넘게 맥을 못 켜면, 바이낸스가 막지 않는 **서울(또는 도쿄) 지역 작은 리눅스 서버**에서 같은 스크립트를 돌린다(AWS Lightsail·Oracle Cloud 무료 VM 등, 가장 작은 사양이면 충분). Cloudflare·미국 지역은 막혀 있어 안 된다.

1. 서버 준비: Node(.nvmrc 버전, nvm)·git·gh 설치. 먼저 `curl -s https://fapi.binance.com/fapi/v1/ping`이 `{}`인지 확인(403·451이면 그 지역은 못 씀).
2. 저장소 clone 후 `npm ci`. `.env`는 맥에서 `scp`로 복사(`chmod 600`, 저장소·채팅에 붙이지 않음). push용 인증은 이 저장소에만 쓰기 권한이 있는 fine-grained 토큰으로 `gh auth login`.
3. 스크립트는 맥 전용 부분(로그 위치·`date -v`, 상태 폴더)이 있으므로 두 줄만 바꿔 실행(기준가 시도 기록은 `WG_MAC_BASE_STATE` 환경 변수로 위치를 바꿀 수 있음): `LOG=~/weekendgap-refresh.log`, 30일 정리 줄의 `date -v-30d`를 `date -d '-30 days'`로. 또는 같은 순서를 손으로: `git pull --rebase && node scripts/build-universe.ts && node scripts/build-all-symbols.ts && WG_MAC_BASE_STATE=~/mac-base-state.json node scripts/mac-base.ts && npm test && npm run typecheck && git add data/universe.json data/retired.json data/dexes.json data/all-symbols.json data/mac-base.json && git commit -m "data: 종목 목록 갱신(서버)" && git push`.
4. cron 등록(매시간, 스크립트가 07:30 KST 전이면 조용히 끝): `30 * * * * cd ~/weekendgap && bash scripts/mac-refresh.sh >> ~/weekendgap-refresh.log 2>&1`.
5. 맥으로 돌아오면 **서버 cron을 끄고**(둘이 같은 파일을 커밋해 충돌), 토큰을 폐기하고 서버를 지운다.
