# OKRoad · OKRs BRASAS

Webapp (Google Apps Script) que substitui o módulo de OKRs do Qulture.Rocks. Os dados
ficam na planilha **DB_OKR** (uma aba por assunto). Guia: documento
"Webapp OKRs BRASAS - documento base" no Drive.

Esta é a **Fase 1** do documento: ciclos, unidades/times, colaboradores, objetivos, KRs,
check-in, cálculo de progresso, modelos de KR e replicação em lote, telas Minha Home,
Unidades e detalhe do KR, e a área Admin.

## O que tem na tela

| Aba / parte | O que faz |
|---|---|
| **Header** | Seletor de ciclo (★ = atual), botão **＋ Novo** (objetivo, replicar, ciclo), seu nome e perfil, ← Hub, 🌙 modo escuro |
| **Minha Home** | Seu % geral, seus times com barra de %, **KRs pendentes de check-in** (em vermelho, sem atualizar há mais de 7 dias), seus objetivos |
| **Unidades e times** | Lista lateral com busca, filtro por tipo/regional e ordem por %; painel com os objetivos e KRs da unidade escolhida; filtros Todos / Off track / Desatualizados / Com metas parciais; item **Empresa** no topo |
| **📊 Dashboard** (admin e gestor) | Tabela com todos os KRs: busca, filtros por time, regional, situação e perspectiva, ordenar pelo título da coluna, escolher colunas, baixar em Excel. Os filtros ficam guardados no navegador |
| **🏆 Ranking** (dentro do Dashboard) | Unidades lado a lado, um KR por coluna, para OKRs criados com "Replicar para unidades" |
| **📈 Analytics** (admin e gestor) | Planejamento (colaboradores com OKR, objetivos sem KR ou sem alinhamento) e Monitoramento (KRs atualizados em 7/14/30 dias, no ritmo, quem não atualizou com botão de copiar e-mails, adesão por time). Gestor vê só os times que lidera |
| **Detalhe do KR** (clique no KR) | Realizado, meta, %, planejado para hoje, gráfico planejado × realizado, **Atividades** (check-ins, comentários, edições) e **Mais informações** |
| **Atualizar indicador** | Novo valor acumulado, data, perspectiva (4 opções), comentário |
| **Novo objetivo** | Assistente em 4 etapas: Geral › Fundamentação › Mais detalhes (privado, alinhado a) › Revisão. Depois já abre o formulário de KR |
| **Menu ⋯ do KR** | Editar, metas parciais, mover para cima/baixo, **pausar/retomar**, apagar |
| **Metas parciais** | Mensal ou datas livres, digitando o acumulado ou o incremento. Em KR replicado, dá para aplicar a mesma curva nas outras unidades do lote |
| **Duplicar objetivo** | Para o mesmo ciclo ou outro ciclo aberto, com progresso zerado. Funciona a partir de ciclo encerrado |
| **⬇️ Exportar** | Excel com objetivos, KRs, metas parciais e check-ins. Na unidade (gestor dela ou admin) ou em Admin › Ciclos (ciclo inteiro) |
| **KR** | Título, finalidade (aumentar, reduzir, manter, entregável), valor inicial e meta, unidade, responsável, contribuintes, fonte do dado |
| **🧬 Replicar para unidades** | Origem (modelo, objetivo existente ou do zero) › Unidades (marca as que entram; quem já tem vem desmarcada) › Valores (grade; dá para **colar coluna do Sheets**, "aplicar a todas" e regra do modelo) › Revisar e criar (linha com erro fica vermelha e bloqueia) |
| **Admin** | Ciclos (criar, marcar atual, encerrar/reabrir, copiar OKRs de outro ciclo), Times e Colaboradores (com **colar lista**), Modelos de KR, Replicações (desfazer lote), Configurações |

## Regras principais

- **Progresso do KR**: aumentar `(atual − inicial) / (meta − inicial)`; reduzir
  `(inicial − atual) / (inicial − meta)`; manter acima/abaixo/faixa; entregável 0% ou 100%.
- **Teto** (padrão 100%): no cálculo o KR conta até o teto; o card mostra o valor real
  (ex.: 187%). Corrige o caso Botafogo.
- **Meta igual ao valor inicial ou vazia não salva** (corrige o "0 de 0 = 100%" de Bangu).
- Objetivo = média dos KRs. Time = média dos objetivos do time. Empresa = média dos
  objetivos de nível empresa; sem eles, média das unidades (com aviso).
- **Cores**: comparam o % com o esperado para hoje (tempo decorrido do ciclo, ou a última
  meta parcial vencida). Verde ≥ 100% do esperado, amarelo ≥ 70%, vermelho abaixo.
  A marquinha escura na barra é o esperado.
- **Desatualizado**: sem check-in há mais de 14 dias.
- **Com metas parciais**, o esperado é a última parcial vencida; antes da primeira vencer, é proporcional
  aos dias até ela. Se a meta do KR mudar, revise as parciais (o app avisa).
- **KR pausado** sai da média do objetivo, não aceita check-in e não aparece como pendente.
- **Não mudam depois de criados**: tipo e nível do objetivo, finalidade do KR.
- Perfis: **admin** (tudo), **gestor** (objetivos e KRs do próprio time; todo líder do time vira
  gestor sozinho), **colaborador** (check-in nos KRs em que é responsável ou contribuinte).
- Objetivo **travado**: só admin edita; check-in continua. Ciclo **encerrado**: só leitura.
- Apagar objetivo ou KR que já tem check-in **arquiva** (o histórico fica na planilha).

Todos os números (teto, faixas, dias) ficam na aba **Config** e em Admin › Configurações.

## Instalação

1. **Apps Script**: script.google.com → **Novo projeto** → renomeie para "OKRoad".
2. Crie os arquivos (o editor põe a extensão sozinho; digite só o nome):
   - tipo **Script**: `Code`, `Db`, `Setup`, `Auth`, `Okr`, `Progresso`, `Modelos`, `Admin`, `Exportar`
     — cole o conteúdo do `.gs` de mesmo nome (o `Code` já existe: substitua o conteúdo);
   - tipo **HTML**: `Index`, `Css`, `Js`, `JsPainel`, `Tema` — cole o conteúdo do `.html` de mesmo nome.
     **Sem o `Tema` o app não abre** (é o visual BRASAS compartilhado).
   - ⚙️ Configurações do projeto → marque **"Mostrar o arquivo de manifesto appsscript.json"**
     e cole o `appsscript.json`.
3. No editor, escolha a função **`configurarBanco`** e clique em **Executar**. Autorize.
   Ela cria a planilha **"DB_OKR · OKRoad"** no seu Drive, com todas as abas, guarda o ID
   nas propriedades do script (`DB_OKR_ID`), põe você como admin e cria o modelo
   **"Padrão das unidades"** com os 3 KRs de hoje. O link da planilha sai no registro de execução.
4. **Implantar → Nova implantação → App da Web**: executar como **eu**, acesso
   **qualquer pessoa em brasas.com**. Assim a planilha não precisa ser compartilhada com os
   161 usuários.
5. Abra o app e, em **Admin**:
   1. **Ciclos** › ＋ Novo ciclo (ex.: *OKRs Q1 - 2027*, marque "Ciclo atual");
   2. **Times** › 📋 Colar lista com as ~40 unidades e as áreas (`nome ; tipo ; e-mail do líder`).
      Mais de um líder: e-mails separados por vírgula, ou a unidade repetida em outra linha. O mesmo
      e-mail pode liderar várias unidades. Regional é opcional, entre o tipo e o e-mail;
   3. **Colaboradores** › 📋 Colar lista (`e-mail ; nome ; time ; cargo ; perfil`);
   4. **Configurações** › ADMINS: e-mails do BI e da gerência.
6. Unidades: **＋ Novo › Replicar para unidades** › modelo "Padrão das unidades" › marque as
   unidades › cole valor inicial e meta de cada uma › Criar.

## Atualizar uma instalação que já existe

1. Cole de novo os arquivos que mudaram e crie os novos (`Exportar`, tipo Script; `JsPainel`, tipo HTML).
2. Rode **`configurarBanco`** no editor: acrescenta as colunas novas (`pausado`, `arquivado`,
   `posicao`) sem apagar nada. Sem isso, pausar, arquivar e mover avisam o que falta.
3. **Implantar › Gerenciar implantações › Editar › Nova versão** (o link continua o mesmo).

## Acesso pelo Hub

O OKRoad **só abre pelo Hub BRASAS BI**, igual ao Horas, ao VR e ao VT. O Hub manda
`?s=TOKEN`, e o app confere esse token na aba `SESSOES` da planilha do Hub. Quem abre o
link direto (ou fica com a sessão vencida) é mandado para o Hub, que devolve a pessoa
para o OKRoad já logada. Se a sessão vencer com a página aberta, aparece uma faixa
vermelha no topo avisando.

**Propriedades do script** (⚙️ Configurações do projeto → Propriedades do script):

| Propriedade | Valor |
|---|---|
| `HUB_SS_ID` | ID da planilha do Hub (a que tem a aba SESSOES) — **obrigatória** |
| `HUB_URL` | link `/exec` do Hub — **obrigatória** (botão "← Hub" e volta sem sessão) |
| `HUB_ACESSO` | opcional; padrão `webokr`. Acesso que a sessão precisa ter |
| `ADMINS` | opcional; admins extras do OKRoad |

**No Hub** (para alguém conseguir entrar):
1. Admin Panel › Roles e Permissões › **+ Nova coluna** `webokr` e marque os roles que usam
   OKRs. **Sem essa coluna ninguém entra**, nem para testar: o app recusa a sessão sem
   `webokr`. Quem já estava logado no Hub precisa sair e entrar de novo (as permissões
   são lidas no login).
2. Propriedade `URL_WEBOKR` no Hub com o link do OKRoad (sem ela, o Hub não devolve a
   pessoa para o OKRoad depois do login e ela cai na tela inicial do Hub).
3. Card com `data-id="webokr"` no `Index.html` do Hub (seção Preenchimento) e nova versão
   **na implantação existente** do Hub.

**Quem pode fazer o quê** continua vindo do OKRoad (aba Colaboradores, `ADMINS`, líder do
time). O Hub só decide quem entra.

**Editou a planilha à mão?** Admin › Configurações › 🔄 Recarregar da planilha (o app
guarda times, colaboradores e modelos por até 6 horas).

**Link direto para um KR**: `URL_DO_APP?kr=ID_DO_KR` abre o app com o detalhe do KR (para
os e-mails de lembrete da Fase 2).

## Arquivos

| Arquivo | O que é |
|---|---|
| `Code.gs` | `doGet`, `include`, carga da tela (`getInitialData`), utilidades |
| `Db.gs` | Esquema das abas, leitura/escrita em lote, trava (LockService), Log, Config |
| `Setup.gs` | `configurarBanco()` — cria planilha e abas (pode rodar de novo sem medo) |
| `Auth.gs` | Usuário logado, perfis e permissões |
| `Okr.gs` | Ciclos, objetivos, KRs, check-ins, detalhe do KR |
| `Progresso.gs` | Cálculo do progresso, esperado, status e aba Cache_Progresso |
| `Modelos.gs` | Modelos de KR e replicação em lote |
| `Exportar.gs` | Dados do relatório do ciclo (o Excel é montado na tela) |
| `Admin.gs` | Times, colaboradores (com colar lista), configurações |
| `Index.html` | Estrutura da página |
| `Css.html` | Estilo próprio do OKRoad (cores de status, cards, drawer, grade) |
| `Js.html` | Toda a lógica da tela |
| `JsPainel.html` | Dashboard, Ranking e Analytics |
| `Tema.html` | Tema BRASAS compartilhado — cópia exata de `Desktop/Claude/modelo-tema` |
| `appsscript.json` | Fuso de São Paulo, app da web no domínio |

## Próximas fases (documento base)

- **Fase 2**: lembrete semanal por e-mail, tela Empresa completa.
- **Fase 3**: import automático do SophiA (`fonte_dado`, check-in com `origem = automatico`),
  Mapa Estratégico, resumo semanal, snapshot (aba `Historico_Progresso`), Tarefas.
- **Migração**: importar o Q4 2026 do "Baixar relatório" do Qulture como ciclo histórico.
