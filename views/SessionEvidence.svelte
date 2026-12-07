<script>
  import { onMount, tick } from 'svelte';
  import ModalSheet from '../../ui-dialogs/views/components/ModalSheet.svelte';
  import { api } from './api.js';

  export let sessionId;
  let entries = [];
  let selected = null;
  let entry = null;
  let listError = '';
  let detailError = '';
  let loadingList = true;
  let loadingDetail = false;
  let detailRequest = 0;
  let heading;
  let list;

  const request = (id) => api(
    `/sessions/${encodeURIComponent(sessionId)}/evidence${id ? `?id=${encodeURIComponent(id)}` : ''}`,
    'GET', null, 'agent-evidence', { timeoutMs: 12000 },
  );

  async function loadList() {
    listError = '';
    loadingList = true;
    const result = await request();
    if (Array.isArray(result?.entries)) entries = result.entries;
    else listError = result?.error || 'Não foi possível carregar as evidências.';
    loadingList = false;
  }

  async function openEntry(item) {
    const requestId = ++detailRequest;
    selected = item;
    entry = null;
    detailError = '';
    loadingDetail = true;
    await tick();
    heading?.focus();
    const result = await request(item.id);
    if (requestId !== detailRequest) return;
    if (result?.entry) entry = result.entry;
    else detailError = result?.error || 'Não foi possível abrir a evidência.';
    loadingDetail = false;
  }

  async function goBack() {
    const id = selected.id;
    detailRequest++;
    selected = null;
    entry = null;
    await tick();
    list?.querySelector(`[data-evidence-id="${id}"]`)?.focus();
  }

  onMount(() => { void loadList(); });
</script>

<ModalSheet open centered size="wide" label="Evidências da sessão" on:close>
  {#if selected}
    <button type="button" class="action" on:click={goBack}>Voltar à lista</button>
    <h2 tabindex="-1" bind:this={heading}>{selected.title}</h2>
    <p>{selected.description}</p>
    <code>{selected.id}</code>
    {#if loadingDetail}
      <p role="status">Carregando evidência…</p>
    {:else if detailError}
      <p role="alert">{detailError}</p>
      <button type="button" class="action" on:click={() => openEntry(selected)}>Tentar novamente</button>
    {:else if entry?.stale}
      <p role="status">Evidência desatualizada. Consulte a fonte atual na conversa.</p>
    {:else if entry}
      <pre>{entry.content}</pre>
    {/if}
  {:else}
    <h2>Evidências da sessão</h2>
    {#if loadingList}
      <p role="status">Carregando evidências…</p>
    {:else if listError}
      <p role="alert">{listError}</p>
      <button type="button" class="action" on:click={loadList}>Tentar novamente</button>
    {:else if entries.length === 0}
      <p>Nenhuma evidência salva nesta sessão.</p>
    {:else}
      <ul bind:this={list}>
        {#each entries as item (item.id)}
          <li>
            <button type="button" data-evidence-id={item.id} on:click={() => openEntry(item)}>
              <strong>{item.title}</strong>
              <span>{item.description}</span>
              {#if item.stale}<small>Desatualizada</small>{/if}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</ModalSheet>

<style>
  h2 { margin: .35rem 2rem .65rem 0; overflow-wrap: anywhere; font-size: 1.15rem; }
  p, code { color: var(--tk-muted); overflow-wrap: anywhere; }
  ul { display: grid; gap: .5rem; padding: 0; margin: 0; list-style: none; }
  button { color: inherit; cursor: pointer; font: inherit; }
  li button, .action {
    border: 1px solid var(--tk-border);
    border-radius: var(--tk-radius-md);
    background: var(--tk-surface);
    padding: .6rem .75rem;
  }
  li button { display: grid; gap: .25rem; width: 100%; text-align: left; overflow-wrap: anywhere; }
  li button:hover, .action:hover { background: var(--tk-surface-2); }
  li span, small { color: var(--tk-muted); }
  pre {
    padding: .8rem;
    border-radius: var(--tk-radius-md);
    background: var(--tk-surface-2);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-family: var(--tk-mono);
  }
</style>
