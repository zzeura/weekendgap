# 색인 점검 (2026-12-11)

`node scripts/check-seo.mjs` 결과(로컬 빌드 dist 기준). 공개 페이지 491쪽(한국어 250·영문 241), sitemap 248개.

| 항목 | 결과 | 비고 |
|---|---|---|
| sitemap: 색인 가능한 공개 페이지가 모두 들어 있음 | ✓ | 248개 URL, 빠진 것 0 |
| sitemap: noindex 페이지가 없음 | ✓ | 없음 |
| sitemap: 실제로 없는 주소가 없음 | ✓ | 없음 |
| sitemap: 묶음 페이지(/ko/us·/ko/kr) 포함 | ✓ |  |
| sitemap: lastmod | ✓ | 2026-12-11 246개, 2026-12-10 2개 (시세 페이지 = 빌드 커밋 시각과 스냅샷 시각 중 늦은 날짜, 글 페이지 = 파일 마지막 커밋 날짜) |
| sitemap: lastmod가 7일 넘게 오래된 주소 없음 | ✓ | 없음 |
| 종목 페이지 JSON-LD dateModified = sitemap lastmod | ✓ | 모두 같음 |
| 영문 페이지 | 참고 | 영문 241쪽 중 noindex 241쪽(src/config.ts EN_INDEXABLE = false라 sitemap에서도 빠짐. 의도된 설정) |
| robots.txt: sitemap 주소 | ✓ |  |
| robots.txt: 다음 인증 줄(정확히 1번·맨 아래) | ✓ | 1번 |
| 안내 글 공개: 목록 + 5편(색인·sitemap·canonical·Article) | ✓ | 모두 정상 |
| 안내 글로 들어오는 링크(푸터·가격 안내·종목 거래 시간 표) | ✓ | 푸터(한국어)·가격 안내 끝·종목 거래 시간 표(상장 시장 기준, EWY=미국) 모두 있음, 영문 없음 |
| 안내 글 초안 2편: noindex·sitemap 제외·링크 없음 | ✓ | /ko/draft/monday-gap, /ko/draft/night-futures |
| 검색어 반복: 야선·바이낸스 페이지당 5번 이하(색인 페이지) | ✓ | 최대 야선 2번, 바이낸스 5번 |
| robots.txt: /api/·/admin/ 막힘 | ✓ | Disallow: /api/ · Disallow: /admin/ |
| canonical = 자기 주소(491쪽) | ✓ | 모두 일치 |
| hreflang ko·en·x-default | ✓ | 모두 있음 |
| hreflang 짝 페이지가 실제로 있음 | ✓ | 모두 있음 |
| title·description 있음 | ✓ | 모두 있음 |
| 색인 페이지 title 중복 없음 | ✓ | 없음 |
| 색인 페이지 메타 설명 중복 없음 | ✓ | 없음 |
| noindex 페이지 title 중복(참고) | ✓ | 없음 |
| 공유 미리보기 og·twitter(491쪽) | ✓ | 모두 맞음(종목 = 종목별 이미지, 그 밖 = 기본 이미지, 이미지에 가격 없음: scripts/build-og.ts) |
| 같이 보는 종목 링크 5개(종목 466쪽) | ✓ | 모두 5개 |
| 이동 경로 표시·BreadcrumbList(477쪽) | ✓ | 모두 같음(본문 아래쪽, 가격 영역 위치·높이 그대로) |
| 헤더·푸터 링크 글자 | ✓ | 모두 글자 또는 aria-label 있음 |
| 종목 로고 이미지 alt | 참고 | 로고는 바로 옆에 종목 이름 글자가 있는 장식 이미지라 alt=""·aria-hidden(화면 낭독기가 이름을 두 번 읽지 않게). 삼성전자 페이지 로고 1개 모두 이 형식 |
| 종목 페이지 구조화 데이터(466쪽: WebPage·FAQPage 필수 필드) | ✓ | 누락 없음 |
| 홈 WebSite: name·alternateName·url | ✓ | name 주말갭, alternateName ["WeekendGap","주말갭","위켄드갭"] |
| 네이버 소유 확인 메타(홈 <head>에 1번) | ✓ | 1번, content d19dc032e258c25d4b14d3e612873fd76f978ef8 |
| 404.html: 있음·noindex | ✓ | Cloudflare Pages가 없는 주소에 404.html을 404 상태로 준다 |
| 없어진 종목 주소 | 참고 | 거래 중단 종목은 정적 페이지 유지 + 배너, 30일 뒤 noindex·sitemap 제외(data/retired.json, 지금 0개). 선물이 없는 상장 종목은 미들웨어가 "선물 없음" 페이지(noindex, 신규 상장이면 실시간)로, 목록에 없는 주소는 404 |
