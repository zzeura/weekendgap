// 선물 없는 종목 페이지(서버 렌더 템플릿). 해당 시장 지수 선물 등락 + 선물 있는 종목 칩.
// 신규 상장 자동 감지:
//  - 서버가 이미 확인한 신규 상장(하이퍼리퀴드 cron·바이낸스 크라우드 확인)이면 바로 실시간 모드
//  - 미국 종목은 이 브라우저가 Binance exchangeInfo를 하루 1회만 조회(localStorage 24h 캐시)해,
//    contractType TRADIFI_PERPETUAL + underlyingType EQUITY + 심볼 = 티커+USDT(baseAsset = 티커) + TRADING일 때만 그 종목의 주식 선물로 인정
//    (같은 기호의 코인 선물 오인 방지) → 그 자리에서 실시간 모드로 바꾸고 /api/listing/report로 보고(서로 다른 IP 2곳 이상 일치 시 서버 확정)
import { onPage, bag } from './page';
import { readHv, startRows } from './rows';
import { watch, get, connected, onState, type Ex } from './store';
import { stockStatusText } from '../lib/status-text';
import { tradeClock, stlFit, stlMarket } from './stl';
import { marketStatus } from '../lib/market-session';
import * as clock from './clock';
import { usd } from '../lib/format';
import { venueShort } from '../lib/venues';
import { exFetch, blockedUntil } from '../lib/exrest';
import { get as pget, set as pset } from './prefs';
import { lang as getLang } from './state';

interface NF { t: string; name: string; m: 'US' | 'KR'; live: { ex: Ex; sym: string; dex?: string }[] | null }
type BnRow = [string, string, string, string, string]; // symbol, baseAsset, underlyingType, contractType, status

onPage('nf', () => {
  const b = bag();
  const nf = JSON.parse(document.getElementById('nfd')!.textContent!) as NF;
  const lang = getLang(), ko = lang === 'ko';
  document.querySelectorAll<HTMLElement>('#nf [data-m]').forEach((s) => { if (s.dataset.m !== nf.m) s.remove(); });
  const hv = readHv();
  if (hv) { const r = startRows(hv, () => document.querySelectorAll<HTMLElement>('#nf [data-t]')); b.add(r.dispose); }

  function goLive(v: { ex: Ex; sym: string; dex?: string }) {
    document.getElementById('nf-live')!.hidden = false;
    document.getElementById('nf-msg')!.hidden = true;
    const svn = document.getElementById('svn');
    if (svn) svn.textContent = venueShort(v, lang);
    const paint = () => {
      const x = get(v.sym);
      const px = document.getElementById('px');
      const stx = document.getElementById('stx');
      const ok = !!x && connected(v.ex);
      document.getElementById('stl')?.classList.toggle('off', !ok);
      const st = ok ? stockStatusText(nf.m, Date.now(), lang) : (ko ? '연결 중' : 'Connecting');
      if (stx && stx.textContent !== st) { stx.textContent = st; stlFit(); }
      stlMarket(ok && marketStatus(nf.m, Date.now(), lang).open);
      if (!x || !px) return;
      trade.set(x.tt);
      px.textContent = usd(x.px); // 신규 상장 임시 화면: 달러만(환율·기준가는 다음 갱신 때)
      px.classList.remove('sk');
    };
    const trade = tradeClock();
    b.add(clock.minute(() => { trade.age(); paint(); })); // 장 상태·10분 경과 색
    b.add(watch(v, 'detail', paint));
    b.add(onState(paint));
  }

  if (nf.live?.length) { goLive(nf.live[0]); return () => b.dispose(); }
  if (nf.m !== 'US' || !/^[A-Z]{1,5}(\.[A-Z])?$/.test(nf.t)) return () => b.dispose();

  const sym = `${nf.t.replace('.', '')}USDT`;
  const cached = pget<{ at: number; rows: BnRow[] } | null>('wg:bnx', null);
  const check = (rows: BnRow[]) => {
    const r = rows.find((x) => x[0] === sym);
    if (!r || r[1] !== nf.t.replace('.', '') || r[2] !== 'EQUITY' || r[3] !== 'TRADIFI_PERPETUAL' || r[4] !== 'TRADING') return;
    goLive({ ex: 'bn', sym });
    fetch('/api/listing/report', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t: nf.t, sym }), keepalive: true }).catch(() => {});
  };
  if (cached && Date.now() - cached.at < 86_400_000) check(cached.rows);
  else if (blockedUntil('bn') <= Date.now()) {
    exFetch('bn', 'https://fapi.binance.com/fapi/v1/exchangeInfo')
      .then((r) => r.json())
      .then((j: { symbols: { symbol: string; baseAsset: string; underlyingType: string; contractType: string; status: string }[] }) => {
        // 주식 계약만 남겨 저장(용량 절약)
        const rows: BnRow[] = j.symbols.filter((s) => s.contractType === 'TRADIFI_PERPETUAL').map((s) => [s.symbol, s.baseAsset, s.underlyingType, s.contractType, s.status]);
        pset('wg:bnx', { at: Date.now(), rows });
        check(rows);
      })
      .catch(() => {});
  }
  return () => b.dispose();
});
