// Binance REST 공통 호출. 418(IP 차단)·429(한도 초과)를 받으면 그 시각까지 이 브라우저에서 Binance REST를 쉬어
// 차단이 연장되지 않게 한다(Binance는 차단 중 요청이 계속 오면 차단 시간을 늘린다). 실시간 값은 WS로 계속 받는다.
const KEY = 'wg:bn-ban';
const store = (): Storage | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };

export class BnBlocked extends Error {}

export const bnBlockedUntil = () => Number(store()?.getItem(KEY) ?? 0);

export async function bnFetch(url: string, init?: RequestInit): Promise<Response> {
  if (bnBlockedUntil() > Date.now()) throw new BnBlocked('binance rest paused');
  const r = await fetch(url, init);
  if (r.status === 418 || r.status === 429) {
    // 본문 "banned until 1796563079804" 우선, 없으면 Retry-After(초), 그것도 없으면 418은 10분·429는 1분
    const body = await r.text().catch(() => '');
    const until = Number(body.match(/banned until (\d{13})/)?.[1]) || Date.now() + (Number(r.headers.get('retry-after')) || (r.status === 418 ? 600 : 60)) * 1000;
    store()?.setItem(KEY, String(until));
    throw new BnBlocked(`binance ${r.status}`);
  }
  return r;
}
