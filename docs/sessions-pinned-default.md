# Sessão fixada no Widget de Sessões

A sessão default do Minimous (`minimous:session.default`) é a sessão
**fixada** do dono: aparece no topo do Widget de Sessões
(`views/Sessions.svelte`), sempre visível com a Sidebar aberta, fora da
paginação e dos filtros.

## Onde vive

| Peça | Ficheiro |
|---|---|
| Widget de Sessões | `views/Sessions.svelte` (montado por `views/MenuList.svelte`, item `sessions`; coluna direita no desktop, painel direito no mobile) |
| Deteção da fixada | `views/lib/pinned_session.js` (+ `pinned_session.test.js`) |
| Contrato (testes) | `test/contract.test.js` → `describe('sessão fixada no Widget de Sessões')` |
| Este documento | `docs/sessions-pinned-default.md` |

O Widget de Sessões **não** é o widget `Conversations` (`views/
ChatSessionsCompact.svelte`, coluna esquerda): esse lista abas de chat
(`chatTabs`, com `pinned` por aba) e não muda aqui. A Sidebar em si
(`views/Sidebar.svelte`) também não muda — o widget já lá vive; só o
seu conteúdo ganha a linha fixa no topo.

## Fonte das sessões

`Sessions.svelte` carrega `GET /sessions/list?includeStatus=1` (rota do
runtime do agente, via `views/api.js`). Não havia nenhum conceito de
sessão default ou fixada nessa lista: a ordenação vinha do servidor, a
paginação é de 4 em 4 por data, e o único "fixo" local eram os
favoritos (`shell:favorite-sessions:v1`, `views/lib/
favorite_sessions.js`) — preferência do utilizador, não a default
canónica. Continua tudo igual para as restantes sessões.

## Contrato com o Minimous

O lado Minimous (`ThinkIac/minimous`, `src/session.type` — repo ainda
por criar no GitHub, ver "Dependência" abaixo) expõe a default como
fixada:

- registo da default: `id: 'default'`, `kind: 'default'`,
  `pinned: true` (`DEFAULT_SESSION_ID`, exportado);
- `listSessions` devolve a default primeiro;
- `isDefaultSession(session)` / `isPinnedSession(session)` são os
  predicados canónicos;
- os eventos `minimous:session.branched` / `merged` /
  `summary.ready` levam `parentPinned: true`.

O Shell espelha o predicado em `views/lib/pinned_session.js` e aceita
**qualquer uma das três marcas** (`id === 'default'`,
`kind === 'default'`, `pinned === true`, mais `isDefault === true`),
porque o registo pode chegar por vias diferentes (lista do runtime,
cache local, Minimous).

## Regras de renderização

1. A linha fixada fica **acima** da lista paginada, com o título
   "Sessão principal", e **não entra** nos filtros (só favoritos / só
   ativas) nem na paginação — está sempre visível quando a Sidebar
   está aberta.
2. A fixada **não se repete** na lista abaixo (`splitPinnedSession`
   tira-a do resto).
3. A linha fixada **não tem** estrela de favorito (o fixo é
   intrínseco, não uma preferência) nem **botão de apagar**; o
   `deleteSession` recusa ainda `id: 'default'` por guarda, para
   qualquer chamada. Isto concretiza a regra do Minimous — "a default
   nunca é apagada" — e protege o `sessionId` por omissão do próprio
   Shell (`'default'`).
4. A linha fixada mantém os indicadores das outras linhas: anel de
   progresso do Bag, ponto de "a trabalhar" / "nova resposta", estado
   ativo e data de criação.
5. **Degradação sem Minimous:** o Shell não depende do pacote estar
   instalado — a sessão `id: 'default'` do próprio runtime já é
   tratada como fixada. Se a lista carregou e não traz nenhuma
   default, mostra-se uma linha de recurso ("Sessão principal") que abre
   a `'default'` a pedido pelo fluxo normal de seleção; se o
   carregamento falhou, não se inventa nenhuma sessão.

## Dependência

O repo `ThinkIac/minimous` **não existe** no GitHub (a criação via
App dá 403; o João vai criá-lo). O lado Minimous deste contrato vive
por agora só na árvore local (`~/workspace/minimous`, testes
107/107). O lado Shell deste PR funciona sozinho, só com o
`id: 'default'` — quando o Minimous for instalado no perfil, a mesma
linha passa a ser alimentada pelo registo `pinned: true` do pacote,
sem mudar o Shell.

## Como verificar (visual)

1. Abrir o Shell com a Sidebar aberta (no desktop, a coluna direita
   aberta — é onde vive o widget `Sessions`; no mobile, o painel
   direito).
2. No topo do widget, acima da lista paginada, ver o cartão
   "Sessão principal" com fundo cinza quando não está selecionado.
3. Mudar de página na paginação, ligar "só favoritos" ou "só ativas":
   a linha fixada continua no topo, sem se mover nem desaparecer.
4. Clicar na linha fixada: abre a conversa contínua (default) e deixa o fundo branco.
5. Confirmar que a linha fixada não tem estrela nem botão de apagar,
   e que a mesma sessão não aparece repetida na lista abaixo.
