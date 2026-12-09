// 종목 상세·선물 없는 종목 페이지 상단 첫 줄(규칙은 src/lib/feed-line.ts)
//  왼쪽 = 실시간 출처 "● {거래소} 선물 · HH:MM:SS 체결", 오른쪽 = $/원 토글(항상 보임).
//  주식시장 상태(정규장·장 마감 등)는 여기 두지 않는다 → "거래 시간" 카드·홈 상태 줄에서.
//  점(#sdl): 새 체결마다 0.4초 반짝(CSS .fl, reduced-motion이면 생략), 체결 전·10분 경과면 회색
import { feedLine, fitHide } from '../lib/feed-line';

const $ = (id: string) => document.getElementById(id);

/** 한 줄에 안 들어가면 "체결" → "선물" 순서로 숨긴다 */
export function stlFit() {
  const l = $('stll'), w = $('btw'), f = $('svf');
  if (!l) return;
  const show = (h: { traded: boolean; fut: boolean }) => { if (w) w.hidden = h.traded; if (f) f.hidden = h.fut; };
  const hasTime = !$('btm')?.hidden;
  show(fitHide(hasTime, (h) => { show(h); return l.scrollWidth > l.clientWidth + 0.5; }));
}

/** 마지막 체결 시각 표시. set(tt)은 값이 바뀔 때마다, age()는 분마다 */
export function tradeClock(lang: 'ko' | 'en' = 'ko') {
  let lastAt = 0;
  const age = () => {
    const l = feedLine('', lastAt, Date.now(), lang);
    $('btm')?.classList.toggle('old', l.old);
    $('sdl')?.classList.toggle('on', l.live);
  };
  return {
    get at() { return lastAt; },
    age,
    set(at: number) {
      const t = $('btm'), tt = $('btt');
      if (!t || !tt || at === lastAt) return;
      if (!at) { lastAt = 0; t.hidden = true; age(); stlFit(); return; }
      const was = lastAt;
      lastAt = at;
      tt.textContent = feedLine('', at, Date.now(), lang).time!; // KST, 초 단위 내림(src/lib/bn-trade.ts kstHMS와 같은 규칙)
      t.hidden = false;
      if (was && at > was) { const d = $('sdl'); if (d) { d.classList.remove('fl'); void d.offsetWidth; d.classList.add('fl'); } }
      age();
      stlFit();
    },
  };
}
