// 재현 테스트: 0개 → 종목 방문 → 최근 탭 → ☆ 추가 → 관심 탭 → 편집에서 삭제 → 편집 종료 + 최근 탭
import { describe, expect, it } from 'vitest';
import { wlView, wlRemove, wlAdd, wlMigrate, pushRecent, homeTab } from '../src/lib/watchlist';
import { popularRank } from '../src/lib/popular';

const DEF = ['SMSN', 'SKHX', 'NVDA', 'TSLA'];

describe('홈 탭 [관심 | 최근 | 인기]', () => {
  it('0개 → 방문 → 최근 → ☆ → 관심 → 편집 삭제 → 편집 종료 + 최근 탭', () => {
    let saved: string[] = [], added: string[] = [], recent: string[] = [], chosen: 'w' | 'r' | 'p' | null = null, editing = false;
    expect(wlView(saved, recent, chosen, editing)).toMatchObject({ tab: 'p', rows: null, editBtn: false });
    recent = pushRecent(recent, 'IONQ'); // 종목 페이지 방문
    expect(wlView(saved, recent, chosen, editing)).toMatchObject({ tab: 'r', rows: ['IONQ'], editBtn: false, empty: false });
    const shown = wlView(saved, recent, chosen, editing).tab; // 화면에 떠 있는 탭(페이지에서는 메모리로 유지)
    ({ saved, added } = wlAdd(saved, added, 'IONQ')); // 최근 탭에서 ☆
    expect(wlView(saved, recent, shown, editing)).toMatchObject({ tab: 'r', rows: ['IONQ'] }); // ☆를 눌러도 보던 탭 그대로
    chosen = 'w'; // 관심 탭 선택(기억)
    expect(wlView(saved, recent, chosen, editing)).toMatchObject({ tab: 'w', rows: ['IONQ'], editBtn: true });
    editing = true;
    let resetTab: boolean;
    ({ saved, editing, resetTab } = wlRemove(saved, editing, 'IONQ'));
    if (resetTab) chosen = null;
    expect(saved).toEqual([]);
    expect(editing).toBe(false);
    expect(wlView(saved, recent, chosen, editing)).toMatchObject({ tab: 'r', rows: ['IONQ'], editing: false, editBtn: false });
  });
  it('빈 관심 탭을 직접 고르면 안내(빈 탭)', () => {
    expect(wlView([], ['A'], 'w', false)).toMatchObject({ tab: 'w', rows: [], empty: true, editBtn: false });
  });
  it('자동 선택 순서: 관심 → 최근 → 인기', () => {
    expect(homeTab(['A'], ['B'], null)).toBe('w');
    expect(homeTab([], ['B'], null)).toBe('r');
    expect(homeTab([], [], null)).toBe('p');
  });
  it('최근은 맨 앞·중복 없음·최대 5개', () => {
    expect(pushRecent(['A', 'B', 'C', 'D', 'E'], 'C')).toEqual(['C', 'A', 'B', 'D', 'E']);
    expect(pushRecent(['A', 'B', 'C', 'D', 'E'], 'F')).toEqual(['F', 'A', 'B', 'C', 'D']);
  });
  it('여러 개 중 하나 삭제는 편집 유지', () => {
    expect(wlRemove(['A', 'B'], true, 'A')).toEqual({ saved: ['B'], editing: true, resetTab: false });
  });
});

describe('인기 순위', () => {
  const S = [
    { t: 'A', mkt: 'US' as const }, { t: 'B', mkt: 'US' as const }, { t: 'C', mkt: 'US' as const }, { t: 'D', mkt: 'US' as const },
    { t: 'E', mkt: 'US' as const }, { t: 'K', mkt: 'KR' as const }, { t: 'IX', mkt: 'US' as const, kind: 'index' }, { t: 'LV', mkt: 'US' as const, lev: 1 as const },
  ];
  it('사흘 합계 30명 미만이면 기본 목록', () => {
    expect(popularRank([{ A: 10 }, { B: 10 }, { C: 9 }], S, DEF)).toEqual(DEF);
  });
  it('가중치·지수/레버리지 제외·한 시장 최대 4개', () => {
    const r = popularRank([{ IX: 99, LV: 99, A: 10, B: 9, C: 8, D: 7, E: 6, K: 1 }, { K: 2 }, { A: 0 }], S, DEF);
    expect(r).toEqual(['A', 'B', 'C', 'D', 'K']);
  });
});

describe('저장소 마이그레이션', () => {
  it('기록이 없던 사용자: 추천 4개가 전부 저장돼 있으면 뺀다(직접 추가한 다른 종목은 보존)', () => {
    expect(wlMigrate(['SMSN', 'SKHX', 'NVDA', 'TSLA'], null, DEF)).toEqual({ saved: [], added: [] });
    expect(wlMigrate(['IONQ', 'SMSN', 'SKHX', 'NVDA', 'TSLA'], null, DEF)).toEqual({ saved: ['IONQ'], added: ['IONQ'] });
  });
  it('기록이 없던 사용자: 일부만 있으면 직접 추가로 보고 보존', () => {
    expect(wlMigrate(['NVDA', 'IONQ'], null, DEF)).toEqual({ saved: ['NVDA', 'IONQ'], added: ['NVDA', 'IONQ'] });
  });
  it('기록이 있으면 기록에 없는 기본값만 뺀다', () => {
    expect(wlMigrate(['NVDA', 'TSLA', 'IONQ'], ['NVDA', 'IONQ'], DEF)).toEqual({ saved: ['NVDA', 'IONQ'], added: ['NVDA', 'IONQ'] });
  });
});
