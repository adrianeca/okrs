/**
 * Setup.gs — rodar configurarBanco() UMA VEZ no editor do Apps Script.
 *  - sem DB_OKR_ID: cria a planilha "DB_OKR · OKRoad" no seu Drive e guarda o ID;
 *  - cria as abas que faltam e acrescenta colunas novas (nunca apaga nada);
 *  - preenche a aba Config com os padrões e põe você como admin;
 *  - cria o modelo "Padrão das unidades" com os 3 KRs de hoje.
 * Pode rodar de novo sem medo depois de atualizar o código.
 */
function configurarBanco() {
  let id = prop_('DB_OKR_ID');
  let ss;
  if (!id) {
    ss = SpreadsheetApp.create('DB_OKR · OKRoad');
    PROPS_.setProperty('DB_OKR_ID', ss.getId());
    id = ss.getId();
  } else {
    ss = SpreadsheetApp.openById(id);
  }
  DB_ = ss;

  Object.keys(ESQUEMA_).forEach(nome => {
    const cols = ESQUEMA_[nome];
    let sh = ss.getSheetByName(nome);
    if (!sh) sh = ss.insertSheet(nome);
    const atuais = sh.getLastColumn() ? cabecalho_(sh) : [];
    const faltam = cols.filter(c => atuais.indexOf(c) < 0);
    if (faltam.length) sh.getRange(1, atuais.filter(String).length + 1, 1, faltam.length).setValues([faltam]);
    const cab = cabecalho_(sh);
    sh.getRange(1, 1, 1, cab.length).setFontWeight('bold').setBackground('#0f2035').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    cab.forEach((c, i) => {
      if (COLUNAS_TEXTO_.indexOf(c) >= 0 || (nome === 'Config' && c === 'valor')) {
        sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1).setNumberFormat('@');
      }
    });
  });

  // Aba padrão vazia criada junto com a planilha
  ['Sheet1', 'Página1', 'Planilha1'].forEach(n => {
    const sh = ss.getSheetByName(n);
    if (sh && ss.getSheets().length > 1 && sh.getLastRow() <= 1) ss.deleteSheet(sh);
  });
  limparCacheAbas_();

  // Config padrão
  const eu = emailSeguro_() || emailNorm_(Session.getEffectiveUser().getEmail());
  const padroes = [
    ['TETO_PROGRESSO', '100', 'Teto do progresso de cada KR no cálculo (%). Ex.: 100 ou 120. O card mostra o valor real.'],
    ['FAIXA_VERDE', '100', 'Verde quando o progresso atinge este % do esperado para a data.'],
    ['FAIXA_AMARELA', '70', 'Amarelo a partir deste % do esperado (abaixo disso, vermelho).'],
    ['DIAS_DESATUALIZADO', '14', 'KR sem check-in há mais dias que isso ganha o selo "desatualizado".'],
    ['DIAS_PENDENTE', '7', 'Na Minha Home, KR sem check-in há mais dias que isso aparece como pendente.'],
    ['ADMINS', eu, 'E-mails com perfil admin (BI, gerência), separados por vírgula.']
  ];
  const cfgSh = ss.getSheetByName('Config');
  const existentes = lerAba_('Config').map(l => String(l.chave));
  const novos = padroes.filter(p => existentes.indexOf(p[0]) < 0);
  if (novos.length) cfgSh.getRange(cfgSh.getLastRow() + 1, 1, novos.length, 3).setValues(novos);
  invalidar_('Config');

  // Modelo com os 3 KRs padrão das unidades (documento base)
  if (!lerAba_('Modelos').length) {
    const conj = 'Padrão das unidades';
    const obj = 'Sustentabilidade da unidade';
    inserir_('Modelos', [
      { id: novoId_('mod'), conjunto: conj, titulo_objetivo: obj, titulo_kr: 'Retenção de alunos', finalidade: 'aumentar',
        unidade_medida: '%', descricao: 'Percentual de alunos retidos no período.', regra_meta: '', ordem: 1 },
      { id: novoId_('mod'), conjunto: conj, titulo_objetivo: obj, titulo_kr: 'Índice de recebimento de mensalidades', finalidade: 'aumentar',
        unidade_medida: '%', descricao: 'Mensalidades recebidas sobre o total faturado.', regra_meta: '', ordem: 2 },
      { id: novoId_('mod'), conjunto: conj, titulo_objetivo: obj, titulo_kr: '% de turmas na margem de contribuição mínima', finalidade: 'aumentar',
        unidade_medida: '%', descricao: 'Turmas com margem de contribuição igual ou acima do mínimo definido.', regra_meta: '', ordem: 3 }
    ]);
  }

  Logger.log('Pronto. Planilha DB_OKR: ' + ss.getUrl());
  return ss.getUrl();
}
