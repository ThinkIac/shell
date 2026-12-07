import { isHostedByDesktop } from './desktop-host.js';

export const OPEN_LOCAL_SHELL_WINDOW = 'thinkiac:shell:open-local-window';

export function detachedShellUrl({ kind, sessionId, appId, title }) {
    const params = new URLSearchParams({ surface: 'detached' });
    if (kind === 'chat' && sessionId) {
        params.set('open', 'chat');
        params.set('session', sessionId);
    } else if (kind === 'app' && appId) {
        if (title) params.set('title', title);
        if (appId.startsWith('open:')) {
            const path = appId.slice('open:'.length);
            if (!path.startsWith('/') || path.startsWith('//')) return null;
            if (new URL(path, window.location.origin).origin !== window.location.origin) return null;
            params.set('open', 'path');
            params.set('url', path);
        } else {
            params.set('open', 'app');
            params.set('app', appId);
        }
    } else {
        return null;
    }
    return `/view/shell/Index?${params}`;
}

export function openWindowOnCtrlClick(event, kind, id, title, appUrl) {
    if (!event.ctrlKey || event.button !== 0) return false;
    return openShellWindow(event, kind, id, title, appUrl);
}

export function openShellWindow(event, kind, id, title, appUrl) {
    if (!id) return false;

    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    // Prefer the exact internal view opened by the item, including its query.
    const origin = window.location.origin;
    const resolved = kind === 'app' && appUrl && URL.canParse(appUrl, origin)
        ? new URL(appUrl, origin)
        : null;
    const appId = resolved?.origin === origin && !resolved.pathname.startsWith('//')
        ? 'open:' + resolved.pathname + resolved.search + resolved.hash
        : id;
    const target = kind === 'app' ? { kind, appId } : { kind, sessionId: id };
    const detail = { ...target, title, preview: { left, top, width, height } };
    if (isHostedByDesktop(window)) {
        window.parent.postMessage({
            source: 'thinkiac-shell',
            type: 'open:shell-window',
            detail,
        }, window.location.origin);
    } else {
        const request = new CustomEvent(OPEN_LOCAL_SHELL_WINDOW, { detail, cancelable: true });
        if (window.dispatchEvent(request)) return false;
    }
    event.preventDefault();
    return true;
}
