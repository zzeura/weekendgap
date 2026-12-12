// 새 배포 알아채기용 빌드 값 파일(/version.txt): 오래(5분 넘게) 숨겼던 탭이 돌아올 때 1회 확인(src/client/common.ts staleWatch).
// 정적 파일: public/_routes.json에서 제외해 Pages Functions(미들웨어)를 거치지 않음(무료 한도 안 씀), public/_headers no-cache
import { BUILD } from '../lib/build';
export const GET = () => new Response(BUILD, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
