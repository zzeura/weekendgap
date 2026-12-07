// 용어 ⓘ 팝오버(처음 누를 때 동적 import)
import { TERMS, type TermKey } from '../lib/terms';
let tipBox: HTMLDivElement | null = null;
const closeTip = () => { tipBox?.remove(); tipBox = null; };
document.addEventListener('click', (e) => { if (tipBox && !tipBox.contains(e.target as Node) && !(e.target as Element).closest('button[data-tip]')) closeTip(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTip(); });
document.addEventListener('astro:before-swap', closeTip);
export function openTip(b: HTMLButtonElement) {
  const same = tipBox?.dataset.k === b.dataset.tip;
  closeTip();
  if (same) return;
  const root = document.documentElement;
  const ts = b.dataset.tip!.split(',').map((k) => TERMS[root.lang === 'en' ? 'en' : 'ko'][k as TermKey]).filter(Boolean);
  if (!ts.length) return;
  tipBox = document.createElement('div');
  tipBox.className = 'tipbox';
  tipBox.dataset.k = b.dataset.tip!;
  tipBox.setAttribute('role', 'dialog');
  tipBox.innerHTML = ts.map((t) => `<div><b>${t.label}</b> <span>${t.orig}</span><p>${t.desc}</p></div>`).join('');
  document.body.appendChild(tipBox);
  const r = b.getBoundingClientRect();
  const wd = Math.min(300, window.innerWidth - 32);
  tipBox.style.width = `${wd}px`;
  tipBox.style.left = `${Math.max(16, Math.min(window.innerWidth - wd - 16, r.left + r.width / 2 - wd / 2)) + window.scrollX}px`;
  tipBox.style.top = `${r.bottom + window.scrollY + 6}px`;
}
