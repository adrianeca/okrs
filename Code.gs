/**
 * OKRoad · OKRs BRASAS
 * ─────────────────────────────────────────────────────────────────────────────
 * Webapp de OKRs que substitui o módulo do Qulture.Rocks. Dados na planilha-banco
 * DB_OKR (uma aba por entidade). Documento base: "Webapp OKRs BRASAS - documento base".
 *
 * Arquivos do servidor:
 *   Code.gs       doGet, include(), carga inicial da tela, utilidades
 *   Db.gs         leitura/escrita genérica nas abas, trava (LockService), log
 *   Setup.gs      configurarBanco(): cria a planilha e as abas (rodar uma vez)
 *   Auth.gs       usuário atual, perfil e permissões
 *   Okr.gs        ciclos, objetivos, KRs, check-ins
 *   Progresso.gs  cálculo do progresso e aba Cache_Progresso
 *   Modelos.gs    modelos de KR e replicação em lote para as unidades
 *   Exportar.gs   dados do relatório do ciclo (.xlsx montado na tela)
 *   Admin.gs      times, colaboradores, configurações
 *
 * Propriedades do script (⚙️ Configurações do projeto → Propriedades do script):
 *   DB_OKR_ID  ID da planilha-banco (configurarBanco() cria e preenche sozinho)
 *   ADMINS     (opcional) e-mails de admin, separados por vírgula — somam aos da aba Config
 *   HUB_URL    link do Hub BRASAS BI: botão "← Hub" e para onde vai quem abre sem sessão
 *   HUB_SS_ID  ID da planilha do Hub (aba SESSOES) — o login vem do Hub (?s=TOKEN)
 *   HUB_ACESSO (opcional) acesso exigido na sessão do Hub; padrão "webokr" (data-id do card)
 * Fases seguintes: PASTA_EXPORT_ID, PLANILHA_SOPHIA_ID, EMAIL_REMETENTE.
 */

const APP_NOME = 'OKRoad';
const PROPS_ = PropertiesService.getScriptProperties();
const TZ_ = Session.getScriptTimeZone() || 'America/Sao_Paulo';

function prop_(chave) {
  return String(PROPS_.getProperty(chave) || '').trim();
}

// Usado no Index.html como <?!= include('Tema'); ?> — visual BRASAS compartilhado
function include(nome) {
  return HtmlService.createHtmlOutputFromFile(nome).getContent();
}

function urlDoApp_() {
  try { return ScriptApp.getService().getUrl() || ''; } catch (e) { return ''; }
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  const t = HtmlService.createTemplateFromFile('Index');
  t.abrirKr = String(p.kr || '').replace(/[^\w-]/g, '');
  t.token = String(p.s || '').replace(/[^\w-]/g, '');   // sessão do Hub
  t.hubUrl = prop_('HUB_URL');
  t.appUrl = urlDoApp_();
  return t.evaluate()
    .setTitle('OKRoad · OKRs BRASAS')
    .setFaviconUrl('https://brasas-app-media.s3.us-east-1.amazonaws.com/BRASAS-favicon.png')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Carga da tela: ciclo, times, colaboradores, objetivos, KRs e progresso de uma vez.
 * A navegação entre abas filtra no navegador, sem nova ida ao servidor.
 * Toda função que grava devolve este mesmo pacote (retorno_), para a tela redesenhar
 * com uma única chamada.
 */
function getInitialData(cicloId) {
  const u = usuarioAtual_();
  const cfg = config_();
  const hoje = hojeStr_();
  const todosCiclos = lerAba_('Ciclos').map(normCiclo_)
    .sort((a, b) => String(b.data_inicio).localeCompare(String(a.data_inicio)));
  const ciclos = u.perfil === 'admin' ? todosCiclos : todosCiclos.filter(c => c.visivel || c.atual);
  let ciclo = cicloId ? ciclos.find(c => c.id === cicloId) : null;
  if (!ciclo) ciclo = ciclos.find(c => c.atual) || ciclos[0] || null;

  const times = lerAba_('Times').map(normTime_).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const colaboradores = lerAba_('Colaboradores').map(normColab_)
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  const out = {
    app: APP_NOME,
    hoje: hoje,
    usuario: u,
    config: {
      teto: cfg.TETO_PROGRESSO,
      verde: cfg.FAIXA_VERDE,
      amarelo: cfg.FAIXA_AMARELA,
      diasDesatualizado: cfg.DIAS_DESATUALIZADO,
      diasPendente: cfg.DIAS_PENDENTE
    },
    ciclos: ciclos,
    ciclo: ciclo,
    times: times,
    colaboradores: colaboradores,
    objetivos: [],
    krs: [],
    contribuintes: [],
    progresso: {},
    metas: {},
    replicacoes: [],
    modelos: (u.perfil === 'admin' || u.perfil === 'gestor') ? listarModelos_() : []
  };
  if (u.perfil === 'admin') {
    out.configLinhas = lerAba_('Config').map(l => ({ chave: String(l.chave), valor: String(l.valor), descricao: String(l.descricao || '') }));
  }
  if (!ciclo) return out;

  const cicloAberto = ciclo.status !== 'encerrado';
  const objsCiclo = lerAba_('Objetivos').map(normObjetivo_)
    .filter(o => o.ciclo_id === ciclo.id && !o.arquivado)
    .sort(porPosicao_);
  const idsObj = {};
  objsCiclo.forEach(o => { idsObj[o.id] = true; });
  const krsCiclo = krsAtivos_().filter(k => idsObj[k.objetivo_id]);
  const idsKr = {};
  krsCiclo.forEach(k => { idsKr[k.id] = true; });
  const contrib = lerAba_('KR_Contribuintes')
    .filter(c => idsKr[c.kr_id])
    .map(c => ({ kr_id: c.kr_id, ref: String(c.email_ou_time_id || '').trim().toLowerCase() }));

  // Privacidade: objetivo privado só aparece para quem participa dele (e admin).
  const contribPorKr = agrupar_(contrib, 'kr_id');
  const krsPorObj = agrupar_(krsCiclo, 'objetivo_id');
  const visiveis = objsCiclo.filter(o => podeVerObjetivo_(u, o, krsPorObj[o.id] || [], contribPorKr));
  const idsVis = {};
  visiveis.forEach(o => { idsVis[o.id] = true; });

  // Contagem de cópias por replicação (para "Replicado em N unidades")
  const copias = {};
  objsCiclo.forEach(o => { if (o.replicacao_id) copias[o.replicacao_id] = (copias[o.replicacao_id] || 0) + 1; });

  out.objetivos = visiveis.map(o => Object.assign(o, {
    copias: o.replicacao_id ? copias[o.replicacao_id] : 0,
    pode_editar: cicloAberto && podeEditarObjetivo_(u, o),
    pode_mover: cicloAberto && (u.perfil === 'admin' || (o.nivel !== 'empresa' && ehGestorDoTime_(u, o.time_id))),
    // mesmo com o ciclo encerrado: serve para levar o objetivo para o ciclo novo
    pode_duplicar: podeCriarObjetivo_(u, o),
    pode_travar: cicloAberto && u.perfil === 'admin',
    pode_apagar: cicloAberto && u.perfil === 'admin',
    pode_replicar: cicloAberto && (u.perfil === 'admin' || u.perfil === 'gestor')
  }));
  const objPorId = {};
  out.objetivos.forEach(o => { objPorId[o.id] = o; });
  const krsVis = krsCiclo.filter(k => idsVis[k.objetivo_id]);
  out.krs = krsVis.map(k => Object.assign(k, {
    pode_checkin: cicloAberto && !k.pausado && podeCheckin_(u, k, objPorId[k.objetivo_id], contribPorKr[k.id] || []),
    pode_editar: objPorId[k.objetivo_id].pode_editar
  }));
  out.contribuintes = contrib.filter(c => idsVis[(krsCiclo.find(k => k.id === c.kr_id) || {}).objetivo_id]);
  out.progresso = progressoDoCiclo_(ciclo, krsVis, cfg, hoje);
  const metas = metasPorKr_();
  krsVis.forEach(k => {
    if (metas[k.id]) out.metas[k.id] = metas[k.id].map(m => ({ data: m.data_limite, valor: num_(m.valor_planejado), tipo: m.tipo }));
  });
  if (u.perfil === 'admin') out.replicacoes = listarReplicacoes_(ciclo.id);
  return out;
}

// Pacote devolvido pelas funções que gravam: tela inteira atualizada + extras
function retorno_(cicloId, extra) {
  limparMemo_();
  USUARIO_ = null;
  return Object.assign(getInitialData(cicloId), { extra: extra || {} });
}

// ── Normalização das linhas lidas da planilha ───────────────────────────────
function normCiclo_(c) {
  return {
    id: String(c.id), nome: String(c.nome || ''),
    data_inicio: dataStr_(c.data_inicio), data_fim: dataStr_(c.data_fim),
    atual: bool_(c.atual), visivel: bool_(c.visivel),
    status: String(c.status || 'planejamento')
  };
}
function normTime_(t) {
  // lider_email na planilha aceita vários e-mails separados por vírgula. Todos são gestores do
  // time; o primeiro é o principal (responsável sugerido nos OKRs novos).
  const lideres = listaEmails_(t.lider_email).filter((e, i, a) => a.indexOf(e) === i);
  return {
    id: String(t.id), nome: String(t.nome || ''), tipo: String(t.tipo || 'unidade'),
    regional: String(t.regional || ''), lider_email: lideres[0] || '', lideres: lideres,
    ativo: t.ativo === '' ? true : bool_(t.ativo)
  };
}
function normColab_(c) {
  return {
    email: emailNorm_(c.email), nome: String(c.nome || c.email || ''), time_id: String(c.time_id || ''),
    cargo: String(c.cargo || ''), perfil: String(c.perfil || 'colaborador').toLowerCase(),
    ativo: c.ativo === '' ? true : bool_(c.ativo), foto_url: String(c.foto_url || '')
  };
}
function normObjetivo_(o) {
  return {
    id: String(o.id), ciclo_id: String(o.ciclo_id), titulo: String(o.titulo || ''),
    descricao: String(o.descricao || ''), nivel: String(o.nivel || 'time'),
    time_id: String(o.time_id || ''), responsavel_email: emailNorm_(o.responsavel_email),
    objetivo_pai_id: String(o.objetivo_pai_id || ''), tipo: String(o.tipo || 'resultado'),
    privado: bool_(o.privado), travado: bool_(o.travado),
    modelo_id: String(o.modelo_id || ''), replicacao_id: String(o.replicacao_id || ''),
    arquivado: bool_(o.arquivado), criado_em: String(o.criado_em || ''), posicao: num_(o.posicao)
  };
}
function normKR_(k) {
  return {
    id: String(k.id), objetivo_id: String(k.objetivo_id), titulo: String(k.titulo || ''),
    descricao: String(k.descricao || ''), finalidade: String(k.finalidade || 'aumentar'),
    tipo_manter: String(k.tipo_manter || ''), valor_inicial: num_(k.valor_inicial),
    meta: num_(k.meta), meta_max: num_(k.meta_max), unidade_medida: String(k.unidade_medida || ''),
    responsavel_email: emailNorm_(k.responsavel_email), fonte_dado: String(k.fonte_dado || ''),
    // ordem = casa o mesmo KR entre unidades (nunca muda); posicao = só a ordem na tela
    ordem: num_(k.ordem) || 0, posicao: num_(k.posicao) === null ? (num_(k.ordem) || 0) : num_(k.posicao),
    modelo_id: String(k.modelo_id || ''), replicacao_id: String(k.replicacao_id || ''),
    pausado: bool_(k.pausado), arquivado: bool_(k.arquivado)
  };
}

// ── Utilidades ──────────────────────────────────────────────────────────────
function hojeStr_() { return Utilities.formatDate(new Date(), TZ_, 'yyyy-MM-dd'); }

function dataStr_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ_, 'yyyy-MM-dd');
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(v || ''));
  if (br) return br[3] + '-' + ('0' + br[2]).slice(-2) + '-' + ('0' + br[1]).slice(-2);
  return '';
}

// 'yyyy-MM-dd' → Date (meia-noite no fuso do script)
function paraData_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}

// Dia como número inteiro (para contar dias entre datas 'yyyy-MM-dd')
function diaNum_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
  return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5) : null;
}

function num_(v) {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const n = Number(String(v).replace(',', '.'));
  return isFinite(n) ? n : null;
}

function bool_(v) {
  if (v === true || v === 1) return true;
  const s = String(v || '').trim().toLowerCase();
  return s === 'true' || s === 'sim' || s === '1' || s === 'verdadeiro';
}

function texto_(v, max) { return String(v === null || v === undefined ? '' : v).trim().slice(0, max || 500); }
function emailNorm_(v) { return String(v || '').trim().toLowerCase(); }

function agrupar_(lista, campo) {
  const m = {};
  lista.forEach(x => { (m[x[campo]] = m[x[campo]] || []).push(x); });
  return m;
}

function listaEmails_(s) {
  return String(s || '').split(/[,;\/\s]+/).map(emailNorm_).filter(e => e.indexOf('@') > 0);
}
