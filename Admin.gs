/**
 * Admin.gs — cadastros (times, colaboradores) e configurações. Só perfil admin.
 * Times e colaboradores podem ser colados em lote (uma linha por registro, colunas
 * separadas por ; ou tab — dá para copiar direto de uma planilha).
 */

const TIPOS_TIME_ = ['unidade', 'area'];
const PERFIS_ = ['admin', 'gestor', 'colaborador'];

function salvarTime(d, cicloId) {
  return comLock_(() => {
    exigirAdmin_();
    const t = {
      nome: texto_(d.nome, 100),
      tipo: TIPOS_TIME_.indexOf(d.tipo) >= 0 ? d.tipo : 'unidade',
      regional: texto_(d.regional, 60),
      lider_email: listaEmails_([].concat(d.lideres || []).join(' ')).filter((e, i, a) => a.indexOf(e) === i).join(', '),
      ativo: d.ativo !== false
    };
    if (!t.nome) throw new Error('Escreva o nome do time.');
    const outros = lerAba_('Times').filter(x => String(x.nome).trim().toLowerCase() === t.nome.toLowerCase() && x.id !== d.id);
    if (outros.length) throw new Error('Já existe um time chamado "' + t.nome + '".');
    if (d.id) {
      const r = atualizar_('Times', 'id', { [d.id]: t });
      log_('editar', 'Time', d.id, r[0] && r[0].antes, t);
    } else {
      t.id = novoId_('tim');
      inserir_('Times', [t]);
      log_('criar', 'Time', t.id, null, t);
    }
    return retorno_(cicloId, { msg: 'Time salvo.' });
  });
}

/**
 * Colar lista: nome ; tipo (unidade/area) ; regional (opcional) ; e-mail(s) do(s) líder(es).
 * Nome igual = atualiza (campo vazio mantém o que já existia). Os líderes são reconhecidos pelo @, então funciona com ou sem a coluna
 * regional, com vários e-mails na célula ou com a unidade repetida em mais de uma linha.
 */
function salvarTimesEmLote(texto, cicloId) {
  return comLock_(() => {
    exigirAdmin_();
    const existentes = {};
    lerAba_('Times').forEach(t => { existentes[String(t.nome).trim().toLowerCase()] = t; });
    const lista = {};
    linhasColadas_(texto).forEach(c => {
      const nome = texto_(c[0], 100), chave = nome.toLowerCase();
      if (!nome || /^nome$/i.test(nome)) return;
      const t = lista[chave] = lista[chave] || { nome: nome, tipo: /^[áa]rea/i.test(c[1] || '') ? 'area' : 'unidade', regional: '', lideres: [] };
      if (c[2] && c[2].indexOf('@') < 0) t.regional = texto_(c[2], 60);
      listaEmails_(c.slice(2).join(' ')).forEach(e => { if (t.lideres.indexOf(e) < 0) t.lideres.push(e); });
    });
    const novos = [], patches = {};
    let semLider = 0;
    Object.keys(lista).forEach(chave => {
      const x = lista[chave], ex = existentes[chave];
      // campo vazio na lista não apaga o que já estava cadastrado
      const t = { nome: x.nome, tipo: x.tipo, regional: x.regional || (ex ? ex.regional : ''), lider_email: x.lideres.join(', ') || (ex ? ex.lider_email : ''), ativo: true };
      if (!t.lider_email) semLider++;
      if (ex) patches[ex.id] = t;
      else novos.push(Object.assign({ id: novoId_('tim') }, t));
    });
    if (!Object.keys(lista).length) throw new Error('Nenhuma linha reconhecida. Formato: nome ; tipo ; regional ; e-mail do líder');
    if (Object.keys(patches).length) atualizar_('Times', 'id', patches);
    inserir_('Times', novos);
    log_('importar', 'Time', '', null, { novos: novos.length, atualizados: Object.keys(patches).length });
    return retorno_(cicloId, { msg: novos.length + ' times novos, ' + Object.keys(patches).length + ' atualizados.' + (semLider ? ' ' + semLider + ' sem líder.' : '') });
  });
}

function salvarColaborador(d, cicloId) {
  return comLock_(() => {
    exigirAdmin_();
    const c = limparColab_(d, mapaTimes_());
    const existe = buscar_('Colaboradores', 'email', c.email);
    if (existe && d.novo) throw new Error('Já existe um colaborador com o e-mail ' + c.email + '.');
    if (existe) {
      const r = atualizar_('Colaboradores', 'email', { [c.email]: c });
      log_('editar', 'Colaborador', c.email, r[0] && r[0].antes, c);
    } else {
      inserir_('Colaboradores', [c]);
      log_('criar', 'Colaborador', c.email, null, c);
    }
    return retorno_(cicloId, { msg: 'Colaborador salvo.' });
  });
}

/** Colar lista: e-mail ; nome ; time (nome ou id) ; cargo ; perfil. E-mail igual = atualiza. */
function salvarColaboradoresEmLote(texto, cicloId) {
  return comLock_(() => {
    exigirAdmin_();
    const times = mapaTimes_();
    const existentes = {};
    lerAba_('Colaboradores').forEach(c => { existentes[emailNorm_(c.email)] = true; });
    const novos = [], patches = {}, avisos = [];
    linhasColadas_(texto).forEach(l => {
      if (!l[0] || /^e-?mail$/i.test(l[0].trim())) return;
      try {
        const c = limparColab_({ email: l[0], nome: l[1], time: l[2], cargo: l[3], perfil: l[4] }, times);
        if (existentes[c.email]) patches[c.email] = c;
        else { novos.push(c); existentes[c.email] = true; }
      } catch (e) { avisos.push(e.message); }
    });
    if (!novos.length && !Object.keys(patches).length) throw new Error('Nenhuma linha reconhecida. ' + avisos.slice(0, 3).join(' '));
    if (Object.keys(patches).length) atualizar_('Colaboradores', 'email', patches);
    inserir_('Colaboradores', novos);
    log_('importar', 'Colaborador', '', null, { novos: novos.length, atualizados: Object.keys(patches).length });
    return retorno_(cicloId, {
      msg: novos.length + ' novos, ' + Object.keys(patches).length + ' atualizados.' + (avisos.length ? ' ' + avisos.length + ' linhas ignoradas: ' + avisos.slice(0, 3).join(' ') : '')
    });
  });
}

function limparColab_(d, times) {
  const email = emailNorm_(d.email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('E-mail inválido: "' + (d.email || '') + '".');
  let timeId = texto_(d.time_id, 40);
  if (!timeId && d.time) {
    const ref = String(d.time).trim().toLowerCase();
    timeId = times.porId[ref] ? times.porId[ref].id : (times.porNome[ref] ? times.porNome[ref].id : '');
    if (!timeId) throw new Error('Time não encontrado: "' + d.time + '" (' + email + ').');
  }
  const perfil = String(d.perfil || 'colaborador').trim().toLowerCase();
  return {
    email: email,
    nome: texto_(d.nome, 120) || email.split('@')[0],
    time_id: timeId,
    cargo: texto_(d.cargo, 80),
    perfil: PERFIS_.indexOf(perfil) >= 0 ? perfil : 'colaborador',
    ativo: d.ativo !== false
  };
}

function mapaTimes_() {
  const porId = {}, porNome = {};
  lerAba_('Times').map(normTime_).forEach(t => { porId[t.id.toLowerCase()] = t; porNome[t.nome.toLowerCase()] = t; });
  return { porId: porId, porNome: porNome };
}

function linhasColadas_(texto) {
  return String(texto || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
    .map(l => l.split(/\t|;/).map(c => c.trim()));
}

/** Configurações (aba Config). pares = {CHAVE: valor} */
function salvarConfig(pares, cicloId) {
  return comLock_(() => {
    exigirAdmin_();
    const numericas = ['TETO_PROGRESSO', 'FAIXA_VERDE', 'FAIXA_AMARELA', 'DIAS_DESATUALIZADO', 'DIAS_PENDENTE'];
    const atuais = {};
    lerAba_('Config').forEach(l => { atuais[String(l.chave)] = true; });
    const patches = {}, novos = [];
    Object.keys(pares || {}).forEach(k => {
      const chave = texto_(k, 60).toUpperCase();
      let v = texto_(pares[k], 2000);
      if (numericas.indexOf(chave) >= 0 && (num_(v) === null || num_(v) < 0)) throw new Error(chave + ' precisa ser um número.');
      if (chave === 'ADMINS') {
        v = listaEmails_(v).join(', ');
        if (!v) throw new Error('Deixe pelo menos um e-mail em ADMINS.');
      }
      if (atuais[chave]) patches[chave] = { valor: v };
      else novos.push({ chave: chave, valor: v, descricao: '' });
    });
    if (Object.keys(patches).length) atualizar_('Config', 'chave', patches);
    inserir_('Config', novos);
    log_('editar', 'Config', '', null, pares);
    // Teto mudou: o progresso gravado no cache muda junto
    if (cicloId) recalcularCache_(cicloId);
    return retorno_(cicloId, { msg: 'Configurações salvas.' });
  });
}

/** Depois de editar a planilha à mão: limpa o cache e recalcula o progresso. */
function recarregarDados(cicloId) {
  return comLock_(() => {
    exigirAdmin_();
    limparCacheAbas_();
    if (cicloId) recalcularCache_(cicloId);
    return retorno_(cicloId, { msg: 'Dados recarregados da planilha.' });
  });
}
