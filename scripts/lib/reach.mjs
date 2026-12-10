// 측정·검증 스크립트 첫머리의 접속 확인. 클라우드 세션처럼 바깥 주소가 막힌 환경에서는 스크립트를 "건너뜀"으로 끝낸다(통과로 표시하지 않음).
// - 확인 요청: 주소마다 1회(시간 제한 6초). 대부분 루트 주소에 HEAD. 바이낸스 REST만 루트가 맥에서도 403이라 공식 연결 확인용
//   GET /fapi/v1/ping(weight 1, 실행당 1회)을 쓴다.
//   weekendgap.com은 CLAUDE.md 규칙대로 wg_internal=1 쿠키를 붙인다.
// - "닿음": 응답 상태 200~399, 404, 405. 403·451(지역 차단·프록시 거부)·407·5xx·네트워크 오류·시간 초과는 "닿지 않음"
//   (바이낸스는 막힌 지역에서 403/451, 클라우드 프록시는 허용 목록 밖 주소에 403을 준다).
// - 종료 코드: 건너뛰면 0(다른 스크립트·CI를 멈추지 않음). 화면에는 "건너뜀"만 찍고 ✓를 찍지 않는다.

/** @param {string} url @returns {Promise<{ ok: boolean; why: string }>} */
export async function reach(url) {
  const headers = /(^|\.)weekendgap\.com$/.test(new URL(url).hostname) ? { cookie: 'wg_internal=1' } : {};
  try {
    const r = await fetch(url, { method: /\/ping$/.test(url) ? 'GET' : 'HEAD', redirect: 'manual', headers, signal: AbortSignal.timeout(6_000) });
    const ok = (r.status >= 200 && r.status < 400) || r.status === 404 || r.status === 405;
    return { ok, why: `상태 ${r.status}` };
  } catch (e) {
    return { ok: false, why: String(/** @type {Error} */ (e)?.cause?.code ?? /** @type {Error} */ (e)?.name ?? e) };
  }
}

/** 이 환경에서 닿지 않는 주소 목록(없으면 빈 배열). 문구를 찍는다. @param {string[]} urls */
export async function unreachable(urls) {
  const bad = [];
  for (const u of urls) {
    const r = await reach(u);
    if (!r.ok) { bad.push(u); console.log(`이 환경에서는 ${u}에 접속할 수 없어 건너뜀 (${r.why})`); }
  }
  return bad;
}

/** 하나라도 닿지 않으면 "건너뜀"으로 끝낸다(종료 코드 0, 통과 표시 없음). @param {string[]} urls @param {string} what */
export async function requireReach(urls, what) {
  const bad = await unreachable(urls);
  if (bad.length) {
    console.log(`→ ${what}: 건너뜀(측정하지 않음 — 통과 아님)`);
    process.exit(0);
  }
}

export const HOSTS = {
  site: 'https://weekendgap.com/',
  bn: 'https://fapi.binance.com/fapi/v1/ping',
  bnWs: 'https://fstream.binance.com/',
  hl: 'https://api.hyperliquid.xyz/',
};
