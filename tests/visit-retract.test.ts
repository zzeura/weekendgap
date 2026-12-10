// 소급 제외(관리 화면이 이 기기를 제외로 표시할 때 오늘 센 방문을 합계에서 뺌) + 로봇 판별 + 화면이 보일 때만 방문
import { describe, it, expect, vi } from 'vitest';
import { emptyAgg, cleanV, addVisit, cleanRetract, retract, markRetract, type VisitAgg } from '../workers/cron/src/visit-agg';
import { visitStart, logAdd, readLog, visitGate, kstDay, type VisitLog, type VisitSignal } from '../src/lib/visit';
import { isBotUA } from '../functions/_bot';
import { presenceUrl } from '../functions/_presence-url';
import { handleRetract } from '../functions/_retract';

const ref = (h: string) => (h.includes('naver') ? 'naver' : h.includes('google') ? 'google' : h ? 'other' : 'direct');
const T0 = Date.parse('2026-12-11T00:10:00Z'); // 09:10 KST
const DAY = kstDay(T0);
let n = 0;
const nid = () => (n++).toString(16).padStart(16, 'a');

/** 브라우저 한 대: 하루 동안 방문을 시작하고(5분 넘게 간격), 보낸 신호를 서버 합계에 더하면서 기록(wg:vlog)도 남긴다 */
function browse(agg: VisitAgg, times: number[], where: { k: 'home' | 'stock'; t?: string; r?: string }[], prev: Parameters<typeof visitStart>[0] = null) {
  let st = prev, log: VisitLog | null = null;
  for (const [i, at] of times.entries()) {
    const { st: s2, sig } = visitStart(st, at, where[i % where.length]);
    st = s2;
    if (!sig) continue;
    addVisit(agg, cleanV(sig)!, new Date(at + 9 * 3_600_000).getUTCHours(), false, ref);
    log = logAdd(log, at, nid, { v: sig });
  }
  return log!;
}
const strip = (a: VisitAgg) => { const { ex: _e, rx: _r, ...x } = a; return x; };

describe('소급 제외', () => {
  it('빠지는 값 = 그 브라우저가 보낸 값과 정확히 같다(방문자·방문·새 방문자·도달 2·5·10·7일·시간대·종류·종목·유입)', () => {
    const others = emptyAgg(DAY), all = emptyAgg(DAY);
    const other = (a: VisitAgg) => browse(a, [T0, T0 + 3_600_000, T0 + 7_200_000], [{ k: 'stock', t: 'NVDA', r: 'www.google.com' }, { k: 'home' }]);
    other(others); other(all);
    // 나: 오늘 11번 방문(2·5·10번째 도달 포함), 최근 7일 4일, 종목·홈 섞임, 네이버 유입
    const prev = { d: '2026-12-10', n: 3, days: ['2026-12-06', '2026-12-08', '2026-12-10'], f: '2026-11-01', ls: T0 - 86_400_000 };
    const times = Array.from({ length: 11 }, (_, i) => T0 + i * 40 * 60_000);
    const me = browse(all, times, [{ k: 'stock', t: 'SKHX', r: 'm.search.naver.com' }, { k: 'home' }, { k: 'stock', t: 'NVDA' }], prev);
    expect(me.v).toHaveLength(11);
    const body = cleanRetract(JSON.parse(JSON.stringify({ id: me.id, d: me.d, v: me.v, pr: [] })), DAY)!;
    const r = retract(all, body, ref);
    expect(r.n).toBe(11);
    expect(strip(r.agg)).toEqual(strip(others));
    expect(r.agg.ex).toBe(others.ex + 11);
    expect(r.agg.rx).toBe(11);
  });
  it('합계가 0 아래로 내려가지 않는다(이미 비었거나 일부만 남은 합계)', () => {
    const a = emptyAgg(DAY);
    const log = browse(emptyAgg(DAY), [T0, T0 + 600_000, T0 + 1_200_000], [{ k: 'stock', t: 'NVDA', r: 'naver.com' }]);
    const r = retract(a, cleanRetract({ id: log.id, d: log.d, v: log.v, pr: [] }, DAY)!, ref);
    expect(r.n).toBe(0);
    const nums = [r.agg.visits, r.agg.visitors, r.agg.newV, r.agg.meas, r.agg.r2, r.agg.r5, r.agg.r10, r.agg.d2, r.agg.d4, ...r.agg.hv, ...r.agg.hu, ...Object.values(r.agg.kinds), ...Object.values(r.agg.tick), ...Object.values(r.agg.refs)];
    expect(Math.min(0, ...nums)).toBe(0);
  });
  it('같은 브라우저(기록 id)의 같은 날 소급은 한 번만, 다음 날은 새로', () => {
    const a = markRetract(null, DAY, 'aaaaaaaaaaaaaaaa');
    expect(a.ok).toBe(true);
    const b = markRetract(a.ok ? a.next : null, DAY, 'aaaaaaaaaaaaaaaa');
    expect(b).toEqual({ ok: false, error: 'dup' });
    expect(markRetract(a.ok ? a.next : null, '2026-12-12', 'aaaaaaaaaaaaaaaa').ok).toBe(true);
  });
  it('값 검증: 날짜가 오늘이 아니면·id 형식·시(0~23)·범위 밖 값·측정 불가 신호·빈 기록은 거절', () => {
    const v = [{ f: 1, n: 1, d7: 1, nw: 0, k: 'home', h: 9 }];
    expect(cleanRetract({ id: 'aaaaaaaaaaaaaaaa', d: DAY, v, pr: [] }, DAY)).toBeTruthy();
    expect(cleanRetract({ id: 'aaaaaaaaaaaaaaaa', d: '2026-12-10', v, pr: [] }, DAY)).toBeNull();
    expect(cleanRetract({ id: 'x', d: DAY, v, pr: [] }, DAY)).toBeNull();
    expect(cleanRetract({ id: 'aaaaaaaaaaaaaaaa', d: DAY, v: [{ ...v[0], h: 24 }], pr: [] }, DAY)).toBeNull();
    expect(cleanRetract({ id: 'aaaaaaaaaaaaaaaa', d: DAY, v: [{ ...v[0], n: 9999 }], pr: [] }, DAY)).toBeNull();
    expect(cleanRetract({ id: 'aaaaaaaaaaaaaaaa', d: DAY, v: [{ ...v[0], u: 1 }], pr: [] }, DAY)).toBeNull();
    expect(cleanRetract({ id: 'aaaaaaaaaaaaaaaa', d: DAY, v: Array(201).fill(v[0]), pr: [] }, DAY)).toBeNull();
    expect(cleanRetract({ id: 'aaaaaaaaaaaaaaaa', d: DAY, v: [], pr: [] }, DAY)).toBeNull();
  });
  it('브라우저 기록: 하루치만(KST 자정이 지나면 버림), 소급한 날은 더 쌓지 않음', () => {
    const sig: VisitSignal = { f: 1, n: 1, d7: 1, nw: 1, k: 'home' };
    const l = logAdd(null, T0, nid, { v: sig, pr: 'naver.com' });
    expect(l).toMatchObject({ d: DAY, v: [{ ...sig, h: 9 }], pr: ['naver.com'] });
    expect(readLog(JSON.stringify(l), T0 + 3_600_000)).toEqual(l);
    expect(readLog(JSON.stringify(l), Date.parse('2026-12-11T15:00:00Z'))).toBeNull(); // 다음 날 00:00 KST
    expect(logAdd({ ...l, v: [], pr: [], x: 1 }, T0, nid, { v: sig }).v).toHaveLength(0);
  });
  it('공개 경로로 온 소급 신호는 받지 않는다: presence 연결은 늘 /presence로만, 관리 API는 Access 인증 없으면 404', async () => {
    const req = (h: Record<string, string>) => new Request('https://weekendgap.com/api/presence', { headers: h });
    expect(presenceUrl(req({}))).toBe('https://cron/presence');
    expect(presenceUrl(req({ cookie: 'wg_internal=1' }))).toBe('https://cron/presence?c=1');
    const fetch = vi.fn();
    const r = await handleRetract(new Request('https://weekendgap.com/admin/api/retract', { method: 'POST', headers: { origin: 'https://weekendgap.com' }, body: '{}' }), { CRON: { fetch } });
    expect(r.status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('로봇·화면이 보일 때만', () => {
  it('알려진 검색·미리보기 로봇 UA는 로봇, 사람 브라우저(앱 내 브라우저 포함)는 아님', () => {
    for (const ua of ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 (compatible; Yeti/1.1; +https://naver.me/spd)', 'facebookexternalhit/1.1', 'kakaotalk-scrap/1.0', 'Mozilla/5.0 (compatible; bingbot/2.0)', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0 Safari/537.36', 'Slackbot-LinkExpanding 1.0', 'TelegramBot (like TwitterBot)', 'WhatsApp/2.23.20.0'])
      expect(isBotUA(ua), ua).toBe(true);
    for (const ua of ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.0', 'Mozilla/5.0 (Linux; Android 14; SM-S928N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 NAVER(inapp; search; 2000; 12.10.2)', 'Mozilla/5.0 (Linux; Android 12; CUBOT P80) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15', '', null])
      expect(isBotUA(ua), String(ua)).toBe(false);
    const req = new Request('https://weekendgap.com/api/presence', { headers: { 'user-agent': 'Googlebot/2.1', cookie: 'wg_internal=1' } });
    expect(presenceUrl(req)).toBe('https://cron/presence?c=1&b=1');
  });
  it('화면이 보이지 않으면 방문으로 세지 않고, 처음 보일 때 "새로 연 페이지"로 센다', () => {
    let g = visitGate(false, true, false);
    expect(g).toEqual({ run: false, opened: false, deferred: true });
    g = visitGate(false, false, g.deferred); // 숨긴 채 다시
    expect(g.run).toBe(false);
    g = visitGate(true, false, g.deferred);
    expect(g).toEqual({ run: true, opened: true, deferred: false });
    expect(visitGate(true, false, false)).toEqual({ run: true, opened: false, deferred: false });
  });
});

import { countAtts, applyMsg } from '../workers/cron/src/presence-count';
describe('로봇 연결 세기', () => {
  it('로봇은 실제 접속자·페이지 순위에서 빠지고 bot으로만, 내부 표시가 같이 있으면 내부', () => {
    const bot = applyMsg({ p: null, b: 1 }, { p: '/ko', i: 0 });
    expect(bot.b).toBe(1);
    const c = countAtts([{ p: '/ko' }, bot, { p: '/ko', b: 1, c: 1 }]);
    expect(c).toEqual({ real: 1, internal: 1, bot: 1, top: [['/ko', 1]] });
  });
});
