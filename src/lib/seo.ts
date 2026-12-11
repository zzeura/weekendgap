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
  ? `주말갭은 장이 닫힌 주말·야간에도 미국주식과 한국주식 가격을 바이낸스·하이퍼리퀴드 선물이 체결되는 순간 보여줘요. 삼성전자, SK하이닉스, 엔비디아 등 ${n}종목을 24시간 실시간으로 확인하세요.`
  : `WeekendGap shows US and Korean stock prices on nights and weekends, the moment an offshore futures trade fills. Follow ${n} tickers, including Samsung Electronics, SK hynix and NVIDIA, 24/7.`);

// ── 종목·지수 ────────────────────────────────────────────────────
/** 종목 제목. 한국 상장: "{이름} 주말 시세 · 야간 24시간 실시간", 미국 상장: "{이름}({티커}) …", 지수: "{이름} 선물 실시간 · 야간·주말 24시간" */
export function stockTitle(s: Pick<StockVM, 't' | 'ko' | 'en' | 'kind' | 'lst' | 'mkt'>, lang: Lang): string {
  const name = nameOf(s, lang);
  if (lang === 'en') {
    if (s.kind === 'index') return pageTitle('en', `${name} futures, live`);
    const full = pageTitle('en', `${name} (${s.t}) weekend & overnight price, live`);
    return len(full) <= 70 ? full : pageTitle('en', `${name} (${s.t}) weekend & overnight price`);
  }
  if (s.kind === 'index') return pageTitle('ko', `${name} 선물 실시간 · 야간·주말 24시간`);
  const who = listingOf(s) === 'KR' ? name : `${name}(${s.t})`;
  for (const tail of ['주말 시세 · 야간 24시간 실시간', '주말 시세 · 야간 24시간', '주말 시세 · 야간']) {
    const x = pageTitle('ko', `${who} ${tail}`);
    if (len(x) <= TITLE_MAX) return x;
  }
  return pageTitle('ko', `${who} 주말 시세 · 야간`);
}

/** 종목 메타 설명(두 문장, 80~110자 목표). 이름·티커(한국 종목은 종목코드)와 주말·야간·24시간·선물·체결 */
export function stockDesc(s: Pick<StockVM, 't' | 'ko' | 'en' | 'kind' | 'lst' | 'mkt' | 'code'> & { headVenue?: { ex: string; dex?: string } | null }, lang: Lang): string {
  const name = nameOf(s, lang);
  if (lang === 'en') {
    if (s.kind === 'index') return `${name} futures price, live the moment a trade fills. Offshore futures trade 24 hours, so you can follow ${name} on nights and weekends with trades and trading hours on one page.`;
    return `${name} (${s.t}) weekend and overnight price, live the moment a trade fills. See the ${name} 24-hour price from offshore futures, recent trades and trading hours on one page.`;
  }
  // 메인 거래소 이름을 한국어로 한 번(2026-12-11, "바이낸스 선물 가격" 등). 110자를 넘으면 짧은 틀로
  const v = s.headVenue ? venueShort(s.headVenue, 'ko') : null;
  const fit = (xs: (string | null)[], last: string) => xs.find((x): x is string => !!x && len(x) <= 110) ?? last;
  if (s.kind === 'index') {
    const base = (w: string) => `${name} 선물 가격을 체결되는 순간 보여줘요. 현물 지수가 멈춘 주말·야간에도 ${w}에서 24시간 거래되는 ${name} 선물 시세와 체결 내역을 한 화면에서 확인하세요.`;
    return fit([v ? base(`해외 거래소 ${v}`) : null], base('해외 거래소'));
  }
  const id = listingOf(s) === 'KR' && s.code ? `${name}(종목코드 ${s.code})` : `${name}(${s.t})`;
  const a = `${id} 주말·야간 가격을 체결되는 순간 보여줘요.`;
  const long = (w: string) => `${a} ${w} 선물로 보는 ${name} 24시간 시세와 체결 내역, 거래 시간을 한 화면에서 확인할 수 있어요.`;
  const short = (w: string) => `${a} ${w} 선물로 보는 ${name} 24시간 시세와 체결 내역을 한 화면에서.`;
  const shorter = (w: string) => `${a} ${w} 선물로 보는 ${name} 24시간 시세예요.`;
  return fit(v ? [long(`해외 거래소 ${v}`), short(`해외 거래소 ${v}`), short(v), shorter(v)] : [long('해외 거래소'), short('해외 거래소')], shorter('해외'));
}

/**
 * 지수 페이지 한 문장: 이 가격이 어떤 상품이 아닌지. "코스피 야간선물"이라는 말은 코스피200의 이 문장에만 쓴다(제목·메타 설명에는 쓰지 않음)
 */
function indexDiff(t: string, lang: Lang): string | null {
  const ko = lang === 'ko';
  if (t === 'KR200') return ko
    ? '이 가격은 한국거래소의 코스피200 야간선물이 아니라, 해외 거래소에서 24시간 거래되는 선물 가격이에요.'
    : 'This is not the Korea Exchange KOSPI 200 night futures price; it is a futures price from an offshore venue that trades 24 hours.';
  if (t === 'NDX' || t === 'SPX') return ko
    ? '이 가격은 시카고상업거래소(CME) 선물과는 다른 상품으로, 해외 거래소에서 24시간 거래되는 선물 가격이에요.'
    : 'This is a different product from CME futures: a futures price from an offshore venue that trades 24 hours.';
  return null;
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
    const diff = indexDiff(s.t, lang);
    return ko
      ? { h: `${name} 선물 실시간`, p: [
        `${name} 선물 가격을 24시간 실시간으로 볼 수 있어요.`,
        `현물 지수가 멈춘 주말·야간에도 ${venue}에서 거래되는 ${name} 선물 가격을 체결되는 순간 보여줘요.`,
        ...(diff ? [diff] : []),
        `${kr ? '다음 거래일' : '월요일'} 장이 열리기 전에 시장 분위기를 확인해 보세요.`,
      ] }
      : { h: `${name} futures, live`, p: [
        `Follow ${name} futures 24 hours a day.`,
        `When the cash index is closed on nights and weekends, this page shows the ${name} futures price on ${venue} the moment a trade fills.`,
        ...(diff ? [diff] : []),
        `Check the market mood before the ${kr ? 'next session' : 'Monday open'}.`,
      ] };
  }
  const what = ko ? (s.kind === 'etf' ? '가격이' : '주가가') : s.kind === 'etf' ? 'price' : 'share price';
  const venues = nVen > 1
    ? (ko ? `${nVen}곳의 해외 거래소 중 거래대금으로 정한 메인 거래소 ${venue}의 가격이 기준이에요.` : `Of ${nVen} offshore venues, it follows ${venue}, the main venue chosen by 24h volume.`)
    : (ko ? `지금은 ${venue} 한 곳에서 거래돼요.` : `It currently trades on ${venue} only.`);
  const thinNote = thin ? (ko ? ' 거래가 적은 종목이라 몇 건의 주문으로도 가격이 크게 움직일 수 있어요.' : ' Trading is thin, so a few orders can move the price a lot.') : '';
  if (ko) {
    if (kr) {
      return { h: `${name} 주말·야간 시세`, p: [
        `${name} 24시간 시세를 주말·야간에도 실시간으로 볼 수 있어요.`,
        `한국거래소에 상장된 ${name}${s.code ? `(종목코드 ${s.code})` : ''}의 정규장이 끝난 뒤에도, 해외 거래소에서 거래되는 ${name} 선물 가격을 체결되는 순간 보여줘요. ${venues}${thinNote}`,
        `밤사이와 주말 동안 ${name} ${what} 어떻게 움직였는지, 다음 거래일 장이 열리기 전에 확인해 보세요.`,
      ] };
    }
    const where = s.exch ? `${s.exch}에 상장된 ` : '미국에 상장된 ';
    return { h: `${name} 주말·야간 시세`, p: [
      `${name} 24시간 시세를 주말·야간에도 실시간으로 볼 수 있어요.`,
      `${where}${name}의 정규장이 닫힌 뒤에도, 해외 거래소에서 거래되는 ${s.t} 선물 가격을 체결되는 순간 보여줘요. ${venues}${thinNote}`,
      `주말 동안 ${name} ${what} 어떻게 움직였는지, 월요일 장이 열리기 전에 확인해 보세요.`,
    ] };
  }
  if (kr) {
    return { h: `${name} weekend & overnight price`, p: [
      `Follow the ${name} 24-hour price on nights and weekends, live.`,
      `After the Korea Exchange session ends, this page shows the ${name}${s.code ? ` (code ${s.code})` : ''} futures price on offshore venues the moment a trade fills. ${venues}${thinNote}`,
      `See how the ${what} moved overnight and over the weekend before the next session opens.`,
    ] };
  }
  return { h: `${name} weekend & overnight price`, p: [
    `Follow the ${name} 24-hour price on nights and weekends, live.`,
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
    : [`한국거래소 정규장이 끝난 야간과 주말에도 해외 거래소(바이낸스·하이퍼리퀴드)에서는 삼성전자·SK하이닉스 같은 한국 주식 선물이 24시간 거래돼요. 주말갭은 그 가격을 체결되는 순간 원화로 함께 보여줘요.`,
      `흔히 '야선'이라 부르는 한국거래소의 야간 시간대 선물 거래와는 다른 상품이에요.`,
      `미국에 상장된 한국 관련 ETF도 함께 모았어요. 공식 시세가 아니라 해외 거래소 선물 가격이에요.`]
  : b === 'us'
    ? [`Offshore venues trade US stock futures 24 hours a day, even when the US market is closed. WeekendGap shows those prices the moment a trade fills.`,
      `Below are US tickers by trading volume. See all ${n} tickers on the All tickers page.`]
    : [`Offshore venues trade futures on Korean stocks such as Samsung Electronics and SK hynix around the clock, after the Korea Exchange closes. WeekendGap shows those prices the moment a trade fills.`,
      `US-listed Korea ETFs are included. These are offshore futures prices, not official quotes.`]);

// ── 삼전닉스 페이지(/ko/samsung-skhynix, 한국어만) ─────────────────
/** 삼전닉스 페이지에 싣는 종목(순서대로, 데이터에 있고 거래 중인 것만): 삼성전자·SK하이닉스·SK하이닉스 ADS·코스피200·한국 관련 ETF */
export const SK_LIST = ['SMSN', 'SKHX', 'SKHY', 'KR200', 'EWY', 'KORU', 'KODEX200'];
export const SK_PATH = '/samsung-skhynix';
export const skHead = '삼성전자·SK하이닉스 24시간 시세';
export const skTitle = pageTitle('ko', '삼전닉스 주말 시세 · 삼성전자·SK하이닉스 24시간 실시간');
export const skDesc = '삼전닉스(삼성전자·SK하이닉스) 주말 시세와 야간 시세를 24시간 실시간으로 볼 수 있어요. 해외 거래소에서 거래되는 두 종목의 선물 가격을 체결되는 순간 보여줘요.';
export const skIntro = [
  '삼전닉스는 삼성전자와 SK하이닉스를 함께 부르는 말이에요.',
  '한국거래소 정규장이 끝난 야간과 주말에도 해외 거래소(바이낸스·하이퍼리퀴드)에서는 두 종목의 선물이 24시간 거래돼요. 주말갭은 그 가격을 체결되는 순간 원화로 함께 보여줘요.',
  "흔히 '야선'이라 부르는 한국거래소의 야간 시간대 선물 거래와는 다른, 해외 거래소의 24시간 선물 가격이에요.",
  '코스피200과 한국 관련 ETF도 함께 모았어요. 공식 시세가 아니라 해외 거래소 선물 가격이에요.',
];
/** 삼성전자·SK하이닉스 종목 소개 아래 한 줄 링크 글자 */
export const skLinkText = '삼성전자·SK하이닉스를 한 화면에서 보기(삼전닉스 시세) →';

// ── 안내 글(/ko/guide, 한국어만). 글 문장은 src/lib/guides.ts — 여기서는 제목·설명만 만든다 ─────
export const GUIDE_PATH = '/guide';
export const guideIndexH1 = '주말·야간 주식 시세 안내';
export const guideIndexTitle = pageTitle('ko', guideIndexH1);
export const guideIndexDesc = '주말에 주식 시세를 보는 방법, 무기한 선물이 무엇인지, 미국·한국 주식 거래 시간(한국 시간), 주말 선물 가격과 월요일 시가가 다른 이유를 정리한 안내 글이에요.';
/** 글 <title> = "{글 제목} | 주말갭" */
export const guideTitle = (title: string) => pageTitle('ko', title);
/** 글 메타 설명 = 글의 첫 두 문장(80~110자, tests/guides.test.ts가 확인) */
export const guideDesc = (lead: readonly (readonly [string, unknown])[]) => lead.slice(0, 2).map((x) => x[0]).join(' ');

// ── 글 페이지 메타 설명(사이트 기본 설명과 겹치지 않게) ───────────────
export const termsDesc = (lang: Lang) => (lang === 'ko'
  ? '주말갭 이용약관이에요. 주말갭이 보여 주는 가격은 공식 시세가 아니라 해외 거래소 선물 가격을 참고용으로 보여 주는 것이라는 점과 서비스 이용 조건을 담았어요.'
  : 'WeekendGap terms of use. Prices shown are offshore futures prices for reference, not official quotes; this page sets out the conditions for using the service.');
export const privacyDesc = (lang: Lang) => (lang === 'ko'
  ? '주말갭 개인정보처리방침이에요. 어떤 정보를 어떻게 다루고 얼마나 보관하는지 적었어요.'
  : 'WeekendGap privacy policy: what information is handled, how, and for how long.');

// ── 종목 페이지 아래쪽 보강(정적 HTML): 이 가격의 출처 · 레버리지/인버스 ETF 한 줄 ─────────
/** "이 가격의 출처" 요약 문장들. 모두 data/universe.json(거래소 목록·메인)과 기존 규칙(바이낸스 = 최근 체결가, 하이퍼리퀴드 = Mark 가격)에서 */
export function stockSource(s: StockVM, lang: Lang): string[] {
  const ko = lang === 'ko';
  const name = nameOf(s, lang);
  const head = s.headVenue;
  if (!head) return [];
  const venue = venueShort(head, lang);
  const others = new Set(s.quotes.map((q) => `${q.ex}:${q.dex ?? ''}`)).size - 1;
  const bn = head.ex === 'bn';
  // 거래되는 곳과 계약 이름(메인 먼저, 그다음 거래대금 순): data/universe.json 그대로
  const qs = [...s.quotes].sort((a, b) => (a.sym === s.headSym ? -1 : b.sym === s.headSym ? 1 : b.vol - a.vol));
  const list = qs.map((q) => `${venueShort(q, lang, qs.filter((x) => x.ex === q.ex).length > 1)} ${q.sym}`).join(' · ');
  const where = ko ? `거래되는 곳(계약 이름): ${list}.` : `Where it trades (contract): ${list}.`;
  return ko
    ? [
      `${name}의 대표 가격은 메인 거래소인 ${venue}의 ${head.sym} 무기한 선물 가격이에요.${others > 0 ? ` 다른 해외 거래소 ${others}곳에서도 함께 거래되고, 메인은 24시간 거래대금으로 정하고, 한 번 정하면 다른 곳이 며칠 연속 크게 앞설 때만 바꿔요.` : ' 지금은 이 거래소 한 곳에서만 거래돼요.'}`,
      bn ? '바이낸스 가격은 가장 최근에 체결된 가격이고, 체결 시각을 함께 보여줘요.' : '하이퍼리퀴드 가격은 거래소 화면 상단의 Mark 가격이에요(체결가·호가·오라클로 정해지는 값).',
      where,
    ]
    : [
      `The headline ${name} price is the ${head.sym} perpetual futures price on ${venue}, the main venue.${others > 0 ? ` It also trades on ${others} other offshore venue${others > 1 ? 's' : ''}; the main venue is picked by 24h volume and changes only when another venue stays well ahead for several days in a row.` : ' It currently trades on this venue only.'}`,
      bn ? 'On Binance, the price is the latest trade, shown with its trade time.' : 'On Hyperliquid, the price is the header Mark price (set from trades, the order book and the oracle).',
      where,
    ];
}

/**
 * 레버리지·인버스 ETF 한 줄. 펀드 영문 이름에 "Daily"(하루 기준)·배수(2X/3X)·방향(Long/Bull = 같은 방향, Short/Bear = 반대 방향)이 있고
 * 기초자산이 이 사이트에 있는 종목 하나(티커 또는 영문 이름이 이름에 그대로 들어 있음)로 분명히 읽힐 때만. 아니면 null(넣지 않음)
 */
export function etfLine(s: StockVM, lang: Lang, all: readonly StockVM[]): { text: string; under: StockVM } | null {
  if (s.kind !== 'etf' || !/\bDaily\b/i.test(s.en)) return null;
  const m = s.en.match(/\b([23])x\b/i);
  const dir = /\b(Long|Bull)\b/i.test(s.en) ? 1 : /\b(Short|Bear)\b/i.test(s.en) ? -1 : 0;
  if (!m || !dir) return null;
  const words = s.en.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/);
  const hits = all.filter((x) => x.t !== s.t && x.kind !== 'index' && (words.includes(x.t) || (x.en.length > 3 && new RegExp(`\\b${x.en.replace(/[^A-Za-z0-9 ]/g, '')}\\b`).test(s.en))));
  // 같은 회사가 둘 이상(예: 한국 상장 주식과 미국 상장 ADS)이면 어느 것을 따르는지 이름만으로 알 수 없어 넣지 않는다
  if (hits.length !== 1) return null;
  const u = hits[0], k = m[1];
  const un = lang === 'ko' ? u.ko : u.en;
  const text = lang === 'ko'
    ? `${un}의 하루 등락을 ${dir > 0 ? `${k}배로` : `반대 방향으로 ${k}배`} 따르는 ETF예요.`
    : `An ETF that aims for ${dir > 0 ? `${k}x` : `-${k}x (the opposite direction)`} the daily move of ${un}.`;
  return { text, under: u };
}
