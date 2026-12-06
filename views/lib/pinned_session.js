// pinned_session.js — a sessão fixada do Widget de Sessões
// (views/Sessions.svelte).
//
// Contrato com o Minimous (docs/sessions-pinned-default.md):
// a sessão default do dono — `minimous:session.default` — é a sessão
// fixada: o Shell mostra-a no topo do Widget de Sessões, sempre visível
// com a Sidebar aberta, fora da paginação e dos filtros.
//
// O registo da default carrega `pinned: true`, `kind: 'default'` e o id
// estável `'default'` (ver `minimous/src/session.type`,
// `isDefaultSession`/`isPinnedSession`). Este módulo espelha esse
// predicado e aceita qualquer uma das três marcas, porque o registo pode
// chegar ao Shell por vias diferentes (lista do runtime, cache local,
// Minimous). Sem o Minimous instalado, a sessão `id: 'default'` do
// próprio runtime já é tratada como fixada — o visual não depende do
// pacote existir.
//
// Sem nenhuma sessão default na lista, `pinnedSessionPlaceholder`
// devolve a linha que abre a 'default' a pedido (o fluxo existente de
// `selectSession` cria-a no runtime ao abrir o histórico).

export const DEFAULT_SESSION_ID = 'default';

export const PINNED_SESSION_TITLE = 'Sessão default';

export function isDefaultSession(session) {
  if (!session) return false;
  return session.id === DEFAULT_SESSION_ID
    || session.kind === 'default'
    || session.pinned === true
    || session.isDefault === true;
}

// Nome simétrico ao do Minimous (`isPinnedSession`): no Widget, "fixada"
// e "default" são a mesma sessão.
export function isPinnedSession(session) {
  return isDefaultSession(session);
}

// Separa a fixada do resto, preservando a ordem das restantes. Quando
// há mais de uma sessão marcada como default, a primeira vence e as
// outras ficam na lista normal — nunca se perdem sessões.
export function splitPinnedSession(sessions) {
  const list = Array.isArray(sessions) ? sessions : [];
  const index = list.findIndex((session) => isDefaultSession(session));
  if (index === -1) return { pinned: null, rest: [...list] };
  return {
    pinned: list[index],
    rest: [...list.slice(0, index), ...list.slice(index + 1)],
  };
}

// Linha de recurso quando a lista carregou mas não traz nenhuma
// default: abrir a 'default' a pedido, pelo fluxo normal de seleção.
export function pinnedSessionPlaceholder() {
  return {
    id: DEFAULT_SESSION_ID,
    kind: 'default',
    pinned: true,
    title: PINNED_SESSION_TITLE,
    created_at: null,
    placeholder: true,
  };
}
