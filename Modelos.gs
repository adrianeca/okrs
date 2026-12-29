/**
 * Modelos.gs — modelos de KR e replicação em lote para as unidades.
 *
 * Modelo = um "conjunto" de linhas na aba Modelos (mesmo título de objetivo, um KR por
 * linha). Ex.: "Padrão das unidades" com os 3 KRs de retenção, recebimento e margem.
 *
 * Replicação: cria o mesmo objetivo, com os mesmos KRs, em várias unidades de uma vez,
 * mudando só valor inicial, meta e responsável de cada uma. Tudo fica ligado pelo
 * replicacao_id (o ranking usa replicacao_id + ordem do KR para alinhar o mesmo KR lado
 * a lado). Grava Objetivos e KRs com um setValues por aba e uma linha no Log por lote.
 */

function listarModelos_() {
  const grupos = {};
  lerAba_('Modelos').forEach(m => {
    const c = String(m.conjunto || 'Sem nome');
    if (!grupos[c]) grupos[c] = { conjunto: c, titulo_objetivo: String(m.titulo_objetivo || ''), krs: [] };
    grupos[c].krs.push({
      id: String(m.id), titulo: String(m.titulo_kr || ''), finalidade: String(m.finalidade || 'aumentar'),
      tipo_manter: String(m.tipo_manter || ''), unidade_medida: String(m.unidade_medida || ''),
      descricao: String(m.descricao || ''), regra_meta: String(m.regra_meta || ''), ordem: num_(m.ordem) || 0
    });
  });
  return Object.keys(grupos).sort().map(c => {
    grupos[c].krs.sort((a, b) => a.ordem - b.ordem);
    return grupos[c];
  });
}

/** d = {conjuntoAntigo, conjunto, titulo_objetivo, krs:[{titulo, finalidade, tipo_manter, unidade_medida, descricao, regra_meta}]} */
function salvarModelo(d, cicloId) {
  return comLock_(() => {
    exigirAdmin_();
    const conjunto = texto_(d.conjunto, 100);
    const tituloObj = texto_(d.titulo_objetivo, 300);
    if (!conjunto) throw new Error('Dê um nome ao modelo.');
    if (!tituloObj) throw new Error('Escreva o título do objetivo do modelo.');
    const krs = (d.krs || []).filter(k => texto_(k.titulo, 300));
    if (!krs.length) throw new Error('O modelo precisa de pelo menos um KR.');
    krs.forEach((k, i) => {
      if (FINALIDADES_.indexOf(k.finalidade) < 0) throw new Error('KR ' + (i + 1) + ': escolha a finalidade.');
      if (k.finalidade === 'manter' && TIPOS_MANTER_.indexOf(k.tipo_manter) < 0) throw new Error('KR ' + (i + 1) + ': escolha o tipo de manutenção.');
      if (k.regra_meta && !regraValida_(k.regra_meta)) throw new Error('KR ' + (i + 1) + ': regra de meta inválida. Use +5, +5%, -10% ou =95.');
    });
    const existentes = lerAba_('Modelos').filter(m => m.conjunto === conjunto && m.conjunto !== d.conjuntoAntigo);
    if (existentes.length) throw new Error('Já existe um modelo com o nome "' + conjunto + '".');
    const apagarIds = lerAba_('Modelos').filter(m => m.conjunto === d.conjuntoAntigo || m.conjunto === conjunto).map(m => m.id);
    apagar_('Modelos', 'id', apagarIds);
    inserir_('Modelos', krs.map((k, i) => ({
      id: k.id || novoId_('mod'), conjunto: conjunto, titulo_objetivo: tituloObj, titulo_kr: texto_(k.titulo, 300),
      finalidade: k.finalidade, tipo_manter: k.finalidade === 'manter' ? k.tipo_manter : '',
      unidade_medida: texto_(k.unidade_medida, 30), descricao: texto_(k.descricao, 3000),
      regra_meta: texto_(k.regra_meta, 20), ordem: i + 1
    })));
    log_(d.conjuntoAntigo ? 'editar' : 'criar', 'Modelo', conjunto, null, { titulo_objetivo: tituloObj, krs: krs.length });
    return retorno_(cicloId, { msg: 'Modelo salvo.' });
  });
}

function apagarModelo(conjunto, cicloId) {
  return comLock_(() => {
    exigirAdmin_();
    apagar_('Modelos', 'id', lerAba_('Modelos').filter(m => m.conjunto === conjunto).map(m => m.id));
    log_('apagar', 'Modelo', conjunto);
    return retorno_(cicloId, { msg: 'Modelo apagado.' });
  });
}

// Regra de meta do modelo: +5 (soma 5), +5% / -10% (sobre o valor inicial), =95 (fixa)
function regraValida_(r) { return /^\s*([+-]\s*\d+([.,]\d+)?\s*%?|=\s*-?\d+([.,]\d+)?)\s*$/.test(String(r || '')); }

/**
 * Cria o lote. payload:
 * { cicloId, replicacaoId (opcional: acrescenta unidades a um lote existente),
 *   modelo_id (nome do conjunto, se veio de modelo), origem_objetivo_id,
 *   objetivo: {titulo, descricao, tipo},
 *   krs: [{titulo, descricao, finalidade, tipo_manter, unidade_medida, fonte_dado, modelo_id, ordem}],
 *   linhas: [{time_id, responsavel_email, valores: [{valor_inicial, meta, meta_max}] }] }
 */
function replicarOKR(payload) {
  return comLock_(() => {
    const u = usuarioAtual_();
    if (u.perfil !== 'admin' && u.perfil !== 'gestor') throw new Error('Só admin e gestor podem replicar OKRs.');
    const ciclo = cicloDe_(payload.cicloId);
    exigirCicloAberto_(ciclo);
    const tituloObj = texto_(payload.objetivo && payload.objetivo.titulo, 300);
    if (!tituloObj) throw new Error('Escreva o título do objetivo.');
    const descObj = texto_(payload.objetivo && payload.objetivo.descricao, 5000);
    const tipoObj = payload.objetivo && payload.objetivo.tipo === 'projeto' ? 'projeto' : 'resultado';
    const krsBase = (payload.krs || []).filter(k => texto_(k.titulo, 300));
    if (!krsBase.length) throw new Error('Inclua pelo menos um KR.');
    const linhas = payload.linhas || [];
    if (!linhas.length) throw new Error('Marque pelo menos uma unidade.');

    const times = {};
    lerAba_('Times').map(normTime_).forEach(t => { times[t.id] = t; });
    const objsCiclo = lerAba_('Objetivos').map(normObjetivo_).filter(o => o.ciclo_id === ciclo.id && !o.arquivado);

    let rep = null;
    if (payload.replicacaoId) {
      rep = lerAba_('Replicacoes').find(r => r.id === payload.replicacaoId && r.ciclo_id === ciclo.id);
      if (!rep) throw new Error('Lote de replicação não encontrado neste ciclo.');
    }
    const repId = rep ? rep.id : novoId_('rep');

    const erros = [];
    const vistos = {};
    const novosObjs = [], novosKrs = [];
    linhas.forEach(l => {
      const t = times[l.time_id];
      if (!t) { erros.push('Unidade não encontrada: ' + l.time_id); return; }
      if (vistos[t.id]) { erros.push(t.nome + ': unidade repetida.'); return; }
      vistos[t.id] = true;
      if (u.perfil !== 'admin' && !ehGestorDoTime_(u, t.id)) { erros.push(t.nome + ': você não é gestor desta unidade.'); return; }
      if (rep && objsCiclo.some(o => o.time_id === t.id && o.replicacao_id === rep.id)) { erros.push(t.nome + ': já está neste lote.'); return; }
      const resp = emailNorm_(l.responsavel_email) || t.lider_email;
      if (!resp) { erros.push(t.nome + ': escolha o responsável (a unidade não tem líder cadastrado).'); return; }
      const objId = novoId_('obj');
      novosObjs.push({
        id: objId, ciclo_id: ciclo.id, titulo: tituloObj, descricao: descObj, nivel: 'time', time_id: t.id,
        responsavel_email: resp, objetivo_pai_id: texto_(payload.objetivo_pai_id, 40), tipo: tipoObj, privado: false, travado: false,
        modelo_id: texto_(payload.modelo_id, 100), replicacao_id: repId, arquivado: false
      });
      krsBase.forEach((kb, i) => {
        const v = (l.valores || [])[i] || {};
        const k = limparKR_(Object.assign({}, kb, { valor_inicial: v.valor_inicial, meta: v.meta, meta_max: v.meta_max, responsavel_email: resp }));
        errosKR_(k).forEach(e => erros.push(t.nome + ' · ' + k.titulo + ': ' + e));
        if (k.finalidade === 'aumentar' && k.meta === 0) erros.push(t.nome + ' · ' + k.titulo + ': meta 0.');
        novosKrs.push(Object.assign({
          id: novoId_('kr'), objetivo_id: objId, ordem: num_(kb.ordem) || (i + 1),
          modelo_id: texto_(kb.modelo_id, 40), replicacao_id: repId
        }, k));
      });
    });
    if (erros.length) throw new Error('Corrija antes de criar:\n• ' + erros.slice(0, 15).join('\n• ') + (erros.length > 15 ? '\n… e mais ' + (erros.length - 15) : ''));

    if (rep) {
      atualizar_('Replicacoes', 'id', { [rep.id]: { qtd_unidades: (num_(rep.qtd_unidades) || 0) + novosObjs.length } });
    } else {
      inserir_('Replicacoes', [{
        id: repId, ciclo_id: ciclo.id, modelo_id: texto_(payload.modelo_id, 100),
        origem_objetivo_id: texto_(payload.origem_objetivo_id, 40), titulo: tituloObj, qtd_unidades: novosObjs.length
      }]);
    }
    inserir_('Objetivos', novosObjs);
    inserir_('KRs', novosKrs);
    log_(rep ? 'replicar_acrescentar' : 'replicar', 'Replicacao', repId, null,
      { titulo: tituloObj, unidades: novosObjs.length, krs: novosKrs.length });
    recalcularCache_(ciclo.id);
    return retorno_(ciclo.id, { msg: 'Criados ' + novosObjs.length + ' objetivos e ' + novosKrs.length + ' KRs.' });
  });
}

/** Desfaz o lote inteiro, enquanto nenhuma unidade fez check-in. */
function desfazerReplicacao(repId) {
  return comLock_(() => {
    const u = usuarioAtual_();
    const rep = lerAba_('Replicacoes').find(r => r.id === repId);
    if (!rep) throw new Error('Lote não encontrado.');
    if (u.perfil !== 'admin' && emailNorm_(rep.criado_por) !== u.email) throw new Error('Só admin ou quem criou o lote pode desfazer.');
    exigirCicloAberto_(cicloDe_(rep.ciclo_id));
    const idsObj = lerAba_('Objetivos').filter(o => o.replicacao_id === repId).map(o => String(o.id));
    const idsKr = lerAba_('KRs').filter(k => idsObj.indexOf(String(k.objetivo_id)) >= 0).map(k => String(k.id));
    if (lerAba_('CheckIns').some(c => idsKr.indexOf(String(c.kr_id)) >= 0 && c.valor !== '')) {
      throw new Error('Alguma unidade já fez check-in neste lote. Agora só dá para arquivar objetivo por objetivo.');
    }
    apagar_('KR_Contribuintes', 'kr_id', idsKr);
    apagar_('CheckIns', 'kr_id', idsKr);
    apagar_('MetasParciais', 'kr_id', idsKr);
    apagar_('KRs', 'id', idsKr);
    apagar_('Objetivos', 'id', idsObj);
    apagar_('Replicacoes', 'id', [repId]);
    log_('desfazer', 'Replicacao', repId, rep, null);
    recalcularCache_(rep.ciclo_id);
    return retorno_(rep.ciclo_id, { msg: 'Lote desfeito: ' + idsObj.length + ' objetivos apagados.' });
  });
}

function listarReplicacoes_(cicloId) {
  const objs = lerAba_('Objetivos').filter(o => o.ciclo_id === cicloId && !bool_(o.arquivado));
  const cache = lerAba_('Cache_Progresso').filter(c => c.ciclo_id === cicloId);
  return lerAba_('Replicacoes').filter(r => r.ciclo_id === cicloId).map(r => {
    const idsObj = objs.filter(o => o.replicacao_id === r.id).map(o => String(o.id));
    const comCheckin = cache.some(c => idsObj.indexOf(String(c.objetivo_id)) >= 0 && num_(c.qtd_checkins) > 0);
    return {
      id: String(r.id), titulo: String(r.titulo || ''), modelo_id: String(r.modelo_id || ''),
      criado_por: emailNorm_(r.criado_por), criado_em: String(r.criado_em || ''),
      unidades: idsObj.length, tem_checkin: comCheckin
    };
  }).sort((a, b) => b.criado_em.localeCompare(a.criado_em));
}
