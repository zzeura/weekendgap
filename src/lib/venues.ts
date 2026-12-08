// 거래소 표시 이름. HIP-3 dex 코드 → 이름은 build-universe가 perpDexs의 fullName으로 data/dexes.json을 갱신한다.
import dexes from '../../data/dexes.json';

const map = dexes as Record<string, string>;
export const dexLabel = (dex?: string) => (dex ? map[dex] ?? dex : 'Hyperliquid');

/** 거래소 이름: "바이낸스" / "하이퍼리퀴드(io)" */
/** 거래소 이름. dup=true(같은 거래소가 두 줄 이상)일 때만 괄호로 구분: "하이퍼리퀴드(xyz)" */
export const venueShort = (v: { ex: string; dex?: string }, lang: 'ko' | 'en' = 'ko', dup = false) =>
  v.ex === 'bn' ? (lang === 'ko' ? '바이낸스' : 'Binance') : `${lang === 'ko' ? '하이퍼리퀴드' : 'Hyperliquid'}${dup && v.dex ? (lang === 'ko' ? `(${v.dex})` : ` (${v.dex})`) : ''}`;
/** 목록에서 같은 거래소가 두 줄 이상인지 */
export const dupEx = (vs: { ex: string }[], ex: string) => vs.filter((x) => x.ex === ex).length > 1;

/** 헤드라인 라벨: "바이낸스 기준" / "Hyperliquid xyz 기준" */
export const headLabel = (v: { ex: string; dex?: string } | null | undefined, lang: 'ko' | 'en' = 'ko', provisional = false) => {
  if (!v) return '';
  const n = v.ex === 'bn' ? (lang === 'ko' ? '바이낸스' : 'Binance') : `Hyperliquid ${v.dex ?? ''}`.trim();
  return lang === 'ko' ? `${n} 기준${provisional ? '(임시)' : ''}` : `${n}${provisional ? ' (temp)' : ''}`;
};
