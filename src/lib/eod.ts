// 공식 정규장 종가(EOD) 공급자 어댑터. Worker(cron)와 스크립트가 함께 쓴다.
// 원칙: 기준가는 실제 주식시장의 공식 종가(클로징 옥션 반영)에서, 주말·야간 가격만 무기한선물에서 가져온다.
//
// 2026-12 조사: 무료 플랜으로 "공개 웹사이트 표시"가 허용되는 공급자는 없었다(README 참고).
// 기본 어댑터는 Tiingo EOD(/tiingo/daily/<ticker>/prices의 close = 공식 종가, 비조정).
// 웹사이트 표시에는 Tiingo 재배포(Commercial) 라이선스가 필요하다.
export type EodProvider = 'tiingo';

export const EOD_LABEL: Record<EodProvider, string> = { tiingo: 'Tiingo' };

/** 사이트 티커 → 공급자 티커(BRK.B → BRK-B). 지수는 EOD 주식 공급자가 다루지 않는다 */
export const eodSymbol = (t: string) => t.replace('.', '-');

export interface EodResult { px: number; date: string }

/**
 * 해당 거래일(시장 현지 YYYY-MM-DD)의 공식 종가. 데이터가 아직 없으면 null(나중에 재시도).
 * 키·네트워크 오류는 예외로 던진다.
 */
export async function officialClose(provider: EodProvider, key: string, t: string, date: string): Promise<EodResult | null> {
  if (provider === 'tiingo') {
    const url = `https://api.tiingo.com/tiingo/daily/${encodeURIComponent(eodSymbol(t))}/prices?startDate=${date}&endDate=${date}&token=${encodeURIComponent(key)}`;
    const r = await fetch(url, { headers: { 'content-type': 'application/json' } });
    if (r.status === 404) return null; // 공급자에 없는 티커
    if (!r.ok) throw new Error(`tiingo ${t} ${r.status}`);
    const rows = (await r.json()) as { date: string; close: number }[];
    const row = rows.find((x) => x.date.slice(0, 10) === date);
    return row && row.close > 0 ? { px: row.close, date } : null;
  }
  throw new Error(`unknown provider ${provider}`);
}

/** D1 src 문자열 → 화면 출처 라벨 */
export function sourceLabel(src: string | null | undefined, lang: 'ko' | 'en' = 'ko'): string {
  if (!src) return '';
  if (src.startsWith('eod:')) return EOD_LABEL[src.slice(4) as EodProvider] ?? src.slice(4);
  const ko = lang === 'ko';
  if (src.startsWith('crowd:bn:last')) return ko ? 'Binance 1분봉 체결가(방문자 2명 이상 일치)' : 'Binance 1m last trade (2+ visitors agreed)';
  if (src.startsWith('bn:last')) return ko ? 'Binance 1분봉 체결가' : 'Binance 1m last trade';
  if (src.startsWith('crowd:bn:index')) return ko ? 'Binance 인덱스(방문자 2명 이상 일치)' : 'Binance index (2+ visitors agreed)';
  if (src.startsWith('hl:oracle')) return ko ? 'Hyperliquid 오라클' : 'Hyperliquid oracle';
  if (src.startsWith('bn:index')) return ko ? 'Binance 인덱스' : 'Binance index';
  if (src.startsWith('hl:candle')) return ko ? 'Hyperliquid 1분봉' : 'Hyperliquid 1m candle';
  if (src.startsWith('bn:kline')) return ko ? 'Binance 1분봉' : 'Binance 1m candle';
  return src;
}
