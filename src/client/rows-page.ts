// 종목 목록 페이지 공용 초기화(/stocks 전체 종목, /us·/kr 시장 묶음). 목록 행 구독은 rows.ts startRows 그대로(화면 근처 행만),
// 기준가 추정은 wl-base.ts 그대로 호출만 한다. root = 목록을 감싼 요소 id(onPage 이름과 같음)
import { onPage, bag } from './page';
import { readHv, startRows } from './rows';

export function initRowsPage(root: string) {
  onPage(root, () => {
    const b = bag();
    const hv = readHv()!;
    const sel = `#${root} .row[data-t]`;
    const r = startRows(hv, () => document.querySelectorAll<HTMLElement>(sel));
    b.add(r.dispose);
    let gone = false;
    b.add(() => { gone = true; });
    // 기준가가 없는 행(서버 값·이 브라우저 캐시 없음, 또는 서버 대체 기준가뿐)은 화면에 실제로 보이는 행만 이 브라우저가 계산한다.
    // 관심종목 행과 같은 함수·규칙(src/client/wl-base.ts): 가벼운 1분봉 1회, 순차·300ms 간격, 페이지 방문당 최대 30개,
    // 첫 실시간 가격 표시 뒤 유휴 시간에 시작, Binance 차단 상태면 시도 안 함. 결과는 캐시·서버 제출(크라우드 확정)
    const vis = new Set<string>();
    const io = new IntersectionObserver((es) => {
      for (const e of es) { const t = (e.target as HTMLElement).dataset.t!; if (e.isIntersecting) vis.add(t); else vis.delete(t); }
      clearTimeout(kt);
      kt = window.setTimeout(() => est?.kick(), 400); // 스크롤이 멈춘 뒤
    });
    let kt = 0;
    let est: { kick(): void } | null = null;
    document.querySelectorAll<HTMLElement>(sel).forEach((el) => io.observe(el));
    b.add(() => { io.disconnect(); clearTimeout(kt); });
    const idle = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 2500 }) : setTimeout(f, 800));
    const start = () => idle(() => {
      if (gone || est) return;
      import('./wl-base').then((m) => {
        if (gone) return;
        est = m.startWlBase(hv.q, () => [...vis].filter((t) => r.needsEst(t)), r, () => !gone, { maxTotal: 30 });
      });
    });
    Promise.all([r.ready, r.firstShown]).then(start);
    // 페이지를 연 채로 정규장이 마감되면 새 마감 기준으로 다시(상한은 방문당 그대로)
    b.add(r.onClose(() => est?.kick()));
    return () => b.dispose();
  });
}
