// 루트(/) → /ko 또는 /en(쿼리 유지). functions/_root.ts
import { rootRedirect } from './_root';
export const onRequestGet: PagesFunction = ({ request }) => rootRedirect(request);
