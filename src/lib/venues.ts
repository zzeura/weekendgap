// 거래소 표시 이름(HIP-3 dex 이름표 data/dexes.json은 가격 안내 페이지 Methodology.astro가 쓴다)
/** 거래소 이름. dup=true(같은 거래소가 두 줄 이상)일 때만 괄호로 구분: "하이퍼리퀴드(xyz)" */
export const venueShort = (v: { ex: string; dex?: string }, lang: 'ko' | 'en' = 'ko', dup = false) =>
  v.ex === 'bn' ? (lang === 'ko' ? '바이낸스' : 'Binance') : `${lang === 'ko' ? '하이퍼리퀴드' : 'Hyperliquid'}${dup && v.dex ? (lang === 'ko' ? `(${v.dex})` : ` (${v.dex})`) : ''}`;
/** 목록에서 같은 거래소가 두 줄 이상인지 */
export const dupEx = (vs: { ex: string }[], ex: string) => vs.filter((x) => x.ex === ex).length > 1;
