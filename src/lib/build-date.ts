// 시세 페이지(홈·종목·지수·묶음·전체 종목)의 "마지막 수정" 시각: 빌드에 쓰인 커밋 시각(git을 못 읽으면 빌드 시각)과
// 스냅샷(data/snapshot.json) 시각 중 더 늦은 값. sitemap lastmod와 종목 페이지 JSON-LD dateModified가 같은 값을 쓴다(빌드 전용, 서버 코드).
import { execFileSync } from 'node:child_process';
import snapshotJson from '../../data/snapshot.json';

function commitTs(): number | null {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cI', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const t = Date.parse(out);
    return Number.isFinite(t) ? t : null;
  } catch { return null; }
}

/** 계산 규칙(테스트용으로 분리) */
export const liveModifiedOf = (commit: number | null, buildNow: number, snapshotTs: number) => Math.max(commit ?? buildNow, snapshotTs);

let cached: number | null = null;
/** 시세 페이지 마지막 수정 시각(ms) */
export function liveModified(): number {
  return (cached ??= liveModifiedOf(commitTs(), Date.now(), (snapshotJson as { ts: number }).ts));
}
/** 같은 값의 날짜(UTC YYYY-MM-DD, sitemap lastmod) */
export const liveModifiedDate = () => new Date(liveModified()).toISOString().slice(0, 10);

/** 글 페이지 "마지막 수정": 그 페이지 내용 파일의 마지막 커밋 시각(ISO). git을 못 읽으면(얕은 클론 등) null — 틀린 날짜보다 없는 편이 낫다 */
export function gitModified(files: string[]): string | null {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cI', '--', ...files], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return Number.isFinite(Date.parse(out)) ? out : null;
  } catch { return null; }
}
/** 안내 글 내용 파일(문장 src/lib/guides.ts, 시간 표 값 src/lib/market-session.ts) */
export const GUIDE_FILES = ['src/lib/guides.ts', 'src/lib/market-session.ts'];
