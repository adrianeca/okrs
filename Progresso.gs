/**
 * Progresso.gs — cálculo do progresso dos KRs (regras do documento base).
 *
 *   Aumentar:   p = (atual − inicial) / (meta − inicial)
 *   Reduzir:    p = (inicial − atual) / (inicial − meta)
 *   Manter acima:  100% se atual ≥ meta, senão atual / meta
 *   Manter abaixo: 100% se atual ≤ meta, senão meta / atual
 *   Manter faixa:  100% dentro da faixa (meta … meta_max), 0% fora
 *   Entregável:    0% ou 100% (valor 1 = concluído)
 *   p fica entre 0 e o teto (Config TETO_PROGRESSO). O valor real (sem teto) também
 *   é guardado para o card mostrar, ex.: 187%.
 *   Valor atual = último check-in por data_referencia; sem check-in, o valor inicial.
 *
 * A aba Cache_Progresso guarda, por KR, o valor atual e o progresso. É refeita a cada
 * check-in ou mudança de KR. Esperado, status (verde/amarelo/vermelho) e "desatualizado"
 * dependem da data de hoje: são recalculados a cada abertura da tela (conta rápida, sem
 * ler check-ins), para não ficarem velhos de um dia para o outro.
 */

const FINALIDADES_ = ['aumentar', 'reduzir', 'manter', 'entregavel'];
const TIPOS_MANTER_ = ['acima', 'abaixo', 'faixa'];
const PERSPECTIVAS_ = ['nenhuma', 'vamos_bater', 'risco_grande', 'nao_vamos_bater'];

function progressoKR_(kr, atual, tetoPct) {
  const ini = num_(kr.valor_inicial), meta = num_(kr.meta), max = num_(kr.meta_max);
  if (atual === null || atual === undefined) atual = ini;
  let p = 0;
  switch (kr.finalidade) {
    case 'aumentar':
      if (atual === null || meta === null || ini === null || meta === ini) p = 0;
      else p = (atual - ini) / (meta - ini);
      break;
    case 'reduzir':
      if (atual === null || meta === null || ini === null || meta === ini) p = 0;
      else p = (ini - atual) / (ini - meta);
      break;
    case 'manter': {
      const tm = kr.tipo_manter || 'acima';
      if (atual === null || meta === null) p = 0;
      else if (tm === 'abaixo') p = atual <= meta ? 1 : (atual > 0 ? meta / atual : 0);
      else if (tm === 'faixa') {
        const lo = Math.min(meta, max === null ? meta : max), hi = Math.max(meta, max === null ? meta : max);
        p = (atual >= lo && atual <= hi) ? 1 : 0;
      } else p = atual >= meta ? 1 : (meta > 0 ? atual / meta : 0);
      break;
    }
    case 'entregavel':
      p = (atual !== null && atual >= 1) ? 1 : 0;
      break;
  }
  if (!isFinite(p)) p = 0;
  const real = Math.max(0, p);
  return { p: Math.min(real, (tetoPct || 100) / 100), real: real };
}

/** Metas parciais de todos os KRs: {kr_id: [{data_limite, valor_planejado (acumulado), tipo}]}, por data. */
function metasPorKr_() {
  return agrupar_(lerAba_('MetasParciais').map(m => ({
    kr_id: String(m.kr_id), data_limite: dataStr_(m.data_limite), valor_planejado: num_(m.valor_planejado), tipo: String(m.tipo || 'acumulada')
  })).sort((a, b) => a.data_limite.localeCompare(b.data_limite)), 'kr_id');
}

/** Erros que impedem salvar o KR (corrige o "0 de 0 = 100%"). Lista vazia = ok. */
function errosKR_(k) {
  const e = [];
  if (!k.titulo) e.push('Escreva o título do KR.');
  if (FINALIDADES_.indexOf(k.finalidade) < 0) e.push('Escolha a finalidade do KR.');
  const ini = num_(k.valor_inicial), meta = num_(k.meta), max = num_(k.meta_max);
  if (k.finalidade === 'aumentar' || k.finalidade === 'reduzir') {
    if (ini === null) e.push('Preencha o valor inicial.');
    if (meta === null) e.push('Preencha a meta.');
    if (ini !== null && meta !== null) {
      if (meta === ini) e.push('A meta não pode ser igual ao valor inicial.');
      else if (k.finalidade === 'aumentar' && meta < ini) e.push('Para "aumentar", a meta precisa ser maior que o valor inicial.');
      else if (k.finalidade === 'reduzir' && meta > ini) e.push('Para "reduzir", a meta precisa ser menor que o valor inicial.');
    }
  }
  if (k.finalidade === 'manter') {
    if (TIPOS_MANTER_.indexOf(k.tipo_manter) < 0) e.push('Escolha o tipo de manutenção (acima, abaixo ou faixa).');
    if (meta === null) e.push(k.tipo_manter === 'faixa' ? 'Preencha o mínimo da faixa.' : 'Preencha a meta.');
    if (k.tipo_manter === 'faixa' && (max === null || (meta !== null && max <= meta))) e.push('O máximo da faixa precisa ser maior que o mínimo.');
    if (k.tipo_manter === 'acima' && meta === 0) e.push('Meta 0 para "manter acima" sempre dá 100%. Revise a meta.');
  }
  return e;
}

/** Refaz a aba Cache_Progresso do ciclo (chamar dentro de comLock_). */
function recalcularCache_(cicloId) {
  const cfg = config_();
  const ciclo = normCiclo_(buscar_('Ciclos', 'id', cicloId) || { id: cicloId });
  const objs = lerAba_('Objetivos').filter(o => String(o.ciclo_id) === cicloId && !bool_(o.arquivado));
  const idsObj = {};
  objs.forEach(o => { idsObj[o.id] = true; });
  const krs = krsAtivos_().filter(k => idsObj[k.objetivo_id]);
  const idsKr = {};
  krs.forEach(k => { idsKr[k.id] = true; });
  const checks = agrupar_(lerAba_('CheckIns').filter(c => idsKr[c.kr_id] && c.valor !== '' && c.valor !== null), 'kr_id');
  const metas = metasPorKr_();
  const hoje = hojeStr_();
  const agora = new Date();

  const linhas = krs.map(k => {
    const lista = (checks[k.id] || []).slice().sort((a, b) =>
      String(a.data_referencia).localeCompare(String(b.data_referencia)) || String(a.criado_em).localeCompare(String(b.criado_em)));
    const ult = lista[lista.length - 1];
    const atual = ult ? num_(ult.valor) : null;
    const pr = progressoKR_(k, atual, cfg.TETO_PROGRESSO);
    const st = statusKR_(k, pr.p, ciclo, cfg, hoje, ult ? dataStr_(ult.data_referencia) : '', metas[k.id]);
    return [cicloId, k.id, k.objetivo_id, atual === null ? '' : atual, ult ? paraData_(dataStr_(ult.data_referencia)) : '',
      ult ? String(ult.perspectiva || '') : '', pr.p, pr.real, st.esperado, st.status, st.desatualizado, lista.length, agora];
  });

  const sh = aba_('Cache_Progresso');
  const valores = sh.getDataRange().getValues();
  const cab = valores.shift();
  const outros = valores.filter(l => String(l[0]) !== cicloId && String(l[0]) !== '');
  const todas = outros.concat(linhas);
  if (valores.length) sh.getRange(2, 1, valores.length, cab.length).clearContent();
  if (todas.length) sh.getRange(2, 1, todas.length, cab.length).setValues(todas);
  invalidar_('Cache_Progresso');
}

/**
 * Esperado para hoje e status.
 *  - Com metas parciais vencidas: esperado = progresso da última meta parcial vencida.
 *  - Com metas parciais, antes da primeira vencer: proporcional aos dias até ela.
 *  - KR pausado: sem status, nunca "desatualizado" e fora da média do objetivo.
 *  - Sem metas parciais: esperado = tempo decorrido do ciclo (linear). Dia 50 de 98 → 51%.
 *  - Manter: esperado 100% (tem de estar mantendo). Entregável: 100% só no fim do ciclo.
 *  - Verde ≥ FAIXA_VERDE% do esperado, amarelo ≥ FAIXA_AMARELA%, vermelho abaixo.
 */
function statusKR_(kr, p, ciclo, cfg, hoje, dataUltimo, metasParciais) {
  const fr = fracaoDecorrida_(ciclo, hoje);
  let esperado = fr;
  if (kr.finalidade === 'manter') esperado = fr > 0 ? 1 : 0;
  if (kr.finalidade === 'entregavel') esperado = fr >= 1 ? 1 : 0;
  const parciais = (metasParciais || []).filter(m => m.data_limite)
    .sort((a, b) => a.data_limite.localeCompare(b.data_limite));
  if (parciais.length && (kr.finalidade === 'aumentar' || kr.finalidade === 'reduzir')) {
    const vencidas = parciais.filter(m => m.data_limite <= hoje);
    const pDe = m => progressoKR_(kr, num_(m.valor_planejado), 100).p;
    if (vencidas.length) esperado = pDe(vencidas[vencidas.length - 1]);
    else {
      // Antes da 1ª parcial vencer: caminha do início do ciclo até ela, proporcional aos dias
      const i = diaNum_(ciclo.data_inicio), d = diaNum_(parciais[0].data_limite), h = diaNum_(hoje);
      esperado = d > i ? pDe(parciais[0]) * Math.max(0, Math.min(1, (h - i) / (d - i))) : 0;
    }
  }
  let status;
  if (kr.finalidade === 'entregavel') status = p >= 1 ? 'verde' : (esperado >= 1 ? 'vermelho' : 'neutro');
  else if (esperado <= 0) status = p > 0 ? 'verde' : 'neutro';
  else {
    const r = p / esperado;
    status = r >= cfg.FAIXA_VERDE / 100 ? 'verde' : (r >= cfg.FAIXA_AMARELA / 100 ? 'amarelo' : 'vermelho');
  }
  // Desatualizado: sem check-in há mais de N dias (ou nenhum, com o ciclo começado há mais de N dias)
  let desatualizado = false;
  if (ciclo.status !== 'encerrado' && fr > 0 && fr < 1) {
    const h = diaNum_(hoje);
    const ref = dataUltimo ? diaNum_(dataUltimo) : diaNum_(ciclo.data_inicio);
    desatualizado = ref !== null && (h - ref) > cfg.DIAS_DESATUALIZADO;
  }
  if (kr.pausado) return { esperado: esperado, status: 'neutro', desatualizado: false };
  return { esperado: esperado, status: status, desatualizado: desatualizado };
}

function fracaoDecorrida_(ciclo, hoje) {
  const i = diaNum_(ciclo.data_inicio), f = diaNum_(ciclo.data_fim), h = diaNum_(hoje);
  if (i === null || f === null || h === null || f <= i) return 0;
  return Math.max(0, Math.min(1, (h - i) / (f - i)));
}

/** Progresso de todos os KRs do ciclo para a tela: {kr_id: {...}}. */
function progressoDoCiclo_(ciclo, krs, cfg, hoje) {
  let cache = lerAba_('Cache_Progresso').filter(c => String(c.ciclo_id) === ciclo.id);
  const tem = {};
  cache.forEach(c => { tem[c.kr_id] = true; });
  if (krs.some(k => !tem[k.id])) {
    // Primeira abertura ou KR criado fora do app: refaz o cache uma vez.
    comLock_(() => recalcularCache_(ciclo.id));
    cache = lerAba_('Cache_Progresso').filter(c => String(c.ciclo_id) === ciclo.id);
  }
  const porKr = {};
  cache.forEach(c => { porKr[c.kr_id] = c; });
  const metas = metasPorKr_();

  const out = {};
  krs.forEach(k => {
    const c = porKr[k.id] || {};
    const p = num_(c.progresso) || 0;
    const ult = dataStr_(c.data_ultimo);
    const st = statusKR_(k, p, ciclo, cfg, hoje, ult, metas[k.id]);
    out[k.id] = {
      valor_atual: num_(c.valor_atual),
      data_ultimo: ult,
      perspectiva: String(c.perspectiva || ''),
      p: p,
      real: num_(c.progresso_real) || 0,
      esperado: st.esperado,
      status: st.status,
      desatualizado: st.desatualizado,
      qtd: num_(c.qtd_checkins) || 0,
      tem_metas_parciais: !!(metas[k.id] && metas[k.id].length)
    };
  });
  return out;
}
