<script>
    export let text = "";
    export let title = "Progresso";
    export let latest = false;
    let expanded = false;
    $: expanded = latest;
</script>

<details class="progress-message" bind:open={expanded}>
    <summary>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>
        <span class="label">{title || "Progresso"}</span>
    </summary>
    <div class="content">{text}</div>
</details>

<style>
    .progress-message { box-sizing: border-box; width: 100%; max-width: 100%; min-width: 0; color: var(--txt-2); font-size: 12px; border-left: 1px solid var(--border); padding-left: 10px; }
    summary { display: flex; align-items: baseline; gap: 7px; cursor: pointer; list-style: none; min-width: 0; }
    summary::-webkit-details-marker { display: none; }
    summary:focus-visible { outline: 1px solid var(--txt-2); outline-offset: 4px; border-radius: var(--tk-radius-md, 8px); }
    svg { width: 12px; height: 12px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.5; transition: transform 200ms ease-out; }
    details[open] svg { transform: rotate(90deg); }
    .label { min-width: 0; overflow-wrap: anywhere; }
    .content { margin-top: 8px; color: var(--txt); white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6; }
</style>
