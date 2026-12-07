export async function getActivityPreferenceKey(request = fetch) {
    const response = await request('/auth/get', { cache: 'no-store' });
    if (!response.ok) throw new Error('Não foi possível identificar o usuário.');
    const data = await response.json();
    const id = (data.data ?? data).id;
    if (id == null || id === '') throw new Error('Não foi possível identificar o usuário.');
    return `shell:busy-activity:${encodeURIComponent(id)}`;
}

export function selectBusyActivity(entries, preference) {
    if (preference === null) return entries.find((entry) => entry.defaultActivity);
    return entries.find((entry) => entry.id === preference);
}
