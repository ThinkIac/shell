// Keep completed activity above its update and continue the turn below it.
export function insertAssistantUpdate(history, message, makeStreaming) {
    if (message.turnUpdateId && history.some(item => item.turnUpdateId === message.turnUpdateId)) return history;
    const index = history.findLastIndex(item => item.role === 'assistant' && item.streaming);
    if (index < 0) return [...history, message];
    const last = history[index];
    const next = makeStreaming();
    if (last.turnId) {
        next.turnId = last.turnId;
        next.id = `turn:${last.turnId}:after:${message.turnUpdateId}`;
    }
    return [...history.slice(0, index), { ...last, streaming: false }, message, next, ...history.slice(index + 1)];
}
