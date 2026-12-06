// HIP-3 dex 코드 → 표시 이름. build-universe가 perpDexs의 fullName으로 data/dexes.json을 갱신한다.
import dexes from '../../data/dexes.json';

const map = dexes as Record<string, string>;
export const dexLabel = (dex?: string) => (dex ? map[dex] ?? dex : 'Hyperliquid');
