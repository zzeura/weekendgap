# 색인 점검 (2026-12-10)

`node scripts/check-seo.mjs --live` 결과(로컬 빌드 dist 기준, 404는 운영 확인). 공개 페이지 483쪽(한국어 242·영문 241), sitemap 242개.

| 항목 | 결과 | 비고 |
|---|---|---|
| sitemap: 색인 가능한 공개 페이지가 모두 들어 있음 | ✓ | 242개 URL, 빠진 것 0 |
| sitemap: noindex 페이지가 없음 | ✓ | 없음 |
| sitemap: 실제로 없는 주소가 없음 | ✓ | 없음 |
| sitemap: 묶음 페이지(/ko/us·/ko/kr) 포함 | ✓ |  |
| sitemap: lastmod | ✓ | 2026-12-10 242개 (시세 페이지 = 빌드 커밋 시각과 스냅샷 시각 중 늦은 날짜, 글 페이지 = 파일 마지막 커밋 날짜) |
| sitemap: lastmod가 7일 넘게 오래된 주소 없음 | ✓ | 없음 |
| 종목 페이지 JSON-LD dateModified = sitemap lastmod | ✓ | 모두 같음 |
| 영문 페이지 | 참고 | 영문 241쪽 중 noindex 241쪽(src/config.ts EN_INDEXABLE = false라 sitemap에서도 빠짐. 의도된 설정) |
| robots.txt: sitemap 주소 | ✓ |  |
| robots.txt: /api/·/admin/ 막힘 | ✓ | Disallow: /api/ · Disallow: /admin/ |
| canonical = 자기 주소(483쪽) | ✓ | 모두 일치 |
| hreflang ko·en·x-default | ✓ | 모두 있음 |
| hreflang 짝 페이지가 실제로 있음 | ✓ | 모두 있음 |
| title·description 있음 | ✓ | 모두 있음 |
| 색인 페이지 title 중복 없음 | ✓ | 없음 |
| 색인 페이지 메타 설명 중복 없음 | ✓ | 없음 |
| noindex 페이지 title 중복(참고) | ✓ | 없음 |
| 공유 미리보기 og·twitter(483쪽) | ✓ | 모두 맞음(종목 = 종목별 이미지, 그 밖 = 기본 이미지, 이미지에 가격 없음: scripts/build-og.ts) |
| 이동 경로 표시·BreadcrumbList(471쪽) | ✓ | 모두 같음(본문 아래쪽, 가격 영역 위치·높이 그대로) |
| 헤더·푸터 링크 글자 | ✓ | 모두 글자 또는 aria-label 있음 |
| 종목 로고 이미지 alt | 참고 | 로고는 바로 옆에 종목 이름 글자가 있는 장식 이미지라 alt=""·aria-hidden(화면 낭독기가 이름을 두 번 읽지 않게). 삼성전자 페이지 로고 1개 모두 이 형식 |
| 종목 페이지 구조화 데이터(466쪽: WebPage·FAQPage 필수 필드) | ✓ | 누락 없음 |
| 홈 WebSite: name·alternateName·url | ✓ | name 주말갭, alternateName ["WeekendGap","주말갭","위켄드갭"] |
| 네이버 소유 확인 메타(홈 <head>에 1번) | ✓ | 1번, content d19dc032e258c25d4b14d3e612873fd76f978ef8 |
| 404.html: 있음·noindex | ✓ | Cloudflare Pages가 없는 주소에 404.html을 404 상태로 준다 |
| 운영 /ko/no-such-page-xyz | ✓ | 없는 일반 주소: 상태 404(기대 404) |
| 운영 /ko/stock/ZZZZQX | ✓ | 목록에 없는 종목 주소(미들웨어 → 404 페이지): 상태 404(기대 404) |
| 운영 /ko/stock/AAPL | ✓ | 정상 종목: 상태 200(기대 200) |
| 운영 이동 http://weekendgap.com/ko | ✓ | 301 → https://weekendgap.com/ko(기대 https://weekendgap.com/ko, 한 번에) |
| 운영 이동 https://www.weekendgap.com/ko/stock/SMSN | ✓ | 301 → https://weekendgap.com/ko/stock/SMSN(기대 https://weekendgap.com/ko/stock/SMSN, 한 번에) |
| 운영 이동 http://www.weekendgap.com/ko | ✗ | 301 → https://www.weekendgap.com/ko(기대 https://weekendgap.com/ko, 한 번에) |
| 운영 이동 https://weekendgap.com/ko/ | ✓ | 308 → https://weekendgap.com/ko(기대 https://weekendgap.com/ko, 한 번에) |
| 운영 이동 https://weekendgap.com/ko/stock/SMSN/ | ✓ | 308 → https://weekendgap.com/ko/stock/SMSN(기대 https://weekendgap.com/ko/stock/SMSN, 한 번에) |
| 없어진 종목 주소 | 참고 | 거래 중단 종목은 정적 페이지 유지 + 배너, 30일 뒤 noindex·sitemap 제외(data/retired.json, 지금 0개). 선물이 없는 상장 종목은 미들웨어가 "선물 없음" 페이지(noindex, 신규 상장이면 실시간)로, 목록에 없는 주소는 404 |
