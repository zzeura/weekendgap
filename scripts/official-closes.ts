// 공식 정규장 종가 검증·백필
//   node scripts/official-closes.ts --date 2026-12-04 --only IONQ --verify IONQ=30.99
//   node scripts/official-closes.ts --date 2026-12-04 --apply      # 원격 D1의 해당 일 기준가를 공식 종가로 교체
// 필요: .env의 EOD_API_KEY (EOD_PROVIDER 기본 tiingo). Tiingo 무료 키는 시간당 50회라 --only로 나눠 실행한다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadEnv } from './lib/env.ts';
import { officialClose, type EodProvider } from '../src/lib/eod.ts';
import { sessionOn } from '../src/lib/market.ts';

loadEnv();
const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const date = arg('date');
const provider = (process.env.EOD_PROVIDER || 'tiingo') as EodProvider;
const key = process.env.EOD_API_KEY;
if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { console.error('--date YYYY-MM-DD 필요'); process.exit(1); }
if (!key) { console.error('EOD_API_KEY가 없습니다(.env 또는 환경 변수). README "공식 종가" 참고'); process.exit(1); }

const [y, m, d] = date.split('-').map(Number);
const session = sessionOn('US', y, m, d);
if (!session) { console.error(`${date}는 미국 정규장 거래일이 아닙니다`); process.exit(1); }

const universe = JSON.parse(fs.readFileSync(new URL('../data/universe.json', import.meta.url), 'utf8')) as { stocks: { t: string; mkt: string; kind: string }[] };
const only = arg('only')?.split(',');
const list = universe.stocks.filter((s) => s.mkt === 'US' && s.kind !== 'index' && (!only || only.includes(s.t)));

const got = new Map<string, number>();
for (const s of list) {
  try {
    const r = await officialClose(provider, key, s.t, date);
    if (r) got.set(s.t, r.px);
    else console.warn(`· ${s.t}: ${date} 데이터 없음`);
  } catch (e) {
    console.warn(`· ${s.t}: ${(e as Error).message}`);
  }
}
console.log(`${provider} ${date}: ${got.size}/${list.length}종목`);
for (const [t, px] of [...got].slice(0, 30)) console.log(`  ${t.padEnd(6)} ${px}`);

let ok = true;
for (const v of (arg('verify') ?? '').split(',').filter(Boolean)) {
  const [t, want] = v.split('=');
  const have = got.get(t);
  const pass = have !== undefined && Math.abs(have - Number(want)) < 0.005;
  console.log(`${pass ? '✓' : '✗'} 검증 ${t}: 공급자 ${have ?? '없음'} / 기대 ${want}`);
  ok &&= pass;
}

if (process.argv.includes('--apply') && got.size) {
  const now = Date.now();
  const sql = [...got].map(([t, px]) =>
    `INSERT INTO closes (t, mkt, date, ts, px, src, kind, fetched_ts) VALUES ('${t}', 'US', '${date}', ${session.close}, ${px}, 'eod:${provider}', 'official', ${now}) `
    + `ON CONFLICT (t, date) DO UPDATE SET px = excluded.px, src = excluded.src, kind = 'official', fetched_ts = excluded.fetched_ts;`).join('\n');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wg-')), 'closes.sql');
  fs.writeFileSync(file, sql);
  const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'weekendgap', '--remote', '-c', 'workers/cron/wrangler.toml', `--file=${file}`], { stdio: 'inherit' });
  console.log(r.status === 0 ? `✓ D1에 ${got.size}건 반영. KV 'base'는 다음 cron 실행(최대 10분) 때 갱신됩니다.` : '✗ D1 반영 실패');
  ok &&= r.status === 0;
}
process.exit(ok ? 0 : 1);
