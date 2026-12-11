// 관리 화면 "미국 기준가 계산(맥)" 경고 색(src/client/admin-visits.ts). 가져오는 모듈 없음: 공개 페이지 청크 나눔에 영향 주지 않게
// closes = 빌드가 미리 계산한 정규장 마감 시각들(src/lib/mac-base.ts closesAround, dist/admin/build-status.json)
/** 직전 마감 뒤 이 시간이 지났는데 그 마감 값이 없으면 경고(미국 마감 05:00~06:00 KST, 맥 실행 07:30 + 배포) */
export const MAC_WARN_MS = 4 * 3_600_000;
export function macStale(m: { close?: number } | null | undefined, closes: number[] | null | undefined, now: number): boolean {
  const c = Math.max(0, ...(closes ?? []).filter((x) => x <= now));
  if (!c) return !m?.close; // 마감 목록이 없으면 값이 아예 없을 때만
  return now > c + MAC_WARN_MS && (m?.close ?? 0) < c;
}
