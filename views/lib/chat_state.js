// Shared by the Shell and the legacy Agent surface. No browser storage.
export function newMessageId() {
    return globalThis.crypto?.randomUUID?.() ?? `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function messageId(message) {
    return message?.id ?? message?.messageId ?? message?.metadata?.messageId ?? null;
}

export function streamingIndex(history, turnId = null) {
    return history.findLastIndex(item => item.role === 'assistant' && item.streaming
        && (!turnId || !item.turnId || item.turnId === turnId));
}

export function ensureAssistant(history, turnId = null) {
    const index = streamingIndex(history, turnId);
    if (index >= 0) {
        if (!turnId || history[index].turnId) return history;
        const id = history.some(item => item.turnId === turnId) ? history[index].id : `turn:${turnId}`;
        return history.map((item, i) => i === index ? { ...item, turnId, id } : item);
    }
    const persisted = turnId ? history.findLastIndex(item => item.role === 'assistant' && item.turnId === turnId && !item.turnUpdateId) : -1;
    if (persisted >= 0) return history.map((item, i) => i === persisted ? { ...item, streaming: true } : item);
    return [...history, {
        id: turnId ? `turn:${turnId}` : newMessageId(), turnId,
        role: 'assistant', content: '', streaming: true, steps: [],
        allReasoning: null, thinkingExpanded: false, pendingPermissions: [],
    }];
}

export function confirmUserMessage(history, data, extractRefs, insert) {
    const id = data.messageId ?? data.metadata?.messageId;
    const index = history.findIndex(item => item.role === 'user' && (id
        ? messageId(item) === id
        : Boolean(item._localEchoContent || item.queued) && (item._localEchoContent === data.text || item.content === data.text)));
    if (index >= 0) return history.map((item, i) => {
        if (i !== index) return item;
        const { _localEchoContent, ...rest } = item;
        return { ...rest, ...(id ? { id } : {}), queued: false, metadata: data.metadata ?? item.metadata };
    });
    const refs = extractRefs(data.text);
    return insert(history, { id: id ?? newMessageId(), role: 'user', content: refs.content,
        attachments: refs.attachments, metadata: data.metadata });
}

// Incorporate a snapshot without losing pending sends or events received while
// the request was in flight. A matched server message acknowledges the echo.
export function mergeHistorySnapshot(snapshot, current = [], before = [], preserveStreaming = true) {
    if (!snapshot.length) return current;
    const merged = [...snapshot];
    for (const item of current) {
        const id = messageId(item);
        const match = id ? merged.findIndex(other => messageId(other) === id) : -1;
        const changed = !before.includes(item);
        if (match >= 0) {
            if (item.streaming && (changed || preserveStreaming)) merged[match] = item;
        } else if (item._localEchoContent || item.queued || changed) {
            merged.push(item);
        }
    }
    return merged;
}

// Weak keys preserve component identity for legacy callers without ids.
const legacyKeys = new WeakMap();
export function messageKey(message) {
    const id = messageId(message);
    if (id) return id;
    if (!legacyKeys.has(message)) legacyKeys.set(message, newMessageId());
    return legacyKeys.get(message);
}
