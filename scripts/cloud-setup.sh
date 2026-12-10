#!/usr/bin/env bash
# 클라우드 세션(Claude Code on the web 등) 준비: 이 한 줄이면 코드·빌드·테스트·호출 검사(check:calls)까지 돌릴 수 있게 한다.
#   bash scripts/cloud-setup.sh
# 하는 일(거래소·weekendgap.com 접속 없음, 비밀값 필요 없음):
#   1) Node 버전 확인(.nvmrc = 22.23.2). 다르면 nvm이 있을 때만 설치·전환, 없으면 경고만(Node 22 타입 제거 방식이 버전에 민감)
#   2) npm ci(package-lock 그대로) → prepare가 git hooks 경로(.githooks, push 전 typecheck+test)를 건다
#   3) Playwright(전역, 맥과 같은 1.65.2) + Chromium 설치 — check:calls 등은 NODE_PATH="$(npm root -g)"로 전역 playwright를 쓴다
#   4) 확인: typecheck, 문법 검사, 테스트, 거래소 REST 없는 빌드(WG_SKIP_REFRESH=1)
# 이미 된 단계는 다시 해도 결과가 같다. 실패하면 그 자리에서 멈춘다.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

WANT_NODE=$(cat .nvmrc)
PW_VER=1.65.2

echo "== 1) Node $WANT_NODE"
have=$(node -v 2>/dev/null | sed 's/^v//' || true)
if [ "$have" != "$WANT_NODE" ]; then
  if [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
    # shellcheck disable=SC1091
    . "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
    nvm install "$WANT_NODE" >/dev/null && nvm use "$WANT_NODE" >/dev/null
    echo "nvm으로 Node $(node -v) 사용 (이 셸 밖에서는 'nvm use'가 다시 필요할 수 있음)"
  else
    echo "! 지금 Node ${have:-없음}, 필요한 버전 $WANT_NODE — nvm이 없어 바꾸지 않음. 빌드·스크립트가 다르게 동작할 수 있음"
  fi
else
  echo "Node $have"
fi

echo "== 2) npm ci"
npm ci --no-audit --no-fund

echo "== 3) Playwright $PW_VER + Chromium"
if ! npm ls -g --depth=0 2>/dev/null | grep -q "playwright@$PW_VER"; then npm i -g "playwright@$PW_VER" --no-audit --no-fund; fi
# --with-deps는 리눅스 시스템 라이브러리도 설치(root 또는 sudo 필요). 안 되면 브라우저만
npx -y "playwright@$PW_VER" install --with-deps chromium 2>/dev/null || npx -y "playwright@$PW_VER" install chromium

echo "== 4) 확인"
npm run -s typecheck
node scripts/check-node-syntax.mjs
npm test --silent
WG_SKIP_REFRESH=1 node scripts/pages-build.mjs
git checkout -- functions/_build.ts 2>/dev/null || true # 빌드가 쓰는 빌드 ID 파일은 커밋하지 않는다

cat <<'EOF'

준비 끝. 이 환경에서 할 수 있는 것: 코드 수정, npm test, typecheck, WG_SKIP_REFRESH=1 빌드,
  NODE_PATH="$(npm root -g)" npm run check:calls (가짜 거래소, 바깥 접속 없음), git push(main → Pages·Workers Builds 자동 배포).
할 수 없는 것: 바이낸스·weekendgap.com 접속(측정 스크립트는 "…접속할 수 없어 건너뜀"으로 끝남), wait-deploy(종료 코드 3).
자세한 내용: docs/cloud-env.md
EOF
