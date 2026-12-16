---
name: design-refs
description: "Use when the user wants design references, inspiration, UI components, motion, fonts, logos, mockups or assets from Diego's curated list (harness.diegoruas.com.br/recursos), or wants to redesign a screen that looks bland/lifeless. Opens the sites in a real browser through the design-refs MCP, looks at screenshots of the actual components, and returns a visual moodboard."
---

# Referências de design (design-refs MCP)

O MCP `design-refs` tem ~165 sites: o catálogo de https://harness.diegoruas.com.br/recursos mais os que só estavam em https://www.miguelvalinho.com/recursos (arquivos gráficos, capas, pôsteres, bibliotecas como 21st.dev, React Bits, ThreeUI). Ele abre os sites num Chromium headless e devolve os cards da galeria (com thumbnail primeiro, menu por último) e **screenshots** dos componentes. Julgue pelo que você vê na imagem, não pelo texto da página.

Ferramentas (comando `mcp__design_refs_<tool>` no bash, ou chamada direta de MCP):

| Ferramenta | Para quê |
|---|---|
| `design_find_sources({ query, kinds?, access?, limit? })` | ranking local dos sites, sem rede |
| `design_list_sources({ kind? })` | lista compacta de um tipo |
| `design_browse({ source_id, query?, shots=4, device?, max_items?, fast? })` | abre o site (a busca dele, se houver) e tira screenshot dos `shots` primeiros cards |
| `design_fetch({ url, screenshot="viewport"\|"full"\|"none", selector?, shots?, device? })` | abre um item ou um site de referência; `selector` recorta um elemento (`header`, `nav`, `footer`, `.pricing`, `main section:nth-of-type(2)`) |
| `design_refresh_catalog()` | baixa a lista de novo |

- `device: "mobile"` abre em 390×844. Use quando a tela do redesign é mobile.
- `fast: true` pula o browser (só HTML, sem imagem). Use só para varrer texto rápido.
- Cada screenshot fica salvo em `~/design-refs/AAAA-MM-DD/` (campo `file`). Cite os caminhos: é o moodboard do usuário.
- Screenshot custa contexto. `shots` 3-4 no browse; `screenshot: "full"` só quando a página inteira importa.

## Fluxo: redesign de uma tela

### 1. Veja a tela atual

- URL: `design_fetch({ url, screenshot: "full" })`. Imagem ou arquivo: abra com `read`. Código: rode e capture, ou leia o componente.
- Quebre a tela em blocos: navegação, hero/cabeçalho, conteúdo (cards, lista, tabela), formulário, CTA, estados (vazio, carregando, erro), rodapé.
- Diga em uma linha por bloco por que parece sem vida. Sinais comuns: tipografia sem contraste de tamanho/peso, tudo centralizado e simétrico, cinza sem acento de cor, cards iguais em grade, nenhuma imagem ou textura, nenhum movimento, botões genéricos.

### 2. Defina o pedido de cada bloco (sem rede)

| Campo | Exemplos |
|---|---|
| `kind` | código de componente → `component`; animação → `motion`; referência visual de seção/página → `inspiration`; fonte → `typography`; logo/identidade → `branding`; gerar textura/gradiente → `tool`; foto/ícone → `asset` |
| `objeto` | navbar, hero, pricing, dashboard, card, onboarding, empty state, 404, footer |
| `estilo` | o que o projeto já indica (DESIGN.md, CSS, marca) ou o que o usuário pediu: editorial, brutalista, minimalista, 3D, retrô |
| `stack` | react, shadcn, tailwind, gsap, motion (se o usuário vai copiar código) |

Pergunte só quando a resposta muda os sites e o contexto não resolve.

### 3. Escolha 2-4 fontes por bloco

1. `design_find_sources({ query: "objeto estilo stack", kinds, limit: 6 })`.
2. Prefira o site específico (navbar.gallery para navbar, 404s para 404) ao genérico. Prefira `hasSearch: true`.
3. Sempre inclua uma fonte de `motion` para pelo menos um bloco: movimento é o que mais tira a cara de site parado.
4. Diretórios, Pinterest e Awwwards só quando nada específico serve. Pule `access: "login"` (Mobbin etc., mostram tela de login) e `access: "blocked"` (Cloudflare barra o browser; se precisar muito, tente `mcp__firecrawl_scrape`).

### 4. Abra e olhe

- `design_browse({ source_id, query, shots: 4 })` em paralelo para as fontes escolhidas.
- Olhe cada screenshot. Descarte o que é genérico ou não combina com o estilo.
- Para os 2-3 melhores, abra o item: `design_fetch({ url: item.href })`. Se o item aponta para o site original, recorte o bloco: `design_fetch({ url, selector: "header" })`.
- Biblioteca de componentes (shadcn registries, cult-ui, skiper-ui etc.): abra a página do componente e anote o comando de instalação que aparece nela.
- Veio `hint` ou `renderError`: siga o hint ou troque por outro site do mesmo tipo. Se o screenshot mostra um checkpoint de bot, diga e troque.

### 5. Entregue um moodboard

Por bloco, 2-3 referências:

- link do item e de qual site veio, e o caminho do screenshot salvo;
- **o que roubar**, concreto e aplicável à tela: "título 96px serifado contra corpo 14px mono", "hover que revela a foto do projeto", "barra fixa que encolhe no scroll com blur", "cards em bento com um card 2×";
- se for código: comando de instalação ou arquivo a copiar, como o site mostrou.

Feche com 3-5 mudanças priorizadas para a tela (a de maior impacto primeiro). Não descreva um site que você não abriu; marque como "não verificado" o que veio só do catálogo.

## Pedido avulso (não é redesign)

Use os passos 2-5 direto. Exemplos:

- "navbar minimalista em react" → navbar.gallery (`shots: 4`), depois um registry shadcn se ele quiser código.
- "fonte serifada pra site editorial" → Fonts In Use (`query: "serif editorial"`), uma foundry aberta.
- "animação de troca de página" → Transitions.dev, Motion.dev; `design_fetch` na demo com `screenshot: "viewport"`.
- "ideias de 404" → 404s. Um site basta.
