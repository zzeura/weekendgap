#!/usr/bin/env bash
# 배포 확인: 운영 응답 헤더 x-wg-build(빌드 커밋 SHA 앞 12자리)가 지금 HEAD와 같아질 때까지 최대 10분 기다린 뒤 주요 URL 상태를 출력한다.
#   scripts/wait-deploy.sh [URL경로...]   (기본: /ko /ko/stock/IONQ /ko/stock/SMSN)
# 10분이 지나면 기다리지 않고 현재 상태(운영 빌드 ID, URL 상태)만 출력하고 종료 코드 2. 운영에 닿지 않으면 종료 코드 3(건너뜀).
SITE=https://weekendgap.com
# 운영 사이트를 여는 도구는 내부 표시(wg_internal) 필수: curl은 JS를 실행하지 않아 접속 수에 안 잡히지만 규칙대로 쿠키를 붙인다(scripts/lib/internal.ts)
# 운영에 닿지 않는 환경(클라우드 세션 등)이면 기다리지 않고 "건너뜀"으로 끝낸다. 종료 코드 3 = 확인 안 함(배포 확인 아님)
first=$(curl -s -m 8 -b 'wg_internal=1' -o /dev/null -w '%{http_code}' "$SITE/ko")
case "$first" in 2??|3??) ;; *) echo "이 환경에서는 $SITE에 접속할 수 없어 건너뜀 (상태 ${first:-없음}) — 배포는 확인하지 않음"; exit 3;; esac
WANT=$(git rev-parse HEAD | cut -c1-12)
PATHS=${@:-/ko /ko/stock/IONQ /ko/stock/SMSN}
deadline=$(( $(date +%s) + 600 ))
live=""
while [ "$(date +%s)" -lt "$deadline" ]; do
  live=$(curl -s -b 'wg_internal=1' -o /dev/null -D - "$SITE/ko" | tr -d '\r' | awk -F': ' 'tolower($1)=="x-wg-build"{print $2}')
  [ "${live%%-*}" = "$WANT" ] && break
  sleep 20
done
if [ "${live%%-*}" = "$WANT" ]; then echo "배포 확인: $live (HEAD $WANT)"; code=0; else echo "10분 안에 새 빌드 미확인: 운영 ${live:-헤더 없음} / HEAD $WANT"; code=2; fi
for p in $PATHS; do printf "%s %s\n" "$(curl -s -b 'wg_internal=1' -o /dev/null -w '%{http_code}' "$SITE$p")" "$p"; done
exit $code
