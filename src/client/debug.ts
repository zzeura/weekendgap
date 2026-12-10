// 진단 패널(?debug=1일 때만 동적 import, 평소 번들에 포함되지 않음).
// 화면 오른쪽 아래 작은 패널: 사용 환율·출처, 기준가 출처(확정/서버/추정), 마지막 체결 시각, 대표가 스트림, Binance 마크가(대표가 아님), 연결 스트림·구독 수. 1초마다 갱신.
import { debugState, debugStreams, debugGaps, debugMark, get, debugSrc } from './store';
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

/** 대표가 종류와 Binance 마크가(진단용, 화면 대표가에는 쓰지 않음) */
function headLines(head?: string): string[] {
  if (!head) return [];
  const i = head.indexOf(':'), ex = head.slice(0, i), sym = head.slice(i + 1);
  const v = get(sym), mk = ex === 'bn' ? debugMark(sym) : null;
  return [`대표가 ${v ? `${v.px} · ${v.kind}` : '—'}${mk !== null ? ` · 마크 ${mk}${v ? ` (${((v.px / mk - 1) * 100).toFixed(3)}%)` : ''}` : ''}`];
}

export function startDebug(info: () => DebugInfo): () => void {
  const box = document.createElement('pre');
  box.className = 'dbg';
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:99;margin:0;max-width:300px;padding:8px 10px;font:11px/1.45 ui-monospace,Menlo,monospace;'
    + 'background:var(--card);color:var(--tx);border:1px solid var(--line);border-radius:8px;opacity:.95;white-space:pre-wrap;pointer-events:none';
  document.body.appendChild(box);
  const draw = () => {
    const x = info();
    const lines = [
      `환율 ${x.fx ? `${x.fx.rate} · ${fxSourceName(x.fx.src, 'ko')} · ${x.fx.ts ? kst(x.fx.ts) : x.fx.date}` : '—'}`,
      `기준가 ${x.base ? `${x.base.px} · ${SRC[x.base.src]} · 마감 ${kst(x.base.closeTs)}` : '— (없음)'}`,
      `마지막 체결 ${x.lastAt ? kst(x.lastAt) : '—'}${x.head ? ` · ${x.head}` : ''}`,
      ...headLines(x.head),
      ...debugState().map((s) => `${s.key} ${s.open ? '연결' : '끊김'} · 구독 ${s.subs}`),
      ...debugStreams().map((x) => `${x.k} ${x.n}건 · ${kst(x.last)}`),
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

/** 목록 행(?debug=1): 가격 출처(REST·mini·trade·HL)·받은 시각(KST)·심볼을 작게. 값이 없으면 "없음" */
export function dbgRow(els: NodeListOf<HTMLElement>, v: { ex: 'hl' | 'bn'; sym: string }) {
  const s = debugSrc(v.sym);
  const src = !s ? '없음' : v.ex === 'hl' ? 'HL' : s.kind === 'rest' ? 'REST' : s.kind === 'ticker' ? 'mini' : s.kind;
  const txt = `${src} ${s ? new Date(s.at + 9 * 3_600_000).toISOString().slice(11, 19) : ''}${s && !s.ok ? ' 무효' : ''} · ${v.sym}`;
  els.forEach((row) => {
    let x = row.querySelector<HTMLElement>('.wg-dbg');
    if (!x) { x = document.createElement('small'); x.className = 'wg-dbg'; x.style.cssText = 'display:block;font-size:9px;opacity:.7;white-space:nowrap'; (row.querySelector('.wr-p') ?? row).appendChild(x); }
    if (x.textContent !== txt) x.textContent = txt;
  });
}
