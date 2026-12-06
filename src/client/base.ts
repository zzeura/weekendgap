// 기준가·환율 조회(Worker가 D1/KV에 기록한 값, 같은 도메인 Pages Function). 실패하면 null
import { API_BASE } from '../config';

export interface BaseResp {
  fx: { rate: number; src: 'interbank' | 'usdt'; date: string } | null;
  base: Record<string, { px: number; ts: number; kind?: 'official' | 'provisional'; src?: string }>;
}

export async function fetchBase(): Promise<BaseResp | null> {
  try {
    const r = await fetch(`${API_BASE}/base`, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    return (await r.json()) as BaseResp;
  } catch {
    return null;
  }
}
