export const THEME_KEY = "think:theme";
// Some installed views still read this key. Keep it synchronized during the
// migration so the Shell toggle cannot leave an embedded application behind.
export const LEGACY_THEME_KEY = "agent:theme";
const AURORA_THEME_KEY = "aurora:" + "theme";
export const GENERATED_THEME_ID_KEY = "thinkiac:theme-id";
export const GENERATED_THEME_CSS_KEY = "thinkiac:theme-css";
const KEY = THEME_KEY;
const ACTIVE_KEY = 'thinkiac:active-theme';
export const THEME_REFRESH = 'thinkiac:theme-refresh';
export const THEME_UPDATED = 'thinkiac:theme-change';
const SCROLLBAR_STYLE_ID = "thinkiac-theme-scrollbar";
const SCROLLBAR_CSS = `
html[data-thinkiac-theme-mode="dark"] {
    color-scheme: dark;
    --thinkiac-scrollbar-thumb: rgba(245, 245, 245, .14);
    --thinkiac-scrollbar-thumb-hover: rgba(245, 245, 245, .30);
}
html[data-thinkiac-theme-mode="light"] {
    color-scheme: light;
    --thinkiac-scrollbar-thumb: rgba(26, 26, 26, .14);
    --thinkiac-scrollbar-thumb-hover: rgba(26, 26, 26, .30);
}
html, body, * {
    scrollbar-width: thin;
    scrollbar-color: var(--tk-scrollbar-thumb, var(--thinkiac-scrollbar-thumb)) transparent !important;
}
::-webkit-scrollbar { width: 6px !important; height: 6px !important; }
html[data-thinkiac-theme] body, html[data-thinkiac-theme] * { scrollbar-width: auto; }
html[data-thinkiac-theme] ::-webkit-scrollbar { width: var(--tk-scrollbar-width, 6px) !important; height: var(--tk-scrollbar-width, 6px) !important; }
html[data-thinkiac-frame-canvas="dark"], html[data-thinkiac-frame-canvas="dark"] body {
    background: var(--tk-bg, #111111) !important; color: var(--tk-text, #f5f5f5);
}
html[data-thinkiac-frame-canvas="light"], html[data-thinkiac-frame-canvas="light"] body {
    background: var(--tk-bg, #ffffff) !important; color: var(--tk-text, #1a1a1a);
}
html[data-thinkiac-theme] body { color: var(--tk-text); font-family: var(--tk-font); }
html[data-thinkiac-theme] ::selection { background: var(--tk-selection, var(--tk-accent)); }
html[data-thinkiac-theme] :focus-visible { outline-color: var(--tk-focus, var(--tk-accent)); }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb {
    background: var(--tk-scrollbar-thumb, var(--thinkiac-scrollbar-thumb)) !important;
    border-radius: 999px;
}
::-webkit-scrollbar-thumb:hover { background: var(--thinkiac-scrollbar-thumb-hover) !important; }
`;

export function readTheme() {
    try {
        const saved = localStorage.getItem(KEY);
        if (saved === "light" || saved === "dark") return saved;
        const legacy = localStorage.getItem(LEGACY_THEME_KEY) || localStorage.getItem(AURORA_THEME_KEY);
        if (legacy === "light" || legacy === "dark") {
            localStorage.setItem(KEY, legacy);
            return legacy;
        }
    } catch (e) {
        console.warn("❌ Falha ao ler tema do Shell:", e);
    }
    return "dark";
}

export function persistTheme(theme) {
    const next = theme === "light" ? "light" : "dark";
    try {
        localStorage.setItem(THEME_KEY, next);
        localStorage.setItem(LEGACY_THEME_KEY, next);
    } catch (e) {
        console.warn("❌ Falha ao salvar tema do Shell:", e);
    }
    return next;
}

export function applyThemeScrollbarToDocument(targetDocument, theme = readTheme()) {
    if (!targetDocument?.documentElement || !targetDocument.head) return false;
    const next = theme === "light" ? "light" : "dark";
    targetDocument.documentElement.dataset.thinkiacThemeMode = next;
    targetDocument.documentElement.dataset.theme = next;
    if ('thinkiacFrameCanvas' in targetDocument.documentElement.dataset) {
        targetDocument.documentElement.dataset.thinkiacFrameCanvas = next;
    }
    let style = targetDocument.getElementById(SCROLLBAR_STYLE_ID);
    if (!style) {
        style = targetDocument.createElement("style");
        style.id = SCROLLBAR_STYLE_ID;
    }
    if (style.textContent !== SCROLLBAR_CSS) style.textContent = SCROLLBAR_CSS;
    if (!style.isConnected) targetDocument.head.appendChild(style);
    return true;
}

export function applyGeneratedThemeToDocument(targetDocument, id, css) {
    if (!targetDocument || !id || !css) return false;
    targetDocument.documentElement.dataset.thinkiacTheme = id;
    let style = targetDocument.getElementById("thinkiac-generated-theme");
    if (!style) {
        style = targetDocument.createElement("style");
        style.id = "thinkiac-generated-theme";
        targetDocument.head.appendChild(style);
    }
    if (style.textContent !== css) style.textContent = css;
    return true;
}

let active;

function readGeneratedTheme() {
    try {
        const stored = JSON.parse(localStorage.getItem(ACTIVE_KEY));
        if (active && (!stored || active.sequence > stored.sequence)) return active;
        if (stored) return stored;
        const id = localStorage.getItem(GENERATED_THEME_ID_KEY);
        const css = localStorage.getItem(GENERATED_THEME_CSS_KEY);
        return id && css ? { id, css } : null;
    } catch (e) {
        console.warn("Falha ao ler tema gerado:", e);
        return active;
    }
}

export function applyGeneratedTheme(targetDocument = typeof document !== "undefined" ? document : null) {
    const generated = readGeneratedTheme();
    if (!generated || !targetDocument) return false;
    try {
        return applyThemeState(targetDocument, generated);
    } catch (e) {
        console.warn("Falha ao aplicar tema gerado:", e);
        return false;
    }
}

export function applyThemeToDocument(targetDocument = typeof document !== "undefined" ? document : null, theme) {
    if (!targetDocument) return false;
    const scrollbarApplied = applyThemeScrollbarToDocument(targetDocument, theme);
    return applyThemeState(targetDocument, readGeneratedTheme()) || scrollbarApplied;
}

function applyThemeState(target, state) {
    const root = target.documentElement;
    const style = target.getElementById("thinkiac-generated-theme");
    const mode = root.dataset.theme;
    const changed = root.dataset.thinkiacTheme !== (state?.id || undefined)
        || style?.textContent !== (state?.css || undefined)
        || root.dataset.thinkiacAppliedRevision !== (state?.revision || undefined)
        || root.dataset.thinkiacIconPack !== (state?.id ? state.iconPack || 'lucide' : undefined)
        || root.dataset.thinkiacAppliedMode !== mode;
    if (state?.id && state.css) {
        applyGeneratedThemeToDocument(target, state.id, state.css);
        root.dataset.thinkiacIconPack = state.iconPack || 'lucide';
        if (target.defaultView && /(?:Ubuntu|Inter|Fira Code)/.test(state.css) && !target.getElementById(FONT_STYLE_ID) && !target.getElementById('thinkiac-theme-editor-fonts')) {
            const font = target.createElement('link');
            font.id = FONT_STYLE_ID;
            font.rel = 'stylesheet';
            font.href = THEME_FONT_STYLESHEET;
            target.head.appendChild(font);
        }
    } else {
        delete root.dataset.thinkiacTheme;
        delete root.dataset.thinkiacIconPack;
        style?.remove();
        target.getElementById(FONT_STYLE_ID)?.remove();
    }
    if (state?.revision) root.dataset.thinkiacAppliedRevision = state.revision;
    else delete root.dataset.thinkiacAppliedRevision;
    root.dataset.thinkiacAppliedMode = mode;
    if (changed && target.defaultView?.CustomEvent) {
        target.defaultView.dispatchEvent(new target.defaultView.CustomEvent(THEME_UPDATED));
    }
    return changed;
}

function applyFrame(frame) {
    if (frame?.hasAttribute?.("srcdoc") || !frame?.matches?.('iframe[data-thinkiac-app]')) return;
    try {
        const target = frame.contentDocument;
        if (!target?.head || target.URL === 'about:blank') return;
        if (frame.hasAttribute('data-thinkiac-canvas')) target.documentElement.dataset.thinkiacFrameCanvas = '';
        applyGeneratedThemeToFrames(target);
    } catch {
        // Navegação entre origens é isolada pelo navegador.
    }
}

const observed = new WeakSet();
const FONT_STYLE_ID = 'thinkiac-theme-fonts';
export const THEME_FONT_STYLESHEET = 'https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500;700&family=Inter:wght@300;400;500;600;700&family=Ubuntu:wght@300;400;500;700&family=Ubuntu+Mono:wght@400;700&display=swap';

export function applyGeneratedThemeToFrames(rootDocument = typeof document !== "undefined" ? document : null) {
    if (!rootDocument?.head) return;
    applyThemeToDocument(rootDocument);
    if (!observed.has(rootDocument)) {
        observed.add(rootDocument);
        rootDocument.addEventListener('load', event => applyFrame(event.target), true);
    }
    for (const frame of rootDocument.querySelectorAll('iframe[data-thinkiac-app]')) applyFrame(frame);
}

export function updateActiveTheme(result) {
    if (!Number.isInteger(result?.sequence) || typeof result.css !== 'string' ||
        (result.activeThemeId !== null && typeof result.activeThemeId !== 'string')) return;
    const current = readGeneratedTheme();
    if (current?.sequence > result.sequence) return;
    const next = { id: result.activeThemeId, css: result.css, sequence: result.sequence,
        revision: result.revision ?? null, iconPack: result.theme?.iconPack };
    if (current?.sequence === next.sequence && current.id === next.id && current.css === next.css &&
        current.revision === next.revision) return;
    active = next;
    try {
        localStorage.setItem(ACTIVE_KEY, JSON.stringify(next));
    } catch {
        // A sessão ainda pode usar a cópia em memória.
    }
    applyGeneratedThemeToFrames();
}

export function startThemeSync({ canvas = false } = {}) {
    if (typeof window === 'undefined') return;
    if (canvas) {
        document.documentElement.dataset.thinkiacFrameCanvas = readTheme();
    }
    if (window[started]) return;
    window[started] = true;
    let pending = false;
    let refreshQueued = false;
    let retryAfter = 0;
    async function sync() {
        if (pending) {
            refreshQueued = true;
            return;
        }
        pending = true;
        try {
            const response = await fetch('/tema/api/active', { cache: 'no-store' });
            if (response.ok) updateActiveTheme(await response.json());
            retryAfter = response.status === 404 ? Date.now() + 60000 : 0;
        } catch {
            // A próxima consulta reconcilia após a conexão voltar.
        } finally {
            pending = false;
            if (refreshQueued) {
                refreshQueued = false;
                sync();
            }
        }
    }
    const apply = () => applyGeneratedThemeToFrames();
    apply();
    window.addEventListener('think:theme-changed', apply);
    window.addEventListener('storage', event => {
        if ([null, KEY, LEGACY_THEME_KEY, ACTIVE_KEY, GENERATED_THEME_ID_KEY, GENERATED_THEME_CSS_KEY].includes(event.key)) apply();
    });
    window.addEventListener(THEME_REFRESH, sync);
    window.addEventListener('message', event => {
        if (event.origin !== window.location.origin ||
            event.data?.source !== 'thinkiac:tema' || event.data?.type !== 'theme:change') return;
        const frame = Array.from(document.querySelectorAll('iframe[data-thinkiac-app]'))
            .find(candidate => candidate.contentWindow === event.source);
        if (frame) { apply(); sync(); }
    });
    if (window.parent !== window) {
        try {
            if (window.parent.location.origin === window.location.origin &&
                window.parent[started] && window.frameElement?.matches('iframe[data-thinkiac-app]')) {
                window.addEventListener('focus', apply);
                return;
            }
        } catch {
            // Uma view aberta por outro site sincroniza como documento independente.
        }
    }
    window.addEventListener('focus', sync);
    window.addEventListener('online', sync);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) sync();
    });
    window.setInterval(() => {
        if (!document.hidden && Date.now() >= retryAfter) sync();
    }, 5000);
    sync();
}

const started = Symbol.for('thinkiac.theme.sync');
