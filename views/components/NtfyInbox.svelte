<script>
    import { createEventDispatcher, onMount } from "svelte";
    import { api } from "../api";
    import { emitLocal as busEmitLocal, on as busOn } from "../lib/bus.js";
    import { resolveNotificationDeepLink } from "../lib/deep_link.js";
    import {
        formatParamValue,
        isExpiredError,
        isFailedResult,
        isUnavailableError,
        normalizeGovernancePending,
        permissionToolName,
        resultErrorMessage,
        shortSessionId,
        sortOldestFirst,
        timeAgo,
    } from "../lib/governance.js";
    import { createNotificationSoundPlayer } from "../lib/notification_sound.js";

    export let centerOpen = false;
    export let showToggle = false;

    // Fallback para notificações gravadas antes do campo dismissAfterMs existir.
    const AUTO_DISMISS_MS = 7000;
    const LOCAL_INBOX_KEY = "thinkiac:notification-inbox";
    const MAX_LOCAL_NOTIFICATIONS = 100;
    // The fetched queue is the badge's second source; polling keeps it live
    // while the center is closed. One small GET every 30 s.
    const GOVERNANCE_REFRESH_MS = 30000;
    const dispatch = createEventDispatcher();
    let items = [];
    let toast = null;
    let closeTimer = null;
    let paused = false;
    let sources = [];
    let answer = "";
    let sending = false;
    let promptInput = null;
    let remainingMs = null;
    let startedAt = 0;
    let soundPlayer = null;

    // ── Governance approvals ──────────────────────────────────────────
    // Two real sources, one queue, oldest first:
    // - cognitive-governance confirmations, fetched from
    //   GET /cognitive-governance/confirmations/pending (durable in SQLite,
    //   so they survive offline periods and reloads);
    // - Claude CLI permission requests, pushed into this inbox with
    //   kind === "governance" (in-memory on the server, 30 min timeout).
    // A decision is never consumed by viewing it: only a resolution clears
    // it. An approval that fails after a server restart is shown as expired
    // on its card, never hidden — denying still works then.
    let govPending = [];
    let govLoading = false;
    let govError = null;
    let govLoaded = false;
    let govRefreshTimer = null;
    const seenGovIds = new Set();

    $: unreadCount = items.length + govPending.length;
    $: dispatch("count", { count: unreadCount });
    $: interaction = toast?.interaction || null;
    $: dismissMs = dismissMsFor(toast);
    $: governanceQueue = sortOldestFirst([
        ...govPending.map((pending) => ({ source: "governance", ref: pending, at: pending.createdMs || 0 })),
        ...items
            .filter((item) => item.kind === "governance")
            .map((item) => ({ source: "permission", ref: item, at: item.receivedAt || 0 })),
    ]);
    $: if (centerOpen) loadGovernancePending();

    // Função, e não variável reativa: scheduleClose() roda dentro do mesmo
    // bloco síncrono que troca o toast, quando um `$:` ainda traria o valor
    // da notificação anterior.
    function dismissMsFor(notification) {
        // Uma pergunta não some sozinha, senão a resposta se perde no tempo.
        if (!notification || notification.interaction || notification.kind === "governance") return null;
        return notification.dismissAfterMs ?? AUTO_DISMISS_MS;
    }

    function localNotification(payload = {}) {
        const tags = Array.isArray(payload.tags) ? payload.tags.map(String) : String(payload.tags || "").split(",").filter(Boolean);
        const interaction = tags.includes("ui:confirm") ? { type: "confirm" } : tags.includes("ui:prompt") ? { type: "prompt" } : null;
        return { id: String(payload.id || tags.find((tag) => tag.startsWith("notify_id:"))?.slice(10) || `local-${Date.now()}`), title: String(payload.title || "ThinkIac"), message: String(payload.message || payload.body || ""), tags, click: payload.click || null, priority: Number(payload.priority) || 3, receivedAt: Date.now(), readAt: null, interaction, dismissAfterMs: interaction ? null : AUTO_DISMISS_MS, kind: payload.kind || null, requestId: payload.requestId || null };
    }
    function saveLocal() { try { localStorage.setItem(LOCAL_INBOX_KEY, JSON.stringify(items.slice(0, MAX_LOCAL_NOTIFICATIONS))); } catch { /* storage bloqueado */ } }
    function playSound(priority = 3) {
        soundPlayer?.play(priority);
    }

    function setToast(notification) {
        toast = notification;
        paused = false;
        answer = "";
        sending = false;
        remainingMs = null;
        scheduleClose();
        if (notification?.interaction?.type === "prompt") {
            setTimeout(() => promptInput?.focus(), 60);
        }
    }

    function closeToast() {
        if (closeTimer) clearTimeout(closeTimer);
        closeTimer = null;
        remainingMs = null;
        toast = null;
    }

    function scheduleClose() {
        if (closeTimer) clearTimeout(closeTimer);
        closeTimer = null;
        if (paused) return;
        const ms = remainingMs ?? dismissMsFor(toast);
        if (!ms) return;
        remainingMs = ms;
        startedAt = Date.now();
        closeTimer = setTimeout(closeToast, ms);
    }

    function pauseToast() {
        if (!window.matchMedia("(hover: hover)").matches) return;
        if (closeTimer) clearTimeout(closeTimer);
        closeTimer = null;
        // A barra é CSS e congela onde está; o timer precisa retomar pelo
        // tempo que sobrou, senão o toast some fora de hora com a barra cheia.
        if (remainingMs != null) remainingMs = Math.max(0, remainingMs - (Date.now() - startedAt));
        paused = true;
    }

    function resumeToast() {
        if (paused) {
            paused = false;
            scheduleClose();
        }
    }

    async function remove(notification) {
        if (!notification?.id) return;
        await api(`/inbox/${encodeURIComponent(notification.id)}`, "DELETE", null, "ntfy");
        items = items.filter((item) => item.id !== notification.id);
        saveLocal();
        if (toast?.id === notification.id) closeToast();
    }

    async function respond(action) {
        if (!toast || sending) return;
        const notification = toast;
        const value = action === "submit" ? answer.trim() : null;
        if (action === "submit" && !value) {
            promptInput?.focus();
            return;
        }

        sending = true;
        try {
            await api(
                `/inbox/${encodeURIComponent(notification.id)}/respond`,
                "POST",
                { action, value },
                "ntfy",
            );
            items = items.filter((item) => item.id !== notification.id);
            saveLocal();
            if (toast?.id === notification.id) closeToast();
        } catch (error) {
            sending = false;
            console.warn("[ntfy] resposta não registrada:", error?.message || error);
        }
    }

    function onPromptKey(event) {
        if (event.key === "Enter") {
            event.preventDefault();
            respond("submit");
        } else if (event.key === "Escape") {
            event.preventDefault();
            respond("cancel");
        }
    }

    async function activate(notification) {
        // O corpo do card só navega quando a notificação não espera resposta.
        if (notification?.interaction) return;
        const target = resolveNotificationDeepLink(notification?.click, window.location.origin);
        if (!target) return;

        // Uma decisão pendente nunca é consumida por ser vista: só uma
        // resolução a tira da fila. Navegar para o chat não a remove.
        if (notification?.kind !== "governance") await remove(notification);
        if (target.type === "external") {
            window.open(target.href, "_blank", "noopener,noreferrer");
            return;
        }
        busEmitLocal("agent:deep-link", target);
    }

    async function clearAll() {
        await api("/inbox", "DELETE", null, "ntfy");
        // Pending decisions are never cleared silently: the server refuses
        // to dismiss action_required notifications, and the panel does the
        // same locally. Only a resolution removes them.
        items = items.filter((item) => item.kind === "governance");
        saveLocal();
        closeToast();
    }

    async function receive(payload, { local = false } = {}) {
        if (!payload?.message && !payload?.body) return;
        const result = local ? null : await api("/inbox", "POST", payload, "ntfy");
        const notification = result?.notification || localNotification(payload);
        if (!notification) return;
        items = [notification, ...items.filter((item) => item.id !== notification.id)]
            .sort((a, b) => b.receivedAt - a.receivedAt)
            .slice(0, MAX_LOCAL_NOTIFICATIONS);
        saveLocal();
        setToast(notification);
        playSound(notification.priority);
    }

    function subscribe(channel) {
        const base = String(channel?.url || "https://ntfy.sh").replace(/\/+$/, "");
        const topic = encodeURIComponent(channel?.topic || "");
        if (!topic || typeof EventSource === "undefined") return;
        const source = new EventSource(`${base}/${topic}/sse`);
        source.onmessage = (event) => {
            try {
                const payload = JSON.parse(event.data);
                if (payload.event === "message") receive(payload);
            } catch {
                // Ignora keep-alives e mensagens SSE que não sejam JSON ntfy.
            }
        };
        sources.push(source);
    }

    function notificationSessionId(notification) {
        if (!notification?.click) return null;
        try {
            const url = new URL(notification.click, window.location.origin);
            if (url.searchParams.get("open") !== "chat") return null;
            return url.searchParams.get("session");
        } catch {
            return null;
        }
    }

    function consumeSessionNotifications({ sessionId } = {}) {
        if (!sessionId) return;
        // Reading a session never consumes its pending decisions: only a
        // resolution clears them (see resolveNotification).
        items = items.filter((item) =>
            item.interaction || item.kind === "governance" || notificationSessionId(item) !== sessionId,
        );
        if (!toast?.interaction && toast?.kind !== "governance" && notificationSessionId(toast) === sessionId) closeToast();
        saveLocal();
    }

    function resolveNotification({ sessionId, requestId } = {}) {
        items = items.filter((item) => !(item.kind === "governance" && item.requestId === requestId && notificationSessionId(item) === sessionId));
        if (toast?.kind === "governance" && toast.requestId === requestId) closeToast();
        saveLocal();
        // A decision resolved elsewhere also leaves the fetched queue.
        loadGovernancePending();
    }

    // ── Governance queue: fetch + resolve ────────────────────────────

    async function loadGovernancePending() {
        if (govLoading) return;
        govLoading = true;
        try {
            const result = await api("/confirmations/pending", "GET", null, "cognitive-governance");
            if (isFailedResult(result)) {
                govError = resultErrorMessage(result, "Não foi possível carregar as aprovações pendentes.");
                return;
            }
            const rows = Array.isArray(result) ? result : [];
            const previous = new Map(govPending.map((item) => [item.id, item]));
            const normalized = rows.map(normalizeGovernancePending).filter(Boolean);
            const fresh = normalized.filter((item) => !seenGovIds.has(item.id));
            normalized.forEach((item) => seenGovIds.add(item.id));
            govPending = sortOldestFirst(
                normalized.map((item) => {
                    const old = previous.get(item.id);
                    return old ? { ...item, expired: old.expired, error: old.error, confirmAlways: old.confirmAlways } : item;
                }),
            );
            govError = null;
            // A new pending calls for attention even with the center closed;
            // the first load only fills the queue, it never toasts.
            if (govLoaded && fresh.length && !centerOpen) {
                const first = fresh[0];
                setToast({
                    id: `gov-toast:${first.id}`,
                    title: "Aprovação necessária",
                    message: first.reason || `A ação ${first.tool} aguarda sua aprovação.`,
                    click: `${window.location.origin}${window.location.pathname}?open=chat&session=${encodeURIComponent(first.sessionId)}`,
                    priority: 5,
                    kind: "governance",
                    requestId: first.id,
                    receivedAt: Date.now(),
                });
                playSound(5);
            }
            govLoaded = true;
        } finally {
            govLoading = false;
        }
    }

    function refreshGovernanceOnVisible() {
        if (!document.hidden) loadGovernancePending();
    }

    function openGovChat(pending) {
        if (!pending?.sessionId) return;
        const target = resolveNotificationDeepLink(
            `${window.location.origin}${window.location.pathname}?open=chat&session=${encodeURIComponent(pending.sessionId)}`,
            window.location.origin,
        );
        if (!target) return;
        busEmitLocal("agent:deep-link", target);
    }

    function askApproveAlways(pending) {
        if (!pending) return;
        pending.confirmAlways = true;
        govPending = govPending;
    }

    function cancelApproveAlways(pending) {
        if (!pending) return;
        pending.confirmAlways = false;
        govPending = govPending;
    }

    async function resolveGovernancePending(pending, approved, { always = false } = {}) {
        if (!pending || pending.busy) return;
        pending.busy = true;
        pending.error = null;
        pending.confirmAlways = false;
        govPending = govPending;
        const result = await api(
            "/confirmations/resolve",
            "POST",
            { sessionId: pending.sessionId, decisionId: pending.id, approved },
            "cognitive-governance",
        );
        if (isFailedResult(result)) {
            const message = resultErrorMessage(result, approved ? "Não foi possível aprovar esta ação." : "Não foi possível negar esta ação.");
            pending.busy = false;
            pending.error = message;
            // After a server restart the original action is gone from
            // memory: approving is refused, denying still works. Keep the
            // card visible as expired instead of hiding it.
            if (approved && isExpiredError(message)) pending.expired = true;
            govPending = govPending;
            return;
        }
        if (toast?.requestId === pending.id) closeToast();
        if (always && approved) {
            // "Approve always" also switches this session to automatic mode.
            // Blocked actions stay blocked; everything else stops asking.
            const policy = await api("/policy", "POST", { sessionId: pending.sessionId, mode: "auto" }, "cognitive-governance");
            if (isFailedResult(policy)) {
                govError = `Aprovado uma vez, mas não foi possível mudar a sessão para o modo automático: ${resultErrorMessage(policy, "unknown error")}`;
            }
        }
        govPending = govPending.filter((entry) => entry.id !== pending.id);
        loadGovernancePending();
    }

    async function resolvePermissionItem(item, decision) {
        if (!item?.requestId || item.busy) return;
        const sessionId = notificationSessionId(item);
        if (!sessionId) {
            item.error = "Não foi possível identificar a sessão dona deste pedido.";
            items = items;
            return;
        }
        item.busy = true;
        item.error = null;
        items = items;
        const result = await api("/permission/resolve", "POST", { request_id: item.requestId, session_id: sessionId, decision });
        item.busy = false;
        if (isFailedResult(result)) {
            const message = resultErrorMessage(result, decision === "allow" ? "Não foi possível aprovar este pedido." : "Não foi possível negar este pedido.");
            item.error = message;
            // The request lives only in memory with a timeout: once it is
            // gone there is nothing left to resolve, so the card can be
            // removed locally.
            if (isUnavailableError(message)) item.unavailable = true;
            items = items;
            return;
        }
        // Other clients (and the chat card) learn about it through the bus.
        busEmitLocal("notifications:resolved", { sessionId, requestId: item.requestId });
        items = items.filter((entry) => entry.id !== item.id);
        saveLocal();
        if (toast?.id === item.id) closeToast();
    }

    function removePermissionItem(item) {
        items = items.filter((entry) => entry.id !== item?.id);
        saveLocal();
        if (toast?.id === item?.id) closeToast();
    }

    function unlockSound() { soundPlayer?.unlock(); }

    onMount(() => {
        soundPlayer = createNotificationSoundPlayer(window);
        const offSessionRead = busOn("ntfy:session-read", consumeSessionNotifications);
        const offPush = busOn("notifications:push", (payload) => receive(payload, { local: true }));
        const offResolve = busOn("notifications:resolved", resolveNotification);
        const unlockEvents = ["pointerdown", "keydown"];
        unlockEvents.forEach((event) => window.addEventListener(event, unlockSound, { once: true }));
        document.addEventListener("visibilitychange", refreshGovernanceOnVisible);
        govRefreshTimer = setInterval(() => {
            if (!document.hidden) loadGovernancePending();
        }, GOVERNANCE_REFRESH_MS);
        let disposed = false;

        Promise.all([
            api("/inbox", "GET", null, "ntfy"),
            api("/channels", "GET", null, "ntfy"),
        ]).then(([saved, channels]) => {
            if (disposed) return;
            let cached = [];
            try { cached = JSON.parse(localStorage.getItem(LOCAL_INBOX_KEY) || "[]"); } catch { /* segue sem cache */ }
            items = [...(Array.isArray(saved) ? saved : []), ...(Array.isArray(cached) ? cached : [])]
                .filter((item, index, list) => item?.id && list.findIndex((entry) => entry.id === item.id) === index)
                .sort((a, b) => (b.receivedAt || 0) - (a.receivedAt || 0))
                .slice(0, MAX_LOCAL_NOTIFICATIONS);
            for (const channel of Array.isArray(channels) ? channels : []) subscribe(channel);
        });
        loadGovernancePending();

        return () => {
            disposed = true;
            if (closeTimer) clearTimeout(closeTimer);
            if (govRefreshTimer) clearInterval(govRefreshTimer);
            govRefreshTimer = null;
            document.removeEventListener("visibilitychange", refreshGovernanceOnVisible);
            sources.forEach((source) => source.close());
            sources = [];
            offSessionRead();
            offPush();
            offResolve();
            unlockEvents.forEach((event) => window.removeEventListener(event, unlockSound));
            soundPlayer?.dispose();
            soundPlayer = null;
        };
    });
</script>

<div class="ntfy-root" aria-live="polite">
    {#if showToggle}
        <button class="inbox-toggle" class:has-unread={unreadCount > 0} on:click={() => (centerOpen = !centerOpen)} aria-label="Abrir notificações" aria-expanded={centerOpen}>
            <svg viewBox="0 0 20 20" fill="none" width="15" height="15" aria-hidden="true"><path d="M15.2 8.4a5.2 5.2 0 0 0-10.4 0c0 6-2 6.2-2 7.1h14.4c0-.9-2-1.1-2-7.1ZM8 17.2h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
            {#if unreadCount}<span>{unreadCount > 9 ? "9+" : unreadCount}</span>{/if}
        </button>
    {/if}
    {#if centerOpen}
        <section class="inbox-center" role="dialog" aria-label="Notificações">
            <header><strong>Notificações</strong><button on:click={clearAll} disabled={!items.some((item) => item.kind !== "governance")}>Limpar</button></header>
            {#if govLoading || govError || governanceQueue.length}
                <div class="gov-section">
                    <div class="gov-section-head">
                        <strong>Aprovações pendentes ({governanceQueue.length})</strong>
                        <button on:click={loadGovernancePending} disabled={govLoading}>{govLoading ? "Carregando…" : "Atualizar"}</button>
                    </div>
                    {#if govError}<p class="gov-error" role="alert">{govError}</p>{/if}
                    {#each governanceQueue as entry (entry.ref.id)}
                        {#if entry.source === "governance"}
                            {@const pending = entry.ref}
                            <article class="gov-card" class:expired={pending.expired}>
                                <div class="gov-card-head">
                                    <strong>{pending.tool}{pending.target ? ` (${pending.target})` : ""}</strong>
                                    {#if pending.policySource}<span class="gov-badge">{pending.policySource}</span>{/if}
                                </div>
                                <p class="gov-question">{pending.question || pending.reason}</p>
                                {#if pending.reason && pending.question && pending.reason !== pending.question}<p class="gov-reason">{pending.reason}</p>{/if}
                                <dl class="gov-meta">
                                    <div><dt>Sessão</dt><dd>{shortSessionId(pending.sessionId)}</dd></div>
                                    <div><dt>Aguardando</dt><dd>{timeAgo(pending.createdAt, Date.now(), "pt")}</dd></div>
                                </dl>
                                {#if pending.signature}<code class="gov-signature">{pending.signature}</code>{/if}
                                {#if pending.params.length}
                                    <table class="gov-params">
                                        {#each pending.params as param (param.name)}
                                            <tr><th scope="row">{param.name}</th><td>{formatParamValue(param.value)}</td></tr>
                                        {/each}
                                    </table>
                                {/if}
                                {#if pending.expired}
                                    <p class="gov-expired" role="alert">Expirada após reinício do servidor — a ação precisa ser proposta novamente. Negar continua a funcionar.</p>
                                {/if}
                                {#if pending.error}<p class="gov-error" role="alert">{pending.error}</p>{/if}
                                {#if pending.confirmAlways}
                                    <p class="gov-always-note">Aprovar esta ação e mudar esta sessão para o modo automático? As próximas ações deixarão de pedir aprovação (as bloqueadas continuam bloqueadas).</p>
                                    <div class="gov-actions">
                                        <button class="ghost" on:click={() => cancelApproveAlways(pending)} disabled={pending.busy}>Voltar</button>
                                        <button class="primary" on:click={() => resolveGovernancePending(pending, true, { always: true })} disabled={pending.busy}>Sim, aprovar sempre</button>
                                    </div>
                                {:else}
                                    <div class="gov-actions">
                                        <button class="ghost" on:click={() => openGovChat(pending)}>Ver no chat</button>
                                        <button class="ghost" on:click={() => resolveGovernancePending(pending, false)} disabled={pending.busy}>{pending.cancelLabel || "Negar"}</button>
                                        <button class="ghost" on:click={() => askApproveAlways(pending)} disabled={pending.busy || pending.expired}>Aprovar sempre</button>
                                        <button class="primary" on:click={() => resolveGovernancePending(pending, true)} disabled={pending.busy || pending.expired}>{pending.confirmLabel || "Aprovar uma vez"}</button>
                                    </div>
                                    <p class="gov-consequence">Aprovar executa a ação proposta uma vez. Negar bloqueia-a.</p>
                                {/if}
                            </article>
                        {:else}
                            {@const item = entry.ref}
                            <article class="gov-card" class:unavailable={item.unavailable}>
                                <div class="gov-card-head">
                                    <strong>{permissionToolName(item.message) || "Aprovação necessária"}</strong>
                                    <span class="gov-badge">claude-cli</span>
                                </div>
                                <p class="gov-question">{item.message}</p>
                                <dl class="gov-meta">
                                    <div><dt>Sessão</dt><dd>{shortSessionId(notificationSessionId(item))}</dd></div>
                                    <div><dt>Aguardando</dt><dd>{timeAgo(new Date(item.receivedAt).toISOString(), Date.now(), "pt")}</dd></div>
                                </dl>
                                {#if item.error}<p class="gov-error" role="alert">{item.error}</p>{/if}
                                {#if item.unavailable}
                                    <p class="gov-expired" role="alert">Este pedido já não está disponível — expirou ou já foi respondido.</p>
                                    <div class="gov-actions">
                                        <button class="ghost" on:click={() => removePermissionItem(item)}>Remover</button>
                                    </div>
                                {:else}
                                    <div class="gov-actions">
                                        <button class="ghost" on:click={() => activate(item)}>Ver no chat</button>
                                        <button class="ghost" on:click={() => resolvePermissionItem(item, "deny")} disabled={item.busy}>Negar</button>
                                        <button class="primary" on:click={() => resolvePermissionItem(item, "allow")} disabled={item.busy}>Aprovar</button>
                                    </div>
                                    <p class="gov-consequence">Aprovar deixa a ferramenta correr uma vez. Negar bloqueia-a. Pedidos do terminal não têm aprovar-sempre.</p>
                                {/if}
                            </article>
                        {/if}
                    {:else}
                        {#if govLoading}<p class="gov-loading">Carregando aprovações…</p>{/if}
                    {/each}
                </div>
            {/if}
            {#if items.filter((item) => item.kind !== "governance").length}
                {#each items.filter((item) => item.kind !== "governance") as item (item.id)}
                    <button class="inbox-item" on:click={() => activate(item)}>
                        <span><strong>{item.title}</strong><p>{item.message}</p></span><i aria-hidden="true"></i>
                    </button>
                {/each}
            {:else if !governanceQueue.length && !govLoading}<p class="empty">Nenhuma notificação.</p>{/if}
        </section>
    {/if}
    {#if toast}
        <article
            class="toast"
            class:interactive={interaction}
            on:mouseenter={pauseToast}
            on:mouseleave={resumeToast}
            on:click={() => activate(toast)}
            role={interaction ? "alertdialog" : "status"}
            aria-label={interaction ? toast.title : undefined}
            tabindex="0"
        >
            <div class="toast-head">
                <div class="toast-icon"><svg viewBox="0 0 20 20" fill="none" width="17" height="17" aria-hidden="true"><path d="M10 2.5v9m0 3.5h.01M3.6 16.5h12.8c.8 0 1.3-.87.9-1.56L10.9 3.8a1.04 1.04 0 0 0-1.8 0L2.7 14.94c-.4.69.1 1.56.9 1.56Z" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
                <div class="toast-copy"><strong>{toast.title}</strong><p class:wrap={interaction}>{toast.message}</p></div>
                <button class="dismiss" on:click|stopPropagation={() => (toast.kind === "governance" ? closeToast() : interaction ? respond("cancel") : remove(toast))} aria-label={toast.kind === "governance" ? "Fechar notificação" : interaction ? "Cancelar" : "Dispensar notificação"}><svg viewBox="0 0 16 16" fill="none" width="15" height="15"><path d="m4 4 8 8m0-8-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>
            </div>

            {#if interaction?.type === "prompt"}
                <div class="toast-form">
                    <input
                        bind:this={promptInput}
                        bind:value={answer}
                        on:keydown={onPromptKey}
                        placeholder="Sua resposta"
                        disabled={sending}
                        aria-label="Resposta"
                    />
                    <div class="toast-actions">
                        <button class="ghost" on:click={() => respond("cancel")} disabled={sending}>Cancelar</button>
                        <button class="primary" on:click={() => respond("submit")} disabled={sending || !answer.trim()}>Enviar</button>
                    </div>
                </div>
            {:else if interaction?.type === "confirm"}
                <div class="toast-actions">
                    <button class="ghost" on:click={() => respond("cancel")} disabled={sending}>Cancelar</button>
                    <button class="primary" on:click={() => respond("confirm")} disabled={sending}>Confirmar</button>
                </div>
            {:else if dismissMs}
                {#key toast.id}
                    <div class="timebar" aria-hidden="true">
                        <span style="animation-duration: {dismissMs}ms" class:paused></span>
                    </div>
                {/key}
            {/if}
        </article>
    {/if}

</div>

<style>
    .ntfy-root { position: fixed; z-index: 200; top: 0; right: 0; color: var(--txt); font-family: var(--font-body); pointer-events: none; }
    .inbox-toggle { position: fixed; z-index: 61; right: 8px; bottom: 1px; display:flex; align-items:center; gap:3px; height:20px; padding:0 5px; border:0; border-radius:5px; background:transparent; color:var(--txt-2); font:11px var(--font-body); cursor:pointer; pointer-events:auto; }.inbox-toggle:hover,.inbox-toggle:focus-visible { outline:0; background:var(--overlay-2); color:var(--txt); }.inbox-toggle.has-unread { color:var(--txt); }.inbox-toggle span { min-width:13px; padding:0 3px; border-radius:999px; background:var(--overlay-3); text-align:center; }
    .inbox-center { position:fixed; z-index:62; right:8px; bottom:56px; width:min(360px,calc(100vw - 24px)); max-height:min(480px,calc(100dvh - 80px)); overflow:auto; pointer-events:auto; border:1px solid var(--border-hi); border-radius:var(--r-lg); background:var(--bg-elevated); box-shadow:0 2px 8px rgba(0,0,0,.08); }.inbox-center header { display:flex; align-items:center; justify-content:space-between; padding:12px 13px; border-bottom:1px solid var(--border); font-size:13px; }.inbox-center header button { border:0; background:transparent; color:var(--txt-2); font:inherit; cursor:pointer; }.inbox-item { display:flex; width:100%; gap:9px; align-items:flex-start; padding:11px 13px; border:0; border-bottom:1px solid var(--border); background:transparent; color:var(--txt); text-align:left; cursor:pointer; }.inbox-item:hover { background:var(--overlay-2); }.inbox-item > span { min-width:0; flex:1; }.inbox-item i { width:6px; height:6px; margin-top:5px; border-radius:50%; background:var(--txt-2); }.empty { margin:0; padding:20px 13px; color:var(--txt-2); font-size:12px; }

    /* ── Governance approvals ─────────────────────────────────────── */
    /* One queue, oldest first: cognitive-governance confirmations
       (fetched, durable) and claude-cli permission requests (pushed,
       in-memory). A pending decision is never dismissed by viewing it,
       clearing the inbox, or reading its session — only a resolution
       removes it. */
    .gov-section { border-bottom: 1px solid var(--border); }
    .gov-section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 13px 4px; font-size: 12px; }
    .gov-section-head strong { font-size: 12.5px; }
    .gov-section-head button { border: 0; background: transparent; color: var(--txt-2); font: inherit; cursor: pointer; }
    .gov-section-head button:disabled { opacity: .5; cursor: default; }
    .gov-card { padding: 11px 13px 12px; border-bottom: 1px solid var(--border); }
    .gov-card:last-child { border-bottom: 0; }
    .gov-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
    .gov-card-head strong { font-size: 13px; font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; }
    .gov-badge { flex: 0 0 auto; padding: 1px 6px; border: 1px solid var(--border-hi); border-radius: 999px; color: var(--txt-2); font-size: 10.5px; font-weight: 600; white-space: nowrap; }
    .gov-question { margin: 6px 0 0; color: var(--txt); font-size: 12.5px; line-height: 1.4; overflow-wrap: anywhere; }
    .gov-reason { margin: 4px 0 0; color: var(--txt-2); font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; }
    .gov-meta { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 8px 0 0; font-size: 11.5px; }
    .gov-meta div { display: flex; gap: 4px; }
    .gov-meta dt { color: var(--txt-2); }
    .gov-meta dd { margin: 0; color: var(--txt); }
    .gov-signature { display: block; margin: 8px 0 0; padding: 7px 9px; border-radius: var(--r-md, 9px); background: var(--overlay-2); color: var(--txt); font-size: 11.5px; line-height: 1.4; overflow-wrap: anywhere; white-space: pre-wrap; }
    .gov-params { width: 100%; margin: 8px 0 0; border-collapse: collapse; font-size: 11.5px; }
    .gov-params th, .gov-params td { padding: 3px 0; border-top: 1px solid var(--border); text-align: left; vertical-align: top; overflow-wrap: anywhere; }
    .gov-params th { padding-right: 8px; color: var(--txt-2); font-weight: 600; white-space: nowrap; }
    .gov-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 10px; }
    .gov-actions button { padding: 7px 12px; border-radius: var(--r-md, 9px); border: 1px solid transparent; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
    .gov-actions button:disabled { opacity: .5; cursor: default; }
    .gov-actions .ghost { border-color: var(--border-hi); background: transparent; color: var(--txt-2); }
    .gov-actions .ghost:hover:not(:disabled) { background: var(--overlay-2); color: var(--txt); }
    .gov-actions .primary { background: var(--accent); color: var(--accent-txt, #fff); }
    .gov-actions .primary:hover:not(:disabled) { filter: brightness(1.07); }
    .gov-consequence, .gov-always-note { margin: 8px 0 0; color: var(--txt-2); font-size: 11.5px; line-height: 1.4; }
    .gov-error, .gov-expired { margin: 8px 0 0; padding-left: 8px; border-left: 2px solid var(--accent); color: var(--txt); font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; }
    .gov-loading { margin: 0; padding: 8px 13px 12px; color: var(--txt-2); font-size: 12px; }

    .toast { position: fixed; top: calc(var(--safe-top, 0px) + 60px); right: 18px; width: min(360px, calc(100vw - 36px)); padding: 13px 13px 0; border: 1px solid var(--border-hi); border-radius: var(--r-lg); background: var(--bg-elevated); box-shadow: 0 2px 8px rgba(0,0,0,.08); cursor: pointer; pointer-events: auto; overflow: hidden; animation: enter 240ms ease-out both; }
    .toast.interactive { cursor: default; padding-bottom: 13px; }
    .toast-head { display: flex; gap: 11px; align-items: flex-start; }
    .toast-icon { flex: 0 0 31px; height: 31px; display: grid; place-items: center; border-radius: 9px; background: var(--accent-dim); color: var(--txt); }
    .toast-copy { min-width: 0; flex: 1; padding-top: 1px; } .toast-copy strong, .inbox-item strong { display: block; font-size: 13px; font-weight: 600; line-height: 1.25; } .toast-copy p, .inbox-item p { margin: 3px 0 0; color: var(--txt-2); font-size: 12px; line-height: 1.35; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .toast-copy p.wrap { white-space: normal; overflow: visible; }
    .dismiss, .inbox-item button { flex: 0 0 auto; display: grid; place-items: center; width: 26px; height: 26px; border: 0; border-radius: 7px; background: transparent; color: var(--txt-2); cursor: pointer; } .dismiss:hover, .inbox-item button:hover { background: var(--overlay-2); color: var(--txt); }

    /* ── Resposta (confirm / prompt) ── */
    .toast-form { margin-top: 11px; }
    .toast-form input { width: 100%; padding: 8px 10px; border: 1px solid var(--border-hi); border-radius: var(--r-md, 9px); background: var(--bg); color: var(--txt); font: inherit; font-size: 13px; }
    .toast-form input:focus { outline: none; border-color: var(--accent); }
    .toast-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
    .toast-actions button { padding: 7px 14px; border-radius: var(--r-md, 9px); border: 1px solid transparent; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
    .toast-actions button:disabled { opacity: .5; cursor: default; }
    .toast-actions .ghost { border-color: var(--border-hi); background: transparent; color: var(--txt-2); }
    .toast-actions .ghost:hover:not(:disabled) { background: var(--overlay-2); color: var(--txt); }
    .toast-actions .primary { background: var(--accent); color: var(--accent-txt, #fff); }
    .toast-actions .primary:hover:not(:disabled) { filter: brightness(1.07); }

    /* ── Barra de tempo ── */
    .timebar { margin: 11px -13px 0; height: 3px; background: var(--overlay-2); }
    /* transform-origin à direita: a barra se consome da esquerda para a direita. */
    .timebar span { display: block; height: 100%; background: var(--accent); transform-origin: right; animation-name: drain; animation-timing-function: linear; animation-fill-mode: forwards; }
    .timebar span.paused { animation-play-state: paused; }
    @keyframes drain { from { transform: scaleX(1); } to { transform: scaleX(0); } }

    @keyframes enter { from { opacity: 0; transform: translateY(-8px) scale(.985); } to { opacity: 1; transform: translateY(0) scale(1); } }
    @media (prefers-reduced-motion: reduce) { .toast { animation: none; } .timebar span { animation-duration: 0s !important; transform: scaleX(1); } }
    @media (max-width: 767px) { .inbox-toggle { bottom:auto; top:8px; right:52px; }.inbox-center { top:48px; bottom:auto; right:12px; }.toast { top: calc(var(--safe-top, 0px) + 55px); right: 12px; width: calc(100vw - 24px); border-radius: 16px; padding: 14px 14px 0; } .toast.interactive { padding-bottom: 14px; } .timebar { margin: 12px -14px 0; } }
</style>
