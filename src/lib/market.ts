// 거래 시간 계산: 정규장 개장/폐장, 휴장일, 서머타임.
// 브라우저(시장 상태 바)와 Worker(cron, 기준가 시각) 양쪽에서 같은 코드를 쓴다.
// 시간대 변환은 Intl만 사용한다(라이브러리 없음). 서머타임은 IANA tz 데이터가 처리한다.
import holidays from '../../data/holidays.json' with { type: 'json' };

export type Market = 'US' | 'KR';

interface Special { open?: string; close?: string; label?: string }
interface MarketDef {
  tz: string;
  open: string;
  close: string;
  closed: Record<string, string>;
  special: Record<string, Special>;
}

const DEFS = holidays as unknown as Record<Market, MarketDef>;
const DAY = 86_400_000;

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

export interface LocalParts { y: number; m: number; d: number; h: number; mi: number; s: number; wd: number }

/** UTC 시각 → 해당 시간대의 벽시계 시각 */
export function localParts(tz: string, utc: number): LocalParts {
  const p: Record<string, number> = {};
  for (const { type, value } of fmt(tz).formatToParts(new Date(utc))) {
    if (type !== 'literal') p[type] = Number(value);
  }
  const wd = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  return { y: p.year, m: p.month, d: p.day, h: p.hour, mi: p.minute, s: p.second, wd };
}

function offsetMs(tz: string, utc: number): number {
  const l = localParts(tz, utc);
  return Date.UTC(l.y, l.m - 1, l.d, l.h, l.mi, l.s) - Math.floor(utc / 1000) * 1000;
}

/** 해당 시간대의 벽시계 시각 → UTC. DST 전환 경계도 두 번 보정해 맞춘다. */
export function zonedToUtc(tz: string, y: number, m: number, d: number, h: number, mi: number): number {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const t1 = guess - offsetMs(tz, guess);
  return guess - offsetMs(tz, t1);
}

export const ymd = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

function hm(s: string): [number, number] {
  const [h, m] = s.split(':').map(Number);
  return [h, m];
}

/** 해당 날짜(시장 현지)가 정규장 거래일인지 */
export function isTradingDay(mkt: Market, y: number, m: number, d: number): boolean {
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (wd === 0 || wd === 6) return false;
  return !(ymd(y, m, d) in DEFS[mkt].closed);
}

export interface Session { open: number; close: number; date: string }

/** 해당 날짜의 정규장(UTC ms). 휴장이면 null */
export function sessionOn(mkt: Market, y: number, m: number, d: number): Session | null {
  if (!isTradingDay(mkt, y, m, d)) return null;
  const def = DEFS[mkt];
  const date = ymd(y, m, d);
  const sp = def.special[date] ?? {};
  const [oh, om] = hm(sp.open ?? def.open);
  const [ch, cm] = hm(sp.close ?? def.close);
  return { open: zonedToUtc(def.tz, y, m, d, oh, om), close: zonedToUtc(def.tz, y, m, d, ch, cm), date };
}

function* days(mkt: Market, now: number, dir: 1 | -1, limit = 20) {
  const l = localParts(DEFS[mkt].tz, now);
  const base = Date.UTC(l.y, l.m - 1, l.d);
  for (let i = 0; i < limit; i++) {
    const dt = new Date(base + dir * i * DAY);
    const s = sessionOn(mkt, dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    if (s) yield s;
  }
}

/** 지금 정규장 중이면 그 세션 */
export function currentSession(mkt: Market, now: number): Session | null {
  for (const s of days(mkt, now, 1, 1)) if (s.open <= now && now < s.close) return s;
  return null;
}

export const isOpen = (mkt: Market, now: number) => currentSession(mkt, now) !== null;

/** 지금 이후 첫 정규장 개장 세션(현재 장중이면 다음 세션) */
export function nextSession(mkt: Market, now: number): Session {
  for (const s of days(mkt, now, 1)) if (s.open > now) return s;
  throw new Error(`no session within 20 days for ${mkt}`);
}

/**
 * 기준가 시점 = now 이전에 끝난 마지막 정규장의 폐장 시각.
 * 장중이면 전 거래일 종가가 기준이다(장중 가격과 비교할 공식 종가가 그것뿐이므로).
 */
export function lastClose(mkt: Market, now: number): Session {
  for (const s of days(mkt, now, -1)) if (s.close <= now) return s;
  throw new Error(`no session within 20 days for ${mkt}`);
}

/**
 * 휴장 후 첫 거래일 여부. 직전 거래일과 달력상 하루 넘게 떨어져 있으면(주말·연휴 다음 날) true.
 * 적중률 기록은 이 날에만 남긴다.
 */
export function isFirstDayAfterBreak(mkt: Market, s: Session): boolean {
  const prev = lastClose(mkt, s.open);
  const [py, pm, pd] = prev.date.split('-').map(Number);
  const [y, m, d] = s.date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) - Date.UTC(py, pm - 1, pd) > DAY;
}

export const marketTz = (mkt: Market) => DEFS[mkt].tz;
export const specialLabel = (mkt: Market, date: string) => DEFS[mkt].special[date]?.label;
