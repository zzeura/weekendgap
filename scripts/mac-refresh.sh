#!/bin/bash
# 맥 예약 작업: 바이낸스 새 계약을 종목 목록에 반영하고, 바이낸스 방식 종목의 기준가를 미리 계산한다(GitHub Actions·Cloudflare는 바이낸스에 막혀 있음).
#   bash scripts/mac-refresh.sh          예약 실행(launchd). 07:30 KST 전이거나, 오늘 목록 갱신을 이미 했고 계산할 기준가도 없으면 조용히 끝
#   bash scripts/mac-refresh.sh --now    수동 실행(시각·오늘 실행 여부·기준가 시도 기록 확인을 건너뜀)
# 설치·해제: npm run mac:schedule / npm run mac:unschedule (scripts/mac-schedule.sh). 절차·대안은 docs/mac-refresh.md.
#
# 순서: 작업 폴더 확인 → git pull --rebase → npm ci(잠금 파일이 바뀐 경우만) → 종목 갱신(npm run refresh의 universe·전체 목록 단계)
#       → 기준가 계산(scripts/mac-base.ts: 미국은 07:30 이후, 한국은 16:00 이후 그 마감 1번) → 바뀐 데이터가 있으면 test·typecheck
#       → 커밋("data: 종목 목록 갱신(맥)" / "data: 기준가 계산(맥)") → push.
#  - 기준가: 종목당 마감마다 바이낸스 1분봉 1회(weight 1, 0.6초 간격). 서버에 공식·군중 확정 값이 있으면 부르지 않음. 실패해도 목록 갱신은 그대로 진행
#    (그 마감 값이 없으면 방문자 브라우저가 지금처럼 계산). 시도 기록은 상태 폴더 base-state.json.
#  - 스냅샷(build-snapshot)은 돌리지 않는다: 커밋하지 않는 파일이고(Pages 빌드가 매번 다시 만듦) 바이낸스 REST만 더 부르기 때문.
#  - 목록 갱신의 거래소 호출은 하루 1회: 갱신 단계에 들어가면 그날 기록(stamp)을 남기고, 같은 날엔 다시 돌지 않는다.
#  - 내 미커밋 변경·push 안 한 커밋·main이 아닌 브랜치면 건드리지 않고 그날은 건너뜀. 충돌이 나면 그날은 건너뜀.
#  - 실패하면 push하지 않고 데이터 파일을 되돌린 뒤 로그만. 실패한 날이 연속 2일이면 GitHub 이슈 1건(열려 있으면 댓글).
#  - 비밀값: 스크립트들이 저장소의 .env를 직접 읽는다(여기서는 읽지도 출력하지도 않음).
set -uo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
LOG="$HOME/Library/Logs/weekendgap-refresh.log"
STATE="$HOME/Library/Application Support/weekendgap-refresh"
STAMP="$STATE/last-run"        # "YYYY-MM-DD 결과" — 그날 갱신을 시도했거나 건너뛰기로 정한 기록
FAILS="$STATE/fail-days"       # 연속 실패한 날짜(성공하면 비움)
ISSUE_TITLE="맥 종목 갱신 연속 실패"
DATA_FILES=(data/universe.json data/retired.json data/dexes.json data/all-symbols.json)
BASE_FILE=data/mac-base.json   # 기준가 계산 결과(scripts/mac-base.ts)
export WG_MAC_BASE_STATE="$STATE/base-state.json"

mkdir -p "$STATE" "$(dirname "$LOG")"
TODAY=$(TZ=Asia/Seoul date +%F)
HM=$(TZ=Asia/Seoul date +%H%M)
NOW=0; [ "${1:-}" = "--now" ] && NOW=1

# Node: .nvmrc 버전(nvm 설치본)을 우선
want=$(cat "$REPO/.nvmrc" 2>/dev/null)
[ -n "$want" ] && [ -x "$HOME/.nvm/versions/node/v$want/bin/node" ] && export PATH="$HOME/.nvm/versions/node/v$want/bin:$PATH"

# ── 예약 실행 조건(조용히 끝남: 로그도 남기지 않음). launchd가 07:30과 매시간 부르므로 꺼져 있던 날도 깨어난 뒤 1시간 안에 돈다
#    UNIV=1: 오늘 목록 갱신을 아직 안 함. 이미 했으면 기준가 계산할 차례(네트워크 없이 확인)일 때만 계속
UNIV=1
if [ $NOW = 0 ]; then
  [ $((10#$HM)) -lt 730 ] && exit 0
  if [ "$(cut -d' ' -f1 "$STAMP" 2>/dev/null)" = "$TODAY" ]; then
    UNIV=0
    (cd "$REPO" && node scripts/mac-base.ts --due) >/dev/null 2>&1 || exit 0
  fi
fi

# ── 동시 실행 막기(남은 잠금은 프로세스가 없으면 치움)
LOCK="$STATE/lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  pid=$(cat "$LOCK/pid" 2>/dev/null)
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then exit 0; fi
  rm -rf "$LOCK"; mkdir "$LOCK" || exit 0
fi
echo $$ > "$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT

# ── 로그: 30일 넘은 줄은 지우고, 모든 줄 앞에 시각. 터미널에서 돌리면 화면에도 보임
cutoff=$(date -v-30d +%F)
if [ -f "$LOG" ]; then
  awk -v c="$cutoff" '!(/^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9] / && substr($0,1,10) < c)' "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi
PREFIX='BEGIN{$|=1} print strftime("%Y-%m-%d %H:%M:%S ", localtime), $_'
if [ -t 1 ]; then exec > >(perl -MPOSIX -ne "$PREFIX" | tee -a "$LOG") 2>&1
else exec > >(perl -MPOSIX -ne "$PREFIX" >> "$LOG") 2>&1; fi

log() { echo "$*"; }
stamp() { echo "$TODAY $1" > "$STAMP"; }

# 실패: 데이터 파일 되돌리기 → 실패한 날 기록 → 연속 2일이면 이슈(열려 있으면 댓글, 하루 1번)
fail() {
  log "✗ 실패: $1 → push하지 않음"
  git -C "$REPO" checkout -- data 2>/dev/null
  grep -qx "$TODAY" "$FAILS" 2>/dev/null || echo "$TODAY" >> "$FAILS"
  local days; days=$(sort -u "$FAILS" | wc -l | tr -d ' ')
  if [ "$days" -ge 2 ] && [ "$(cat "$STATE/issued" 2>/dev/null)" != "$TODAY" ]; then
    local body="$STATE/issue.md"
    {
      echo "맥 예약 작업(scripts/mac-refresh.sh)이 ${days}일 연속 실패했습니다: $(sort -u "$FAILS" | tr '\n' ' ')"
      echo; echo "- 오늘 이유: $1"; echo "- 로그: 맥의 ~/Library/Logs/weekendgap-refresh.log"
      echo; echo '```'; grep "^$TODAY" "$LOG" | tail -n 30; echo '```'
    } > "$body"
    local n; n=$(gh issue list -R zzeura/weekendgap --state open --search "in:title \"$ISSUE_TITLE\"" --json number --jq '.[0].number' 2>/dev/null)
    if [ -n "$n" ]; then gh issue comment "$n" -R zzeura/weekendgap --body-file "$body" && log "이슈 #$n에 댓글"
    else gh issue create -R zzeura/weekendgap --title "$ISSUE_TITLE" --body-file "$body" && log "이슈 생성"; fi
    [ $? = 0 ] && echo "$TODAY" > "$STATE/issued"
    rm -f "$body"
  fi
  exit 1
}
# 건너뜀: 그날은 다시 돌지 않게 기록. 단 수동 실행(--now)은 기록하지 않음(시험 삼아 돌려도 그날 예약 실행이 막히지 않게)
skip() { log "— 건너뜀: $1"; [ $NOW = 1 ] || stamp "skip"; exit 0; }

log "=== 시작 ($([ $NOW = 1 ] && echo 수동 || echo 예약)$([ $UNIV = 0 ] && echo ', 기준가만')) ==="
cd "$REPO" || fail "저장소 폴더 없음: $REPO"

command -v node >/dev/null || fail "node를 찾을 수 없음(PATH=$PATH)"
[ "$(node -v)" = "v$want" ] || log "! node $(node -v) ≠ .nvmrc v$want (계속 진행)"

# ── 1) 작업 폴더 확인: 내 작업이 있으면 건드리지 않는다
branch=$(git symbolic-ref --short HEAD 2>/dev/null)
[ "$branch" = "main" ] || skip "지금 브랜치가 main이 아님($branch)"
[ -z "$(git status --porcelain --untracked-files=no)" ] || skip "작업 폴더에 미커밋 변경이 있음: $(git status --porcelain --untracked-files=no | head -5 | tr '\n' ' ')"
git fetch -q origin main || fail "git fetch 실패(네트워크?)"
ahead=$(git rev-list --count origin/main..HEAD)
[ "$ahead" = 0 ] || skip "push 안 한 커밋 ${ahead}개가 있음(내 작업으로 보고 건드리지 않음)"

# ── 2) 최신화(로컬 커밋이 없으므로 fast-forward). 충돌이면 그날은 건너뜀
before=$(git rev-parse HEAD)
if ! git pull -q --rebase origin main; then
  git rebase --abort 2>/dev/null
  skip "git pull --rebase 충돌"
fi
if ! git diff --quiet "$before" HEAD -- package-lock.json || [ ! -d node_modules ]; then
  log "잠금 파일 변경 → npm ci"
  npm ci --no-audit --no-fund || fail "npm ci 실패"
fi

# ── 3) 종목 갱신(거래소 호출: 여기서부터 오늘 1회로 기록). 오늘 이미 했으면(기준가만 하러 온 실행) 건너뜀
if [ $UNIV = 1 ]; then
stamp "run"
UOUT="$STATE/universe.out"   # "메인 교체: …" 줄을 커밋 메시지에 넣으려고 남김
node scripts/build-universe.ts 2>&1 | tee "$UOUT"; u=${PIPESTATUS[0]}
case $u in
  0) ;;
  3) fail "build-universe: 맥에서도 바이낸스에 접속하지 못함(종료 코드 3)" ;;
  *) fail "build-universe 종료 코드 $u (1=소스 실패, 2=20% 넘게 감소)" ;;
esac
# 한국 전체 검색 목록은 OpenDART 키가 있어야 한다. 키가 없으면 이 단계만 건너뜀(바이낸스 반영과 무관, 키 값은 읽지 않고 이름만 확인)
if [ -n "${DART_API_KEY:-}" ] || grep -qE '^[[:space:]]*DART_API_KEY[[:space:]]*=[[:space:]]*"?[^"[:space:]]' .env 2>/dev/null; then
  node scripts/build-all-symbols.ts; s=$?
else
  log "! .env에 DART_API_KEY 없음 → 전체 검색 목록(build-all-symbols) 건너뜀"; s=0
fi
case $s in
  0) ;;
  3) log "! build-all-symbols: OpenDART 접근 불가(3) → 한국 전체 목록은 이전 것 유지" ;;
  *) fail "build-all-symbols 종료 코드 $s (1=실패, 2=급감)" ;;
esac
fi

# ── 3-1) 기준가 계산(scripts/mac-base.ts). 실패해도 목록 갱신 커밋은 그대로(그 마감은 방문자 브라우저가 계산)
#      수동 실행(--now)은 시도 기록을 무시하고 다시 본다(이미 계산한 종목·서버 값 있는 종목은 부르지 않음)
if [ $NOW = 1 ]; then node scripts/mac-base.ts --now; b=$?; else node scripts/mac-base.ts; b=$?; fi
case $b in
  0) ;;
  3) log "! 기준가: 바이낸스·사이트에 닿지 못함 → 다음 실행(1시간 뒤)에 다시" ;;
  4) log "! 기준가: 바이낸스가 호출을 막음(418/429) → 해제 시각까지 부르지 않음" ;;
  *) log "! 기준가 계산 종료 코드 $b → 이번엔 건너뜀"; git checkout -- "$BASE_FILE" 2>/dev/null ;;
esac
ALL_FILES=("${DATA_FILES[@]}" "$BASE_FILE")

# 갱신 대상이 아닌 파일이 바뀌었으면 되돌린다(작업 폴더는 시작 때 깨끗했으므로 이번 실행이 만든 변경)
other=$(git status --porcelain --untracked-files=no | awk '{print $2}' | grep -vxF "$(printf '%s\n' "${ALL_FILES[@]}")")
if [ -n "$other" ]; then log "갱신 대상 아닌 변경 되돌림: $(echo $other)"; git checkout -- $other; fi

done_ok() { if [ $UNIV = 1 ]; then : > "$FAILS"; stamp "ok"; fi; }
if git diff --quiet -- "${ALL_FILES[@]}"; then
  log "바뀐 데이터 없음 → 커밋하지 않음"
  done_ok; log "=== 끝 ==="; exit 0
fi
log "바뀐 파일: $(git diff --name-only -- "${ALL_FILES[@]}" | tr '\n' ' ')"

# ── 4) 테스트·타입 검사 통과 후 커밋
npm test --silent || fail "npm test 실패"
npm run -s typecheck || fail "typecheck 실패"

added=$(node -e '
const fs = require("fs"), { execSync } = require("child_process");
const live = (u, r) => new Set(u.stocks.map((s) => s.t).filter((t) => !r[t]));
const rd = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const old = live(JSON.parse(execSync("git show HEAD:data/universe.json")), JSON.parse(execSync("git show HEAD:data/retired.json")));
console.log([...live(rd("data/universe.json"), rd("data/retired.json"))].filter((t) => !old.has(t)).sort().join(", "));
') || fail "새 종목 비교 실패"
msg=""
if ! git diff --quiet -- "${DATA_FILES[@]}"; then
  msg="data: 종목 목록 갱신(맥)"
  [ -n "$added" ] && msg="$msg — 새 종목: $added"
fi
if ! git diff --quiet -- "$BASE_FILE"; then
  bmsg=$(node -e 'const m=JSON.parse(require("fs").readFileSync("data/mac-base.json","utf8"));console.log(["US","KR"].filter((k)=>m[k]).map((k)=>`${k==="US"?"미국":"한국"} ${m[k].date} ${m[k].n}종목`).join(" · "))' 2>/dev/null)
  if [ -n "$msg" ]; then msg="$msg + 기준가 계산(맥): $bmsg"; else msg="data: 기준가 계산(맥) — $bmsg"; fi
fi
log "커밋: $msg"
git add -- "${ALL_FILES[@]}"
# 메인 거래소가 바뀐 종목(scripts/lib/head-pick.ts): 종목·이전 메인·새 메인·연속 3일의 거래대금 비율을 커밋 본문에
heads=""
[ $UNIV = 1 ] && heads=$(grep -o '메인 교체: .*' "$UOUT" 2>/dev/null)
if [ -n "$heads" ]; then log "$heads"; git commit -q -m "$msg" -m "$heads" || fail "git commit 실패"
else git commit -q -m "$msg" || fail "git commit 실패"; fi

# ── 5) push. 그사이 GitHub 작업이 먼저 push했으면 rebase 후 다시. 충돌이면 내 커밋을 버리고 그날은 건너뜀
if ! git push -q origin main; then
  log "push 거절 → pull --rebase 후 다시"
  if ! git pull -q --rebase origin main; then
    git rebase --abort 2>/dev/null; git reset -q --keep origin/main
    skip "push 전 rebase 충돌(GitHub 갱신과 같은 파일) → 이번 커밋 버림"
  fi
  git push -q origin main || { git reset -q --keep origin/main; fail "git push 실패"; }
fi
log "push 완료: $(git rev-parse --short HEAD)"
done_ok
log "=== 끝 ==="
