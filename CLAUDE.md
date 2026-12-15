# OKRoad · OKRs BRASAS

Webapp Apps Script de OKRs (substitui o Qulture.Rocks). Instalação, telas e regras:
`README.md`. Especificação: Google Doc "Webapp OKRs BRASAS - documento base"
(`1UyIPCizqbIsYo8RQ2EajmHdDknkQd57yVp3nqZ-1LyY`).

## Decisões (Adriane, 15/12/2026)

- Nome do app: **OKRoad** (ela escolheu; sugestões eram Checkpoint, Rumo, Bússola, Alvo).
- **Com botão de modo escuro** (🌙), tema BRASAS completo (`Tema.html` 1.2).
- Escopo construído: **Fase 1 completa** do documento (Home, Unidades, drawer do KR,
  check-in, assistente de objetivo, KR, modelos, replicação em lote, Admin).
- Arquivos agrupados em menos `.gs`/`.html` que o documento sugere (ela cola à mão no
  editor): `Okr.gs` junta Ciclos/Objetivos/KRs/CheckIns; `Js.html` junta js_app/js_api/js_components.

## Decisões de implementação (ainda abertas no documento — confirmar com ela)

- Teto padrão 100% (Config `TETO_PROGRESSO`); card mostra o valor real.
- Colaborador pode criar/editar **objetivo individual próprio** (o documento não fecha
  se OKR individual entra na fase 1).
- Apagar objetivo/lote: só admin; objetivo com check-in é **arquivado** (`arquivado`).
- Modelo de objetivo das unidades criado como "Sustentabilidade da unidade" (exemplo do
  documento) — editável em Admin › Modelos.
- Valores em % são guardados como número "cheio" (92 = 92%).

## Login pelo Hub (decidido por ela em 15/12/2026)

- Só abre pelo Hub (`?s=TOKEN`, aba SESSOES do Hub via `HUB_SS_ID`), como Horas/VR/VT.
  Acesso exigido: `webokr` (prop. `HUB_ACESSO`). O card no Hub ela mesma vai fazer.
- Toda chamada da tela passa por `chamar(token, fn, args)` (Auth.gs), com lista fechada
  `FUNCOES_TELA_`. **Função nova chamada pela tela = acrescentar nessa lista.**
  Sem sessão validada, `usuarioAtual_()` falha. Perfis seguem vindo da aba Colaboradores.
- Sem token: a tela manda para `HUB_URL?next=<app>?kr=` (o Hub só aceita `next` se o
  Hub tiver `URL_WEBOKR`).

## Estrutura de dados

Colunas de cada aba em `ESQUEMA_` (Db.gs). Extras em relação ao documento:
`Objetivos.arquivado`, `KRs.meta_max` (faixa), `Modelos.conjunto/tipo_manter/ordem`,
`Replicacoes.titulo`, aba `Historico_Progresso`. Mesmo KR entre unidades =
`replicacao_id` + `ordem`. Comentário sem valor = linha em `CheckIns` com `valor` vazio
e `origem = comentario`.

Cache_Progresso guarda só valor/progresso por KR; esperado, status e "desatualizado"
são recalculados a cada abertura (dependem da data de hoje).

## Tema BRASAS

- Usa `Tema.html` **1.2** (completo) — cópia de `Desktop/Claude/modelo-tema`. Não editar aqui.
- Deploy: criar no Apps Script um arquivo do tipo **HTML** chamado `Tema` com o conteúdo
  do arquivo — sem ele o app não abre.
- Específico do app (`Css.html`): tokens `--st-*` (status verde/amarelo/vermelho/neutro,
  texto e fundo), `--bar-*` (barras), `--marca-esperado`, `--sel-bg`, `--err-row`,
  declarados nos dois modos. Formulários usam `input.inp` (largura cheia, vence o
  `input[type=number]` de 64px do tema). Grade da replicação usa `input.cel` (texto, para
  aceitar "92,5%").
- Gráfico Chart.js: cores lidas dos tokens e redesenho ao trocar o tema (MutationObserver).

## Verificação

- 15/12/2026: sintaxe de todos os `.gs` e do `<script>` conferida (esprima); toda chamada
  `api/gravar` da tela tem função no servidor. **Ainda não aberto no navegador nem rodado no
  Apps Script** — conferir na primeira publicação (claro, escuro, celular).
