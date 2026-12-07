<script>
    import { createEventDispatcher, onMount } from "svelte";
    import InputBar from "../InputBar.svelte";
    import PreviewEnvironment from "../../../branch-preview/views/Environment.svelte";
    import StructuredInput from "./StructuredInput.svelte";

    export let sessionId;
    export let initialRequest = "";
    export let isMobile = false;
    const dispatch = createEventDispatcher();

    let work = null;
    let request = initialRequest;
    let busy = true;
    let rewriting = false;
    let loaded = false;
    let error = "";
    let closed = false;
    let timer;

    const running = new Set(["discovering", "blueprint_draft", "workspace_ready", "implementing", "validating"]);
    const terminal = new Set(["awaiting_review", "failed", "cancelled", "completed"]);
    const labels = {
        discovering: "Investigando o repositório",
        blueprint_draft: "Preparando a especificação",
        awaiting_decisions: "Aguardando requisitos",
        awaiting_approval: "Aguardando aprovação",
        workspace_ready: "Preparando workspace Git",
        implementing: "Construindo a revisão aprovada",
        validating: "Verificando as alterações",
        awaiting_review: "Pronto para revisão",
        failed: "Etapa interrompida",
        cancelled: "Construção cancelada",
        completed: "Revisão concluída",
    };

    function update(next) {
        if (closed) return;
        work = next;
        clearTimeout(timer);
        if (running.has(work?.status)) timer = setTimeout(refresh, 1500);
    }

    async function call(path, body) {
        const response = await fetch(path, body ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId, ...body }),
        } : { cache: "no-store" });
        const result = await response.json().catch(() => null);
        if (response.status === 404) throw new Error("O Engineer ainda não está disponível neste runtime.");
        if (response.status === 401 || response.status === 403) throw new Error("A sessão precisa de acesso de administrador ao Engineer.");
        if (!response.ok || !result || !("work" in result)) {
            throw new Error(result?.error || "Não foi possível acessar o Engineer. Tente novamente.");
        }
        return result.work;
    }

    async function refresh() {
        try {
            update(await call(`/engineer/spec?sessionId=${encodeURIComponent(sessionId)}`));
            loaded = true;
            error = "";
        } catch (cause) {
            error = cause.message;
        }
    }

    async function start(text) {
        const description = text.trim();
        if (!description || busy) return;
        if (description.length > 12_000) {
            request = description;
            error = "Informe um pedido de até 12.000 caracteres.";
            return;
        }
        busy = true;
        error = "";
        try {
            const next = rewriting
                ? await call("/engineer/spec/rewrite", { workId: work.id, revision: work.revision, request: description })
                : await call("/engineer/spec", { request: description });
            rewriting = false;
            update(next);
            request = "";
        } catch (cause) {
            request = description;
            error = cause.message;
        } finally {
            busy = false;
        }
    }

    async function decide(event) {
        const { responses, acknowledge, reject } = event.detail;
        try {
            const next = await call("/engineer/spec/respond", { workId: work.id, revision: work.revision, responses });
            acknowledge();
            update(next);
        } catch (cause) {
            reject(cause.message);
        }
    }

    async function cancel() {
        if (busy || !work) return;
        busy = true;
        try {
            update(await call("/engineer/spec/cancel", { workId: work.id, revision: work.revision }));
        } catch (cause) {
            error = cause.message;
        } finally {
            busy = false;
        }
    }

    onMount(() => {
        refresh().then(() => {
            busy = false;
            if (!closed && !work && !error && initialRequest.trim()) start(initialRequest);
        });
        return () => {
            closed = true;
            clearTimeout(timer);
        };
    });
</script>

<section class="spec-panel" aria-label="Engineer">
    <header>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect width="8" height="8" x="3" y="3" rx="2"/><path d="M7 11v4a2 2 0 0 0 2 2h2"/><rect width="8" height="8" x="13" y="13" rx="2"/></svg>
        <h2>Engineer</h2>
        {#if work || busy}<span role="status">{work ? labels[work.status] : "Carregando…"}</span>{/if}
    </header>

    {#if error}
        <p role="alert">{error}</p>
        <button type="button" on:click={refresh} disabled={busy}>Atualizar estado</button>
    {/if}
    {#if work?.error}<p role="alert">{work.error}</p>{/if}

    {#if work?.specification}
        {#if work.summary}<p>{work.summary}</p>{/if}
        <details>
            <summary>Blueprint{#if work.baseRef} · Git {work.baseRef.slice(0, 12)}{/if}</summary>
            <a download="blueprint.md" href={"data:text/markdown;charset=utf-8," + encodeURIComponent(work.specification)}>Baixar Blueprint</a>
            <pre>{work.specification}</pre>
        </details>
    {/if}

    {#if work?.workspace}
        <p>Branch <code>{work.workspace.branch}</code></p>
        <p>Worktree <code>{work.workspace.root}</code></p>
        {#if terminal.has(work.status)}
            {#key work.id}
                <PreviewEnvironment endpoint="/engineer/spec/preview" context={{ sessionId, workId: work.id }} />
            {/key}
        {/if}
    {/if}

    {#if work?.validation}
        <details open>
            <summary>{work.validation.passed ? "Verificações do workspace passaram" : "Falhas nas verificações do workspace"}</summary>
            <ul>
                {#each work.validation.errors as check}<li>{check}</li>{/each}
                {#each work.validation.files as file}<li><code>{file}</code></li>{/each}
            </ul>
        </details>
    {/if}

    {#if work?.implementation}
        <details>
            <summary>Relato da implementação e dos testes</summary>
            <pre>{work.implementation}</pre>
        </details>
    {/if}

    {#if work?.steps?.length && !rewriting}
        {#key work.revision + work.status}
            <StructuredInput steps={work.steps} allowEscape={false} on:send={decide} />
        {/key}
        {#if work.status === "awaiting_approval"}
            <button type="button" on:click={() => { rewriting = true; request = ""; }}>Pedir ajustes</button>
        {:else if work.status === "awaiting_decisions"}
            <button type="button" on:click={cancel} disabled={busy}>Cancelar especificação</button>
        {/if}
    {:else if loaded || busy}
        {#if rewriting}<button type="button" disabled={busy} on:click={() => { rewriting = false; request = ""; }}>Voltar ao plano</button>{/if}
        <InputBar
            bind:value={request}
            {sessionId}
            {isMobile}
            textOnly
            specMode
            loading={running.has(work?.status)}
            composerDisabled={busy || !rewriting && !!work && !terminal.has(work.status)}
            on:stop={cancel}
            on:exit-spec={() => dispatch("close")}
            placeholder={rewriting ? "Quais ajustes você quer no plano?" : "O que você quer construir?"}
            sendLabel={rewriting ? "Enviar ajustes" : "Preparar especificação"}
            on:send={(event) => start(event.detail.text)}
        />
    {/if}
</section>

<style>
    .spec-panel {
        display: grid;
        gap: .5rem;
        width: min(100%, 760px);
        margin: 0 auto;
        padding-bottom: .25rem;
        color: var(--tk-text);
    }
    header { display: flex; align-items: center; gap: .5rem; padding: 0 1rem; }
    header svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; }
    h2, p { margin: 0; }
    h2 { font-size: .875rem; font-weight: 500; }
    header span { color: var(--tk-muted); font-size: .8rem; }
    details, p, button { margin-inline: 1rem; font-size: .8rem; }
    summary { cursor: pointer; }
    button {
        background: var(--tk-surface);
        color: var(--tk-text);
        border: 1px solid var(--tk-border);
        border-radius: var(--tk-radius-md);
        padding: .35rem .55rem;
        font: inherit;
        justify-self: start;
        cursor: pointer;
    }
    button:disabled { opacity: .5; cursor: default; }
    pre {
        max-height: 14rem;
        overflow: auto;
        border: 1px solid var(--tk-border);
        border-radius: var(--tk-radius-md);
        padding: .75rem;
        background: var(--tk-surface);
        white-space: pre-wrap;
        overflow-wrap: anywhere;
    }
    code { overflow-wrap: anywhere; }
</style>
