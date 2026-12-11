// 사이트 내 이동 라우터: Astro <ClientRouter fallback="none" />의 클라이언트 스크립트를 그대로 옮긴 것(node_modules/astro/components/ClientRouter.astro).
// 첫 가격과 무관해 첫 화면 번들에서 빼고 첫 가격 표시 뒤(또는 3초 뒤) 유휴 시간에 불러온다(src/components/LazyRouter.astro).
// 불러오기 전의 링크 클릭은 일반 페이지 이동. Astro를 올리면 원본과 다시 맞춘다.
/* eslint-disable */
// @ts-nocheck
import type { Options } from 'astro:transitions/client';
import { supportsViewTransitions, navigate } from 'astro:transitions/client';
// NOTE: import from `astro/virtual-modules/prefetch.js` as `astro:prefetch` requires the `prefetch` config to be enabled
// @ts-ignore
import { init } from 'astro/virtual-modules/prefetch.js';

type Fallback = 'none' | 'animate' | 'swap';
let lastClickedElementLeavingWindow: EventTarget | null = null;

function getFallback(): Fallback {
	const el = document.querySelector('[name="astro-view-transitions-fallback"]');
	if (el) {
		return el.getAttribute('content') as Fallback;
	}
	return 'animate';
}

function isReloadEl(el: HTMLElement | SVGAElement): boolean {
	return el.dataset.astroReload !== undefined;
}

const leavesWindow = (ev: MouseEvent) =>
	(ev.button && ev.button !== 0) || // left clicks only
	ev.metaKey || // new tab (mac)
	ev.ctrlKey || // new tab (windows)
	ev.altKey || // download
	ev.shiftKey; // new window

if (supportsViewTransitions || getFallback() !== 'none') {
	if (import.meta.env.DEV && window.matchMedia('(prefers-reduced-motion)').matches) {
		console.warn(
			`[transitions]: all view transition animations, including fallback animation, are disabled as this device has the prefer-reduced-motion setting enabled.`,
		);
	}
	document.addEventListener('click', (ev) => {
		let link = ev.target;

		lastClickedElementLeavingWindow = leavesWindow(ev) ? link : null;

		if (ev.composed) {
			link = ev.composedPath()[0];
		}
		if (link instanceof Element) {
			link = link.closest('a, area');
		}
		if (
			!(link instanceof HTMLAnchorElement) &&
			!(link instanceof SVGAElement) &&
			!(link instanceof HTMLAreaElement)
		)
			return;
		// This check verifies that the click is happening on an anchor
		// that is going to another page within the same origin. Basically it determines
		// same-origin navigation, but omits special key combos for new tabs, etc.
		const linkTarget = link instanceof HTMLElement ? link.target : link.target.baseVal;
		const href = link instanceof HTMLElement ? link.href : link.href.baseVal;
		const origin = new URL(href, location.href).origin;
		if (
			isReloadEl(link) ||
			link.hasAttribute('download') ||
			!link.href ||
			(linkTarget && linkTarget !== '_self') ||
			origin !== location.origin ||
			lastClickedElementLeavingWindow ||
			ev.defaultPrevented
		) {
			// No page transitions in these cases,
			// Let the browser standard action handle this
			return;
		}
		ev.preventDefault();
		navigate(href, {
			history: link.dataset.astroHistory === 'replace' ? 'replace' : 'auto',
			sourceElement: link,
		});
	});

	document.addEventListener('submit', (ev) => {
		let el = ev.target as HTMLElement;
		const submitter = ev.submitter;

		const clickedWithKeys = submitter && submitter === lastClickedElementLeavingWindow;
		lastClickedElementLeavingWindow = null;

		if (el.tagName !== 'FORM' || ev.defaultPrevented || isReloadEl(el) || clickedWithKeys) {
			return;
		}
		const form = el as HTMLFormElement;
		const formData = new FormData(form, submitter);
		// form.action and form.method can point to an <input name="action"> or <input name="method">
		// in which case should fall back to the form attribute
		const formAction =
			typeof form.action === 'string' ? form.action : form.getAttribute('action');
		const formMethod =
			typeof form.method === 'string' ? form.method : form.getAttribute('method');
		// Use the form action, if defined; otherwise, fall back to current path.
		let action = submitter?.getAttribute('formaction') ?? formAction ?? location.pathname;
		// Use the form method, if defined; otherwise, fall back to "get"
		const method = submitter?.getAttribute('formmethod') ?? formMethod ?? 'get';

		// the "dialog" method is a special keyword used within <dialog> elements
		// https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#attr-fs-method
		if (method === 'dialog' || location.origin !== new URL(action, location.href).origin) {
			// No page transitions in these cases,
			// Let the browser standard action handle this
			return;
		}

		const options: Options = { sourceElement: submitter ?? form };
		if (method === 'get') {
			const params = new URLSearchParams(formData as any);
			const url = new URL(action);
			url.search = params.toString();
			action = url.toString();
		} else {
			options.formData = formData;
		}

		ev.preventDefault();
		navigate(action, options);
	});

	init({ prefetchAll: true });
}

// ── 주말갭 추가(Astro 원본과 맞출 때 이 블록은 남긴다): 폰 폭 검색 화면이 열린 채 새로고침하면 주소가 #search(src/client/search-ui.ts의 기록 단계)로 남는다.
//    그대로 두면 뒤로 가기를 두 번 해야 이전 페이지로 가므로, 이 문서가 만든 단계가 아니면(sessionStorage 표시) 한 단계 되돌린다.
//    라우터는 첫 가격 뒤(또는 3초 뒤) 불러오므로 첫 화면 JS는 늘지 않는다.
//    검색 화면의 기록 단계는 라우터의 navigate로 넣는다(검색 묶음이 라우터 모듈을 직접 import하면 첫 화면 LazyRouter 스크립트에 미리 받기 코드가 붙는다)
(window as any).__wgNav = navigate;
try {
	if (location.hash === '#search' && sessionStorage.getItem('wg:sx') === location.pathname && !document.querySelector('.hd.sx')) {
		sessionStorage.removeItem('wg:sx');
		history.back();
	}
} catch { /* 저장소 불가 */ }
