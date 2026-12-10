// 검색용 제목·설명·종목 소개 문장을 한곳에서 만든다(빌드 시점 HTML 전용, 브라우저 번들에 넣지 않음).
// 원칙: 검색어를 덩어리째("{종목명} 주말 시세", "야간 24시간 실시간"), 사실 그대로(공식 시세가 아니라 해외 거래소 선물 가격).
// 문구 톤은 src/lib/copy.ts와 같다(해요체, 일상어). 이름: 한국어 "주말갭", 영문 "WeekendGap".
import type { Lang } from './format';
import type { StockVM } from './data';
import { venueShort } from './venues';

export const BRAND: Record<Lang, string> = { ko: '주말갭', en: 'WeekendGap' };
/** 제목 길이 기준(한글 40자 안팎). 넘으면 "실시간" → "24시간" 순으로 뺀다 */
export const TITLE_MAX = 40;

const len = (s: string) => [...s].length;
const listingOf = (s: Pick<StockVM, 'lst' | 'mkt'>) => s.lst ?? s.mkt;
const nameOf = (s: Pick<StockVM, 'ko' | 'en'>, lang: Lang) => (lang === 'ko' ? s.ko : s.en);

/** 페이지 제목 공통 꼬리: "{앞} | 주말갭" */
export const pageTitle = (lang: Lang, head: string) => `${head} | ${BRAND[lang]}`;

// ── 홈 ───────────────────────────────────────────────────────────
export const homeTitle = (lang: Lang) => (lang === 'ko' ? pageTitle('ko', '주말 주식 시세 · 야간 24시간 실시간') : pageTitle('en', 'Weekend & overnight stock prices, live'));
export const homeDesc = (lang: Lang, n: number) => (lang === 'ko'
  ? `주말갭은 장이 닫힌 주말·야간에도 미국주식과 한국주식 가격을 해외 거래소 선물이 체결되는 순간 보여줘요. 삼성전자, SK하이닉스, 엔비디아 등 ${n}종목을 24시간 실시간으로 확인하세요.`
  : `WeekendGap shows US and Korean stock prices on nights and weekends, the moment an offshore futures trade fills. Follow ${n} tickers, including Samsung Electronics, SK hynix and NVIDIA, 24/7.`);

// ── 종목·지수 ────────────────────────────────────────────────────
/** 종목 제목. 한국 상장: "{이름} 주말 시세 · 야간 24시간 실시간", 미국 상장: "{이름}({티커}) …", 지수: "{이름} 선물 실시간" */
export function stockTitle(s: Pick<StockVM, 't' | 'ko' | 'en' | 'kind' | 'lst' | 'mkt'>, lang: Lang): string {
  const name = nameOf(s, lang);
  if (lang === 'en') {
    if (s.kind === 'index') return pageTitle('en', `${name} futures, live`);
    const full = pageTitle('en', `${name} (${s.t}) weekend & overnight price, live`);
    return len(full) <= 70 ? full : pageTitle('en', `${name} (${s.t}) weekend & overnight price`);
  }
  if (s.kind === 'index') return pageTitle('ko', `${name} 선물 실시간`);
  const who = listingOf(s) === 'KR' ? name : `${name}(${s.t})`;
  for (const tail of ['주말 시세 · 야간 24시간 실시간', '주말 시세 · 야간 24시간', '주말 시세 · 야간']) {
    const x = pageTitle('ko', `${who} ${tail}`);
    if (len(x) <= TITLE_MAX) return x;
  }
  return pageTitle('ko', `${who} 주말 시세 · 야간`);
}

/** 종목 메타 설명(두 문장, 80~110자 목표). 이름·티커(한국 종목은 종목코드)와 주말·야간·24시간·선물·체결 */
export function stockDesc(s: Pick<StockVM, 't' | 'ko' | 'en' | 'kind' | 'lst' | 'mkt' | 'code'>, lang: Lang): string {
  const name = nameOf(s, lang);
  if (lang === 'en') {
    if (s.kind === 'index') return `${name} futures price, live the moment a trade fills. Offshore futures trade 24 hours, so you can follow ${name} on nights and weekends with trades and trading hours on one page.`;
    return `${name} (${s.t}) weekend and overnight price, live the moment a trade fills. See the 24-hour offshore futures price, recent trades and trading hours on one page.`;
  }
  if (s.kind === 'index') return `${name} 선물 가격을 체결되는 순간 보여줘요. 현물 지수가 멈춘 주말·야간에도 해외 거래소에서 24시간 거래되는 ${name} 선물 시세와 체결 내역을 한 화면에서 확인하세요.`;
  const id = listingOf(s) === 'KR' && s.code ? `${name}(종목코드 ${s.code})` : `${name}(${s.t})`;
  const a = `${id} 주말·야간 가격을 체결되는 순간 보여줘요.`;
  const long = `${a} 해외 거래소 24시간 선물 가격과 체결 내역, 거래 시간을 한 화면에서 확인할 수 있어요.`;
  const short = `${a} 해외 거래소 24시간 선물 가격과 체결 내역, 거래 시간을 한 화면에서.`;
  return len(long) <= 110 ? long : short;
}

/** 종목 페이지 아래쪽 소개(h2 + 두세 문장). 이름·티커·상장 시장·메인 거래소·종목코드로 종목마다 다르게, 한국·미국·지수 틀을 따로 */
export function stockIntro(s: StockVM, lang: Lang): { h: string; p: string[] } {
  const ko = lang === 'ko';
  const name = nameOf(s, lang);
  const kr = listingOf(s) === 'KR';
  const venue = s.headVenue ? venueShort(s.headVenue, lang) : ko ? '해외 거래소' : 'an offshore venue';
  const nVen = new Set(s.quotes.map((q) => `${q.ex}:${q.dex ?? ''}`)).size;
  const thin = s.liq === 'low';
  if (s.kind === 'index') {
    return ko
      ? { h: `${name} 선물 실시간`, p: [
        `${name} 선물 가격을 24시간 실시간으로 볼 수 있어요.`,
        `현물 지수가 멈춘 주말·야간에도 ${venue}에서 거래되는 ${name} 선물 가격을 체결되는 순간 보여줘요.`,
        `${kr ? '다음 거래일' : '월요일'} 장이 열리기 전에 시장 분위기를 확인해 보세요.`,
      ] }
      : { h: `${name} futures, live`, p: [
        `Follow ${name} futures 24 hours a day.`,
        `When the cash index is closed on nights and weekends, this page shows the ${name} futures price on ${venue} the moment a trade fills.`,
        `Check the market mood before the ${kr ? 'next session' : 'Monday open'}.`,
      ] };
  }
  const what = ko ? (s.kind === 'etf' ? '가격이' : '주가가') : s.kind === 'etf' ? 'price' : 'share price';
  const venues = nVen > 1
    ? (ko ? `${nVen}곳의 해외 거래소 중 거래대금이 가장 큰 ${venue} 가격이 기준이에요.` : `Of ${nVen} offshore venues, it follows ${venue}, the one with the largest 24h volume.`)
    : (ko ? `지금은 ${venue} 한 곳에서 거래돼요.` : `It currently trades on ${venue} only.`);
  const thinNote = thin ? (ko ? ' 거래가 적은 종목이라 몇 건의 주문으로도 가격이 크게 움직일 수 있어요.' : ' Trading is thin, so a few orders can move the price a lot.') : '';
  if (ko) {
    if (kr) {
      return { h: `${name} 주말·야간 시세`, p: [
        `${name} 주말 시세와 야간 시세를 24시간 실시간으로 볼 수 있어요.`,
        `한국거래소에 상장된 ${name}${s.code ? `(종목코드 ${s.code})` : ''}의 정규장이 끝난 뒤에도, 해외 거래소에서 거래되는 ${name} 선물 가격을 체결되는 순간 보여줘요. ${venues}${thinNote}`,
        `밤사이와 주말 동안 ${name} ${what} 어떻게 움직였는지, 다음 거래일 장이 열리기 전에 확인해 보세요.`,
      ] };
    }
    const where = s.exch ? `${s.exch}에 상장된 ` : '미국에 상장된 ';
    return { h: `${name} 주말·야간 시세`, p: [
      `${name}(${s.t}) 주말 시세와 야간 시세를 24시간 실시간으로 볼 수 있어요.`,
      `${where}${name}의 정규장이 닫힌 뒤에도, 해외 거래소에서 거래되는 ${s.t} 선물 가격을 체결되는 순간 보여줘요. ${venues}${thinNote}`,
      `주말 동안 ${name} ${what} 어떻게 움직였는지, 월요일 장이 열리기 전에 확인해 보세요.`,
    ] };
  }
  if (kr) {
    return { h: `${name} weekend & overnight price`, p: [
      `Follow ${name} on nights and weekends, live 24 hours a day.`,
      `After the Korea Exchange session ends, this page shows the ${name}${s.code ? ` (code ${s.code})` : ''} futures price on offshore venues the moment a trade fills. ${venues}${thinNote}`,
      `See how the ${what} moved overnight and over the weekend before the next session opens.`,
    ] };
  }
  return { h: `${name} weekend & overnight price`, p: [
    `Follow ${name} (${s.t}) on nights and weekends, live 24 hours a day.`,
    `After the US regular session closes, this page shows the ${s.t} futures price on offshore venues the moment a trade fills. ${venues}${thinNote}`,
    `See how the ${what} moved over the weekend before Monday's open.`,
  ] };
}

// ── 시장 묶음 페이지(/ko/us, /ko/kr) ──────────────────────────────
export type Bundle = 'us' | 'kr';
/** 묶음 페이지 큰 제목(h1)·링크 글자: "미국주식 24시간 시세" */
export const bundleHead = (b: Bundle, lang: Lang) => (lang === 'ko'
  ? `${b === 'us' ? '미국주식' : '한국주식'} 24시간 시세`
  : `${b === 'us' ? 'US stocks' : 'Korean stocks'}, 24-hour prices`);
/** 묶음 페이지 <title>: "미국주식 24시간 시세 · 주말·야간 실시간 | 주말갭" */
export const bundleTitle = (b: Bundle, lang: Lang) => pageTitle(lang, `${bundleHead(b, lang)} · ${lang === 'ko' ? '주말·야간 실시간' : 'nights & weekends, live'}`);
export const bundleDesc = (b: Bundle, lang: Lang, top: string[], n: number) => (lang === 'ko'
  ? `${b === 'us' ? '미국주식' : '한국주식'} 주말 시세와 야간 시세를 24시간 실시간으로 볼 수 있어요. ${top.join('·')} 등 ${n}종목의 해외 거래소 선물 가격을 체결되는 순간 보여줘요.`
  : `${b === 'us' ? 'US' : 'Korean'} stock prices on nights and weekends, live. ${top.join(', ')} and ${n} tickers in all, from offshore futures the moment a trade fills.`);
export const bundleIntro = (b: Bundle, lang: Lang, n: number): string[] => (lang === 'ko'
  ? b === 'us'
    ? [`미국 정규장이 닫힌 야간과 주말에도 해외 거래소에서는 미국 주식 선물이 24시간 거래돼요. 주말갭은 그 가격을 체결되는 순간 보여줘요.`,
      `아래는 거래대금이 큰 미국 종목 순서예요. 전체 ${n}종목은 전체 종목 페이지에서 볼 수 있어요.`]
    : [`한국거래소 정규장이 끝난 야간과 주말에도 해외 거래소에서는 삼성전자·SK하이닉스 같은 한국 주식 선물이 24시간 거래돼요. 주말갭은 그 가격을 체결되는 순간 원화로 함께 보여줘요.`,
      `미국에 상장된 한국 관련 ETF도 함께 모았어요. 공식 시세가 아니라 해외 거래소 선물 가격이에요.`]
  : b === 'us'
    ? [`Offshore venues trade US stock futures 24 hours a day, even when the US market is closed. WeekendGap shows those prices the moment a trade fills.`,
      `Below are US tickers by trading volume. See all ${n} tickers on the All tickers page.`]
    : [`Offshore venues trade futures on Korean stocks such as Samsung Electronics and SK hynix around the clock, after the Korea Exchange closes. WeekendGap shows those prices the moment a trade fills.`,
      `US-listed Korea ETFs are included. These are offshore futures prices, not official quotes.`]);
