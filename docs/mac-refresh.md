# 맥 예약 작업: 바이낸스 종목 목록 갱신

GitHub Actions(미국 IP)와 Cloudflare는 바이낸스에 막혀 있어, **바이낸스 새 계약은 맥에서만 종목 목록에 들어간다**. GitHub의 매일 작업(refresh-symbols, 06:00 KST)은 하이퍼리퀴드·미국 상장(SEC) 목록만 갱신하고 바이낸스 계약은 직전 목록을 그대로 둔다.

## 하는 일

`scripts/mac-refresh.sh`를 launchd(`~/Library/LaunchAgents/com.weekendgap.refresh.plist`)가 매일 07:30 KST에 돌린다.

1. main이 아니거나, 미커밋 변경·push 안 한 커밋이 있으면 그날은 건너뜀(로그에 이유).
2. `git pull --rebase` → 잠금 파일이 바뀌었으면 `npm ci`.
3. `npm run refresh`의 목록 단계(`build-universe`·`build-all-symbols`). 스냅샷은 커밋하지 않는 파일이라 돌리지 않는다. 거래소 호출은 하루 1회.
4. `data/universe.json`·`retired.json`·`dexes.json`·`all-symbols.json`이 바뀌었으면 `npm test`·typecheck 통과 후 커밋 `data: 종목 목록 갱신(맥)`(새 종목이 있으면 `— 새 종목: A, B`)·push. 바이낸스에 접속하면 `bnChecked`가 바뀌므로 정상이면 매일 커밋 1건.
5. 실패하면 데이터 파일을 되돌리고 push하지 않음. 실패한 날이 연속 2일이면 GitHub 이슈 "맥 종목 갱신 연속 실패"(열려 있으면 댓글). push 전 rebase 충돌이면 이번 커밋을 버리고 그날은 건너뜀.

- 07:30에 잠자기였으면 깨어날 때, 꺼져 있었으면 켜진 뒤 1시간 안(매시간 확인)에 돈다.
- 로그: `~/Library/Logs/weekendgap-refresh.log`(30일치). 상태: `~/Library/Application Support/weekendgap-refresh/`(오늘 실행 기록·연속 실패 날짜).
- 설치 `npm run mac:schedule`, 해제 `npm run mac:unschedule`, 확인 `launchctl list | grep weekendgap`, 수동 실행 `bash scripts/mac-refresh.sh --now`.

## 멈춤 경고

- `data/universe.json`의 `bnChecked` = 바이낸스 목록을 실제로 받은 마지막 시각(접속 못 하면 이전 값 유지).
- 관리 화면 "데이터 상태"의 "바이낸스 목록 확인": 3일 넘으면 경고 색.
- GitHub refresh-symbols가 매일 이 값을 보고 3일 넘으면 이슈 "Binance 목록 확인 멈춤" 1건(열려 있으면 새로 열지 않음). 맥이 다시 돌면 이슈는 손으로 닫는다.

## 맥을 오래 꺼 둘 때의 대안: 서울 지역 서버

여행 등으로 며칠 넘게 맥을 못 켜면, 바이낸스가 막지 않는 **서울(또는 도쿄) 지역 작은 리눅스 서버**에서 같은 스크립트를 돌린다(AWS Lightsail·Oracle Cloud 무료 VM 등, 가장 작은 사양이면 충분). Cloudflare·미국 지역은 막혀 있어 안 된다.

1. 서버 준비: Node(.nvmrc 버전, nvm)·git·gh 설치. 먼저 `curl -s https://fapi.binance.com/fapi/v1/ping`이 `{}`인지 확인(403·451이면 그 지역은 못 씀).
2. 저장소 clone 후 `npm ci`. `.env`는 맥에서 `scp`로 복사(`chmod 600`, 저장소·채팅에 붙이지 않음). push용 인증은 이 저장소에만 쓰기 권한이 있는 fine-grained 토큰으로 `gh auth login`.
3. 스크립트는 맥 전용 부분(로그 위치·`date -v`)이 있으므로 두 줄만 바꿔 실행: `LOG=~/weekendgap-refresh.log`, 30일 정리 줄의 `date -v-30d`를 `date -d '-30 days'`로. 또는 같은 순서를 손으로: `git pull --rebase && node scripts/build-universe.ts && node scripts/build-all-symbols.ts && npm test && npm run typecheck && git add data/universe.json data/retired.json data/dexes.json data/all-symbols.json && git commit -m "data: 종목 목록 갱신(서버)" && git push`.
4. cron 등록(서버 시간대 UTC 기준 22:30 = 07:30 KST): `30 22 * * * cd ~/weekendgap && bash scripts/mac-refresh.sh >> ~/weekendgap-refresh.log 2>&1`.
5. 맥으로 돌아오면 **서버 cron을 끄고**(둘이 같은 파일을 커밋해 충돌), 토큰을 폐기하고 서버를 지운다.
