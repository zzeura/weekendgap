// 원화 환산 환율 출처와 표시 문구(서버 렌더링·브라우저·진단 패널 공용).
//
// 거래소 기준(2026-12 확인):
//  - trade[XYZ](하이퍼리퀴드 HIP-3) 한국 종목(SMSN·SKHX 등): 오라클 = KRX 원화 가격 ÷ "실시간(prevailing) USD/KRW 환율"
//    (docs.trade.xyz asset-directory/korea). 공급자 이름은 문서에 없다.
//  - 바이낸스 KR_EQUITY 선물: 공식 문서에서 환율 출처를 확인하지 못했다.
// 출처 순서(2026-12-08 재검토, 비공식 API였던 두나무 시세는 뺌):
//    1순위 'hl' = 하이퍼리퀴드 xyz:KRW(USD/KRW FX 무기한선물) 오라클 — 공식 API meta에 상장돼 있을 때만(src/lib/fx-fetch.ts)
//    2순위 'interbank' = ECB 기준환율(Frankfurter, 하루 1회)
//    3순위 'usdt' = 업비트 KRW-USDT(김프 포함, 문구로 구분) — 마지막 대체
export type FxSrc = 'hl' | 'interbank' | 'usdt';
export interface FxInfo { rate: number; src: FxSrc; date: string; ts?: number }

export function fxSourceName(src: FxSrc, lang: 'ko' | 'en'): string {
  if (src === 'hl') return lang === 'ko' ? '하이퍼리퀴드 USD/KRW' : 'Hyperliquid USD/KRW';
  if (src === 'usdt') return lang === 'ko' ? 'USDT 기준(김프 포함)' : 'USDT-based (incl. kimchi premium)';
  return lang === 'ko' ? 'ECB 기준환율' : 'ECB reference rate';
}

/** 기준가 ⓘ 안의 한 줄: "원화 환산 1,444.10원/$ · 하이퍼리퀴드 USD/KRW 12/08 10:41" */
export function fxText(fx: FxInfo, lang: 'ko' | 'en'): string {
  const r = fx.rate.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const when = fx.src !== 'interbank' && fx.ts
    ? (() => { const d = new Date(fx.ts + 9 * 3_600_000); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; })()
    : fx.date.slice(5).replace('-', '/');
  return lang === 'ko' ? `원화 환산 ${r}원/$ · ${fxSourceName(fx.src, lang)} ${when}` : `FX ${r} KRW/$ · ${fxSourceName(fx.src, lang)} ${when}`;
}

