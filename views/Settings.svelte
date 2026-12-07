<script>
    import { onMount } from 'svelte';
    import { assertSurface } from '../../ui-schema/index.js';
    import SettingsFormSurface from '../../ui-schema/views/SettingsFormSurface.svelte';
    import { bootstrapInputBarEntries, busyActivities } from './lib/inputbar_bootstrap.js';
    import { getActivityPreferenceKey, selectBusyActivity } from './lib/busy_activity.js';
    import { getTheme, THEME_KEY } from './theme.js';

    let theme = 'dark';
    let preferenceKey;
    let preference;
    let error = '';

    $: selected = selectBusyActivity($busyActivities, preference);
    $: unavailable = Boolean(preference && !selected);
    $: state = { activity: selected?.id ?? (unavailable ? preference : '') };
    $: surface = assertSurface({
        version: 1,
        kind: 'settings-form',
        actions: { 'shell.save-activity': { intent: 'write' } },
        submitAction: 'shell.save-activity',
        forms: {
            preferences: {
                fields: [{
                    name: 'activity',
                    component: 'select',
                    label: 'Atividade durante o processamento',
                    disabled: preference === undefined,
                    options: [
                        { value: '', label: 'Nenhuma' },
                        ...(unavailable ? [{ value: preference, label: 'Atividade indisponível', disabled: true }] : []),
                        ...$busyActivities.map(({ id, settingsLabel }) => ({ value: id, label: settingsLabel }))
                    ]
                }]
            }
        }
    });

    function sync(event) {
        if (!event || event.key === THEME_KEY || event.key === null) theme = getTheme();
        if (!preferenceKey || (event && event.key !== preferenceKey && event.key !== null)) return;
        try { preference = localStorage.getItem(preferenceKey); }
        catch { error = 'Não foi possível ler a preferência deste navegador.'; }
    }

    onMount(() => {
        let active = true;
        sync();
        window.addEventListener('storage', sync);
        Promise.all([getActivityPreferenceKey(), bootstrapInputBarEntries()]).then(([key]) => {
            if (!active) return;
            preferenceKey = key;
            sync();
        }).catch((cause) => {
            if (active) error = cause.message;
        });
        return () => {
            active = false;
            window.removeEventListener('storage', sync);
        };
    });

    function saveActivity(name, value) {
        try {
            localStorage.setItem(preferenceKey, value);
            preference = value;
            error = '';
        } catch {
            error = 'Não foi possível salvar a preferência neste navegador.';
        }
    }
</script>

<main data-theme={theme}>
    <SettingsFormSurface {surface} {state} onFieldChange={saveActivity} />
    {#if error}<p role="alert">{error}</p>{/if}
</main>

<style>
    main {
        --tk-bg: #111111;
        --tk-surface: #181818;
        --tk-border: rgba(255,255,255,.09);
        --tk-border-hi: rgba(255,255,255,.16);
        --tk-muted: #888888;
        --tk-text: #f5f5f5;
        --tk-font: 'Ubuntu', system-ui, sans-serif;
        --tk-radius-md: 8px;
        box-sizing: border-box;
        min-height: 100dvh;
        background: var(--tk-bg);
        color: var(--tk-text);
        font-family: var(--tk-font);
        padding: 1rem;
    }
    main[data-theme='light'] {
        --tk-bg: #ffffff;
        --tk-surface: #f5f5f5;
        --tk-border: rgba(0,0,0,.10);
        --tk-border-hi: rgba(0,0,0,.18);
        --tk-muted: #666666;
        --tk-text: #1a1a1a;
        color-scheme: light;
    }
    main[data-theme='dark'] { color-scheme: dark; }
</style>
