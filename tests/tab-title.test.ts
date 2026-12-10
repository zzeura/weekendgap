import { describe, it, expect } from 'vitest';
import { tabTitle, nextTitleAt, TAB_TITLE_MS } from '../src/lib/tab-title';

const ORIG = '삼성전자 주말 시세 · 야간 24시간 실시간 | 주말갭';
describe('탭 제목', () => {
  it('실시간: "{가격} {등락률} {종목명} | 주말갭"', () => {
    expect(tabTitle(ORIG, '삼성전자', { live: true, px: '₩101,200', pct: '+1.23%' })).toBe('₩101,200 +1.23% 삼성전자 | 주말갭');
    expect(tabTitle('NVIDIA (NVDA) weekend & overnight price, live | WeekendGap', 'NVIDIA', { live: true, px: '$181.20', pct: '−0.40%' })).toBe('$181.20 −0.40% NVIDIA | WeekendGap');
  });
  it('기준가가 없으면 등락률 없이', () => {
    expect(tabTitle(ORIG, '삼성전자', { live: true, px: '₩101,200', pct: null })).toBe('₩101,200 삼성전자 | 주말갭');
  });
  it('실시간이 아니면(끊김·멈춤·오래 숨김) 원래 제목으로 되돌린다', () => {
    expect(tabTitle(ORIG, '삼성전자', { live: false, px: '₩101,200', pct: '+1.23%' })).toBe(ORIG);
    expect(tabTitle(ORIG, '삼성전자', { live: true, px: null, pct: null })).toBe(ORIG);
  });
  it('최대 1초에 한 번', () => {
    expect(nextTitleAt(0, 5000)).toBe(5000);
    expect(nextTitleAt(5000, 5300)).toBe(5000 + TAB_TITLE_MS);
  });
});
