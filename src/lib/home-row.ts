// 홈 종목 행 마크업(서버 렌더링용). 홈 인라인 스크립트(HomePage.astro)의 row()와 같은 모양이어야 한다(rows.ts가 이 구조를 갱신).
// 인기 탭 행은 빌드 때(기본 목록)와 Pages 미들웨어(KV 'popular' 순위, /pop-rows.json)가 이 함수로 만든 HTML을 쓴다.
import { usd, krw, krwTick, pts, mask } from './format';
import { hasIcon } from './icons';
import { iconHtml } from './icon-color';
import { headOf, type StockVM } from './data';

/** 행 데이터: [이름, 상장시장, 기준 USD, 기준 KRW, 로고, 헤드라인 "ex:sym", 자리 USD, 자리 KRW] */
export type RowData = [string, 'US' | 'KR', string, string, 0 | 1, string, string, string];

export function rowData(s: StockVM, lang: 'ko' | 'en', rate: number): RowData {
  const idx = s.kind === 'index', kr = (s.lst ?? s.mkt) === 'KR';
  const bu = s.base === null ? '—' : idx ? pts(s.base) : usd(s.base);
  const bk = s.base === null ? '—' : idx ? pts(s.base) : kr ? krwTick(s.base * rate) : krw(s.base * rate);
  const pu = s.rep === null ? '$00.00' : mask(idx ? pts(s.rep) : usd(s.rep));
  const pk = s.rep === null ? '₩00,000' : mask(idx ? pts(s.rep) : krw(s.rep * rate));
  return [lang === 'ko' ? s.ko : s.en, s.lst ?? s.mkt, bu, bk, hasIcon(s.t) ? 1 : 0, headOf(s) ?? '', pu, pk];
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** 행 HTML. edit=true면 관심 탭(편집 핸들·삭제 버튼 포함) */
export function rowHtml(t: string, x: RowData, lang: 'ko' | 'en', edit = false): string {
  const ko = lang === 'ko';
  const BW = ko ? '기준' : 'Base', ADD = ko ? '관심종목에 추가' : 'Add to watchlist', DEL = ko ? '삭제' : 'Remove';
  return `<li class="wr m-${x[1]}" data-t="${t}"><a class="wr-a" href="/${lang}/stock/${t}"${x[5] ? ` data-h="${x[5]}"` : ''}>${iconHtml(t, !!x[4], 36)}`
    + `<span class="wr-n"><b>${esc(x[0])}</b><small>${t} · ${BW} <span class="c-usd">${x[2]}</span><span class="c-krw">${x[3]}</span></small></span>`
    + `<span class="wsp sk" data-t="${t}" aria-hidden="true"></span><span class="wr-p"><span class="px sk"><span class="c-usd">${x[6]}</span><span class="c-krw">${x[7]}</span></span><span class="chg sk">▲0.00%</span></span></a>`
    + `<button class="star" type="button" data-t="${t}" aria-pressed="false" aria-label="${ADD}: ${esc(x[0])}"></button>`
    + (edit ? `<span class="wh" aria-hidden="true">≡</span><button class="wdel" type="button" data-del="${t}" aria-label="${DEL} ${esc(x[0])}">−</button>` : '')
    + '</li>';
}
