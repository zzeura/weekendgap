// 진단 패널(?debug=1일 때만 동적 import, 평소 번들에 포함되지 않음).
// 화면 오른쪽 아래 작은 패널: 사용 환율·출처, 기준가 출처(확정/서버/추정), 마지막 체결 시각, 대표가 스트림, 소켓별 구독 중인 스트림 목록(수신 건수, 0건 포함). 1초마다 갱신.
import { debugState, dbg, get, debugSrc } from './store';
import { debugGaps } from './gap-watch';
import { fxSourceName, type FxInfo } from '../lib/fx';
import { every } from './clock';

export interface DebugInfo {
  fx: FxInfo | null;
  base: { px: number; src: 'official' | 'server' | 'own'; closeTs: number } | null;
  lastAt: number;
  head?: string;
  /** 종목 상세 최근 체결 REST(seed24.ts restDiag) */
  rest?: { sym: string; st: string; n: number; used: number };
}

const kst = (t: number) => {
  const d = new Date(t + 9 * 3_600_000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${[d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()].map((x) => String(x).padStart(2, '0')).join(':')}`;
};
const SRC: Record<string, string> = { official: '확정(공식 종가)', server: '서버(임시·크라우드)', own: '추정(이 브라우저)' };

/** 대표가 값·종류 */
function headLines(head?: string): string[] {
  if (!head) return [];
  const v = get(head.slice(head.indexOf(':') + 1));
  return [`대표가 ${v ? `${v.px} · ${v.kind}` : '—'}`];
}

// Binance /market 스트림별 수신 건수·마지막 수신 시각(패널을 연 뒤부터 센다)
const streamN = new Map<string, { n: number; last: number }>();
dbg.msg = (k) => { const x = streamN.get(k); if (x) { x.n++; x.last = Date.now(); } else streamN.set(k, { n: 1, last: Date.now() }); };

// 구독 목록: 소켓별로 지금 거래소에 구독을 보낸 스트림(받은 메시지가 0건이어도 보인다 → 미구독과 무체결을 구분).
// 심볼마다 한 줄 "nvdausdt 체결37 mini16"(받은 건수, 패널을 연 뒤부터). 체결 구독 심볼을 먼저. 구독이 아닌데 받은 적 있는 스트림은 따로
const AB: Record<string, string> = { aggTrade: '체결', miniTicker: 'mini', ticker: '티커', bookTicker: '호가' };
function subLines(): string[] {
  const out: string[] = [], on = new Set<string>();
  for (const s of debugState()) {
    out.push(`${s.key} ${s.open ? '연결' : '끊김'} · 구독 ${s.subs}${s.open ? ` · 보냄 ${s.list.length}` : ''}`);
    if (!s.open) continue;
    const by = new Map<string, string[]>();
    for (const k of s.list) {
      on.add(k);
      const i = k.indexOf(s.key === 'hl' ? '|' : '@'), [sym, ty] = s.key === 'hl' ? [k.slice(i + 1), k.slice(0, i)] : [k.slice(0, i), k.slice(i + 1)];
      by.set(sym, [...(by.get(sym) ?? []), `${AB[ty] ?? ty}${s.key === 'hl' ? '' : streamN.get(k)?.n ?? 0}`]);
    }
    const xs = [...by].sort((a, z) => +z[1].some((y) => y.startsWith('체결')) - +a[1].some((y) => y.startsWith('체결')));
    for (const [sym, ty] of xs) out.push(`  ${sym} ${ty.join(' ')}`);
  }
  const off = [...streamN].filter(([k]) => !on.has(k));
  if (off.length) out.push(`구독 아님(받은 적 있음) ${off.map(([k, x]) => `${k} ${x.n}`).join(', ')}`);
  return out;
}

export function startDebug(info: () => DebugInfo): () => void {
  const box = document.createElement('pre');
  box.className = 'dbg';
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:99;margin:0;max-width:300px;padding:8px 10px;font:11px/1.45 ui-monospace,Menlo,monospace;'
    + 'background:var(--card);color:var(--tx);border:1px solid var(--line);border-radius:8px;opacity:.95;white-space:pre-wrap;pointer-events:none;max-height:70vh;overflow:hidden';
  document.body.appendChild(box);
  const draw = () => {
    const x = info();
    const lines = [
      `환율 ${x.fx ? `${x.fx.rate} · ${fxSourceName(x.fx.src, 'ko')} · ${x.fx.ts ? kst(x.fx.ts) : x.fx.date}` : '—'}`,
      `기준가 ${x.base ? `${x.base.px} · ${SRC[x.base.src]} · 마감 ${kst(x.base.closeTs)}` : '— (없음)'}`,
      `마지막 체결 ${x.lastAt ? kst(x.lastAt) : '—'}${x.head ? ` · ${x.head}` : ''}`,
      ...headLines(x.head),
      ...subLines(),
      `체결 감시 재구독 ${debugGaps().resub} · REST 보정 ${debugGaps().rest}`,
      ...(x.rest ? [`최근 체결 REST: ${x.rest.st} · 받은 ${x.rest.n}건 · 카드에 ${x.rest.used}건${x.rest.sym ? ` · ${x.rest.sym}` : ''}`] : []),
    ];
    const t = lines.join('\n');
    if (box.textContent !== t) box.textContent = t;
  };
  draw();
  const stop = every(1000, draw);
  return () => { stop(); box.remove(); };
}

/** 목록 행(?debug=1): 가격 출처(REST·mini·trade·HL)·받은 시각(KST)·심볼을 작게. 값이 없으면 "없음"
 *  els에는 같은 종목의 스파크라인 칸(.wsp[data-t])도 섞여 온다: 행에만 붙이고, 찾을 때도 그 행의 가격 칸 바로 아래 것만 본다
 *  (예전엔 row.querySelector가 문서 순서상 앞선 스파크라인 칸의 표시를 먼저 찾아 그것만 고치고, 보이는 가격 칸 표시는 첫 값("없음")에 멈췄다) */
export function dbgRow(els: NodeListOf<HTMLElement>, v: { ex: 'hl' | 'bn'; sym: string }) {
  const s = debugSrc(v.sym);
  const src = !s ? '없음' : v.ex === 'hl' ? 'HL' : s.kind === 'rest' ? 'REST' : s.kind === 'ticker' ? 'mini' : s.kind;
  const txt = `${src} ${s ? new Date(s.at + 9 * 3_600_000).toISOString().slice(11, 19) : ''}${s && !s.ok ? ' 무효' : ''} · ${v.sym}`;
  els.forEach((row) => {
    if (row.classList.contains('wsp')) return;
    const box = row.querySelector('.wr-p') ?? row;
    let x = box.querySelector<HTMLElement>(':scope > .wg-dbg');
    if (!x) { x = document.createElement('small'); x.className = 'wg-dbg'; x.style.cssText = 'display:block;font-size:9px;opacity:.7;white-space:nowrap'; box.appendChild(x); }
    if (x.textContent !== txt) x.textContent = txt;
  });
}
