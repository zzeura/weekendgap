// 실시간 접속 세기 Durable Object(SQLite 기반, 무료 플랜 호환). 인스턴스 하나('global')가 사이트 전체 연결을 받는다.
// - WebSocket Hibernation API: 연결을 붙잡고 있어도 메시지가 없을 때는 잠들어 과금 시간이 거의 없다. 연결 수 = 지금 접속 중.
// - 소켓마다 지금 경로와 내부 여부만 붙여 둔다(serializeAttachment, presence-count.ts): 연결 때 wg_internal 쿠키(c, Pages Function이 ?c=1로만 넘김)
//   + 매 메시지의 i(h, 최신 값으로 바로 재분류). 둘 중 하나라도 내부면 내부. IP·식별자는 받지도 저장하지도 않는다.
// - 지금 접속·오늘 최고·페이지·유입·5분 기록은 실제 접속자(내부 제외) 기준. 내부 수는 따로(internal).
// - 오늘 최고는 분류가 끝난 뒤(메시지를 받을 때) 잰다: 연결 직후 아직 내부 여부를 모르는 순간을 세지 않게
// - 오늘(KST) 최고 동시 접속·유입 경로 집계는 DO 저장소(SQLite)에. 유입은 탭의 첫 연결 때 브라우저가 보낸 referrer 호스트로만 분류하고 호스트는 버린다.
// - 5분마다 cron(scheduled)이 /tick을 불러 D1 presence_5m에 1행(하루 288행). 14일 지난 행은 cron이 지운다.
// - 로봇: 연결 때 Pages Function이 User-Agent로 알려진 검색·미리보기 로봇이라 판별하면 ?b=1(UA는 넘기지도 저장하지도 않음) → 제외된 접속(bot)으로만
// - /usage(POST): 이용 패턴(Pages Function /api/usage가 내부·로봇을 거르고 검증한 숫자만, 서비스 바인딩으로). 오늘 방문 합계의 u에 더한다
// - /retract(POST): 관리 화면 소급 제외(/admin/api/retract, Access 검증 뒤 서비스 바인딩으로만). 같은 기록 id는 그날 한 번만(그날 id 목록만 보관, 다음 날 버림)
// - /stats: 관리 화면(/admin/api/live, Cloudflare Access로 잠금)이 서비스 바인딩으로만 부른다. 이 Worker는 공개 주소가 없다(workers_dev = false).
import { DurableObject } from 'cloudflare:workers';
import { applyMsg, countAtts, isInt, isBot, type Att } from './presence-count';
import { emptyAgg, cleanV, addVisit, cleanRetract, retract, markRetract, type VisitAgg } from './visit-agg';
import { cleanU, addU } from '../../../src/lib/usage';

interface Env { DB: D1Database }

export const REF_KEYS = ['blind', 'google', 'naver', 'kakao', 'direct', 'other'] as const;
type Ref = (typeof REF_KEYS)[number];

/** referrer 호스트 → 유입 경로(블라인드·구글·네이버·카카오·직접·기타) */
export function refOf(host: string): Ref {
  const h = host.toLowerCase();
  if (!h) return 'direct';
  if (h.includes('teamblind') || h === 'blind.com' || h.endsWith('.blind.com')) return 'blind';
  if (/(^|\.)google\./.test(h) || h.endsWith('.googleapis.com')) return 'google';
  if (h === 'naver.com' || h.endsWith('.naver.com') || h === 'naver.me') return 'naver';
  if (h.includes('kakao') || h.endsWith('.daum.net') || h === 'daum.net') return 'kakao';
  return 'other';
}

const kstDay = (now: number) => new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);

export class Presence extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS st (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
  }

  private getSt<T>(k: string, d: T): T {
    const r = this.ctx.storage.sql.exec<{ v: string }>('SELECT v FROM st WHERE k = ?', k).toArray()[0];
    try { return r ? (JSON.parse(r.v) as T) : d; } catch { return d; }
  }
  private setSt(k: string, v: unknown) {
    this.ctx.storage.sql.exec('INSERT INTO st (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v));
  }
  /** 오늘 값(날짜가 바뀌면 새로) */
  private today(now: number) {
    const day = kstDay(now);
    const peak = this.getSt<{ day: string; n: number; ts: number }>('peak', { day, n: 0, ts: now });
    const refs = this.getSt<{ day: string; c: Partial<Record<Ref, number>> }>('refs', { day, c: {} });
    return { day, peak: peak.day === day ? peak : { day, n: 0, ts: now }, refs: refs.day === day ? refs : { day, c: {} } };
  }
  /** 오늘 방문 합계(날짜가 바뀌면 새로). 어제 값은 날짜가 바뀌기 전 마지막 /tick이 D1에 써 둔다 */
  private visits(now: number): VisitAgg {
    const day = kstDay(now);
    const v = this.getSt<VisitAgg | null>('visits', null);
    return v && v.day === day ? v : emptyAgg(day);
  }
  private counts() { return countAtts(this.ctx.getWebSockets().map((s) => s.deserializeAttachment() as Att | null)); }
  private bumpPeak(now: number) {
    const n = this.counts().real;
    const t = this.today(now);
    if (n > t.peak.n) this.setSt('peak', { day: t.day, n, ts: now }); // 새 최고일 때만 쓴다
  }

  private snapshot(now: number) {
    const c = this.counts();
    const t = this.today(now);
    return { now: c.real, internal: c.internal, bot: c.bot, top: c.top, peak: { n: t.peak.n, ts: t.peak.ts }, refs: t.refs.c, day: t.day, visits: this.visits(now) };
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const now = Date.now();
    if (url.pathname === '/presence') {
      if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('expected websocket', { status: 426 });
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      const c = url.searchParams.get('c') === '1' || url.searchParams.get('i') === '1', b = url.searchParams.get('b') === '1';
      pair[1].serializeAttachment({ p: null, ...(c ? { c: 1 as const } : {}), ...(b ? { b: 1 as const } : {}) } satisfies Att);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (url.pathname === '/stats') return Response.json(this.snapshot(now));
    if (url.pathname === '/retract' && req.method === 'POST') return this.retract(req, now);
    if (url.pathname === '/usage' && req.method === 'POST') {
      const body = await req.text().catch(() => '');
      let x: unknown = null;
      if (body.length <= 4096) try { x = JSON.parse(body); } catch { /* 아래에서 거절 */ }
      const u = cleanU(x); // 종목 목록 확인은 Pages Function이 했다
      if (!u) return Response.json({ ok: false, error: 'bad' }, { status: 400 });
      const agg = this.visits(now);
      agg.u = addU(agg.u, u);
      this.setSt('visits', agg);
      return Response.json({ ok: true });
    }
    if (url.pathname === '/tick') {
      const s = this.snapshot(now);
      await this.env.DB.prepare('INSERT OR REPLACE INTO presence_5m (ts, n, top, refs, peak, peak_ts, internal) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(Math.floor(now / 300_000) * 300_000, s.now, JSON.stringify(s.top), JSON.stringify(s.refs), s.peak.n, s.peak.ts, s.internal).run();
      // 방문 합계: 오늘 행을 덮어쓴다(5분마다). 날짜가 바뀐 직후엔 저장소의 어제 합계를 마지막으로 한 번 더 쓴다
      const prevV = this.getSt<VisitAgg | null>('visits', null);
      if (prevV && prevV.day !== s.visits.day) await this.env.DB.prepare('INSERT OR REPLACE INTO visit_daily (date, data, ts) VALUES (?, ?, ?)').bind(prevV.day, JSON.stringify(prevV), now).run().catch(() => {});
      await this.env.DB.prepare('INSERT OR REPLACE INTO visit_daily (date, data, ts) VALUES (?, ?, ?)').bind(s.visits.day, JSON.stringify(s.visits), now).run().catch(() => {});
      return Response.json({ ok: true, n: s.now, internal: s.internal });
    }
    return new Response('Not found', { status: 404 });
  }

  /** 소급 제외: 검증 → 그날 같은 id면 거절(409) → 방문 합계·실시간 유입에서 뺀다. 응답 { ok, n(뺀 방문), pr(뺀 유입) } */
  private async retract(req: Request, now: number): Promise<Response> {
    const day = kstDay(now);
    const body = await req.text().catch(() => '');
    let x: unknown = null;
    if (body.length <= 64_000) try { x = JSON.parse(body); } catch { /* 아래에서 거절 */ }
    const b = cleanRetract(x, day);
    if (!b) return Response.json({ ok: false, error: 'bad' }, { status: 400 });
    const mk = markRetract(this.getSt<{ day: string; ids: string[] } | null>('retr', null), day, b.id);
    if (!mk.ok) return Response.json({ ok: false, error: mk.error }, { status: mk.error === 'dup' ? 409 : 429 });
    const r = retract(this.visits(now), b, refOf);
    this.setSt('visits', r.agg);
    const t = this.today(now);
    let pr = 0;
    for (const h of b.pr) { const k = refOf(h.slice(0, 80)); if ((t.refs.c[k] ?? 0) > 0) { t.refs.c[k]!--; pr++; } }
    if (pr) this.setSt('refs', t.refs);
    this.setSt('retr', mk.next);
    return Response.json({ ok: true, n: r.n, pr });
  }

  async webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer) {
    if (typeof msg !== 'string' || msg.length > 400) return;
    let m: { p?: unknown; r?: unknown; i?: unknown; v?: unknown };
    try { m = JSON.parse(msg); } catch { return; }
    const a = applyMsg(ws.deserializeAttachment() as Att | null, m);
    ws.serializeAttachment(a);
    const internal = isInt(a), bot = isBot(a);
    if (!internal && !bot) this.bumpPeak(Date.now());
    // 방문 신호: 한 연결에서 5분에 1회까지(attachment vt = 마지막 방문 신호 시각). 값 범위를 검증하고 합계만 더한다
    if (m.v !== undefined) {
      const now = Date.now(), v = cleanV(m.v);
      if (v && !(a.vt && now - a.vt < 300_000)) {
        a.vt = now;
        ws.serializeAttachment(a);
        const agg = this.visits(now);
        const hour = new Date(now + 9 * 3_600_000).getUTCHours();
        if (bot) { agg.bot = (agg.bot ?? 0) + 1; this.setSt('visits', agg); } else this.setSt('visits', addVisit(agg, v, hour, internal, refOf));
      }
    }
    // 유입: 탭의 첫 연결에서만 r이 온다(브라우저 sessionStorage로 1회). 호스트는 분류만 하고 버린다. 내부 접속은 세지 않는다
    if (typeof m.r === 'string' && !internal && !bot) {
      const now = Date.now();
      const t = this.today(now);
      const k = refOf(m.r.slice(0, 80));
      t.refs.c[k] = (t.refs.c[k] ?? 0) + 1;
      this.setSt('refs', t.refs);
    }
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try { ws.close(code >= 1000 && code < 5000 && code !== 1005 && code !== 1006 && code !== 1015 ? code : 1000); } catch { /* 이미 닫힘 */ }
  }
  async webSocketError(ws: WebSocket) {
    try { ws.close(1011); } catch { /* 이미 닫힘 */ }
  }
}
