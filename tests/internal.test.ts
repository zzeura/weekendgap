import { describe, expect, it } from 'vitest';
import { applyInternalParam, isInternal, INTERNAL_LS } from '../src/lib/internal';
import { countAtts } from '../workers/cron/src/presence-count';

function env() {
  const cookies: string[] = [];
  const m = new Map<string, string>();
  return { cookies, m, e: { setCookie: (c: string) => { cookies.push(c); }, ls: { setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } } } };
}

describe('?wg_internal', () => {
  it('=1이면 쿠키(1년·Path=/·Lax·Secure)와 localStorage를 저장하고 쿼리만 지운다', () => {
    const x = env();
    expect(applyInternalParam('https://weekendgap.com/ko/stock/IONQ?wg_internal=1&a=b#c', x.e)).toBe('/ko/stock/IONQ?a=b#c');
    expect(x.cookies).toEqual(['wg_internal=1; Max-Age=31536000; Path=/; SameSite=Lax; Secure']);
    expect(x.m.get(INTERNAL_LS)).toBe('1');
    expect(isInternal('a=1; wg_internal=1', null)).toBe(true);
    expect(isInternal('', '1')).toBe(true);
  });
  it('=0이면 둘 다 해제', () => {
    const x = env();
    applyInternalParam('https://weekendgap.com/?wg_internal=1', x.e);
    expect(applyInternalParam('https://weekendgap.com/?wg_internal=0', x.e)).toBe('/');
    expect(x.cookies[1]).toMatch(/^wg_internal=; Max-Age=0; Path=\//);
    expect(x.m.has(INTERNAL_LS)).toBe(false);
    expect(isInternal('wg_internal=0; other=1', null)).toBe(false);
  });
  it('쿼리가 없으면 아무것도 안 한다', () => {
    const x = env();
    expect(applyInternalParam('https://weekendgap.com/ko?wg_internal_x=1', x.e)).toBeNull();
    expect(x.cookies).toEqual([]);
  });
});

describe('접속 세기: 내부 접속 분리', () => {
  it('내부 하트비트는 실제 접속자·페이지 순위에 안 잡히고 내부 수에만 잡힌다', () => {
    const c = countAtts([{ p: '/ko' }, { p: '/ko', i: 1 }, { p: '/ko/stock/IONQ', i: 1 }, { p: null }]);
    expect(c.real).toBe(2);
    expect(c.internal).toBe(2);
    expect(c.top).toEqual([['/ko', 1]]);
  });
  it('내부만 있으면 실제 0명', () => {
    expect(countAtts([{ p: '/ko', i: 1 }])).toEqual({ real: 0, internal: 1, bot: 0, top: [] });
  });
});

// ── 실제 흐름: 첫 페이지(<head> 인라인) → 접속 세기 소켓 → 사이트 내 이동 → 해제
import { vi, beforeAll } from 'vitest';
import { INTERNAL_HEAD_JS } from '../src/lib/internal';
import { applyMsg, type Att } from '../workers/cron/src/presence-count';
import { rootRedirect } from '../functions/_root';

const store = new Map<string, string>();
let cookie = '';
const loc = { href: '', search: '', pathname: '/ko', hash: '', host: 'weekendgap.com', hostname: 'weekendgap.com', protocol: 'https:' };
const hist = { state: null, replaceState: (_s: unknown, _t: string, u: string) => { const x = new URL(u, 'https://weekendgap.com'); go(x.href); } };
function go(href: string) { const u = new URL(href); Object.assign(loc, { href: u.href, search: u.search, pathname: u.pathname, hash: u.hash }); }
const hs = new Map<string, ((ev?: any) => void)[]>();
const fire = (e: string, ev?: any) => (hs.get(e) ?? []).forEach((f) => f(ev));
const root = { dataset: {} as Record<string, string> };
const socks: FakeWs[] = [];
class FakeWs {
  static OPEN = 1;
  readyState = 0; sent: any[] = []; onopen: any = null; onclose: any = null; onerror: any = null; closed = false;
  att: Att | null; // 서버(DO) 쪽 attachment를 같이 흉내: 연결 때 쿠키(c)
  constructor(public url: string) { socks.push(this); this.att = /(?:^|;\s*)wg_internal=1(?:;|$)/.test(cookie) ? { p: null, c: 1 } : { p: null }; }
  open() { this.readyState = 1; this.onopen?.(); }
  send(s: string) { const m = JSON.parse(s); this.sent.push(m); this.att = applyMsg(this.att, m); }
  close() { this.closed = true; this.readyState = 3; }
}
const live = () => socks.filter((s) => !s.closed);
const counts = () => countAtts(live().map((s) => s.att));

beforeAll(() => {
  vi.stubGlobal('location', loc);
  vi.stubGlobal('history', hist);
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  vi.stubGlobal('sessionStorage', { getItem: () => '1', setItem: () => {} });
  vi.stubGlobal('addEventListener', (e: string, f: (ev: any) => void) => { hs.set('w:' + e, [...(hs.get('w:' + e) ?? []), f]); });
  const doc = { hidden: false, visibilityState: 'visible', referrer: '', documentElement: root, addEventListener: (e: string, f: () => void) => { hs.set(e, [...(hs.get(e) ?? []), f]); } };
  Object.defineProperty(doc, 'cookie', {
    get: () => cookie,
    set: (c: string) => { const [kv, ...attrs] = c.split(';'); const del = attrs.some((a) => /max-age=0/i.test(a.trim())); cookie = del ? '' : kv.trim(); },
  });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('WebSocket', FakeWs);
  vi.stubGlobal('window', { WebSocket: FakeWs, setTimeout, clearTimeout, setInterval, clearInterval });
});

describe('내부 표시 흐름', () => {
  it('루트(/) 리다이렉트가 ?wg_internal=1을 버리지 않는다(아이폰에서 집계되던 원인)', async () => {
    const r = rootRedirect(new Request('https://weekendgap.com/?wg_internal=1', { headers: { 'accept-language': 'ko-KR' } }));
    expect(r.headers.get('location')).toBe('https://weekendgap.com/ko?wg_internal=1');
  });

  it('?wg_internal=1로 진입한 첫 페이지부터 내부로 집계', async () => {
    go('https://weekendgap.com/ko?wg_internal=1');
    new Function(INTERNAL_HEAD_JS)(); // <head> 맨 앞(어떤 연결보다 먼저)
    expect(loc.search).toBe('');
    expect(store.get('wg:internal')).toBe('1');
    expect(cookie).toBe('wg_internal=1');
    const { startPresence } = await import('../src/client/presence');
    startPresence();
    socks[0].open();
    expect(socks[0].sent[0]).toMatchObject({ p: '/ko', i: 1 });
    expect(counts()).toMatchObject({ real: 0, internal: 1 });
  });

  it('사이트 내 이동(ClientRouter) 뒤에도 같은 소켓으로 내부 유지', () => {
    go('https://weekendgap.com/ko/stock/IONQ');
    fire('astro:page-load');
    expect(live()).toHaveLength(1);
    expect(socks[0].sent.at(-1)).toEqual({ p: '/ko/stock/IONQ', i: 1 });
    expect(counts()).toMatchObject({ real: 0, internal: 1, top: [] });
  });

  it('쿠키만 남아도(localStorage 삭제) 서버가 쿠키로 내부 유지', () => {
    store.delete('wg:internal');
    go('https://weekendgap.com/ko/stock/SMSN');
    fire('astro:page-load');
    expect(socks[0].sent.at(-1)).toMatchObject({ i: 1 });
    expect(counts()).toMatchObject({ real: 0, internal: 1 });
    store.set('wg:internal', '1');
  });

  it('해제(=0) 후 다음 하트비트부터 실제 접속자로 재분류', () => {
    go('https://weekendgap.com/ko?wg_internal=0');
    new Function(INTERNAL_HEAD_JS)();
    expect(store.has('wg:internal')).toBe(false);
    expect(cookie).toBe('');
    fire('astro:page-load');
    expect(socks[0].closed).toBe(true); // 쿠키 값을 서버가 새로 읽도록 다시 연결
    socks[1].open();
    expect(socks[1].sent[0]).toMatchObject({ p: '/ko', i: 0 });
    expect(counts()).toEqual({ real: 1, internal: 0, bot: 0, top: [['/ko', 1]] });
  });

  it('서버: 최신 하트비트 값으로 바로 재분류(쿠키 없는 연결)', () => {
    let a = applyMsg({ p: null }, { p: '/ko', i: 1 });
    expect(countAtts([a]).internal).toBe(1);
    a = applyMsg(a, { p: '/ko/stocks' }); // i 없는 메시지는 직전 값 유지
    expect(countAtts([a]).internal).toBe(1);
    a = applyMsg(a, { p: '/ko', i: 0 });
    expect(countAtts([a])).toMatchObject({ real: 1, internal: 0 });
    expect(countAtts([applyMsg({ p: null, c: 1 }, { p: '/ko', i: 0 })]).internal).toBe(1); // 쿠키가 있으면 내부(둘 중 하나)
  });
});

describe('탭 복귀·bfcache 복원(아이폰 Safari)', () => {
  it('pageshow persisted: 푸터 표시 다시 그리고, 몰래 닫힌 소켓은 다시 연결해 첫 하트비트부터 내부', async () => {
    go('https://weekendgap.com/ko?wg_internal=1');
    new Function(INTERNAL_HEAD_JS)();
    const { watchInternalMark } = await import('../src/client/internal-mark');
    watchInternalMark();
    expect(root.dataset.wgi).toBe('1');
    delete root.dataset.wgi; // 복원 뒤 표시가 사라진 상태
    const cur = live().at(-1)!;
    cur.readyState = 3; cur.closed = true; // Safari: onclose 없이 닫힘(서버에서도 끊김)
    const n = socks.length;
    fire('w:pageshow', { persisted: true });
    expect(root.dataset.wgi).toBe('1');
    expect(socks.length).toBe(n + 1);
    socks[n].open();
    expect(socks[n].sent[0]).toMatchObject({ i: 1 });
  });

  it('localStorage 없이 쿠키만 있어도 내부(푸터·하트비트)', () => {
    store.delete('wg:internal');
    expect(cookie).toBe('wg_internal=1');
    delete root.dataset.wgi;
    fire('visibilitychange');
    expect(root.dataset.wgi).toBe('1');
    go('https://weekendgap.com/ko/stock/IONQ');
    fire('astro:page-load');
    expect(live().at(-1)!.sent.at(-1)).toMatchObject({ p: '/ko/stock/IONQ', i: 1 });
    expect(counts()).toMatchObject({ real: 0, internal: 1 });
  });
});

describe('방문 신호(presence 연결에 실어 보냄)', () => {
  it('페이지를 열면 첫 연결로 방문 신호를 한 번 보내고(새 요청 없음), 사이트 안 이동에는 보내지 않는다', () => {
    const vs = socks[0].sent.filter((m) => m.v);
    expect(vs).toHaveLength(1);
    expect(vs[0].v).toMatchObject({ f: 1, n: 1, d7: 1, nw: 1, k: 'home' });
    expect(vs[0].i).toBe(1); // 내부 브라우저 → 서버는 합계에서 빼고 "제외된 방문"만 센다
    expect(socks.flatMap((s) => s.sent).filter((m) => m.v)).toHaveLength(1);
    expect(JSON.parse(store.get('wg:vs')!)).toMatchObject({ n: 1 });
    expect(store.get('wg:vlog')).toBeUndefined(); // 내부로 보낸 방문은 소급 기록에 남기지 않는다
  });
});
