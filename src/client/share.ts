// 공유: navigator.share, 미지원이면 링크 복사 + 토스트. URL에 가격 파라미터 없음(동적 import)
export async function share(name: string, ko: boolean) {
  const url = location.origin + location.pathname;
  const title = ko ? `${name} 주말 선물가` : `${name} weekend futures price`;
  try {
    if (navigator.share) { await navigator.share({ title, url }); return; }
  } catch (e) { if ((e as Error).name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); (window as any).__wgToast?.(ko ? '링크를 복사했어요' : 'Link copied'); } catch { /* 무시 */ }
}
