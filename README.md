# ThinkIac Shell

Interface principal do ThinkIac, visualmente derivada da experiência consolidada
na Aurora, mas sem pertencer a um agente.

O Shell é responsável por navegação, sessões, abas, aplicativos, canvas, tema,
mobile e composição da InputBar. A execução de IA passa por adapters em
`views/agents/`; trocar o agente da sessão não troca a aplicação.

Componentes do Shell não conhecem rotas, transporte ou chaves privadas de um
agente. Cada adapter implementa HTTP, recursos, streaming e capacidades; o
catálogo contém apenas metadados exibíveis pela interface.

## Estado atual

- Aurora: adapter funcional, usando o runtime existente.
- Scriba: listado como indisponível até expor loop, sessões e transporte.
- Seleção: persistida por sessão em `localStorage`.

## Acesso

`/view/shell/Index`

## Ações contextuais no cabeçalho

Um pacote pode declarar ações para o dropdown do cabeçalho de qualquer view,
inclusive a view de outro pacote. A declaração fica no `manifest` do
`package.json`:

```json
{
  "headerActions": [{
    "id": "edit-with-ai",
    "label": "Editar com IA",
    "description": "Abre o assistente sobre este projeto",
    "target": { "package": "projects", "view": "Editor" },
    "event": "ai:edit-project",
    "order": 20
  }]
}
```

Ao clicar, o Shell envia ao iframe da view alvo um `postMessage` de origem do
mesmo Runtime: `{ type: "thinkiac:header-action", version: 1, action, target }`.
A view alvo deve escutar o evento e validar `event.origin` antes de agir. O
manifest não executa código, não aceita URL arbitrária e não transporta payload
livre; a ação é apenas uma intenção nomeada que o pacote alvo escolhe suportar.
# Shell

## Contribuições de interface

O Shell descobre contribuições expostas pelo catálogo de apps. Lógos faz a
descoberta do pacote, mas é o Shell que interpreta estas partes de
`manifest`. O panorama geral está no [README do ThinkIac](../../README.md#extensões-de-interface).

### Menu

Um item compacto exige uma view dedicada, isto é, diferente de `Index` e
`Home`:

```json
{
  "manifest": {
    "menu": {
      "id": "my-package",
      "label": "Meu pacote",
      "target": "left",
      "view": "Widget",
      "order": 100,
      "hidden": true
    }
  }
}
```

`target` aceita `left` ou `right`; o valor ausente usa `left`. `hidden` define
apenas a visibilidade inicial, pois a escolha posterior do usuário prevalece.
`view` é obrigatória para o SideMenu e resolve uma view local do pacote. O
exemplo em produção é [`tasks`](../tasks/package.json).

### Ícones do manifesto

O Shell resolve, nesta ordem conceitual, a contribuição própria do menu e a
identidade do pacote:

1. `manifest.menu.icon` usa aquele ícone somente no menu; `menu.iconDark` é
   sua variante escura.
2. Sem `menu.icon`, o menu herda `manifest.icon`/`iconDark` do pacote.
3. `manifest.iconPreset` seleciona um ícone do catálogo do Shell por
   `{ "pack": "lucide", "name": "Terminal" }`.
4. Sem uma variante aplicável, o renderer usa seu fallback visual.

`icon` e `iconDark` são recursos do pacote, como `assets/icon.svg` ou PNG.
Use cor CSS válida em `color` e `bgColor` quando necessário; classes Tailwind
não são cores CSS. Veja [`openai-bridge`](../openai-bridge/package.json) para
arquivo SVG e [`terminal`](../terminal/package.json) para `iconPreset`.

### Widget no chat

`manifest.widget` não cria um item de menu. Ele registra uma linguagem de
bloco Markdown para o `MessageList` do Agent e hospeda a view em iframe. O
contrato, a altura e o bus de eventos estão em
[Widgets de pacote e bus de UI](../agent/docs/package-widgets-and-ui-bus.md).
## Notificações Web Push

Em HTTPS e em um navegador compatível, a faixa acima do InputBar oferece a
ativação para a conta autenticada. O clique na notificação abre a conversa.
A mensagem na tela bloqueada é genérica. O opt-in Android continua usando o
FlutterBridge.

Gere um par VAPID com `web-push generate-vapid-keys`. Configure
`THINKIAC_WEB_PUSH_PUBLIC_KEY`, `THINKIAC_WEB_PUSH_PRIVATE_KEY` e
`THINKIAC_WEB_PUSH_CONTACT` (um endereço `mailto:` ou URL HTTPS de contato)
no Shell. Configure o mesmo segredo aleatório `THINKIAC_WEB_PUSH_SIGNING_KEY`
no Shell e no Agent. Instale a versão do Agent que publica `shell:web-push`
ao concluir uma resposta HTTP. Persista o diretório
`runtime/system/web-push/data` entre reinícios em instalações de uma instância.

O hook `shell:web-push` recebe `{ intent, signature }`. A intenção é
`[id, subject, title, body, click, issuedAt]`, com `subject` da conta
autenticada, `click` apontando para a view do Shell e `issuedAt` em
milissegundos Unix. A assinatura hexadecimal usa HMAC-SHA256 sobre o prefixo
`thinkiac:web-push:v1` seguido de uma quebra de linha e do JSON da intenção.
