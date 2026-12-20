/* ══════════════════════════════════════════════════════════════
   ENCONTROS — RARIDADE POR LOCAL E CONDIÇÃO
   Usado pelo rolador (index.html), pela National Dex adm e pela página /encontros-teste.

   Formato novo de cada Local de um Pokémon (encontros_local, versão 2):
     { local: "Koen City",
       base: "comum" | "incomum" | "raro" | "rarissimo" | null,   // null = só aparece sob condição
       peso: 100,                                                  // peso dentro da raridade (opcional)
       variacoes: [ { quando: { clima:["chuva"], periodo:["noite"] }, raridade: "raro" | ... | "ausente", peso? } ],
       notas: ["Em grupo"] }                                      // só texto no cartão

   Regras:
   - Dentro de uma categoria vale "ou" (chuva OU tempestade); entre categorias vale "e" (chuva E noite).
   - Quando várias variações valem, vence a mais específica (a que exige mais categorias).
     Empate: Evento > Clima > Período > Estação > Camada. Persistindo, a primeira da lista.
   - Nenhuma variação vale → raridade base. "ausente" → o Pokémon não aparece.
   - Camada e Área são exclusivas: na Superfície / área principal valem a base e as variações;
     em Dive, Deep Dive, Subterrâneo ou numa área (Sewers, Outskirts, Power Plant, Farol)
     só aparece quem tem uma variação daquela camada/área (a base não vale lá).
   - Depois disso entra o comportamento sazonal do Pokémon (igual ao rolador atual).

   O leitor aceita o formato antigo ({local, regras:[{categoria,condicao,raridade}]})
   convertendo na hora (converterLegado). Nada aqui grava dados.
   ══════════════════════════════════════════════════════════════ */
(function(global){

const RARIDADES = ['comum', 'incomum', 'raro', 'rarissimo'];
const RARIDADE_LABEL = { comum:'Comum', incomum:'Incomum', raro:'Raro', rarissimo:'Raríssimo', ausente:'Ausente' };

// Climas = chaves do Weather Cast (fonte da verdade). "lua" (céu estrelado) conta como céu limpo;
// "escuro" é clima de caverna e não entra como condição (caverna = camada Subterrâneo).
const CLIMAS = [
  ['sol','Céu limpo'], ['parcial','Parcialmente nublado'], ['nublado','Nublado'], ['neblina','Neblina'],
  ['garoa','Garoa'], ['chuva','Chuva'], ['tempestade','Tempestade'], ['granizo','Granizo'],
  ['neve','Neve'], ['vento','Ventania'], ['areia','Tempestade de areia'], ['cinzas','Cinzas no ar'],
];
const CLIMA_DO_WEATHERCAST = { lua:'sol', escuro:null };

// Faixas de horário (só servem para sugerir o período quando o jogador informa a hora narrada)
const PERIODOS = [
  ['amanhecer','Amanhecer', 5, 7], ['dia','Dia', 7, 17], ['entardecer','Entardecer', 17, 19], ['noite','Noite', 19, 5],
];
const ESTACOES = [['primavera','Primavera'], ['verao','Verão'], ['outono','Outono'], ['inverno','Inverno']];
const CAMADAS = [['superficie','Superfície'], ['dive','Dive'], ['deep_dive','Deep Dive'], ['subterraneo','Subterrâneo']];
const EVENTOS = [
  ['lua_cheia','Lua cheia'], ['lua_nova','Lua nova'], ['eclipse','Eclipse'], ['chuva_meteoros','Chuva de meteoros'],
  ['seca','Seca'], ['evento_especial','Evento especial'],
];
const AREAS = [['sewers','Sewers'], ['outskirts','Outskirts'], ['power_plant','Power Plant'], ['farol','Farol']];
// Habitat de cada local (cadastro único, campo habitat:[chaves]) — mesmo vocabulário das condições Ambiente/Recursos do Guia (3.7).
// Só informação e sugestão (Dex adm): não muda a lista de Pokémon de nenhum local.
const HABITAT = [
  ['Água', [['agua_doce','Água doce'], ['agua_salgada','Água salgada'], ['agua_rasa','Água rasa'], ['agua_profunda','Água profunda'], ['corpos_dagua',"Corpos d'água"]]],
  ['Vegetação', [['prox_vegetacao','Vegetação densa'], ['prox_arvores','Árvores'], ['prox_flores','Flores'], ['arvores_frutiferas','Árvores frutíferas'], ['cogumelos','Cogumelos'], ['algas','Algas'], ['madeira_caida','Madeira caída']]],
  ['Terreno', [['prox_rochas','Rochas'], ['cavernas','Cavernas'], ['locais_elevados','Locais elevados'], ['areas_abertas','Áreas abertas'], ['areas_sombreadas','Áreas sombreadas']]],
];
const HABITAT_LABEL = {}; HABITAT.forEach(([, l]) => l.forEach(([k, t]) => { HABITAT_LABEL[k] = t; }));
// Sugestão inicial de habitat pelos tipos do Pokémon (só ponto de partida: o ADM ajusta)
const HABITAT_POR_TIPO = {
  water:['agua_doce','agua_salgada','corpos_dagua'], grass:['prox_vegetacao','prox_arvores','prox_flores'], bug:['prox_vegetacao','prox_arvores'],
  rock:['prox_rochas','cavernas'], ground:['areas_abertas','cavernas'], flying:['locais_elevados','areas_abertas'], dark:['areas_sombreadas'],
  ghost:['areas_sombreadas','cavernas'], fairy:['prox_flores'], steel:['cavernas','prox_rochas'], poison:['agua_doce','areas_sombreadas'],
  dragon:['locais_elevados','cavernas'], normal:['areas_abertas'], ice:['locais_elevados'], fighting:['locais_elevados'],
  fire:['prox_rochas','areas_abertas'], electric:['areas_abertas'], psychic:['areas_sombreadas'],
};
const CATEGORIAS = [
  ['evento','Evento', EVENTOS, 5], ['clima','Clima', CLIMAS, 4], ['periodo','Período', PERIODOS, 3],
  ['estacao','Estação', ESTACOES, 2], ['camada','Camada', CAMADAS, 1], ['area','Área', AREAS, 1],
];
// Categorias exclusivas e o valor padrão do contexto (fora do padrão, a base não vale)
const EXCLUSIVAS = { camada:'superficie', area:null };
const PRIORIDADE = Object.fromEntries(CATEGORIAS.map(c => [c[0], c[3]]));
const LABEL = {};
CATEGORIAS.forEach(([cat, , lista]) => lista.forEach(o => { LABEL[cat + ':' + o[0]] = o[1]; }));
const labelDe = (cat, v) => LABEL[cat + ':' + v] || v;
const catLabel = cat => (CATEGORIAS.find(c => c[0] === cat) || [, cat])[1];
// Áreas (sublocais) vindas do cadastro único: locais com "pai" (ex.: Sewers, pai Neo Techland).
// A chave é a antiga quando o nome bate (sewers, outskirts, power_plant, farol) — assim as regras já gravadas continuam valendo;
// senão é o id do local no cadastro.
const nrmK = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
function chaveArea(id, nome){
  const a = AREAS.find(x => nrmK(x[0]) === nrmK(id) || nrmK(x[1]) === nrmK(nome) || nrmK(x[0]) === nrmK(nome));
  return a ? a[0] : id;
}
function registrarAreas(lista){
  (lista || []).forEach(l => {
    if (!l || !l.id || !l.nome) return;
    const k = chaveArea(l.id, l.nome);
    if (!AREAS.some(a => a[0] === k)) AREAS.push([k, l.nome]);
    LABEL['area:' + k] = l.nome;
  });
}

function periodoDaHora(h){
  h = Number(h);
  if (!Number.isFinite(h)) return null;
  h = ((h % 24) + 24) % 24;
  if (h >= 5 && h < 7) return 'amanhecer';
  if (h >= 7 && h < 17) return 'dia';
  if (h >= 17 && h < 19) return 'entardecer';
  return 'noite';
}

// Fase da lua pela data (ciclo sinódico de 29,53 dias a partir da lua nova de 06/01/2000 18:14 UTC).
function faseDaLua(data){
  const ciclo = 29.530588853, ref = Date.UTC(2000, 0, 6, 18, 14);
  const dias = ((((data.getTime() - ref) / 86400000) % ciclo) + ciclo) % ciclo;
  if (dias < 1 || dias > ciclo - 1) return { id:'lua_nova', dias };
  if (Math.abs(dias - ciclo / 2) < 1) return { id:'lua_cheia', dias };
  return { id:null, dias };
}

/* ── CONVERSÃO DO FORMATO ANTIGO ─────────────────────────────── */
const LEG_CLIMA = { ensolarado:'sol', nublado:'nublado', chuva:'chuva', tempestade:'tempestade', garoa:'garoa',
  neblina:'neblina', ventania:'vento', neve:'neve', granizo:'granizo' };
const LEG_CAMADA = { superficie:'superficie', dive:'dive', deep_dive:'deep_dive', cavernas:'subterraneo' };
const LEG_AREA = { sewers:'sewers', outskirts:'outskirts', power_plant:'power_plant', farol:'farol', power:'power_plant' };
const LEG_NOTA = { agua_doce:"Água doce", agua_salgada:'Água salgada', agua_rasa:'Água rasa', agua_profunda:'Água profunda',
  prox_vegetacao:'Próximo à vegetação', prox_arvores:'Próximo a árvores', prox_flores:'Próximo a flores',
  prox_rochas:'Próximo a rochas', locais_elevados:'Locais elevados', areas_sombreadas:'Áreas sombreadas',
  areas_abertas:'Áreas abertas', arvores_frutiferas:'Árvores frutíferas', cogumelos:'Cogumelos', flores:'Flores',
  algas:'Algas', corpos_dagua:"Corpos d'água", madeira_caida:'Madeira caída', em_grupo:'Em grupo', sozinho:'Sozinho',
  prox_mesma_especie:'Próximo da mesma espécie/tipo', prox_predadores:'Próximo de predadores', prox_presas:'Próximo de presas' };
const LEG_PERIODO_TXT = { noite:'noite', dia:'dia', amanhecer:'amanhecer', entardecer:'entardecer', anoitecer:'entardecer' };

const normTxt = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const ehV2 = e => e && (('base' in e) || Array.isArray(e.variacoes));

// Uma regra antiga → { tipo:'base'|'variacao'|'sublocal'|'nota', quando?, sublocal?, notas:[] }
function classificarRegra(r){
  const out = { quando:{}, notas:[] };
  let partes;
  if (r.legado){
    partes = String(r.condicao || '').split(/\s*[,;·]\s*/).filter(Boolean).map(p => {
      const k = normTxt(p).replace(/\s+/g, '_');
      if (LEG_PERIODO_TXT[k]) return ['periodo', LEG_PERIODO_TXT[k]];
      return ['ambiente', k, p];
    });
    if (!partes.length) return { tipo:'base', quando:{}, notas:[] };
  } else {
    const cat = r.categoria || 'clima';
    const chaves = String(r.condicao || 'sempre').split(/\s*,\s*/).filter(Boolean);
    if (cat === 'clima' && chaves.every(k => k === 'sempre')) return { tipo:'base', quando:{}, notas:[] };
    partes = chaves.filter(k => k !== 'sempre').map(k => [cat, k]);
  }
  for (const [cat, k, txt] of partes){
    const add = (c, v) => { (out.quando[c] = out.quando[c] || []).includes(v) || out.quando[c].push(v); };
    if (cat === 'clima'){ if (k === 'seca') add('evento', 'seca'); else if (LEG_CLIMA[k]) add('clima', LEG_CLIMA[k]); else out.notas.push(txt || k); }
    else if (cat === 'periodo') add('periodo', k);
    else if (cat === 'eventos' || cat === 'evento') add('evento', k);
    else if (cat === 'estacao') add('estacao', k);
    else if (cat === 'camada') add('camada', k);
    else if (cat === 'area') add('area', k);
    else if (LEG_CAMADA[k]) add('camada', LEG_CAMADA[k]);
    else if (LEG_AREA[k]) add('area', LEG_AREA[k]);
    else out.notas.push(LEG_NOTA[k] || txt || k);
  }
  const temQuando = Object.keys(out.quando).length > 0;
  out.tipo = temQuando ? 'variacao' : 'nota';
  return out;
}

// Converte um item antigo de encontros_local. Devolve { principal, sublocais:{} (sempre vazio; áreas viram condição), avisos:[] }.
function converterLegado(e){
  if (ehV2(e)) return { principal: normalizarV2(e), sublocais:{}, avisos:[] };
  const regras = Array.isArray(e && e.regras) ? e.regras : [];
  const principal = { local: e.local, base: null, variacoes: [], notas: [] };
  const sublocais = {}, avisos = [];
  const maisComum = (a, b) => (a && RARIDADES.indexOf(a) <= RARIDADES.indexOf(b)) ? a : b;
  const notasSoltas = [];
  for (const r of regras){
    const rar = r.raridade === 'ausente' ? 'ausente' : (RARIDADES.includes(r.raridade) ? r.raridade : 'comum');
    const c = classificarRegra(r);
    c.notas.forEach(n => { if (!principal.notas.includes(n)) principal.notas.push(n); });
    if (c.tipo === 'base'){
      if (rar === 'ausente') continue;   // "Sempre: Ausente" = sem base
      principal.base = maisComum(principal.base, rar);
      if (r.peso && Number(r.peso) !== 100) principal.peso = Number(r.peso);
    } else if (c.tipo === 'nota'){
      if (rar !== 'ausente') notasSoltas.push(rar);
    } else {
      const v = { quando: c.quando, raridade: rar };
      if (r.peso && Number(r.peso) !== 100) v.peso = Number(r.peso);
      principal.variacoes.push(v);
    }
  }
  // Regra que era só descrição (ex.: "Em grupo") vira base quando não havia "Sempre"
  if (!principal.base && notasSoltas.length && !principal.variacoes.length) principal.base = notasSoltas.reduce(maisComum, null);
  else if (notasSoltas.length && principal.base && notasSoltas.some(r => r !== principal.base)) avisos.push('Regra descritiva com raridade diferente da base');
  // Variação de uma categoria só com a mesma raridade da base não muda nada: vira nota
  if (principal.base){
    principal.variacoes = principal.variacoes.filter(v => {
      const cats = Object.keys(v.quando);
      if (v.raridade === principal.base && cats.length === 1 && !(cats[0] in EXCLUSIVAS)){
        const n = catLabel(cats[0]) + ': ' + v.quando[cats[0]].map(x => labelDe(cats[0], x)).join(', ');
        if (!principal.notas.includes(n)) principal.notas.push(n);
        avisos.push('Variação igual à base virou nota (' + n + ')');
        return false;
      }
      return true;
    });
  }
  if (regras.length > 1 && new Set(regras.map(r => r.raridade)).size === 1 && regras.length >= 3) avisos.push('Várias regras com a mesma raridade');
  return { principal, sublocais, avisos };
}

function normalizarV2(e){
  return {
    local: e.local,
    base: RARIDADES.includes(e.base) ? e.base : null,
    ...(e.peso && Number(e.peso) !== 100 ? { peso: Number(e.peso) } : {}),
    variacoes: (e.variacoes || []).filter(v => v && v.quando).map(v => ({ ...v, quando: { ...v.quando } })),
    notas: Array.isArray(e.notas) ? e.notas.slice() : [],
  };
}

/* ── RARIDADE EFETIVA ────────────────────────────────────────── */
function variacaoVale(v, ctx){
  const q = v.quando || {};
  const cats = Object.keys(q).filter(c => Array.isArray(q[c]) && q[c].length);
  if (!cats.length) return false;
  return cats.every(cat => {
    if (cat === 'evento') return q.evento.some(ev => (ctx.eventos || []).includes(ev));
    if (cat in EXCLUSIVAS) return q[cat].includes(ctx[cat] || EXCLUSIVAS[cat]);
    return ctx[cat] != null && q[cat].includes(ctx[cat]);
  });
}
function chaveDeForca(v){
  const cats = Object.keys(v.quando || {}).filter(c => (v.quando[c] || []).length);
  return { n: cats.length, prio: cats.map(c => PRIORIDADE[c] || 0).sort((a, b) => b - a) };
}
function maisForte(a, b){   // true se a vence b
  const A = chaveDeForca(a), B = chaveDeForca(b);
  if (A.n !== B.n) return A.n > B.n;
  for (let i = 0; i < Math.max(A.prio.length, B.prio.length); i++){
    const x = A.prio[i] || 0, y = B.prio[i] || 0;
    if (x !== y) return x > y;
  }
  return false;   // empate total: fica a que veio antes
}
function descreverQuando(q){
  return Object.keys(q || {}).filter(c => (q[c] || []).length)
    .sort((a, b) => (PRIORIDADE[b] || 0) - (PRIORIDADE[a] || 0))
    .map(c => q[c].map(x => labelDe(c, x)).join(' ou ')).join(' + ');
}

// → { raridade: 'comum'|...|null, motivo, variacao|null, validas:[...] }
function raridadeEfetiva(entrada, ctx){
  const e = ehV2(entrada) ? entrada : converterLegado(entrada).principal;
  ctx = ctx || {};
  const validas = (e.variacoes || []).filter(v => variacaoVale(v, ctx));
  let vence = null;
  validas.forEach(v => { if (!vence || maisForte(v, vence)) vence = v; });
  for (const cat of Object.keys(EXCLUSIVAS)){
    const val = ctx[cat] || EXCLUSIVAS[cat];
    if (val === EXCLUSIVAS[cat]) continue;
    // fora da superfície / numa área só vale quem tem variação dela
    if (!validas.some(v => (v.quando[cat] || []).includes(val)))
      return { raridade: null, motivo: 'Não vive em ' + labelDe(cat, val), variacao: null, validas };
  }
  if (vence){
    const r = vence.raridade === 'ausente' ? null : vence.raridade;
    return { raridade: r, motivo: descreverQuando(vence.quando) + ' → ' + RARIDADE_LABEL[vence.raridade], variacao: vence, validas, peso: vence.peso || e.peso || 100 };
  }
  if (!e.base) return { raridade: null, motivo: 'Só aparece sob condição', variacao: null, validas };
  return { raridade: e.base, motivo: 'Raridade base do local', variacao: null, validas, peso: e.peso || 100 };
}

/* ── COMPORTAMENTO SAZONAL (cópia do rolador atual) ──────────── */
const SAZ_ESTACOES = ['primavera', 'verao', 'outono', 'inverno'];
function sazonalDe(p){
  if (p && p.sazonal && typeof p.sazonal === 'object') return p.sazonal;
  const o = { primavera:'normal', verao:'normal', outono:'normal', inverno:'normal' };
  if (p && p.estacao && o[p.estacao] !== undefined) o[p.estacao] = 'estacao_exclusiva';
  if (p && p.estacao_boost && o[p.estacao_boost] === 'normal') o[p.estacao_boost] = 'boost_sazonal';
  return o;
}
function comportamentoSazonal(p, estacao){
  const saz = sazonalDe(p);
  const atual = estacao ? (saz[estacao] || 'normal') : 'normal';
  if (SAZ_ESTACOES.some(e => saz[e] === 'estacao_exclusiva') && atual !== 'estacao_exclusiva') return 'ausencia';
  return atual;
}
function raridadeSazonal(r, comp){
  if (comp === 'boost_sazonal') return { rarissimo:'raro', raro:'incomum', incomum:'comum', comum:'comum' }[r] || r;
  if (comp === 'raro' || comp === 'migracao') return 'raro';
  if (comp === 'hibernacao') return 'rarissimo';
  return r;
}
const pesoSazonal = comp => comp === 'mais_ativo' ? 2 : (comp === 'menos_ativo' ? 0.5 : 1);
const SAZ_LABEL = { normal:'Normal', boost_sazonal:'Boost sazonal', raro:'Raro na estação', ausencia:'Ausente na estação',
  estacao_exclusiva:'Estação exclusiva', reproducao:'Reprodução', migracao:'Migrando', hibernacao:'Hibernando',
  mais_ativo:'Mais ativo', menos_ativo:'Menos ativo' };

/* ── POOL E SORTEIO ──────────────────────────────────────────── */
// itens: [{ unidade, entrada }] de um Local. → { pools:{raridade:[...]}, linhas:[...] } (linhas = explicação de cada um)
function montarPools(itens, ctx){
  const pools = { comum:[], incomum:[], raro:[], rarissimo:[] };
  const linhas = [];
  for (const { unidade, entrada } of itens){
    const ef = raridadeEfetiva(entrada, ctx);
    const comp = comportamentoSazonal(unidade, ctx.estacao);
    let final = ef.raridade, motivoSaz = null;
    if (final && comp === 'ausencia'){ final = null; motivoSaz = SAZ_LABEL.ausencia; }
    else if (final && comp !== 'normal'){
      const r2 = raridadeSazonal(final, comp);
      motivoSaz = SAZ_LABEL[comp] + (r2 !== final ? ' (' + RARIDADE_LABEL[final] + ' → ' + RARIDADE_LABEL[r2] + ')' : '');
      final = r2;
    }
    const peso = (Number(ef.peso) > 0 ? Number(ef.peso) : 100) * pesoSazonal(comp);
    const linha = { unidade, entrada, efetiva: ef, comportamento: comp, motivoSazonal: motivoSaz, final, peso };
    linhas.push(linha);
    if (final) pools[final].push(linha);
  }
  return { pools, linhas };
}
function sortearRaridade(rnd){
  const r = Math.ceil((rnd || Math.random)() * 100);
  if (r <= 2) return 'rarissimo'; if (r <= 13) return 'raro'; if (r <= 51) return 'incomum'; return 'comum';
}
function sortearPonderado(lista, rnd){
  const tot = lista.reduce((a, x) => a + x.peso, 0);
  let r = (rnd || Math.random)() * tot;
  for (const x of lista){ r -= x.peso; if (r < 0) return x; }
  return lista[lista.length - 1];
}
// Sorteio igual ao do rolador: raridade 49/38/11/2 %, cascata para outra raridade se a faixa estiver vazia,
// sem repetir o mesmo Pokémon na mesma raridade até esgotar.
function rolar(pools, n, rnd){
  const usados = { comum:new Set(), incomum:new Set(), raro:new Set(), rarissimo:new Set() };
  const out = [];
  for (let i = 0; i < n; i++){
    const sorteada = sortearRaridade(rnd);
    const ordem = [sorteada, ...RARIDADES.filter(r => r !== sorteada)];
    let res = null;
    for (const r of ordem){
      const pool = pools[r] || [];
      if (!pool.length) continue;
      let disp = pool.filter(x => !usados[r].has(x));
      if (!disp.length){ usados[r].clear(); disp = pool.slice(); }
      const x = sortearPonderado(disp, rnd);
      usados[r].add(x);
      res = { ...x, raridadeSorteada: sorteada, raridade: r };
      break;
    }
    out.push(res);
  }
  return out;
}

// Áreas e camadas usadas por uma lista de entradas (para montar os seletores do rolador)
function exclusivasUsadas(entradas){
  const out = { camada: new Set(), area: new Set() };
  (entradas || []).forEach(e => (e.variacoes || []).forEach(v => Object.keys(out).forEach(c => (v.quando[c] || []).forEach(x => out[c].add(x)))));
  return { camada: [...out.camada], area: [...out.area] };
}
// Rótulo curto de uma entrada inteira (ex.: "Comum · Chuva → Raro · Noite → Comum")
function resumoEntrada(e){
  const p = [e.base ? RARIDADE_LABEL[e.base] : 'Só sob condição'];
  (e.variacoes || []).forEach(v => p.push(descreverQuando(v.quando) + ' → ' + RARIDADE_LABEL[v.raridade]));
  return p.join(' · ');
}

global.EncontrosCalc = {
  exclusivasUsadas, resumoEntrada,
  RARIDADES, RARIDADE_LABEL, CLIMAS, CLIMA_DO_WEATHERCAST, PERIODOS, ESTACOES, CAMADAS, AREAS, EVENTOS, CATEGORIAS, PRIORIDADE, EXCLUSIVAS,
  SAZ_LABEL, HABITAT, HABITAT_LABEL, HABITAT_POR_TIPO, labelDe, catLabel, chaveArea, registrarAreas, periodoDaHora, faseDaLua,
  ehV2, converterLegado, normalizarV2, classificarRegra,
  variacaoVale, raridadeEfetiva, descreverQuando,
  sazonalDe, comportamentoSazonal, raridadeSazonal, montarPools, rolar, sortearRaridade,
};
})(typeof window !== 'undefined' ? window : globalThis);
