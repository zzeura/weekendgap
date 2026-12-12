// 이용 패턴(2026-12-12): 구간 나누기, 방문 진행·끝 판정, 허용 목록 밖 값 거부, 내부·로봇 제외, 소급 제외
import { describe, it, expect, vi } from 'vitest';
import { band, DW_EDGES, PG_EDGES, DD_EDGES, usageKind, usBegin, usPage, usVis, usSignal, usLoad, usShouldSend, cleanU, addU, emptyU, sumU, type UsageSignal } from '../src/lib/usage';
import { emptyAgg, cleanRetract, retract } from '../workers/cron/src/visit-agg';
import { logAdd, readLog, kstDay } from '../src/lib/visit';
import { handleUsage } from '../functions/_usage';

const S = 1000, M = 60_000;

describe('구간 나누기', () => {
  it('머문 시간: 10초 미만 / 10~60초 / 1~5분 / 5~15분 / 15분 이상(경계는 위 구간)', () => {
    expect([0, 9_999, 10 * S, 59_999, M, 5 * M - 1, 5 * M, 15 * M - 1, 15 * M, 3_600_000].map((x) => band(x, DW_EDGES))).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
  it('본 페이지 수: 1 / 2~3 / 4~7 / 8 이상', () => {
    expect([1, 2, 3, 4, 7, 8, 50].map((x) => band(x, PG_EDGES))).toEqual([0, 1, 1, 2, 2, 3, 3]);
  });
  it('종목 상세 머문 시간: 10초 미만 / 10~60초 / 1~5분 / 5분 이상', () => {
    expect([5 * S, 10 * S, M, 5 * M, 20 * M].map((x) => band(x, DD_EDGES))).toEqual([0, 1, 2, 3, 3]);
  });
  it('페이지 종류(선물 없는 종목 페이지는 따로)', () => {
    expect(usageKind('/ko', false)).toBe('home');
    expect(usageKind('/en/', false)).toBe('home');
    expect(usageKind('/ko/stock/NVDA', false)).toBe('stock');
    expect(usageKind('/ko/stock/356680', true)).toBe('nofut');
    expect(usageKind('/ko/stocks', false)).toBe('list');
    expect(usageKind('/ko/kr', false)).toBe('bundle');
    expect(usageKind('/ko/guide/weekend-price', false)).toBe('guide');
    expect(usageKind('/ko/methodology', false)).toBe('other');
  });
});

describe('방문 진행과 끝', () => {
  it('홈 → 종목 → 다른 종목 → 검색으로 종목 → 떠남: 숫자가 맞다', () => {
    const t0 = 1_000_000;
    const s = usBegin(t0, true, 'home');
    usPage(s, t0 + 20 * S, 'stock'); // 홈 20초
    usPage(s, t0 + 25 * S, 'stock'); // 상세 5초 → 10초 미만
    s.s = 1;
    usPage(s, t0 + 85 * S, 'stock', 'AMD'); // 상세 60초 → 1~5분, 검색으로
    usVis(s, t0 + 100 * S, false); // 상세 15초 보이고 숨김
    const u = usSignal(s, t0 + 400 * S); // 숨긴 시간은 안 셈
    expect(u).toEqual({ dw: 2, pg: 2, k: 'home', tr: { 'home>stock': 1, 'stock>stock': 1, 'search>stock': 1 }, s: 1, dd: [1, 1, 1, 0], st: { AMD: 1 } });
    expect(cleanU(JSON.parse(JSON.stringify(u)))).toEqual(u);
  });
  it('숨김 시간은 머문 시간에서 빠진다', () => {
    const t = 1_000_000, s = usBegin(t, true, 'home');
    usVis(s, t + 30 * S, false);
    usVis(s, t + 30 * M, true);
    expect(usSignal(s, t + 30 * M + 5 * S).dw).toBe(1); // 35초
  });
  it('끝 판정: 숨김·닫기 때 1번만, 방금 같은 사이트 링크를 눌렀으면(새 문서로 이동 중) 끝이 아님', () => {
    const s = usBegin(0, true, 'home');
    expect(usShouldSend(s, 10 * S, 0)).toBe(true);
    expect(usShouldSend(s, 10 * S, 9 * S)).toBe(false);
    expect(usShouldSend(s, 10 * S, 6 * S)).toBe(true);
    s.sent = 1;
    expect(usShouldSend(s, 10 * S, 0)).toBe(false);
    expect(usShouldSend(null, 10 * S, 0)).toBe(false);
  });
  it('새 문서에서 이어 쓰기: 5분 안이고 안 보냈을 때만', () => {
    const s = usBegin(0, true, 'home');
    const raw = JSON.stringify(s);
    expect(usLoad(raw, 4 * M)).not.toBeNull();
    expect(usLoad(raw, 6 * M)).toBeNull();
    expect(usLoad(JSON.stringify({ ...s, sent: 1 }), M)).toBeNull();
    expect(usLoad('{"x":1}', M)).toBeNull();
    expect(usLoad('깨짐', M)).toBeNull();
  });
  it('개별 종목 쌍은 기록하지 않는다(이동 키는 종류만)', () => {
    const s = usBegin(0, true, 'stock');
    for (let i = 1; i <= 5; i++) usPage(s, i * S, 'stock');
    expect(Object.keys(usSignal(s, 6 * S).tr)).toEqual(['stock>stock']);
  });
});

const ok: UsageSignal = { dw: 1, pg: 1, k: 'home', tr: { 'home>stock': 2 }, s: 0, dd: [1, 1, 0, 0], st: {} };
describe('허용 목록 밖 값 거부', () => {
  it.each([
    ['머문 시간 구간 밖', { ...ok, dw: 5 }],
    ['페이지 수 구간 밖', { ...ok, pg: -1 }],
    ['모르는 페이지 종류', { ...ok, k: 'admin' }],
    ['검색 값', { ...ok, s: 2 }],
    ['상세 구간 길이', { ...ok, dd: [1, 1, 1] }],
    ['상세 횟수 상한', { ...ok, dd: [1000, 0, 0, 0] }],
    ['이동 키 모양', { ...ok, tr: { 'home>stock>list': 1 } }],
    ['이동 도착이 검색', { ...ok, tr: { 'home>search': 1 } }],
    ['이동 종류 밖', { ...ok, tr: { 'home>NVDA': 1 } }],
    ['이동 수 0', { ...ok, tr: { 'home>stock': 0 } }],
    ['이동 항목 상한', { ...ok, tr: Object.fromEntries(['home', 'stock', 'list', 'bundle', 'guide', 'nofut', 'other', 'search'].flatMap((a) => ['home', 'stock', 'list', 'bundle'].map((b) => [`${a}>${b}`, 1]))) }],
    ['티커 모양', { ...ok, st: { 'nv da': 1 } }],
    ['검색 종목 상한', { ...ok, st: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`T${i}`, 1])) }],
    ['배열', [ok]],
    ['null', null],
  ])('%s → null', (_, x) => { expect(cleanU(x)).toBeNull(); });
  it('종목 목록에 없는 티커는 그 항목만 버린다', () => {
    expect(cleanU({ ...ok, st: { NVDA: 2, FAKE: 1 } }, (t) => t === 'NVDA')!.st).toEqual({ NVDA: 2 });
  });
});

describe('합계·소급 제외', () => {
  it('더한 만큼 정확히 빼고, 0 아래로 내리지 않는다', () => {
    const a = emptyAgg('2026-12-12');
    const other: UsageSignal = { dw: 4, pg: 3, k: 'stock', tr: { 'stock>stock': 7 }, s: 1, dd: [0, 0, 2, 5], st: { NVDA: 1 } };
    a.u = addU(a.u, other);
    const before = JSON.parse(JSON.stringify(a.u));
    a.u = addU(a.u, ok);
    a.u = addU(a.u, ok);
    retract(a, cleanRetract({ id: 'a'.repeat(16), d: '2026-12-12', v: [], pr: [], u: [ok, ok] }, '2026-12-12')!, () => 'direct');
    expect(a.u).toEqual(before); // 내 것 2건만 정확히 빠짐
    retract(a, cleanRetract({ id: 'b'.repeat(16), d: '2026-12-12', v: [], pr: [], u: [ok, ok] }, '2026-12-12')!, () => 'direct'); // 더 빼도
    const flat = [a.u!.n, a.u!.s, ...a.u!.dw, ...a.u!.pg, ...a.u!.dd, ...Object.values(a.u!.tr), ...Object.values(a.u!.k)];
    expect(flat.every((n) => n >= 0)).toBe(true);
    expect(a.u!.tr).toEqual({ 'stock>stock': 7 });
    expect(a.u!.dw[4]).toBe(1);
  });
  it('예전 형식 기록(u 없음)도 받는다, 이용 패턴만 있어도 받는다, 잘못된 u는 전체 거절', () => {
    expect(cleanRetract({ id: 'b'.repeat(16), d: '2026-12-12', v: [], pr: ['x.com'] }, '2026-12-12')!.u).toEqual([]);
    expect(cleanRetract({ id: 'b'.repeat(16), d: '2026-12-12', v: [], pr: [], u: [ok] }, '2026-12-12')).not.toBeNull();
    expect(cleanRetract({ id: 'b'.repeat(16), d: '2026-12-12', v: [], pr: [], u: [{ ...ok, dw: 9 }] }, '2026-12-12')).toBeNull();
  });
  it('브라우저 기록(wg:vlog)에 보낸 이용 패턴이 남는다', () => {
    const now = Date.parse('2026-12-12T03:00:00Z');
    const l = logAdd(null, now, () => 'c'.repeat(16), { u: ok });
    expect(readLog(JSON.stringify(l), now)!.u).toEqual([ok]);
    expect(l.d).toBe(kstDay(now));
  });
  it('여러 날 합치기', () => {
    const x = addU(undefined, ok), y = addU(undefined, { ...ok, st: { NVDA: 1 } });
    const s = sumU([x, undefined, y]);
    expect(s.n).toBe(2);
    expect(s.tr['home>stock']).toBe(4);
    expect(s.st).toEqual({ NVDA: 1 });
    expect(emptyU().dw).toHaveLength(5);
  });
});

describe('/api/usage: 내부·로봇 제외, 검증 뒤 숫자만 넘김', () => {
  const env = () => {
    const cron = { fetch: vi.fn(async () => new Response('{"ok":true}')) };
    const assets = { fetch: vi.fn(async (u: string) => new Response(JSON.stringify(u.endsWith('/venues.json') ? [{ t: 'NVDA' }] : [['356680', '엑스게이트', '', 'KR']]))) };
    return { CRON: cron, ASSETS: assets };
  };
  const req = (body: unknown, h: Record<string, string> = {}) => new Request('https://weekendgap.com/api/usage', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'user-agent': 'Mozilla/5.0 (iPhone) Safari', ...h } });
  const run = async (r: Request, e = env()) => { const w: Promise<unknown>[] = []; const res = await handleUsage(r, e, (p) => w.push(p)); await Promise.all(w); return { res, e }; };
  it('정상: 검증한 값만 넘기고(목록 밖 티커 버림) IP·UA는 넘기지 않는다', async () => {
    const { res, e } = await run(req({ ...ok, st: { NVDA: 1, '356680': 1, ZZZZ: 1 }, extra: 'x' }, { 'cf-connecting-ip': '1.2.3.4' }));
    expect(res.status).toBe(204);
    expect(e.CRON.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = e.CRON.fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://cron/usage');
    expect(JSON.parse(init.body as string)).toEqual({ ...ok, st: { NVDA: 1, '356680': 1 } });
    expect(JSON.stringify(init)).not.toContain('1.2.3.4');
    expect(JSON.stringify(init)).not.toContain('Safari');
  });
  it('내부(쿠키)·미리보기·로봇은 세지 않는다', async () => {
    for (const r of [
      req(ok, { cookie: 'wg_internal=1' }),
      new Request('https://abc.weekendgap.pages.dev/api/usage', { method: 'POST', body: JSON.stringify(ok) }),
      req(ok, { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' }),
    ]) {
      const { res, e } = await run(r);
      expect(res.status).toBe(204);
      expect(e.CRON.fetch).not.toHaveBeenCalled();
    }
  });
  it('잘못된 값·큰 본문·다른 사이트는 거절', async () => {
    expect((await run(req({ ...ok, k: 'zzz' }))).res.status).toBe(400);
    expect((await run(req('x'.repeat(3000)))).res.status).toBe(400);
    expect((await run(req('{깨짐'))).res.status).toBe(400);
    expect((await run(req(ok, { origin: 'https://evil.example' }))).res.status).toBe(403);
  });
});
