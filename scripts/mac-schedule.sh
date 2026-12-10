#!/bin/bash
# 맥 예약 작업 설치·해제(launchd, 사용자 에이전트).
#   npm run mac:schedule     설치(이미 있으면 다시 등록)
#   npm run mac:unschedule   해제(설정 파일 삭제)
# 실행 시각: 매일 07:30(맥 시간대 기준, 한국 시간이어야 함) + 매시간 확인.
#  - 07:30에 잠자기였으면 launchd가 깨어날 때 한 번 실행한다.
#  - 꺼져 있었으면(launchd는 꺼진 동안 놓친 시각을 돌리지 않음) 매시간 확인이 켜진 뒤 1시간 안에 돌린다.
#    매시간 확인은 scripts/mac-refresh.sh가 "07:30 전이거나 오늘 이미 돌았으면" 바로 끝내므로 거래소 호출은 하루 1회.
set -euo pipefail

LABEL=com.weekendgap.refresh
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
LOG="$HOME/Library/Logs/weekendgap-refresh.log"
DOMAIN="gui/$(id -u)"

case "${1:-}" in
  install)
    [ "$(date +%Z)" = "KST" ] || echo "! 맥 시간대가 한국 시간이 아님($(date +%Z)): 07:30 예약은 맥 시간 기준, 실행 조건(07:30 KST 이후)은 한국 시간 기준으로 판단"
    want=$(cat "$REPO/.nvmrc")
    NODE_DIR="$HOME/.nvm/versions/node/v$want/bin"
    [ -x "$NODE_DIR/node" ] || NODE_DIR="$(dirname "$(command -v node)")"
    command -v gh >/dev/null || echo "! gh(GitHub CLI)가 없어 연속 실패 이슈를 만들 수 없음: brew install gh && gh auth login"
    mkdir -p "$(dirname "$PLIST")" "$(dirname "$LOG")"
    cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>$REPO/scripts/mac-refresh.sh</string></array>
  <key>WorkingDirectory</key><string>$REPO</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$NODE_DIR:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
    <key>LANG</key><string>ko_KR.UTF-8</string>
  </dict>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>7</integer><key>Minute</key><integer>30</integer></dict>
  <key>StartInterval</key><integer>3600</integer>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
EOF
    plutil -lint "$PLIST" >/dev/null
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    launchctl bootstrap "$DOMAIN" "$PLIST"
    echo "등록됨: $LABEL (매일 07:30 + 매시간 확인)"
    echo "  설정 파일: $PLIST"
    echo "  로그: $LOG"
    echo "  확인: launchctl list | grep weekendgap"
    echo "  지금 한 번 돌리기: bash scripts/mac-refresh.sh --now"
    ;;
  uninstall)
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null && echo "해제됨: $LABEL" || echo "등록돼 있지 않음: $LABEL"
    rm -f "$PLIST"
    echo "설정 파일 삭제: $PLIST (로그·상태 기록은 남김: $LOG, ~/Library/Application Support/weekendgap-refresh)"
    ;;
  *) echo "사용법: $0 install|uninstall" >&2; exit 2 ;;
esac
