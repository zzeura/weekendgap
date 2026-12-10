// 서버(Pages Functions) 전용: 알려진 검색 로봇·링크 미리보기 로봇의 User-Agent인지 그 자리에서만 판별한다(UA는 저장하지도 넘기지도 않는다).
// /api/presence(접속 세기 연결)가 부른다: 로봇이면 방문·접속 집계에서 빼고 "제외된 접속"으로만 센다(workers/cron/src/presence.ts).
// 기준: 공식 문서에 UA가 공개된 검색 엔진·AI 수집기·SNS/메신저 미리보기 + 헤드리스·측정 도구 + 일반 표식(…bot/, crawler, spider).
// 사람 브라우저(카카오톡·네이버 앱 내 브라우저 등)는 걸리지 않게 "kakaotalk-scrap"처럼 수집기 이름만 쓴다.
const BOT = new RegExp([
  'googlebot', 'google-inspectiontool', 'googleother', 'adsbot-google', 'mediapartners-google', 'storebot-google', 'google-read-aloud', 'apis-google',
  'bingbot', 'bingpreview', 'msnbot', 'yandex(?:bot|images|mobilebot)', 'baiduspider', 'duckduckbot', 'duckassistbot', 'slurp', 'applebot', 'petalbot',
  'yeti/', 'daumoa', 'seznambot', 'sogou', 'bytespider', 'gptbot', 'chatgpt-user', 'oai-searchbot', 'claudebot', 'claude-user', 'ccbot', 'perplexitybot',
  'amazonbot', 'facebookexternalhit', 'facebot', 'meta-externalagent', 'twitterbot', 'slackbot', 'discordbot', 'telegrambot', 'whatsapp/',
  'kakaotalk-scrap', 'linkedinbot', 'pinterestbot', 'skypeuripreview', 'embedly', 'redditbot', 'ahrefsbot', 'semrushbot', 'mj12bot', 'dotbot',
  'headlesschrome', 'chrome-lighthouse', 'pagespeed', '[a-z]bot/', 'crawler', 'spider',
].join('|'), 'i');

export const isBotUA = (ua: string | null | undefined): boolean => !!ua && BOT.test(ua);
