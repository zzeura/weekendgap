// sitemap lastmod·JSON-LD dateModified 규칙: 빌드 커밋 시각(없으면 빌드 시각)과 스냅샷 시각 중 늦은 값
import { describe, it, expect } from 'vitest';
import { liveModifiedOf } from '../src/lib/build-date';
import { stockFaq } from '../src/lib/faq';
import { byTicker } from '../src/lib/data';

const D = (s: string) => Date.parse(s);
describe('liveModifiedOf', () => {
  it('커밋이 스냅샷보다 늦으면 커밋', () => expect(liveModifiedOf(D('2026-12-10T10:00:00Z'), D('2026-12-11T00:00:00Z'), D('2026-12-06T00:00:00Z'))).toBe(D('2026-12-10T10:00:00Z')));
  it('스냅샷이 더 늦으면 스냅샷', () => expect(liveModifiedOf(D('2026-12-01T00:00:00Z'), D('2026-12-11T00:00:00Z'), D('2026-12-06T00:00:00Z'))).toBe(D('2026-12-06T00:00:00Z')));
  it('커밋을 못 읽으면 빌드 시각', () => expect(liveModifiedOf(null, D('2026-12-11T00:00:00Z'), D('2026-12-06T00:00:00Z'))).toBe(D('2026-12-11T00:00:00Z')));
});
describe('FAQ', () => {
  it('펀딩비 질문 없음(한국어·영문)', () => {
    for (const l of ['ko', 'en'] as const) for (const x of stockFaq(byTicker.get('SMSN')!, l)) expect(`${x.q} ${x.a}`).not.toMatch(/펀딩|funding/i);
  });
});
