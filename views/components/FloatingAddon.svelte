<script>
    import { createEventDispatcher, onMount } from "svelte";
    import { applyThemeToDocument } from "../theme.js";

    export let panel;
    export let visible;
    export let composer = null;
    export let detached = false;
    export let theme;
    export let layer = 0;

    const dispatch = createEventDispatcher();
    const corners = ["nw", "ne", "sw", "se"];
    const cornerNames = { nw: "superior esquerdo", ne: "superior direito", sw: "inferior esquerdo", se: "inferior direito" };
    const margin = 8;
    let frame;
    let bounds;
    let preferred;
    let rect;
    let gesture = null;

    $: storageKey = `shell:floating:${panel.entry.id}`;
    $: if (bounds && preferred) rect = fit(preferred, bounds);
    $: publish(frame, panel.status, theme, panel.entry.windowActions);
    $: if (visible && composer) measure(composer);

    function measure(node) {
        if (typeof window === "undefined") return;
        const viewport = window.visualViewport;
        const left = (viewport?.offsetLeft ?? 0) + margin;
        const top = (viewport?.offsetTop ?? 0) + margin;
        const right = left + (viewport?.width ?? innerWidth) - 2 * margin;
        const viewportBottom = top + (viewport?.height ?? innerHeight) - 2 * margin;
        const composerTop = node?.getClientRects().length ? node.getBoundingClientRect().top : viewportBottom;
        bounds = { left, top, right, bottom: Math.max(top + 42, Math.min(viewportBottom, composerTop - margin)) };
    }

    onMount(() => {
        const update = () => { if (visible) measure(composer); };
        update();
        const width = 400;
        const height = 550;
        const initial = detached
            ? { x: (innerWidth - width) / 2, y: (innerHeight - height) / 2, width, height }
            : { x: panel.anchor.right - width, y: panel.anchor.top - height - 10, width, height };
        try {
            if (detached) preferred = initial;
            else {
                const saved = JSON.parse(localStorage.getItem(storageKey));
                preferred = saved && Object.keys(initial).every(key => Number.isFinite(saved[key])) ? saved : initial;
            }
        } catch { preferred = initial; }
        window.addEventListener("resize", update);
        window.visualViewport?.addEventListener("resize", update);
        window.visualViewport?.addEventListener("scroll", update);
        return () => {
            window.removeEventListener("resize", update);
            window.visualViewport?.removeEventListener("resize", update);
            window.visualViewport?.removeEventListener("scroll", update);
        };
    });

    function observeComposer(node) {
        const observer = new ResizeObserver(() => { if (visible) measure(composer); });
        observer.observe(node);
        return { destroy: () => observer.disconnect() };
    }

    function clamp(value, min, max) {
        return Math.min(Math.max(value, min), max);
    }

    function fit(value, area) {
        const maxWidth = Math.max(1, area.right - area.left);
        const maxHeight = area.bottom - area.top;
        const width = clamp(value.width, Math.min(245, maxWidth), maxWidth);
        const height = clamp(value.height, Math.min(290, maxHeight), maxHeight);
        return {
            width, height,
            x: clamp(value.x, area.left, area.right - width),
            y: clamp(value.y, area.top, area.bottom - height),
        };
    }

    function adjust(start, edge, dx, dy) {
        if (edge === "move") return fit({ ...start, x: start.x + dx, y: start.y + dy }, bounds);
        const right = start.x + start.width;
        const bottom = start.y + start.height;
        const west = edge.endsWith("w");
        const north = edge.startsWith("n");
        const minWidth = Math.min(245, bounds.right - bounds.left);
        const minHeight = Math.min(290, bounds.bottom - bounds.top);
        const x = west ? clamp(start.x + dx, bounds.left, right - minWidth) : start.x;
        const y = north ? clamp(start.y + dy, bounds.top, bottom - minHeight) : start.y;
        return {
            x, y,
            width: west ? right - x : clamp(start.width + dx, minWidth, bounds.right - x),
            height: north ? bottom - y : clamp(start.height + dy, minHeight, bounds.bottom - y),
        };
    }

    function begin(event, edge) {
        if (!rect || gesture || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        gesture = { edge, start: rect, x: event.clientX, y: event.clientY, id: event.pointerId };
    }

    function move(event) {
        if (gesture?.id !== event.pointerId) return;
        preferred = adjust(gesture.start, gesture.edge, event.clientX - gesture.x, event.clientY - gesture.y);
    }

    function save() {
        if (detached) return;
        try { localStorage.setItem(storageKey, JSON.stringify(preferred)); } catch {}
    }

    function end(event) {
        if (gesture?.id !== event.pointerId) return;
        gesture = null;
        save();
    }

    function keyboard(event, edge) {
        const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!direction || !rect) return;
        event.preventDefault();
        const step = event.shiftKey ? 32 : 8;
        preferred = adjust(rect, edge, direction[0] * step, direction[1] * step);
        save();
    }

    function publish(target, status, activeTheme, actions) {
        if (!target) return;
        target.contentWindow?.postMessage({ type: "thinkiac:floating:context", status, theme: activeTheme, actions: actions?.map(action => action.id) ?? [] }, window.location.origin);
    }

    function runAction(id) {
        frame?.contentWindow?.postMessage({ type: "thinkiac:floating:action", id }, window.location.origin);
    }

    function onLoad() {
        try { applyThemeToDocument(frame?.contentDocument); } catch {}
        publish(frame, panel.status, theme, panel.entry.windowActions);
    }

    function receive(event) {
        if (event.origin !== window.location.origin || event.source !== frame?.contentWindow) return;
        if (event.data?.type === "thinkiac:floating:ready") publish(frame, panel.status, theme, panel.entry.windowActions);
        if (event.data?.type === "thinkiac:floating:close") dispatch("close");
    }

    // The action observes the existing composer without moving it in the DOM.
    function watchComposer(_, node) {
        let observation;
        function update(next) {
            observation?.destroy();
            observation = next ? observeComposer(next) : null;
            if (visible) measure(next);
        }
        update(node);
        return { update, destroy: () => observation?.destroy() };
    }
</script>

<svelte:window on:message={receive} />

<section class="floating" class:detached role="dialog" aria-label={panel.entry.title}
    hidden={!visible || !rect} use:watchComposer={composer}
    style:left={rect ? rect.x + "px" : null} style:top={rect ? rect.y + "px" : null}
    style:width={rect ? rect.width + "px" : null} style:height={rect ? rect.height + "px" : null}
    style:z-index={layer}>
    <div class="window-controls">
        <button type="button" class="title" aria-label={`Mover ${panel.entry.title}`} title="Arraste ou use as setas para mover"
            on:keydown={(event) => keyboard(event, "move")}
            on:pointerdown={(event) => begin(event, "move")} on:pointermove={move}
            on:lostpointercapture={end}>
            {#if detached}
                <span class="window-title">{panel.entry.title}</span>
            {:else}
                <span class="grip" aria-hidden="true"></span>
            {/if}
        </button>
        {#each panel.entry.windowActions ?? [] as action}
            <button type="button" class="window-action" aria-label={action.label} title={action.label}
                on:click={() => runAction(action.id)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d={action.iconPath}/></svg>
            </button>
        {/each}
        <button type="button" class="close" aria-label={`Fechar ${panel.entry.title}`}
            on:click={() => dispatch("close")}>×</button>
    </div>
    <iframe data-thinkiac-app bind:this={frame} src={panel.url} title={panel.entry.title}
        sandbox="allow-scripts allow-same-origin allow-forms" on:load={onLoad}></iframe>
    {#each corners as corner}
        <button type="button" class={`resize ${corner}`} aria-label={`Redimensionar pelo canto ${cornerNames[corner]}`}
            on:keydown={(event) => keyboard(event, corner)}
            on:pointerdown={(event) => begin(event, corner)} on:pointermove={move}
            on:lostpointercapture={end}></button>
    {/each}
</section>

<style>
    .floating {
        position: fixed;
        display: flex;
        flex-direction: column;
        box-sizing: border-box;
        min-width: 0;
        overflow: hidden;
        background: var(--tk-surface);
        color: var(--tk-text);
        border: 1px solid var(--tk-border-hi);
        border-radius: var(--tk-radius-lg);
        box-shadow: 0 2px 8px color-mix(in srgb, var(--tk-text) 8%, transparent);
    }
    .window-title { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    @media (prefers-reduced-motion: no-preference) {
        .floating.detached:not([hidden]) { animation: detached-open 220ms ease-out; }
        @keyframes detached-open {
            from { opacity: 0; transform: translateY(8px) scale(0.97); }
            to { opacity: 1; transform: none; }
        }
    }
    .floating[hidden] { display: none; }
    .window-controls { position: relative; display: flex; flex: 0 0 28px; }
    button { background: transparent; color: inherit; border: 0; font: inherit; }
    .title { flex: 1; min-width: 0; cursor: grab; touch-action: none; }
    .grip {
        position: absolute;
        top: 50%;
        left: 50%;
        width: 28px;
        height: 3px;
        translate: -50% -50%;
        border-radius: var(--tk-radius-md);
        background: var(--tk-muted);
        opacity: .65;
        pointer-events: none;
    }
    .title:active { cursor: grabbing; }
    .close {
        width: 32px;
        margin-right: 10px;
        border-radius: var(--tk-radius-md);
        color: var(--tk-muted);
        font-size: 1.15rem;
        line-height: 1;
        cursor: pointer;
    }
    .window-action {
        display: grid;
        place-items: center;
        width: 32px;
        border-radius: var(--tk-radius-md);
        color: var(--tk-muted);
        cursor: pointer;
    }
    .window-action svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; }
    .window-action:hover { background: var(--tk-surface-2); }
    .window-action:focus-visible, .title:focus-visible, .close:focus-visible, .resize:focus-visible {
        outline: 2px solid var(--tk-accent);
        outline-offset: -2px;
    }
    .close:hover { background: var(--tk-surface-2); }
    iframe { width: 100%; flex: 1; min-height: 0; border: 0; }
    .resize { position: absolute; padding: 0; width: 14px; height: 14px; touch-action: none; }
    .nw { top: 0; left: 0; cursor: nwse-resize; }
    .ne { top: 0; right: 0; cursor: nesw-resize; }
    .sw { bottom: 0; left: 0; cursor: nesw-resize; }
    .se { bottom: 0; right: 0; cursor: nwse-resize; border-right: 2px solid var(--tk-border-hi); border-bottom: 2px solid var(--tk-border-hi); }
</style>
