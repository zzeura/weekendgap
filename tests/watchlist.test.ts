// 재현 테스트: 관심종목 0개 → 1개 추가 → 편집 모드에서 삭제 → 편집 종료 + 추천 표시 + 저장소 0개
import { describe, expect, it } from 'vitest';
import { wlView, wlRemove, wlAdd, wlMigrate } from '../src/lib/watchlist';

const DEF = ['SMSN', 'SKHX', 'NVDA', 'TSLA'];

describe('관심종목과 추천 분리', () => {
  it('0개 → 추가 → 편집 중 삭제 → 편집 종료, 추천 표시, 저장 0개', () => {
    let saved: string[] = [], added: string[] = [], editing = false;
    expect(wlView(saved, editing, DEF)).toEqual({ mode: 'rec', rows: DEF, editing: false, editBtn: false, hint: true });
    ({ saved, added } = wlAdd(saved, added, 'IONQ'));
    expect(wlView(saved, editing, DEF)).toMatchObject({ mode: 'saved', rows: ['IONQ'], editBtn: true, hint: false });
    editing = true;
    ({ saved, editing } = wlRemove(saved, editing, 'IONQ'));
    const v = wlView(saved, editing, DEF);
    expect(saved).toEqual([]);
    expect(editing).toBe(false);
    expect(v.mode).toBe('rec');
    expect(v.editing).toBe(false); // 추천은 편집 대상이 아니다(삭제·핸들 없음)
    expect(v.editBtn).toBe(false);
  });
  it('여러 개 중 하나 삭제는 편집 유지', () => {
    expect(wlRemove(['A', 'B'], true, 'A')).toEqual({ saved: ['B'], editing: true });
  });
  it('추천에서 + 누르면 그 종목만 저장(나머지 추천은 저장되지 않음)', () => {
    expect(wlAdd([], [], 'NVDA')).toEqual({ saved: ['NVDA'], added: ['NVDA'] });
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
