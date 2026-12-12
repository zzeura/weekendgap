// 라우터 지연 로딩 입구(src/components/LazyRouter.astro): late.ts(상시 감시: 새 배포 알아채기 등)를 먼저 실행한 뒤 라우터(router.ts, Astro 원본 사본).
// 두 파일은 함께 받고(병렬), 정적 import 순서대로 실행된다 → 사이트 안 이동을 가로채기 전에 새 배포 확인이 걸려 있다
import './late';
import './router';
