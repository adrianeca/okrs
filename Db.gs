/**
 * Db.gs — leitura e escrita genérica na planilha-banco DB_OKR.
 * Cada aba tem cabeçalho na linha 1; as funções trabalham com objetos {coluna: valor}.
 * Toda escrita passa por comLock_() (LockService), para dois check-ins ao mesmo tempo
 * não sobrescreverem a mesma linha.
 */

// Colunas de cada aba. configurarBanco() cria as abas com estes cabeçalhos e acrescenta
// no fim as colunas que faltarem (nunca apaga nem reordena o que já existe).
const ESQUEMA_ = {
  Ciclos: ['id', 'nome', 'data_inicio', 'data_fim', 'atual', 'visivel', 'status', 'criado_em', 'criado_por', 'atualizado_em'],
  Times: ['id', 'nome', 'tipo', 'regional', 'lider_email', 'ativo', 'criado_em', 'criado_por', 'atualizado_em'],
  Colaboradores: ['email', 'nome', 'time_id', 'cargo', 'perfil', 'ativo', 'foto_url', 'criado_em', 'criado_por', 'atualizado_em'],
  Objetivos: ['id', 'ciclo_id', 'titulo', 'descricao', 'nivel', 'time_id', 'responsavel_email', 'objetivo_pai_id', 'tipo',
    'privado', 'travado', 'modelo_id', 'replicacao_id', 'arquivado', 'criado_em', 'criado_por', 'atualizado_em', 'posicao'],
  KRs: ['id', 'objetivo_id', 'titulo', 'descricao', 'finalidade', 'tipo_manter', 'valor_inicial', 'meta', 'meta_max',
    'unidade_medida', 'responsavel_email', 'fonte_dado', 'ordem', 'modelo_id', 'replicacao_id', 'criado_em', 'criado_por', 'atualizado_em',
    'pausado', 'arquivado', 'posicao'],
  KR_Contribuintes: ['kr_id', 'email_ou_time_id', 'criado_em', 'criado_por'],
  CheckIns: ['id', 'kr_id', 'data_referencia', 'valor', 'perspectiva', 'comentario', 'autor_email', 'origem', 'criado_em'],
  MetasParciais: ['id', 'kr_id', 'data_limite', 'valor_planejado', 'tipo', 'criado_em', 'criado_por', 'atualizado_em'],
  Modelos: ['id', 'conjunto', 'titulo_objetivo', 'titulo_kr', 'finalidade', 'tipo_manter', 'unidade_medida', 'descricao',
    'regra_meta', 'ordem', 'criado_em', 'criado_por', 'atualizado_em'],
  Replicacoes: ['id', 'ciclo_id', 'modelo_id', 'origem_objetivo_id', 'titulo', 'criado_por', 'criado_em', 'qtd_unidades'],
  Log: ['timestamp', 'usuario', 'acao', 'entidade', 'entidade_id', 'antes', 'depois'],
  Config: ['chave', 'valor', 'descricao'],
  Cache_Progresso: ['ciclo_id', 'kr_id', 'objetivo_id', 'valor_atual', 'data_ultimo', 'perspectiva', 'progresso',
    'progresso_real', 'esperado', 'status', 'desatualizado', 'qtd_checkins', 'atualizado_em'],
  Historico_Progresso: ['data_snapshot', 'motivo', 'ciclo_id', 'kr_id', 'objetivo_id', 'valor_atual', 'data_ultimo',
    'perspectiva', 'progresso', 'progresso_real', 'esperado', 'status', 'desatualizado', 'qtd_checkins']
};

// Colunas de texto livre: ficam com formato "texto simples" na planilha, para o Sheets não
// transformar "12/03" em data nem "=algo" em fórmula.
const COLUNAS_TEXTO_ = ['nome', 'titulo', 'descricao', 'comentario', 'cargo', 'regional', 'unidade_medida', 'fonte_dado',
  'conjunto', 'titulo_objetivo', 'titulo_kr', 'regra_meta', 'antes', 'depois', 'perspectiva'];
// Na aba Config a coluna "valor" também é texto (nas outras abas "valor" é número).

// Abas que mudam pouco: guardadas no CacheService por 6 h (invalidado ao editar pelo app).
const ABAS_CACHE_ = { Times: true, Colaboradores: true, Config: true, Modelos: true };
const CACHE_HORAS_ = 6;

let DB_ = null;
let MEMO_ = {};   // leituras desta execução (zera a cada escrita)

function db_() {
  if (DB_) return DB_;
  const id = prop_('DB_OKR_ID');
  if (!id) throw new Error('A planilha-banco ainda não foi criada. No editor do Apps Script, rode a função configurarBanco uma vez.');
  DB_ = SpreadsheetApp.openById(id);
  return DB_;
}

function aba_(nome) {
  const sh = db_().getSheetByName(nome);
  if (!sh) throw new Error('A aba "' + nome + '" não existe na planilha DB_OKR. Rode configurarBanco de novo.');
  return sh;
}

function limparMemo_() { MEMO_ = {}; }

function invalidar_(nome) {
  delete MEMO_[nome];
  if (nome === 'Config') delete MEMO_.__cfg;
  if (ABAS_CACHE_[nome]) CacheService.getScriptCache().remove('aba_' + nome);
}

// Limpa o cache de todas as abas (botão "Recarregar da planilha" no Admin, ou depois de
// editar a planilha à mão).
function limparCacheAbas_() {
  CacheService.getScriptCache().removeAll(Object.keys(ABAS_CACHE_).map(n => 'aba_' + n));
  limparMemo_();
}

/** Lê a aba inteira como lista de objetos. Datas viram 'yyyy-MM-dd' (ou com hora). */
function lerAba_(nome) {
  if (MEMO_[nome]) return MEMO_[nome].map(o => Object.assign({}, o));
  let lista = null;
  const cache = ABAS_CACHE_[nome] ? CacheService.getScriptCache() : null;
  if (cache) {
    const txt = cache.get('aba_' + nome);
    if (txt) { try { lista = JSON.parse(txt); } catch (e) { lista = null; } }
  }
  if (!lista) {
    const valores = aba_(nome).getDataRange().getValues();
    const cab = valores.shift().map(c => String(c).trim());
    lista = valores.filter(l => String(l[0]) !== '').map(l => {
      const o = {};
      cab.forEach((c, i) => { if (c) o[c] = celula_(l[i]); });
      return o;
    });
    if (cache) {
      const txt = JSON.stringify(lista);
      if (txt.length < 95000) cache.put('aba_' + nome, txt, CACHE_HORAS_ * 3600);
    }
  }
  MEMO_[nome] = lista;
  return lista.map(o => Object.assign({}, o));
}

function celula_(v) {
  if (v instanceof Date) {
    const temHora = v.getHours() || v.getMinutes() || v.getSeconds();
    return Utilities.formatDate(v, TZ_, temHora ? 'yyyy-MM-dd HH:mm' : 'yyyy-MM-dd');
  }
  return v;
}

function cabecalho_(sh) {
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(c => String(c).trim());
}

// Coluna nova no código que ainda não existe na planilha: avisa em vez de gravar "no vazio".
function exigirColuna_(nome, coluna) {
  if (cabecalho_(aba_(nome)).indexOf(coluna) < 0) {
    throw new Error('Falta a coluna "' + coluna + '" na aba ' + nome + '. Rode configurarBanco no editor do Apps Script (não apaga nada).');
  }
}

function valorParaCelula_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return paraData_(v);
    if (/^[=+]/.test(v)) return "'" + v;   // nunca vira fórmula
  }
  return v;
}

// Quem gravou: o e-mail da sessão do Hub (executa como o dono do script, então o
// login Google do visitante nem sempre aparece). No editor (configurarBanco), o Google.
function emailSeguro_() {
  if (typeof SESSAO_ !== 'undefined' && SESSAO_) return SESSAO_.email;
  try { return emailNorm_(Session.getActiveUser().getEmail()); } catch (e) { return ''; }
}

/** Acrescenta linhas no fim da aba (um único setValues). */
function inserir_(nome, objs) {
  if (!objs.length) return;
  const sh = aba_(nome);
  const cab = cabecalho_(sh);
  const agora = new Date();
  const quem = emailSeguro_();
  const linhas = objs.map(o => {
    const x = Object.assign({}, o);
    if (cab.indexOf('criado_em') >= 0 && !x.criado_em) x.criado_em = agora;
    if (cab.indexOf('criado_por') >= 0 && !x.criado_por) x.criado_por = quem;
    if (cab.indexOf('atualizado_em') >= 0) x.atualizado_em = agora;
    return cab.map(c => valorParaCelula_(x[c]));
  });
  sh.getRange(sh.getLastRow() + 1, 1, linhas.length, cab.length).setValues(linhas);
  invalidar_(nome);
}

/**
 * Atualiza linhas pela coluna-chave. patches = {valorDaChave: {coluna: novoValor}}.
 * Reescreve só o trecho entre a primeira e a última linha alterada, de uma vez.
 * Devolve [{antes, depois}] das linhas alteradas.
 */
function atualizar_(nome, chave, patches) {
  const sh = aba_(nome);
  const valores = sh.getDataRange().getValues();
  const cab = valores[0].map(c => String(c).trim());
  const iChave = cab.indexOf(chave);
  const iAtu = cab.indexOf('atualizado_em');
  const agora = new Date();
  const mudou = [];
  let primeira = -1, ultima = -1;
  for (let r = 1; r < valores.length; r++) {
    const k = String(valores[r][iChave]);
    const patch = patches[k];
    if (!patch) continue;
    const antes = {};
    cab.forEach((c, i) => { antes[c] = celula_(valores[r][i]); });
    Object.keys(patch).forEach(c => {
      const i = cab.indexOf(c);
      if (i >= 0) valores[r][i] = valorParaCelula_(patch[c]);
    });
    if (iAtu >= 0) valores[r][iAtu] = agora;
    const depois = {};
    cab.forEach((c, i) => { depois[c] = celula_(valores[r][i]); });
    mudou.push({ antes: antes, depois: depois });
    if (primeira < 0) primeira = r;
    ultima = r;
  }
  if (primeira >= 0) {
    const trecho = valores.slice(primeira, ultima + 1);
    sh.getRange(primeira + 1, 1, trecho.length, cab.length).setValues(trecho);
    invalidar_(nome);
  }
  return mudou;
}

/** Apaga as linhas cuja coluna-chave está em ids. Reescreve a aba de uma vez. */
function apagar_(nome, chave, ids) {
  const alvo = {};
  ids.forEach(id => { alvo[String(id)] = true; });
  const sh = aba_(nome);
  const valores = sh.getDataRange().getValues();
  const cab = valores[0].map(c => String(c).trim());
  const iChave = cab.indexOf(chave);
  const dados = valores.slice(1);
  const ficam = dados.filter(l => !alvo[String(l[iChave])]);
  const removidas = dados.length - ficam.length;
  if (!removidas) return 0;
  if (dados.length) sh.getRange(2, 1, dados.length, cab.length).clearContent();
  if (ficam.length) sh.getRange(2, 1, ficam.length, cab.length).setValues(ficam);
  invalidar_(nome);
  return removidas;
}

function buscar_(nome, chave, valor) {
  return lerAba_(nome).find(o => String(o[chave]) === String(valor)) || null;
}

function novoId_(prefixo) {
  return prefixo + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 10);
}

/** Executa fn com a trava do script (uma escrita por vez). */
// Se já estiver dentro da trava (chamada aninhada), só executa.
let LOCK_ATIVO_ = false;
function comLock_(fn) {
  if (LOCK_ATIVO_) return fn();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw new Error('Outra pessoa está gravando agora. Tente de novo em alguns segundos.');
  LOCK_ATIVO_ = true;
  try {
    limparMemo_();
    return fn();
  } finally {
    LOCK_ATIVO_ = false;
    lock.releaseLock();
  }
}

/** Uma linha de auditoria na aba Log. */
function log_(acao, entidade, entidadeId, antes, depois) {
  const j = v => (v === undefined || v === null || v === '') ? '' : JSON.stringify(v).slice(0, 45000);
  inserir_('Log', [{
    timestamp: new Date(), usuario: emailSeguro_(), acao: acao, entidade: entidade,
    entidade_id: entidadeId, antes: j(antes), depois: j(depois)
  }]);
}

/** Últimas n linhas de uma aba (para o Log, que só cresce). */
function lerUltimas_(nome, n) {
  const sh = aba_(nome);
  const total = sh.getLastRow() - 1;
  if (total <= 0) return [];
  const cab = cabecalho_(sh);
  const qtd = Math.min(n, total);
  return sh.getRange(sh.getLastRow() - qtd + 1, 1, qtd, cab.length).getValues().map(l => {
    const o = {};
    cab.forEach((c, i) => { if (c) o[c] = celula_(l[i]); });
    return o;
  });
}

/** Valores da aba Config já convertidos, com os padrões. */
function config_() {
  if (MEMO_.__cfg) return MEMO_.__cfg;
  const c = {};
  try { lerAba_('Config').forEach(l => { c[String(l.chave).trim()] = l.valor; }); } catch (e) { /* sem aba ainda */ }
  const n = (k, def) => { const v = num_(c[k]); return v === null ? def : v; };
  const cfg = {
    TETO_PROGRESSO: n('TETO_PROGRESSO', 100),
    FAIXA_VERDE: n('FAIXA_VERDE', 100),
    FAIXA_AMARELA: n('FAIXA_AMARELA', 70),
    DIAS_DESATUALIZADO: n('DIAS_DESATUALIZADO', 14),
    DIAS_PENDENTE: n('DIAS_PENDENTE', 7),
    ADMINS: listaEmails_(c.ADMINS).concat(listaEmails_(prop_('ADMINS'))),
    bruto: c
  };
  MEMO_.__cfg = cfg;
  return cfg;
}
