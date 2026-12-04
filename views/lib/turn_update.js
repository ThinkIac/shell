// Keep completed activity above its update and continue the turn below it.
export function insertAssistantUpdate(history, message, makeStreaming) {
    if (message.turnUpdateId && history.some(item => item.turnUpdateId === message.turnUpdateId)) return history;
    const last = history[history.length - 1];
    if (last?.role !== 'assistant' || !last.streaming) return [...history, message];
    return [...history.slice(0, -1), { ...last, streaming: false }, message, makeStreaming()];
}
