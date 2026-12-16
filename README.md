<p align="center">
  <img src="docs/banner.svg" alt="design-refs: referências de design que o seu agente consegue ver" width="100%">
</p>

<p align="center">
  <img alt="MCP" src="https://img.shields.io/badge/MCP-server-111?style=flat-square">
  <img alt="Node" src="https://img.shields.io/badge/node-%E2%89%A522.19-3c873a?style=flat-square">
  <img alt="Plataformas" src="https://img.shields.io/badge/Linux%20%C2%B7%20macOS%20%C2%B7%20Windows-555?style=flat-square">
  <img alt="Fontes" src="https://img.shields.io/badge/fontes-165-ff6a3d?style=flat-square">
  <img alt="Licença Apache 2.0" src="https://img.shields.io/badge/licen%C3%A7a-Apache%202.0-blue?style=flat-square">
</p>

---

Um servidor **MCP** para quem desenha interfaces. Você pede *"quero deixar esse dashboard menos sem graça"* e o agente:

1. escolhe, entre **165 sites de referência curados**, os 2 a 4 que respondem ao pedido;
2. abre esses sites num **navegador de verdade** (Chromium headless);
3. devolve **screenshots dos componentes**: cards da galeria, um elemento recortado (`header`, `.pricing`) ou a página inteira;
4. monta um **moodboard** com link, imagem salva e *o que roubar* de cada referência.

O agente olha as imagens antes de recomendar. Ele não descreve um site que não viu.

<sub>Curadoria de <a href="https://harness.diegoruas.com.br/recursos">Diego Ruas</a> e <a href="https://www.miguelvalinho.com/recursos">Miguel Valinho</a>. Veja os <a href="#créditos">créditos</a>.</sub>

## O que ele faz

| Recurso | Como funciona |
|---|---|
| 🔎 **Busca local, sem rede** | Ranking em pt e en dos sites certos para o pedido (navbar → navbar.gallery, capa de livro → I Need a Book Cover, shader → ThreeUI). Responde em milissegundos. |
| 🖼️ **Screenshots dos componentes** | Recorta os cards da galeria, não a página toda. Ícones e logos em grade viram um card cada. |
| 🎞️ **Vídeos viram tiras de frames** | Galerias de motion (Design Spells, Launch Videos) mostram vídeos. Ele tira 3 frames do clipe para você ver o movimento. |
| 📱 **Desktop e mobile** | `device: "mobile"` abre em 390×844. |
| ✂️ **Recorte por seletor** | `selector: "header"` captura só a navbar de qualquer site. |
| 🍪 **Sem banner de cookie na frente** | Esconde avisos de consentimento só no visual. Nunca clica em nada. |
| 🗂️ **Moodboard salvo** | Toda captura fica em `~/design-refs/AAAA-MM-DD/`. |
| 🛡️ **Seguro por padrão** | O navegador não alcança endereços da sua rede local, nem por redirect. |

## Como funciona

```mermaid
flowchart LR
  A["Pedido<br/>'pricing editorial'"] --> B["design_find_sources<br/>ranking local"]
  B --> C["design_browse<br/>abre a galeria<br/>(busca do site, se houver)"]
  C --> D["Chromium headless<br/>via proxy seguro"]
  D --> E["cards + screenshots<br/>+ tiras de vídeo"]
  E --> F["design_fetch<br/>abre o item, recorta o bloco"]
  F --> G["Moodboard<br/>link · imagem · o que roubar"]
```

## Instalação

Requisitos: **Node 22.19 ou mais novo**. O **ffmpeg** é opcional e serve para as tiras de frames dos vídeos.

```bash
git clone https://github.com/pendiego/design-refs-mcp.git design-refs
cd design-refs
npm install
npm run install-browser   # baixa o Chromium certo para a versão instalada
npm test
```

<details>
<summary>ffmpeg (opcional)</summary>

| Sistema | Comando |
|---|---|
| macOS | `brew install ffmpeg` |
| Windows | `winget install ffmpeg` |
| Debian/Ubuntu | `sudo apt install ffmpeg` |

Sem ffmpeg, os cards de vídeo saem como screenshot comum. Em sites de vídeo em mp4, isso costuma ser um quadro preto, porque o Chromium não toca H.264.
</details>

## Configurar no seu agente

Aponte o cliente MCP para `src/server.mjs`, usando o caminho absoluto de onde você clonou.

<details open>
<summary><b>Claude Code</b></summary>

```bash
claude mcp add design-refs -- node /caminho/para/design-refs/src/server.mjs
```
</details>

<details>
<summary><b>Cursor, omp e outros clientes com <code>mcp.json</code></b></summary>

```json
{
  "mcpServers": {
    "design-refs": {
      "command": "node",
      "args": ["/caminho/para/design-refs/src/server.mjs"]
    }
  }
}
```
</details>

### A skill (recomendada)

`skill/design-refs/SKILL.md` ensina o agente a usar o MCP no fluxo de redesign. Ele olha a tela atual, quebra em blocos, escolhe fontes por bloco (sempre com uma de motion), abre os sites, olha os screenshots e entrega o moodboard. Copie ou crie um link da pasta para a pasta de skills do seu agente, por exemplo `~/.claude/skills/design-refs`.

## Ferramentas

| Ferramenta | Para quê | Parâmetros principais |
|---|---|---|
| `design_find_sources` | Ranking local dos sites para um pedido | `query`, `kinds`, `access`, `limit` |
| `design_list_sources` | Lista os sites de um tipo | `kind` |
| `design_browse` | Abre um site do catálogo e fotografa os cards | `source_id`, `query`, `shots` (padrão 4), `device`, `fast` |
| `design_fetch` | Abre qualquer página e tira screenshot | `url`, `screenshot` (`viewport`, `full` ou `none`), `selector`, `shots`, `device` |
| `design_refresh_catalog` | Baixa a lista de sites de novo e diz o que entrou e saiu | nenhum |

`kind` aceita `component`, `motion`, `inspiration`, `directory`, `branding`, `typography`, `tool`, `ai`, `mockup`, `asset` e `guide`. `fast: true` pula o navegador e lê só o HTML: é bem mais rápido, mas vem sem imagem.

## Exemplos de pedido

> *"Redesenha essa tela de configurações, tá muito sem vida."*
> O agente captura a tela, aponta o que falta em cada bloco e busca formulários e cards no Mobbin e no affectUI, microinterações no Design Spells e tipografia no Fonts In Use.

> *"Quero uma navbar minimalista em React."*
> navbar.gallery com 4 screenshots, depois um registry shadcn (cult-ui, skiper-ui) com o comando de instalação.

> *"Me mostra seções de preço editoriais."*
> unsection e 21st.dev buscando `pricing`, com o recorte de cada seção.

> *"Animação de troca de página."*
> Transitions.dev e Motion.dev, mais as tiras de frames de Launch Videos.

## O catálogo

| Arquivo | O que é |
|---|---|
| `data/recursos.md` | Lista de [harness.diegoruas.com.br/recursos](https://harness.diegoruas.com.br/recursos). O `design_refresh_catalog` substitui este arquivo. |
| `data/extra.md` | Sites adicionados só aqui, no mesmo formato. Hoje são os de [miguelvalinho.com/recursos](https://www.miguelvalinho.com/recursos) que faltavam na lista do harness. |
| `data/overrides.json` | Ajustes por URL: `tags` (pt e en), `search` (URL de busca com `{q}`, só se foi testada), `access` (`open`, `login` ou `blocked`) e `browse` (a página da galeria, quando o link principal é a home de marketing). |

Depois de editar algum desses arquivos, rode `npm run build:catalog`.

Para adicionar um site, coloque `- [Nome](https://url): descrição.` sob o `## Categoria` certo em `data/extra.md`, acrescente as tags em `overrides.json` e reconstrua o catálogo. Se um dia o site entrar na lista do harness, a cópia local é ignorada.

## Segurança

- Todo o tráfego do navegador passa por um proxy local. Ele recusa endereços privados, loopback, link-local e Tailscale, inclusive quando um site público redireciona para um deles.
- O HTTPS passa direto pelo proxy, sem ser aberto, então os sites veem o TLS do próprio Chromium.
- A captura é só de leitura: o MCP não clica, não preenche e não aceita nada nas páginas.

## Desenvolvimento

```bash
npm test                          # testes (rede só para o teste de bloqueio)
npm run smoke                     # liga o servidor via stdio e chama as ferramentas
node scripts/sweep.mjs out.json   # abre os 165 sites e diz o que funciona (~5 min)
```

| Variável | Efeito |
|---|---|
| `DESIGN_REFS_SHOTS` | Pasta onde as capturas são salvas |
| `DESIGN_REFS_CHROMIUM` | Usa outro binário do Chromium |

O Chromium sobe na primeira chamada que precisa dele e fecha 30 s depois que a última termina.

## Limitações

- Sites atrás da Cloudflare barram o navegador automático: Pexels, Awwwards, MoMA, maxibestof, Deck Gallery. A resposta traz uma dica para tentar outra ferramenta.
- Sites com login (Mobbin, Pinterest, Cosmos) mostram só a tela de entrada.
- A maioria das galerias busca dentro da própria página, sem URL de busca. Só 24 têm busca direta pelo MCP.
- Uma chamada com navegador leva de 1,5 a 3 s em sites leves e de 4 a 8 s em galerias pesadas.

## Créditos

<table>
  <tr>
    <td width="50%" valign="top">
      <b><a href="https://diegoruas.com.br">Diego Ruas</a></b><br>
      <sub>Criação do projeto e curadoria</sub><br><br>
      Idealizou o design-refs e mantém a lista de referências em <a href="https://harness.diegoruas.com.br/recursos">harness.diegoruas.com.br/recursos</a>, a base do catálogo.
    </td>
    <td width="50%" valign="top">
      <b><a href="https://www.miguelvalinho.com">Miguel Valinho</a></b><br>
      <sub>Curadoria</sub><br><br>
      Grande parte das referências vem da página <a href="https://www.miguelvalinho.com/recursos">miguelvalinho.com/recursos</a>, incluindo os 40 sites de <code>data/extra.md</code>.
    </td>
  </tr>
</table>

Os screenshots ficam só na máquina de quem usa, como referência pessoal. Este repositório não distribui imagens de terceiros. Os direitos de cada site e de cada design pertencem aos seus autores.

## Licença

[Apache 2.0](LICENSE).
