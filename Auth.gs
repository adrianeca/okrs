/**
 * Auth.gs — quem está usando e o que pode fazer.
 *
 * Perfis (aba Colaboradores, coluna perfil; ou e-mail em ADMINS na aba Config):
 *   admin        tudo: ciclos, modelos, times, travar e apagar
 *   gestor       cria e edita objetivos e KRs do próprio time; check-in em qualquer KR do time
 *   colaborador  vê tudo que não é privado; check-in nos KRs em que é responsável ou contribuinte
 * Quem é líder de um time (Times.lider_email, um ou mais e-mails) vira gestor daquele time automaticamente.
 * Objetivo travado: só admin edita título, meta e KRs; check-in continua liberado.
 * Ciclo encerrado: somente leitura para todos.
 */

let USUARIO_ = null;
let SESSAO_ = null;   // { email, nome } da sessão do Hub, validada em chamar()

/* ─────────────────────────── LOGIN PELO HUB ───────────────────────────
 * O app só abre pelo Hub BRASAS BI, como Horas/VR/VT: o Hub manda ?s=TOKEN, e o
 * token é conferido na aba SESSOES da planilha do Hub (propriedade HUB_SS_ID).
 * A tela chama tudo por chamar(token, fn, args): valida a sessão e só então roda
 * a função pedida (lista fechada em FUNCOES_TELA_). Chamar uma função direto, sem
 * passar por aqui, falha em usuarioAtual_() — toda função da tela passa por ele.
 * Acesso: a coluna ACESSOS da sessão precisa ter HUB_ACESSO (padrão "webokr" =
 * data-id do card no Hub). Perfis do OKRoad continuam vindo da aba Colaboradores.
 */
const FUNCOES_TELA_ = [
  'getInitialData', 'getDetalheKR',
  'salvarCiclo', 'marcarCicloAtual', 'encerrarCiclo', 'reabrirCiclo', 'duplicarCiclo',
  'salvarObjetivo', 'duplicarObjetivo', 'travarObjetivo', 'apagarObjetivo',
  'salvarKR', 'apagarKR', 'registrarCheckin', 'comentarKR',
  'moverObjetivo', 'moverKR', 'pausarKR', 'salvarMetasParciais', 'exportarCiclo',
  'salvarModelo', 'apagarModelo', 'replicarOKR', 'desfazerReplicacao',
  'salvarTime', 'salvarTimesEmLote', 'salvarColaborador', 'salvarColaboradoresEmLote',
  'salvarConfig', 'recarregarDados'
];
const MSG_SESSAO_ = 'Sua sessão do Hub expirou ou é inválida. Abra o OKRoad de novo pelo Hub.';
const SESSAO_CACHE_SEG_ = 300; // acesso removido no Hub leva até 5 min para valer aqui

function chamar(token, fn, args) {
  if (FUNCOES_TELA_.indexOf(fn) < 0) throw new Error('Função não permitida: ' + fn);
  const ses = sessaoDoHub_(token);
  if (!ses) throw new Error(MSG_SESSAO_);
  SESSAO_ = ses;
  USUARIO_ = null;
  return globalThis[fn].apply(null, Array.isArray(args) ? args : []);
}

/** Chamada leve da tela (a cada 5 min e ao voltar para a aba). */
function verificarSessao(token) {
  try { return { ok: !!sessaoDoHub_(token) }; }
  catch (e) { return { ok: false, erro: e.message }; }
}

function sessaoDoHub_(token) {
  const tok = String(token || '').trim();
  if (!tok || tok.length > 200) return null;
  const cache = CacheService.getScriptCache();
  const chave = 'ses_' + tok;
  const hit = cache.get(chave);
  if (hit) {
    const c = JSON.parse(hit);
    if (!c.expira || new Date(c.expira) > new Date()) return c.user;
    cache.remove(chave);
    return null;
  }
  const ses = lerSessaoDoHub_(tok);
  if (!ses) return null;
  cache.put(chave, JSON.stringify(ses), SESSAO_CACHE_SEG_);
  return ses.user;
}

// SESSOES: TOKEN | EMAIL | NOME | ROLE | UNIDADE | CRIADO_EM | EXPIRA_EM | ACESSOS
function lerSessaoDoHub_(tok) {
  const ssId = prop_('HUB_SS_ID');
  if (!ssId) throw new Error('Configuração ausente: propriedade do script HUB_SS_ID (ID da planilha do Hub).');
  const aba = SpreadsheetApp.openById(ssId).getSheetByName('SESSOES');
  if (!aba || aba.getLastRow() < 1) return null;
  const achou = aba.getRange(1, 1, aba.getLastRow(), 1)
    .createTextFinder(tok).matchEntireCell(true).findNext();
  if (!achou) return null;
  const l = aba.getRange(achou.getRow(), 1, 1, 8).getValues()[0];
  if (l[6] && new Date(l[6]) < new Date()) return null; // expirada
  const email = emailNorm_(l[1]);
  if (!email) return null;
  const acesso = (prop_('HUB_ACESSO') || 'webokr').toLowerCase();
  const acessos = String(l[7] || '').toLowerCase().split(',').map(a => a.trim());
  if (acessos.indexOf(acesso) < 0) {
    throw new Error('Você não tem permissão para acessar o OKRoad. Fale com o administrador do Hub.');
  }
  return {
    user: { email: email, nome: String(l[2] || '').trim() },
    expira: l[6] ? new Date(l[6]).toISOString() : ''
  };
}

function usuarioAtual_() {
  if (USUARIO_) return USUARIO_;
  if (!SESSAO_) throw new Error(MSG_SESSAO_);
  const email = SESSAO_.email;
  const cfg = config_();
  const colab = lerAba_('Colaboradores').map(normColab_).find(c => c.email === email) || null;
  const times = lerAba_('Times').map(normTime_);
  let perfil = colab && colab.ativo ? colab.perfil : 'colaborador';
  if (['admin', 'gestor', 'colaborador'].indexOf(perfil) < 0) perfil = 'colaborador';
  if (cfg.ADMINS.indexOf(email) >= 0) perfil = 'admin';

  const lidera = times.filter(t => t.lideres.indexOf(email) >= 0).map(t => t.id);
  let timesGestor = lidera.slice();
  if (perfil === 'gestor' && colab && colab.time_id && timesGestor.indexOf(colab.time_id) < 0) timesGestor.push(colab.time_id);
  if (perfil === 'colaborador' && lidera.length) perfil = 'gestor';

  const meusTimes = timesGestor.slice();
  if (colab && colab.time_id && meusTimes.indexOf(colab.time_id) < 0) meusTimes.push(colab.time_id);

  USUARIO_ = {
    email: email,
    nome: (colab && colab.nome) || SESSAO_.nome || email.split('@')[0],
    perfil: perfil,
    timeId: colab ? colab.time_id : '',
    timesGestor: timesGestor,
    meusTimes: meusTimes,
    cadastrado: !!colab
  };
  return USUARIO_;
}

function exigirAdmin_() {
  const u = usuarioAtual_();
  if (u.perfil !== 'admin') throw new Error('Só o perfil admin pode fazer isso.');
  return u;
}

function exigirCicloAberto_(ciclo) {
  if (!ciclo) throw new Error('Ciclo não encontrado.');
  if (ciclo.status === 'encerrado') throw new Error('O ciclo "' + ciclo.nome + '" está encerrado: somente leitura.');
}

function ehGestorDoTime_(u, timeId) {
  return !!timeId && u.timesGestor.indexOf(timeId) >= 0;
}

/** Pode criar um objetivo com este nível/time/responsável? */
function podeCriarObjetivo_(u, d) {
  if (u.perfil === 'admin') return true;
  if (d.nivel === 'empresa') return false;
  if (d.nivel === 'time') return ehGestorDoTime_(u, d.time_id);
  // individual: a própria pessoa, ou o gestor do time dela
  if (d.responsavel_email === u.email) return true;
  return ehGestorDoTime_(u, d.time_id);
}

/** Pode editar título, descrição e KRs do objetivo? */
function podeEditarObjetivo_(u, o) {
  if (u.perfil === 'admin') return true;
  if (o.travado) return false;
  if (o.nivel === 'empresa') return false;
  if (ehGestorDoTime_(u, o.time_id)) return true;
  return o.nivel === 'individuo' && o.responsavel_email === u.email;
}

/** Pode registrar check-in neste KR? contribs = linhas de KR_Contribuintes deste KR. */
function podeCheckin_(u, kr, obj, contribs) {
  if (u.perfil === 'admin') return true;
  if (obj && ehGestorDoTime_(u, obj.time_id)) return true;
  if (kr.responsavel_email === u.email) return true;
  if (obj && obj.responsavel_email === u.email) return true;
  return (contribs || []).some(c => {
    const ref = String(c.ref || c.email_ou_time_id || '').toLowerCase();
    return ref === u.email || (ref && u.meusTimes.map(t => t.toLowerCase()).indexOf(ref) >= 0);
  });
}

/** Objetivo privado: só responsável, gestor do time, responsáveis/contribuintes dos KRs e admin. */
function podeVerObjetivo_(u, o, krs, contribPorKr) {
  if (!o.privado || u.perfil === 'admin') return true;
  if (o.responsavel_email === u.email || ehGestorDoTime_(u, o.time_id)) return true;
  return krs.some(k => k.responsavel_email === u.email ||
    (contribPorKr[k.id] || []).some(c => c.ref === u.email));
}
