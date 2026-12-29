/**
 * Exportar.gs: dados do relatório do ciclo. A tela monta o .xlsx com o que volta daqui.
 * Admin exporta tudo; gestor, só os times dele (e só o que ele já pode ver).
 *
 * opcoes = { time_id: '' (todos), niveis: ['empresa','time','individuo'], checkins: bool, metas: bool }
 * Devolve { arquivo, abas: [{ nome, cab: [...], linhas: [[...]], datas: [col], pcts: [col] }] }
 */
function exportarCiclo(cicloId, opcoes) {
  const op = opcoes || {};
  const d = getInitialData(cicloId);   // já aplica ciclo visível e objetivo privado
  const u = d.usuario;
  if (u.perfil !== 'admin' && u.perfil !== 'gestor') throw new Error('Só admin e gestor podem exportar.');
  if (!d.ciclo || d.ciclo.id !== cicloId) throw new Error('Ciclo não encontrado.');
  if (u.perfil !== 'admin' && op.time_id && !ehGestorDoTime_(u, op.time_id)) throw new Error('Você só pode exportar os seus times.');

  const niveis = op.niveis && op.niveis.length ? op.niveis : NIVEIS_;
  const objs = d.objetivos.filter(o => niveis.indexOf(o.nivel) >= 0 &&
    (!op.time_id || o.time_id === op.time_id) && (u.perfil === 'admin' || ehGestorDoTime_(u, o.time_id)));
  if (!objs.length) throw new Error('Nenhum objetivo com esses filtros.');

  const nomes = {}, times = {}, titulos = {};
  d.colaboradores.forEach(c => { nomes[c.email] = c.nome; });
  d.times.forEach(t => { times[t.id] = t; nomes[t.id.toLowerCase()] = t.nome; });
  d.objetivos.forEach(o => { titulos[o.id] = o.titulo; });
  const nome = ref => nomes[ref] || ref || '';
  const time = o => (times[o.time_id] || {}).nome || '';
  const NIVEL = { empresa: 'Empresa', time: 'Time', individuo: 'Individual' };
  const FIN = { aumentar: 'Aumentar', reduzir: 'Reduzir', manter: 'Manter', entregavel: 'Entregável' };
  const STATUS = { verde: 'No ritmo', amarelo: 'Atenção', vermelho: 'Fora do ritmo', neutro: 'Sem referência' };
  const PERSP = { vamos_bater: 'Vamos bater', risco_grande: 'Risco grande', nao_vamos_bater: 'Não vamos bater' };
  const sim = v => v ? 'Sim' : 'Não';
  const krsPorObj = agrupar_(d.krs.slice().sort(porPosicao_), 'objetivo_id');
  const contribs = agrupar_(d.contribuintes, 'kr_id');

  const linObj = [], linKr = [], linMeta = [], krsSel = {};
  objs.forEach(o => {
    const krs = krsPorObj[o.id] || [];
    // Mesma conta da tela: média dos KRs não pausados
    const ps = krs.filter(k => !k.pausado).map(k => d.progresso[k.id].p);
    linObj.push([NIVEL[o.nivel], time(o), (times[o.time_id] || {}).regional || '', o.titulo, o.tipo === 'projeto' ? 'Projeto' : 'Resultado',
      nome(o.responsavel_email), o.responsavel_email, ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : '', krs.length,
      titulos[o.objetivo_pai_id] || '', sim(o.privado), sim(o.travado), o.descricao]);
    krs.forEach(k => {
      const pr = d.progresso[k.id], ent = k.finalidade === 'entregavel';
      krsSel[k.id] = { k: k, o: o };
      linKr.push([NIVEL[o.nivel], time(o), o.titulo, k.titulo, FIN[k.finalidade] + (k.tipo_manter ? ' (' + k.tipo_manter + ')' : ''),
        ent ? '' : k.valor_inicial, ent ? '' : k.meta, k.meta_max, ent ? (pr.valor_atual >= 1 ? 'Concluído' : 'Pendente') : (pr.valor_atual === null ? k.valor_inicial : pr.valor_atual),
        k.unidade_medida, pr.real, pr.esperado, k.pausado ? 'Pausado' : STATUS[pr.status], PERSP[pr.perspectiva] || '', pr.data_ultimo, pr.qtd,
        nome(k.responsavel_email), k.responsavel_email, (contribs[k.id] || []).map(c => nome(c.ref)).join(', '), k.fonte_dado, k.descricao]);
      (d.metas[k.id] || []).forEach(m => linMeta.push([time(o), o.titulo, k.titulo, m.data, m.valor, k.unidade_medida]));
    });
  });

  const abas = [
    { nome: 'Objetivos', cab: ['Nível', 'Time', 'Regional', 'Objetivo', 'Tipo', 'Responsável', 'E-mail', 'Progresso', 'Qtd KRs', 'Alinhado a', 'Privado', 'Travado', 'Descrição'],
      linhas: linObj, datas: [], pcts: [7] },
    { nome: 'KRs', cab: ['Nível', 'Time', 'Objetivo', 'KR', 'Finalidade', 'Valor inicial', 'Meta', 'Máximo da faixa', 'Valor atual', 'Unidade', 'Progresso', 'Esperado hoje',
      'Status', 'Perspectiva', 'Último check-in', 'Qtd check-ins', 'Responsável', 'E-mail', 'Contribuintes', 'Fonte do dado', 'Descrição'],
      linhas: linKr, datas: [14], pcts: [10, 11] }
  ];
  if (op.metas) abas.push({ nome: 'Metas parciais', cab: ['Time', 'Objetivo', 'KR', 'Data', 'Planejado acumulado', 'Unidade'], linhas: linMeta, datas: [3], pcts: [] });
  if (op.checkins) {
    const linhas = lerAba_('CheckIns').filter(c => krsSel[c.kr_id]).map(c => {
      const x = krsSel[c.kr_id], v = c.valor === '' ? null : num_(c.valor);
      return [time(x.o), x.o.titulo, x.k.titulo, v === null ? 'Comentário' : 'Check-in', dataStr_(c.data_referencia),
        v === null ? '' : (x.k.finalidade === 'entregavel' ? (v >= 1 ? 'Concluído' : 'Pendente') : v), x.k.unidade_medida,
        PERSP[c.perspectiva] || '', String(c.comentario || ''), nome(emailNorm_(c.autor_email)), dataStr_(c.criado_em)];
    }).sort((a, b) => String(a[4]).localeCompare(String(b[4])));
    abas.push({ nome: 'Check-ins', cab: ['Time', 'Objetivo', 'KR', 'Tipo', 'Data de referência', 'Valor', 'Unidade', 'Perspectiva', 'Comentário', 'Autor', 'Registrado em'],
      linhas: linhas, datas: [4, 10], pcts: [] });
  }
  return { arquivo: 'OKRoad - ' + d.ciclo.nome + (op.time_id ? ' - ' + nome(op.time_id.toLowerCase()) : ''), abas: abas };
}
