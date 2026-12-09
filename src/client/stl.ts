// 종목 상세·선물 없는 종목 페이지 상태 줄: 왼쪽 = 주식시장 상태(lib/status-text.ts), 오른쪽 = 가격 출처 "{거래소} 선물 · HH:MM:SS 체결".
//  - 체결 시각 = 실제 체결(aggTrade, store tt)만. 받기 전·HL은 "{거래소} 선물"까지만
//  - 왼쪽 점(#sdm) = 주식시장 열림(초록)/닫힘(숨김). 오른쪽 실시간 점(#sdl): 새 체결마다 0.4초 반짝(CSS .fl, reduced-motion 생략),
//    체결 전·10분 경과면 회색(시각도 보조 색 .old)
//  - 한 줄에 안 들어가면(375px 등) 1) "체결" 2) 그래도 넘치면 "선물" 순으로 숨긴다. 왼쪽(다음 개장 시각 포함)은 숨기지 않는다
const $ = (id: string) => document.getElementById(id);

export function stlFit() {
  const x = $('stx'), l = $('stl'), v = $('svn'), w = $('btw'), f = $('svf');
  if (!x || !l) return;
  const over = () => x.scrollWidth > x.clientWidth || l.scrollWidth > l.clientWidth || (!!v && v.scrollWidth > v.clientWidth);
  if (w) w.hidden = false;
  if (f) f.hidden = false;
  if (w && !$('btm')?.hidden && over()) w.hidden = true;
  if (f && over()) f.hidden = true;
}

/** 왼쪽 점: 주식시장 세션이 열려 있으면 초록, 닫혀 있으면(장 마감·주말·휴장) 숨김 */
export function stlMarket(open: boolean) { const d = $('sdm'); if (d && d.hidden === open) d.hidden = !open; }

/** 마지막 체결 시각 표시. set(tt)은 값이 바뀔 때마다, age()는 분마다 */
export function tradeClock() {
  let lastAt = 0;
  // 10분 경과(또는 체결 전): 시각은 보조 색, 실시간 점은 회색
  const age = () => { const old = !!lastAt && Date.now() - lastAt >= 600_000; $('btm')?.classList.toggle('old', old); $('sdl')?.classList.toggle('on', !!lastAt && !old); };
  return {
    get at() { return lastAt; },
    age,
    set(at: number) {
      const t = $('btm'), tt = $('btt');
      if (!t || !tt || at === lastAt) return;
      if (!at) { lastAt = 0; t.hidden = true; age(); stlFit(); return; }
      const was = lastAt;
      lastAt = at;
      tt.textContent = new Date(at + 9 * 3_600_000).toISOString().slice(11, 19);
      t.hidden = false;
      if (was && at > was) { const d = $('sdl'); if (d) { d.classList.remove('fl'); void d.offsetWidth; d.classList.add('fl'); } }
      age();
      stlFit();
    },
  };
}
