// 종목 페이지 아래쪽 본문(소개·이 가격의 출처·ETF 한 줄·FAQ)이 종목마다 서로 다른지: 거래대금 상위 30종목의 글자 3-gram 유사도(자카드)
import { describe, it, expect } from 'vitest';
import { liveStocks, byTicker } from '../src/lib/data';
import { stockIntro, stockSource, etfLine } from '../src/lib/seo';
import { stockFaq } from '../src/lib/faq';
import { sessionRanges } from '../src/lib/market-session';

const body = (t: string) => {
  const s = byTicker.get(t)!;
  const etf = etfLine(s, 'ko', liveStocks);
  return [...stockIntro(s, 'ko').p, ...(etf ? [etf.text] : []), ...stockSource(s, 'ko'), ...stockFaq(s, 'ko').flatMap((x) => [x.q, x.a])].join(' ');
};
const grams = (x: string) => { const g = new Set<string>(); const y = x.replace(/\s+/g, ' '); for (let i = 0; i + 3 <= y.length; i++) g.add(y.slice(i, i + 3)); return g; };
const jac = (a: Set<string>, b: Set<string>) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n); };

describe('종목 본문 보강', () => {
  const top = [...liveStocks].filter((s) => s.kind !== 'index').sort((a, b) => b.vol - a.vol).slice(0, 30);
  it('상위 30종목 본문이 모두 다르고, 유사도 중앙값이 2026-12-11 측정값(0.871)보다 나빠지지 않음', () => {
    const texts = top.map((s) => body(s.t));
    expect(new Set(texts).size).toBe(30);
    const g = texts.map(grams);
    const all: [number, string][] = [];
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) all.push([jac(g[i], g[j]), `${top[i].t}-${top[j].t}`]);
    all.sort((a, b) => b[0] - a[0]);
    const med = all[all.length >> 1][0];
    // 페이지마다 다른 페이지 어디에도 없는 글자 조각(3-gram)의 비율
    const uniq = g.map((a, i) => { let n = 0; for (const x of a) if (!g.some((b, j) => j !== i && b.has(x))) n++; return n / a.size; });
    const minU = Math.min(...uniq), minT = top[uniq.indexOf(minU)].t;
    console.log(`상위 30종목 본문 3-gram 유사도: 중앙값 ${med.toFixed(3)}, 높은 쌍 ${all.slice(0, 5).map(([v, p]) => `${p} ${v.toFixed(3)}`).join(', ')} | 고유 조각 비율 최소 ${(minU * 100).toFixed(1)}%(${minT}), 중앙값 ${(uniq.sort((a, b) => a - b)[15] * 100).toFixed(1)}%`);
    // 2026-12-11 측정: 중앙값 0.871(틀 문장이 같고 이름·티커·거래소·계약 이름만 다름). 더 나빠지지 않게만 막는다(사실로 확인된 종목별 내용이 더 없어서)
    expect(med).toBeLessThan(0.9);
    expect(minU).toBeGreaterThan(0);
  });
  it('ETF 한 줄: 이름에 Daily·배수·방향·기초 종목이 분명할 때만', () => {
    const l = (t: string) => etfLine(byTicker.get(t)!, 'ko', liveStocks)?.text ?? null;
    expect(l('NVD')).toBe('엔비디아의 하루 등락을 반대 방향으로 2배 따르는 ETF예요.');
    expect(l('TSLL')).toBe('테슬라의 하루 등락을 2배로 따르는 ETF예요.');
    expect(l('NVDL')).toBeNull(); // 이름에 Daily 없음
    expect(l('SOXL')).toBeNull(); // 기초자산이 이 사이트 종목 하나가 아님
    expect(l('SKUU')).toBeNull(); // SK하이닉스(한국 상장)·ADS 둘 다 맞아 어느 것인지 이름만으로 모름
    expect(l('SPY')).toBeNull();
  });
  it('거래 시간 표는 장 시간 함수 값(미국 4구간·한국 3구간)', () => {
    expect(sessionRanges('US').map((x) => x.name)).toEqual(['day', 'pre', 'regular', 'after']);
    expect(sessionRanges('KR').map((x) => `${x.name} ${x.start}~${x.end}`)).toEqual(['pre 08:00~08:50', 'regular 09:00~15:30', 'after 15:40~20:00']);
  });
});
