/**
 * Okr.gs — ciclos, objetivos, KRs e check-ins.
 * Toda função chamada pela tela que grava: roda dentro de comLock_, confere permissão,
 * grava, registra no Log e devolve retorno_(cicloId) (tela inteira atualizada).
 */

const NIVEIS_ = ['empresa', 'time', 'individuo'];
const STATUS_CICLO_ = ['planejamento', 'ativo', 'encerrado'];

function cicloDe_(id) {
  const c = buscar_('Ciclos', 'id', id);
  return c ? normCiclo_(c) : null;
}
function objetivoDe_(id) {
  const o = buscar_('Objetivos', 'id', id);
  if (!o) throw new Error('Objetivo não encontrado (pode ter sido apagado). Recarregue a página.');
  return normObjetivo_(o);
}
function krDe_(id) {
  const k = buscar_('KRs', 'id', id);
  if (!k) throw new Error('KR não encontrado (pode ter sido apagado). Recarregue a página.');
  return normKR_(k);
}
function contribsDe_(krId) {
  return lerAba_('KR_Contribuintes').filter(c => c.kr_id === krId)
    .map(c => ({ kr_id: c.kr_id, ref: String(c.email_ou_time_id || '').toLowerCase() }));
}

// ═════════════════════════════════ CICLOS ═════════════════════════════════

function salvarCiclo(d) {
  return comLock_(() => {
    exigirAdmin_();
    const c = {
      nome: texto_(d.nome, 80),
      data_inicio: dataStr_(d.data_inicio),
      data_fim: dataStr_(d.data_fim),
      visivel: d.visivel !== false,
      status: STATUS_CICLO_.indexOf(d.status) >= 0 ? d.status : 'planejamento'
    };
    if (!c.nome) throw new Error('Dê um nome ao ciclo (ex.: OKRs Q1 - 2027).');
    if (!c.data_inicio || !c.data_fim) throw new Error('Preencha as datas de início e fim.');
    if (c.data_fim <= c.data_inicio) throw new Error('A data de fim precisa ser depois do início.');
    let id = d.id;
    if (id) {
      const r = atualizar_('Ciclos', 'id', { [id]: c });
      if (!r.length) throw new Error('Ciclo não encontrado.');
      log_('editar', 'Ciclo', id, r[0].antes, r[0].depois);
    } else {
      id = novoId_('cic');
      c.id = id;
      c.atual = lerAba_('Ciclos').length === 0;   // o primeiro ciclo já nasce como atual
      inserir_('Ciclos', [c]);
      log_('criar', 'Ciclo', id, null, c);
    }
    if (d.atual) marcarAtual_(id);
    return retorno_(id);
  });
}

function marcarCicloAtual(id) {
  return comLock_(() => {
    exigirAdmin_();
    marcarAtual_(id);
    log_('marcar_atual', 'Ciclo', id);
    return retorno_(id);
  });
}

function marcarAtual_(id) {
  const patches = {};
  lerAba_('Ciclos').forEach(c => { patches[c.id] = { atual: String(c.id) === id }; });
  atualizar_('Ciclos', 'id', patches);
}

/** Encerra: congela o progresso na aba Historico_Progresso e deixa o ciclo somente leitura. */
function encerrarCiclo(id) {
  return comLock_(() => {
    exigirAdmin_();
    const c = cicloDe_(id);
    if (!c) throw new Error('Ciclo não encontrado.');
    recalcularCache_(id);
    snapshotProgresso_(id, 'encerramento');
    atualizar_('Ciclos', 'id', { [id]: { status: 'encerrado' } });
    log_('encerrar', 'Ciclo', id);
    return retorno_(id);
  });
}

function reabrirCiclo(id) {
  return comLock_(() => {
    exigirAdmin_();
    atualizar_('Ciclos', 'id', { [id]: { status: 'ativo' } });
    log_('reabrir', 'Ciclo', id);
    return retorno_(id);
  });
}

function snapshotProgresso_(cicloId, motivo) {
  const agora = new Date();
  const linhas = aba_('Cache_Progresso').getDataRange().getValues().slice(1)
    .filter(l => String(l[0]) === cicloId)
    .map(l => [agora, motivo].concat(l.slice(0, 12)));
  if (!linhas.length) return;
  const sh = aba_('Historico_Progresso');
  sh.getRange(sh.getLastRow() + 1, 1, linhas.length, linhas[0].length).setValues(linhas);
}

/**
 * Copia objetivos e KRs (sem check-ins) de um ciclo para outro, para começar o trimestre
 * seguinte rápido. Replicações viram replicações novas no ciclo de destino (o ranking
 * continua alinhando os KRs).
 */
function duplicarCiclo(origemId, destinoId) {
  return comLock_(() => {
    exigirAdmin_();
    const destino = cicloDe_(destinoId);
    exigirCicloAberto_(destino);
    if (origemId === destinoId) throw new Error('Escolha um ciclo de destino diferente do de origem.');
    const objs = lerAba_('Objetivos').map(normObjetivo_).filter(o => o.ciclo_id === origemId && !o.arquivado);
    if (!objs.length) throw new Error('O ciclo de origem não tem objetivos.');
    const krs = lerAba_('KRs').map(normKR_);
    const contribs = lerAba_('KR_Contribuintes');
    const mapaObj = {}, mapaRep = {};
    objs.forEach(o => { mapaObj[o.id] = novoId_('obj'); });

    const reps = lerAba_('Replicacoes').filter(r => r.ciclo_id === origemId);
    const novasReps = reps.map(r => {
      mapaRep[r.id] = novoId_('rep');
      return { id: mapaRep[r.id], ciclo_id: destinoId, modelo_id: r.modelo_id, origem_objetivo_id: mapaObj[r.origem_objetivo_id] || '',
        titulo: r.titulo, qtd_unidades: r.qtd_unidades };
    });
    const novosObjs = objs.map(o => Object.assign({}, o, {
      id: mapaObj[o.id], ciclo_id: destinoId, objetivo_pai_id: mapaObj[o.objetivo_pai_id] || '',
      replicacao_id: mapaRep[o.replicacao_id] || '', travado: false, arquivado: false, criado_em: ''
    }));
    const novosKrs = [], novosContribs = [];
    krs.filter(k => mapaObj[k.objetivo_id]).forEach(k => {
      const nid = novoId_('kr');
      novosKrs.push(Object.assign({}, k, { id: nid, objetivo_id: mapaObj[k.objetivo_id], replicacao_id: mapaRep[k.replicacao_id] || '' }));
      contribs.filter(c => c.kr_id === k.id).forEach(c => novosContribs.push({ kr_id: nid, email_ou_time_id: c.email_ou_time_id }));
    });
    inserir_('Replicacoes', novasReps);
    inserir_('Objetivos', novosObjs);
    inserir_('KRs', novosKrs);
    inserir_('KR_Contribuintes', novosContribs);
    recalcularCache_(destinoId);
    log_('duplicar_ciclo', 'Ciclo', destinoId, { origem: origemId }, { objetivos: novosObjs.length, krs: novosKrs.length });
    return retorno_(destinoId, { msg: novosObjs.length + ' objetivos e ' + novosKrs.length + ' KRs copiados.' });
  });
}

// ═══════════════════════════════ OBJETIVOS ═══════════════════════════════

function limparObjetivo_(d) {
  const o = {
    titulo: texto_(d.titulo, 300),
    descricao: texto_(d.descricao, 5000),
    nivel: NIVEIS_.indexOf(d.nivel) >= 0 ? d.nivel : 'time',
    time_id: texto_(d.time_id, 40),
    responsavel_email: emailNorm_(d.responsavel_email),
    objetivo_pai_id: texto_(d.objetivo_pai_id, 40),
    tipo: d.tipo === 'projeto' ? 'projeto' : 'resultado',
    privado: !!d.privado
  };
  if (o.nivel === 'empresa') o.time_id = '';
  if (!o.titulo) throw new Error('Escreva o título do objetivo.');
  if (o.nivel !== 'empresa' && !o.time_id) throw new Error('Escolha o time (unidade ou área) do objetivo.');
  if (!o.responsavel_email) throw new Error('Escolha o responsável pelo objetivo.');
  return o;
}

/**
 * Cria ou edita um objetivo.
 * opcoes.propagar = true: num objetivo replicado, título e descrição mudam em todas as
 * cópias (valores e metas nunca propagam).
 */
function salvarObjetivo(dados, opcoes) {
  return comLock_(() => {
    const u = usuarioAtual_();
    opcoes = opcoes || {};
    const d = limparObjetivo_(dados);
    if (dados.id) {
      const atual = objetivoDe_(dados.id);
      exigirCicloAberto_(cicloDe_(atual.ciclo_id));
      if (!podeEditarObjetivo_(u, atual)) throw new Error('Você não pode editar este objetivo' + (atual.travado ? ' (está travado).' : '.'));
      if ((d.nivel !== atual.nivel || d.time_id !== atual.time_id) && !podeCriarObjetivo_(u, d)) {
        throw new Error('Você não pode mover o objetivo para esse nível/time.');
      }
      if (d.objetivo_pai_id === atual.id) d.objetivo_pai_id = '';
      const patches = { [atual.id]: d };
      let copias = 0;
      if (opcoes.propagar && atual.replicacao_id) {
        lerAba_('Objetivos').map(normObjetivo_)
          .filter(o => o.replicacao_id === atual.replicacao_id && o.id !== atual.id && podeEditarObjetivo_(u, o))
          .forEach(o => { patches[o.id] = { titulo: d.titulo, descricao: d.descricao }; copias++; });
      }
      const r = atualizar_('Objetivos', 'id', patches);
      log_('editar' + (copias ? '_todas_copias' : ''), 'Objetivo', atual.id, r[0] && r[0].antes, Object.assign({ copias: copias }, d));
      return retorno_(atual.ciclo_id, { objetivoId: atual.id, msg: copias ? 'Alterado também em ' + copias + ' cópias.' : '' });
    }
    const ciclo = cicloDe_(dados.ciclo_id);
    exigirCicloAberto_(ciclo);
    if (!podeCriarObjetivo_(u, d)) throw new Error('Você não pode criar objetivo neste nível/time.');
    const novo = Object.assign({ id: novoId_('obj'), ciclo_id: ciclo.id, travado: false, arquivado: false }, d);
    inserir_('Objetivos', [novo]);
    log_('criar', 'Objetivo', novo.id, null, novo);
    return retorno_(ciclo.id, { objetivoId: novo.id });
  });
}

function duplicarObjetivo(id) {
  return comLock_(() => {
    const u = usuarioAtual_();
    const o = objetivoDe_(id);
    exigirCicloAberto_(cicloDe_(o.ciclo_id));
    if (!podeCriarObjetivo_(u, o)) throw new Error('Você não pode criar objetivo neste time.');
    const novo = Object.assign({}, o, { id: novoId_('obj'), titulo: o.titulo + ' (cópia)', travado: false, replicacao_id: '', criado_em: '' });
    const krs = lerAba_('KRs').map(normKR_).filter(k => k.objetivo_id === id);
    const contribs = lerAba_('KR_Contribuintes');
    const novosKrs = [], novosContribs = [];
    krs.forEach(k => {
      const nid = novoId_('kr');
      novosKrs.push(Object.assign({}, k, { id: nid, objetivo_id: novo.id, replicacao_id: '' }));
      contribs.filter(c => c.kr_id === k.id).forEach(c => novosContribs.push({ kr_id: nid, email_ou_time_id: c.email_ou_time_id }));
    });
    inserir_('Objetivos', [novo]);
    inserir_('KRs', novosKrs);
    inserir_('KR_Contribuintes', novosContribs);
    recalcularCache_(o.ciclo_id);
    log_('duplicar', 'Objetivo', novo.id, { origem: id }, novo);
    return retorno_(o.ciclo_id, { objetivoId: novo.id });
  });
}

function travarObjetivo(id, travar) {
  return comLock_(() => {
    exigirAdmin_();
    const o = objetivoDe_(id);
    exigirCicloAberto_(cicloDe_(o.ciclo_id));
    atualizar_('Objetivos', 'id', { [id]: { travado: !!travar } });
    log_(travar ? 'travar' : 'destravar', 'Objetivo', id);
    return retorno_(o.ciclo_id);
  });
}

/**
 * Apaga o objetivo. Se algum KR já tem check-in, ARQUIVA (some da tela, mas o histórico
 * fica na planilha). Sem check-in, apaga objetivo, KRs e contribuintes de verdade.
 */
function apagarObjetivo(id) {
  return comLock_(() => {
    exigirAdmin_();
    const o = objetivoDe_(id);
    exigirCicloAberto_(cicloDe_(o.ciclo_id));
    const idsKr = lerAba_('KRs').filter(k => k.objetivo_id === id).map(k => String(k.id));
    const temCheckin = lerAba_('CheckIns').some(c => idsKr.indexOf(String(c.kr_id)) >= 0 && c.valor !== '');
    // filhos perdem o alinhamento
    const filhos = {};
    lerAba_('Objetivos').filter(x => x.objetivo_pai_id === id).forEach(x => { filhos[x.id] = { objetivo_pai_id: '' }; });
    if (Object.keys(filhos).length) atualizar_('Objetivos', 'id', filhos);
    let msg;
    if (temCheckin) {
      atualizar_('Objetivos', 'id', { [id]: { arquivado: true } });
      log_('arquivar', 'Objetivo', id, o, null);
      msg = 'Objetivo arquivado (tinha check-ins; o histórico continua na planilha).';
    } else {
      apagar_('KR_Contribuintes', 'kr_id', idsKr);
      apagar_('CheckIns', 'kr_id', idsKr);   // só comentários, sem valor
      apagar_('KRs', 'id', idsKr);
      apagar_('Objetivos', 'id', [id]);
      log_('apagar', 'Objetivo', id, o, null);
      msg = 'Objetivo apagado.';
    }
    recalcularCache_(o.ciclo_id);
    return retorno_(o.ciclo_id, { msg: msg });
  });
}

// ═════════════════════════════════ KRs ═════════════════════════════════

function limparKR_(d) {
  const f = String(d.finalidade || '').toLowerCase();
  const tm = f === 'manter' ? String(d.tipo_manter || 'acima') : '';
  const k = {
    titulo: texto_(d.titulo, 300),
    descricao: texto_(d.descricao, 5000),
    finalidade: f,
    tipo_manter: tm,
    valor_inicial: num_(d.valor_inicial),
    meta: num_(d.meta),
    meta_max: tm === 'faixa' ? num_(d.meta_max) : null,
    unidade_medida: texto_(d.unidade_medida, 30),
    responsavel_email: emailNorm_(d.responsavel_email),
    fonte_dado: texto_(d.fonte_dado, 120)
  };
  if (f === 'entregavel') { k.valor_inicial = 0; k.meta = 1; k.unidade_medida = ''; }
  return k;
}

/**
 * Cria ou edita um KR. dados.contribuintes = lista de e-mails e/ou ids de time.
 * opcoes.propagar = true: KR replicado → título e descrição mudam em todas as cópias.
 */
function salvarKR(dados, opcoes) {
  return comLock_(() => {
    const u = usuarioAtual_();
    opcoes = opcoes || {};
    const k = limparKR_(dados);
    const erros = errosKR_(k);
    if (erros.length) throw new Error(erros.join(' '));
    let obj, id = dados.id, antes = null, copias = 0;
    if (id) {
      const atual = krDe_(id);
      obj = objetivoDe_(atual.objetivo_id);
      antes = atual;
      exigirCicloAberto_(cicloDe_(obj.ciclo_id));
      if (!podeEditarObjetivo_(u, obj)) throw new Error('Você não pode editar este KR' + (obj.travado ? ' (o objetivo está travado).' : '.'));
      if (!k.responsavel_email) k.responsavel_email = atual.responsavel_email || obj.responsavel_email;
      const patches = { [id]: k };
      if (opcoes.propagar && atual.replicacao_id) {
        const objsPorId = {};
        lerAba_('Objetivos').map(normObjetivo_).forEach(o => { objsPorId[o.id] = o; });
        lerAba_('KRs').map(normKR_)
          .filter(x => x.replicacao_id === atual.replicacao_id && x.ordem === atual.ordem && x.id !== id &&
            objsPorId[x.objetivo_id] && podeEditarObjetivo_(u, objsPorId[x.objetivo_id]))
          .forEach(x => { patches[x.id] = { titulo: k.titulo, descricao: k.descricao }; copias++; });
      }
      atualizar_('KRs', 'id', patches);
    } else {
      obj = objetivoDe_(dados.objetivo_id);
      exigirCicloAberto_(cicloDe_(obj.ciclo_id));
      if (!podeEditarObjetivo_(u, obj)) throw new Error('Você não pode acrescentar KR neste objetivo.');
      if (!k.responsavel_email) k.responsavel_email = obj.responsavel_email;
      const irmaos = lerAba_('KRs').filter(x => x.objetivo_id === obj.id);
      id = novoId_('kr');
      inserir_('KRs', [Object.assign({ id: id, objetivo_id: obj.id, ordem: irmaos.length + 1 }, k)]);
    }
    if (Array.isArray(dados.contribuintes)) {
      const lista = dados.contribuintes.map(x => String(x || '').trim().toLowerCase()).filter(Boolean)
        .filter((x, i, a) => a.indexOf(x) === i);
      apagar_('KR_Contribuintes', 'kr_id', [id]);
      inserir_('KR_Contribuintes', lista.map(x => ({ kr_id: id, email_ou_time_id: x })));
    }
    log_(antes ? 'editar' : 'criar', 'KR', id, antes, Object.assign({ copias: copias }, k));
    recalcularCache_(obj.ciclo_id);
    return retorno_(obj.ciclo_id, { krId: id, msg: copias ? 'Título alterado também em ' + copias + ' cópias.' : '' });
  });
}

function apagarKR(id) {
  return comLock_(() => {
    const u = usuarioAtual_();
    const kr = krDe_(id);
    const obj = objetivoDe_(kr.objetivo_id);
    exigirCicloAberto_(cicloDe_(obj.ciclo_id));
    if (!podeEditarObjetivo_(u, obj)) throw new Error('Você não pode apagar este KR.');
    const temCheckin = lerAba_('CheckIns').some(c => c.kr_id === id && c.valor !== '');
    if (temCheckin && u.perfil !== 'admin') throw new Error('Este KR já tem check-ins. Só um admin pode apagá-lo.');
    apagar_('KR_Contribuintes', 'kr_id', [id]);
    apagar_('CheckIns', 'kr_id', [id]);
    apagar_('KRs', 'id', [id]);
    log_('apagar', 'KR', id, kr, null);
    recalcularCache_(obj.ciclo_id);
    return retorno_(obj.ciclo_id, { msg: 'KR apagado.' });
  });
}

// ═══════════════════════════════ CHECK-INS ═══════════════════════════════

/** Atualizar indicador: novo valor acumulado, data, perspectiva e comentário. */
function registrarCheckin(d) {
  return comLock_(() => {
    const u = usuarioAtual_();
    const kr = krDe_(d.kr_id);
    const obj = objetivoDe_(kr.objetivo_id);
    const ciclo = cicloDe_(obj.ciclo_id);
    exigirCicloAberto_(ciclo);
    if (!podeCheckin_(u, kr, obj, contribsDe_(kr.id))) throw new Error('Você não pode atualizar este KR.');
    let valor = num_(d.valor);
    if (kr.finalidade === 'entregavel') valor = valor ? 1 : 0;
    if (valor === null) throw new Error('Preencha o novo valor.');
    const data = dataStr_(d.data_referencia) || hojeStr_();
    if (data > hojeStr_()) throw new Error('A data do check-in não pode ser no futuro.');
    const persp = PERSPECTIVAS_.indexOf(d.perspectiva) >= 0 ? d.perspectiva : 'nenhuma';
    const novo = {
      id: novoId_('chk'), kr_id: kr.id, data_referencia: data, valor: valor, perspectiva: persp,
      comentario: texto_(d.comentario, 5000), autor_email: u.email, origem: 'manual', criado_em: new Date()
    };
    inserir_('CheckIns', [novo]);
    recalcularCache_(ciclo.id);
    return retorno_(ciclo.id, { krId: kr.id });
  });
}

/** Comentário sem mudar o valor (aba Atividades do detalhe do KR). */
function comentarKR(krId, texto) {
  return comLock_(() => {
    const u = usuarioAtual_();
    const kr = krDe_(krId);
    const obj = objetivoDe_(kr.objetivo_id);
    exigirCicloAberto_(cicloDe_(obj.ciclo_id));
    const t = texto_(texto, 5000);
    if (!t) throw new Error('Escreva o comentário.');
    inserir_('CheckIns', [{
      id: novoId_('chk'), kr_id: krId, data_referencia: hojeStr_(), valor: '', perspectiva: '',
      comentario: t, autor_email: u.email, origem: 'comentario', criado_em: new Date()
    }]);
    return getDetalheKR(krId);
  });
}

/** Detalhe do KR (carregado ao abrir o painel): check-ins, comentários, edições, metas parciais. */
function getDetalheKR(krId) {
  const u = usuarioAtual_();
  const kr = krDe_(krId);
  const obj = objetivoDe_(kr.objetivo_id);
  const krsObj = lerAba_('KRs').map(normKR_).filter(k => k.objetivo_id === obj.id);
  const cpk = {};
  krsObj.forEach(k => { cpk[k.id] = contribsDe_(k.id); });
  if (!podeVerObjetivo_(u, obj, krsObj, cpk)) throw new Error('Este objetivo é privado.');

  const checkins = lerAba_('CheckIns').filter(c => c.kr_id === krId).map(c => ({
    id: c.id, data: dataStr_(c.data_referencia), valor: c.valor === '' ? null : num_(c.valor),
    perspectiva: String(c.perspectiva || ''), comentario: String(c.comentario || ''),
    autor: emailNorm_(c.autor_email), origem: String(c.origem || ''), criado_em: String(c.criado_em || '')
  }));
  const campos = ['titulo', 'finalidade', 'tipo_manter', 'valor_inicial', 'meta', 'meta_max', 'unidade_medida', 'responsavel_email', 'fonte_dado'];
  const edicoes = lerUltimas_('Log', 4000).filter(l => l.entidade === 'KR' && String(l.entidade_id) === krId).map(l => {
    let a = {}, b = {};
    try { a = l.antes ? JSON.parse(l.antes) : {}; } catch (e) { a = {}; }
    try { b = l.depois ? JSON.parse(l.depois) : {}; } catch (e) { b = {}; }
    const mud = l.acao === 'criar' ? [] : campos.filter(c => b.hasOwnProperty(c) && String(a[c] === null || a[c] === undefined ? '' : a[c]) !== String(b[c] === null || b[c] === undefined ? '' : b[c]))
      .map(c => ({ campo: c, de: a[c], para: b[c] }));
    return { quando: String(l.timestamp || ''), autor: emailNorm_(l.usuario), acao: l.acao, mudancas: mud };
  });
  const metas = lerAba_('MetasParciais').filter(m => m.kr_id === krId)
    .map(m => ({ data: dataStr_(m.data_limite), valor: num_(m.valor_planejado) }))
    .sort((a, b) => a.data.localeCompare(b.data));
  return { krId: krId, checkins: checkins, edicoes: edicoes, metas: metas };
}
