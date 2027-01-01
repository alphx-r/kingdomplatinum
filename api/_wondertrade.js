// Wonder Trade do Pokétch (arquivo com "_" não conta como função na Vercel)
// O envio devolve na hora um Pokémon sorteado pela raridade do enviado. O enviado vai, com o item, para o depósito
// e outro player pode recebê-lo; sem um compatível no depósito, o sistema gera um novo.
// data/wondertrade.json -> { pool, fila } (fila = só trocas antigas)
const crypto = require('crypto');
const { REPO, BRANCH, readFile, commit } = require('./_gh');
const { carregaEvo, entradas, mudancaHist } = require('./_historico');

// ---- REGRAS (ajuste aqui) ----
// chance (%) de cada raridade voltar; o que sobra é comum ou incomum (meio a meio)
const CHANCES = { 3: { 3: 50 }, 4: { 4: 30, 3: 40 } };   // 3 = raro, 4 = raríssimo
const SEM_RARIDADE = 3;     // Pokémon sem encontro cadastrado conta como raro
const EXTRA_LENDARIOS = []; // lendários de Nendo (nomes)
const EXTRA_STARTERS = [];  // iniciais de Nendo (nomes, linha inteira)
const ACIMA = 5;            // o nível recebido sai entre 1 e o enviado + 5 (máx. 100)
const FUSO = 3 * 3600e3;    // horário de Brasília (UTC-3); a semana vai de domingo a sábado
const SEM_LIMITE = 'playerzero';   // ficha de teste: sem limite semanal

const ARQ = 'data/wondertrade.json';
const POKEDEX = 'https://raw.githubusercontent.com/alphx-r/kpfichas_db/main/pokemon.json';
const nk = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const LENDARIOS = new Set(`articuno zapdos moltres mewtwo mew raikou entei suicune lugia hooh celebi regirock regice registeel latias latios
kyogre groudon rayquaza jirachi deoxys uxie mesprit azelf dialga palkia heatran regigigas giratina cresselia phione manaphy darkrai shaymin arceus
victini cobalion terrakion virizion tornadus thundurus reshiram zekrom landorus kyurem keldeo meloetta genesect xerneas yveltal zygarde diancie hoopa volcanion
typenull silvally tapukoko tapulele tapubulu tapufini cosmog cosmoem solgaleo lunala nihilego buzzwole pheromosa xurkitree celesteela kartana guzzlord
necrozma magearna marshadow poipole naganadel stakataka blacephalon zeraora meltan melmetal zacian zamazenta eternatus kubfu urshifu zarude regieleki
regidrago glastrier spectrier calyrex enamorus wochien chienpao tinglu chiyu koraidon miraidon walkingwake ironleaves okidogi munkidori fezandipiti
ogerpon gougingfire ragingbolt ironboulder ironcrown terapagos pecharunt`.split(/\s+/).concat(EXTRA_LENDARIOS.map(nk)));
const STARTERS = new Set(`bulbasaur ivysaur venusaur charmander charmeleon charizard squirtle wartortle blastoise chikorita bayleef meganium cyndaquil
quilava typhlosion totodile croconaw feraligatr treecko grovyle sceptile torchic combusken blaziken mudkip marshtomp swampert turtwig grotle torterra
chimchar monferno infernape piplup prinplup empoleon snivy servine serperior tepig pignite emboar oshawott dewott samurott chespin quilladin chesnaught
fennekin braixen delphox froakie frogadier greninja rowlet dartrix decidueye litten torracat incineroar popplio brionne primarina grookey thwackey
rillaboom scorbunny raboot cinderace sobble drizzile inteleon sprigatito floragato meowscarada fuecoco crocalor skeledirge quaxly quaxwell quaquaval`
  .split(/\s+/).concat(EXTRA_STARTERS.map(nk)));

const eggOf = n => { const m = String(n || '').trim().match(/^([^()]*\begg)(?:\s*\((.*)\))?$/i); return m && !/^lucky\s*egg$/i.test(m[1]) ? { base: m[1], esp: (m[2] || '').trim() } : null; };
// o nome contém a espécie? (aceita "(A) Raichu", "Articuno-Galar", "Tapu Koko", "Mega Charizard X")
const temEspecie = (nome, set) => {
  const w = String(nome || '').split(/[\s()\-]+/).filter(Boolean);
  return w.some((_, i) => set.has(nk(w[i])) || (i + 1 < w.length && set.has(nk(w[i] + w[i + 1]))) || (i + 2 < w.length && set.has(nk(w[i] + w[i + 1] + w[i + 2]))));
};
// por que este Pokémon NÃO pode ir para o Wonder Trade (null = pode)
function bloqueio(x) {
  if (!x || !x.nome) return 'Slot vazio.';
  const tags = String(x.tags || ''), ovo = eggOf(x.nome), especie = ovo ? ovo.esp : x.nome;
  if (x.vinculado || /v[ií]nculo/i.test(tags)) return 'Pokémon vinculados não podem ser trocados.';
  if (x.evento || /\bevento\b/i.test(tags)) return 'Pokémon de evento não podem ser trocados.';
  if (temEspecie(especie, LENDARIOS)) return 'Lendários e míticos não podem ser trocados.';
  if (temEspecie(especie, STARTERS)) return 'Starters não podem ser trocados.';
  if (ovo) {
    const raridade = nk(ovo.base).replace(/egg$/, '');
    const comum = ['common', 'uncommon', 'rare', 'ultrarare'].includes(raridade) || (raridade === 'mystery' && ['common', 'uncommon', 'rare', 'ultrarare'].includes(x.rar));
    if (!comum) return 'Eggs de Starter ou de evento não podem ser trocados.';
  }
  return null;
}

// ---- limite semanal ----
function inicioSemana(ms = Date.now()) {
  const l = new Date(ms - FUSO);
  return Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate() - l.getUTCDay()) + FUSO;
}
// 0 = pode trocar; senão, quando libera (próximo domingo 00:00)
const esperaDe = (E, slug) => slug !== SEM_LIMITE && E.semana[slug] >= inicioSemana() ? inicioSemana() + 7 * 864e5 : 0;

// ---- ID de treinador: # + inicial do nome + inicial do sobrenome + idade em que ganhou o Pokétch ----
// a idade é a da ficha na 1ª troca; o ID fica gravado em E.ids e não muda depois
function idDaFicha(f) {
  const p = String(f.nome || '').replace(/\(.*?\)|["“”].*?["“”]/g, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[A-Za-z]+/g) || [];
  const idade = parseInt(String(f.d?.idade ?? '').replace(/^\D+/, ''), 10);
  if (!p.length || !idade) return null;
  return '#' + (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() + idade;
}
// treinador fictício (NPC): o ID sai do nome, então cada NPC tem sempre o mesmo
function idNpc(nome) {
  const h = crypto.createHash('sha1').update('id:' + nome).digest();
  return '#' + nk(nome)[0].toUpperCase() + String.fromCharCode(65 + h[0] % 26) + (10 + h[1] % 41);
}
// data no calendário do RPG (ano real + 10), no horário de Brasília
function dataRpg(ms = Date.now()) {
  const l = new Date(ms - FUSO), dois = n => String(n).padStart(2, '0');
  return `${dois(l.getUTCDate())}/${dois(l.getUTCMonth() + 1)}/${l.getUTCFullYear() + 10}`;
}
// registra a troca no "Sobre o Pokémon", sem apagar o texto que já existia
function marcarTroca(pk, de, tid) {
  const antes = String(pk.sobre || '').split('\n').filter(t => !/^Pokémon (de troca|do Wonder Trade)/.test(t)).join('\n').trim();
  const linha = `Pokémon do Wonder Trade. Foi recebido do treinador ${de}${tid ? ` (ID ${tid})` : ''} no dia ${dataRpg()}.`;
  return { ...pk, sobre: antes ? `${antes}\n${linha}` : linha };
}

// ---- nível ----
// nível mínimo de um evoluído (maior "Lv N" no caminho da evolução); 0 = sem mínimo
function nivelMinimoEvo(p) {
  const c = Array.isArray(p.evolucoes) ? p.evolucoes : [];
  let i = c.findIndex(e => String(e.id) === String(p.id)), min = 0;
  for (let g = 0; g < 10 && c[i] && c[i].from; g++) {
    const m = String(c[i].method || '').trim().match(/^(?:lv|lvl|level)?\s*\.?\s*(\d+)$/i);
    if (m) min = Math.max(min, +m[1]);
    i = c[i].from - 1;
  }
  return min;
}

// ---- raridade e sorteio ----
const NIVEL = { comum: 1, incomum: 2, raro: 3, rarissimo: 4 };
const RAR_EGG = ['common', 'uncommon', 'rare', 'ultrarare'];
const REG = { alola: 'a', galar: 'g', hisui: 'h', paldea: 'p', nendo: 'n' };
const chaves = n => {   // "(A) Raichu" = "Raichu Alola"
  const m = String(n || '').match(/^(.*?)[\s(-]+(alola|galar|hisui|paldea|nendo)\b/i);
  return m ? [nk(n), REG[m[2].toLowerCase()] + nk(m[1])] : [nk(n)];
};
// média das raridades de todos os encontros ("ausente" não conta); 0 = sem dado
const media = p => {
  const v = (p.encontros_local || []).flatMap(l => (l.regras || []).map(r => NIVEL[nk(r.raridade)])).filter(Boolean);
  return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0;
};
let cache = null;
async function pokedex() {
  if (cache && Date.now() - cache.t < 600000) return cache;
  const r = await fetch(POKEDEX);
  if (!r.ok) throw erro('Não consegui consultar a Pokédex. Tente de novo.', 502);
  const j = await r.json(), l = Array.isArray(j) ? j : j.pokemons || j.results || [];
  const nivel = new Map(), lista = [], especies = new Map();
  // dados de cada espécie e forma, para sortear ability, gender e golpes
  for (const p of l) {
    const nome = p.name || p.nome;
    if (nome) { chaves(nome).forEach(k => especies.set(k, p)); especies.set(nome, p); }   // nome exato separa Nidoran♀ de ♂
  }
  for (const p of l) for (const x of Array.isArray(p.formas_alt) ? p.formas_alt : []) {
    const nome = x && (x.nome || x.name);
    if (!nome) continue;
    const forma = { ...x, moves_level: x.moves_level?.length ? x.moves_level : p.moves_level };   // forma sem golpes usa os da base
    chaves(nome).forEach(k => { if (!especies.has(k)) especies.set(k, forma); });
  }
  for (const p of l) {
    const nome = p.name || p.nome, n = media(p);
    if (!nome || !n) continue;
    chaves(nome).forEach(k => nivel.set(k, n));
    if (p.approved !== false && !temEspecie(nome, LENDARIOS) && !temEspecie(nome, STARTERS)) lista.push({ nome, n, min: nivelMinimoEvo(p) });
  }
  return cache = { t: Date.now(), nivel, lista, especies };
}
const sorteia = a => a[crypto.randomInt(a.length)];

// ---- ability, gender, nature e golpes ----
const NATURES = `Adamant Bashful Bold Brave Calm Careful Docile Gentle Hardy Hasty Impish Jolly Lax Lonely Mild Modest Naive Naughty Quiet Quirky Rash Relaxed Sassy Serious Timid`.split(' ');
const GOLPES_MIN = 4, GOLPES_MAX = 8;   // quantos golpes sorteados (menos, se a espécie não tiver tantos no nível)
const bonito = t => String(t).replace(/[-_]+/g, ' ').trim().split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
// genero = "macho,fêmea" em %, ou "genderless"
function sorteiaGenero(g) {
  if (nk(g) === 'genderless') return 'genderless';
  const macho = parseFloat(String(g || '').split(',')[0]);
  return crypto.randomInt(1000) < (Number.isFinite(macho) ? macho : 50) * 10 ? 'male' : 'female';
}
function sorteiaGolpes(lista, level) {
  const resto = [...new Set((lista || []).filter(m => m && m.move && (Number(m.level) || 0) <= level).map(m => bonito(m.move)))];
  const max = Math.min(GOLPES_MAX, resto.length), min = Math.min(GOLPES_MIN, max);
  const qtd = min + crypto.randomInt(max - min + 1), golpes = [];
  while (golpes.length < qtd) golpes.push({ n: resto.splice(crypto.randomInt(resto.length), 1)[0], o: '' });
  return golpes;
}
// preenche só o que está faltando: quem veio de outro player mantém o que já tinha
function completar(pk, dex) {
  if (eggOf(pk.nome)) return pk;
  const e = dex.especies.get(pk.nome) || chaves(pk.nome).map(k => dex.especies.get(k)).find(Boolean) || {}, novo = { ...pk };
  if (!novo.nature) novo.nature = sorteia(NATURES);
  const ab = [e.habilidade1, e.habilidade2, e.habilidade_oculta].filter(v => v && String(v).trim());
  if (!novo.ability && ab.length) novo.ability = bonito(sorteia(ab));
  if (!novo.gender) novo.gender = sorteiaGenero(e.genero);
  const temGolpe = (Array.isArray(novo.moves) && novo.moves.some(m => m && String(m.n || '').trim())) || String(novo.moveset || '').trim();
  if (!temGolpe) {
    const golpes = sorteiaGolpes(e.moves_level, parseInt(novo.level) || 1);
    if (golpes.length) novo.moves = golpes;
  }
  return novo;
}
function raridadeDe(x, dex) {
  const ovo = eggOf(x.nome);
  return chaves(ovo ? ovo.esp : x.nome).map(k => dex.nivel.get(k)).find(Boolean)
    || (ovo && RAR_EGG.indexOf(x.rar || nk(ovo.base).replace(/egg$/, '')) + 1) || SEM_RARIDADE;
}
// devolve { pk, de, origem }: origem = item do depósito usado, ou undefined se o Pokémon foi gerado
function sortearPara(x, dex, pool) {
  const ovo = eggOf(x.nome), n = raridadeDe(x, dex);
  let r = crypto.randomInt(100), alvo = 0;
  for (const [tier, pct] of Object.entries(CHANCES[n] || {})) { if (r < pct) { alvo = +tier; break; } r -= pct; }
  alvo = alvo || 1 + crypto.randomInt(2);
  // teto = nível enviado + 5
  const nv = y => parseInt(y.level) || 1;
  const teto = Math.min(100, nv(x) + ACIMA);
  // primeiro, um Pokémon de outro player: mesma raridade e nível dentro da faixa
  const reais = pool.filter(p => !!eggOf(p.pk.nome) === !!ovo && raridadeDe(p.pk, dex) === alvo && (ovo || (nv(p.pk) <= teto)));
  if (reais.length) { const p = sorteia(reais); return { pk: completar(p.pk, dex), de: p.de, origem: p }; }
  // evoluídos só a partir do nível em que evoluem (egg não tem essa trava)
  const serve = p => ovo || p.min <= teto;
  let cand = dex.lista.filter(p => p.n === alvo && serve(p));
  if (!cand.length) cand = dex.lista.filter(serve);
  if (!cand.length) throw erro('Nenhum Pokémon disponível para o sorteio.', 500);
  const esc = sorteia(cand), nome = esc.nome;
  const npc = sorteia(NPCS);
  const pk = ovo ? { nome: `Mystery Egg (${nome})`, rar: RAR_EGG[alvo - 1], turnos: 0 } : { nome };
  if (!ovo) {
    const min = Math.max(1, esc.min);
    pk.level = String(min + crypto.randomInt(teto - min + 1));
  }
  return { pk: completar({ ...pk, ot: npc }, dex), de: npc };
}

const ler = t => { try { const j = JSON.parse(t) || {}; return { pool: j.pool || [], fila: j.fila || [], semana: j.semana || {}, ids: j.ids || {}, hist: j.hist || [] }; } catch { return { pool: [], fila: [], semana: {}, ids: {}, hist: [] }; } };
// trocas antigas: entrega um Pokémon de OUTRO player para cada lugar da fila que ainda espera
function casar(E) {
  let mudou = false;
  for (const t of E.fila) {
    if (t.veio) continue;
    const de = E.pool.filter(p => p.dono !== t.dono);
    const ovos = de.filter(p => eggOf(p.pk.nome)), pks = de.filter(p => !eggOf(p.pk.nome));
    const cand = t.ovo && ovos.length ? ovos : pks;
    if (!cand.length) continue;
    const p = sorteia(cand);
    E.pool.splice(E.pool.indexOf(p), 1);
    t.veio = { pk: p.pk, de: p.de, tid: p.tid, em: new Date().toISOString() };
    mudou = true;
  }
  return mudou;
}
const NPCS = `Akira Aline Amanda André Arthur Aya Beatriz Bento Bianca Bruno Caio Camila Cecília Chloe Daiki Davi Diana Diego Elisa Emi Enzo Ethan Fernanda Felipe Gabriel Giovana Haru Heitor Helena Hugo Iris Isadora Jade João Júlia Kaori Kenji Lara Leo Lívia Luana Marina Mateus Maya Miguel Mina Nara Nico Noah Olívia Otávio Pedro Rafael Ren Rosa Sakura Samuel Sofia Sora Theo Tiago Valentina Vitor Yuki`.split(' ');
const primeiro = n => String(n || '').trim().split(/\s+/)[0];
// trocas de treinadores fictícios (NPCs): saem da data, então não mudam ao recarregar nem ocupam o JSON
function trocasNpc(dex, agora = Date.now()) {
  if (!dex || !dex.lista.length) return [];
  const DIA = 864e5, hoje = Math.floor((agora - FUSO) / DIA), saida = [];
  for (let dia = hoje; dia > hoje - 7; dia--) for (let i = 0; i < 3; i++) {
    const h = crypto.createHash('sha1').update(`npc:${dia}:${i}`).digest();
    const n = k => h.readUInt16BE(k * 2);
    const em = dia * DIA + FUSO + (8 + i * 5) * 3600e3 + (n(0) % 14400) * 1000;
    if (em > agora) continue;
    const a = dex.lista[n(1) % dex.lista.length], b = dex.lista[n(2) % dex.lista.length];
    const lv = Math.max(1, a.min || 0, 5 + n(3) % 36);
    const quem = NPCS[n(4) % NPCS.length], de = NPCS[n(5) % NPCS.length];
    saida.push({
      quem, id: idNpc(quem), de, idr: idNpc(de),
      e: { nome: a.nome, level: String(lv) },
      r: { nome: b.nome, level: String(Math.max(b.min || 1, 1 + n(7) % (lv + ACIMA))) },
      em: new Date(em).toISOString(),
    });
  }
  return saida;
}
// histórico guardado (base do Wrapped): 5.000 trocas de players; os testes têm teto próprio e não ocupam esse espaço
const cortaHist = h => {
  const fica = new Set([...h.filter(x => !x.teste).slice(-5000), ...h.filter(x => x.teste).slice(-100)]);
  return h.filter(x => fica.has(x));
};
// o que o histórico guarda de cada Pokémon
const mini = x => ({ nome: x.nome, apelido: x.apelido, level: x.level, feature: x.feature, shiny: x.shiny });
const linhaHist = h => ({ quem: primeiro(h.de), id: h.tid, de: primeiro(h.para), idr: h.tr, e: h.e, r: h.r, em: h.em });
// geral: as 20 mais recentes; as trocas dos players entram primeiro e os NPCs só completam o que faltar
const geralDe = (E, slug, npc) => {
  const reais = E.hist.filter(h => !h.teste || h.slug === slug).slice(-20).map(linhaHist);   // todos os players; teste só para a própria ficha
  const resto = [...npc].sort((a, b) => b.em.localeCompare(a.em)).slice(0, 20 - reais.length);
  return [...reais, ...resto].sort((a, b) => b.em.localeCompare(a.em));
};
const resumo = (E, slug, npc = []) => ({
  // só o primeiro nome; as do PlayerZero aparecem apenas para ele
  geral: geralDe(E, slug, npc),
  // só do personagem aberto
  meu: E.hist.filter(h => h.slug === slug).slice(-20).reverse().map(linhaHist),
  noDeposito: E.pool.length,
  espera: esperaDe(E, slug),
  agora: Date.now(),
  minhas: E.fila.filter(t => t.slug === slug).map(t => ({ id: t.id, pronto: !!t.veio, enviado: t.pk, aindaNoDeposito: E.pool.some(p => p.id === t.id), em: t.em })),
});

// 1º slot vazio do time; senão da box (mesma conta de capacidade da ficha)
function guardar(d, pk) {
  const vazio = x => !x || !(x.nome || x.apelido), num = v => Math.max(0, parseInt(v) || 0);
  d.time = Array.from({ length: 6 }, (_, i) => (d.time && d.time[i]) || {});
  let i = d.time.findIndex(vazio);
  if (i >= 0) { d.time[i] = pk; return 'Time ' + (i + 1); }
  const box = d.box = Array.isArray(d.box) ? d.box : [];
  const exp = (d.talentos || []).some(n => nk(n).startsWith('expansao')) ? [...d.time, ...box].filter(x => x && x.nome && num(x.level) >= 80).length : 0;
  const cap = Math.min(120, 6 + num(d.box_mini) * 2 + num(d.box_up) * 5 + exp);
  for (i = 0; i < cap; i++) if (vazio(box[i])) { while (box.length < i) box.push({}); box[i] = pk; return 'Box ' + (i + 1); }
  return null;
}
const erro = (msg, status = 409) => Object.assign(new Error(msg), { status });

// foto própria (Modified) mora na pasta da ficha e seria apagada no próximo salvar: vai uma cópia para img/wondertrade
async function copiaFoto(url) {
  const base = (process.env.IMG_BASE || `https://raw.githubusercontent.com/${REPO}/${BRANCH}`).replace(/\/$/, '');
  if (typeof url !== 'string' || !url.startsWith(base + '/img/fichas/')) return null;
  const r = await fetch(url);
  if (!r.ok) throw erro('Não consegui copiar a foto do Pokémon. Tente de novo.', 502);
  const buf = Buffer.from(await r.arrayBuffer()), ext = (url.match(/\.(jpg|png|webp)$/) || [, 'jpg'])[1];
  const path = `img/wondertrade/${crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12)}.${ext}`;
  return { path, content: buf, url: `${base}/${path}` };
}

// como o Pokémon aparece no histórico da ficha
const rot = x => {
  const extra = [x.level && `Lv ${x.level}`, x.item && `item: ${x.item}`, x.ot && `OT ${x.ot}`].filter(Boolean).join(', ');
  return (x.apelido ? `${x.apelido} (${x.nome})` : x.nome) + (extra ? ` [${extra}]` : '');
};

// ctx = { donoOk, sbRpc, indexEntry, parseIdx, sortIdx }
exports.acao = async (action, b, res, ctx) => {
  const { token, slug } = b;
  if (!token || !/^[a-z0-9][a-z0-9-]{0,59}$/.test(slug || '')) return res.status(401).json({ error: 'Sessão ausente.' });
  const f0 = await ctx.donoOk(token, slug);   // o Supabase confere token/permissão
  if (f0.d.desativada) throw erro('Ficha desativada.');
  if (!(f0.d.inventario || []).some(x => x && /^poke?tch/.test(nk(x.nome)))) throw erro('Esta ficha não tem Pokétch.');

  const K = b.k === 'box' ? 'box' : 'time', i = Number(b.i);
  const dex = action === 'wt_depositar' ? await pokedex() : null;
  const foto = dex ? await copiaFoto(f0.d[K]?.[i]?.foto) : null;
  if (action !== 'wt_estado') await carregaEvo().catch(() => {});

  const npc = trocasNpc(dex || await pokedex().catch(() => null));
  const caminho = `data/fichas/${slug}.json`;
  let saida;
  await commit(async parent => {
    const [tf, te, ti] = await Promise.all([readFile(caminho, parent), readFile(ARQ, parent), readFile('data/index.json', parent)]);
    if (tf == null) throw erro('Ficha não encontrada.', 404);
    const f = JSON.parse(tf), d = f.d = f.d || {}, E = ler(te), idx = ctx.parseIdx(ti);
    let mudouE = false, hist = null, aviso = null, extra = {};
    const ch = [];

    if (action === 'wt_depositar') {
      const x = d[K]?.[i];
      if (!x || x.nome !== b.nome) throw erro('Esse slot mudou. Recarregue a ficha.');
      const motivo = bloqueio(x);
      if (motivo) throw erro(motivo);
      if (esperaDe(E, slug)) throw erro('Você já fez a troca desta semana. A próxima libera no domingo.');
      const teste = slug === 'playerzero';   // ficha de teste não mexe no depósito dos players
      const dono = String(f.player_id ?? slug);
      let meuId = E.ids[slug] || idDaFicha(f);
      if (!meuId) throw erro('Preencha o nome e a idade na ficha antes de usar o Wonder Trade.');
      if (slug !== SEM_LIMITE) E.ids[slug] = meuId;
      let { pk, de, origem } = sortearPara(x, dex, teste ? [] : E.pool.filter(p => p.dono !== dono));
      let tid = origem ? origem.tid || E.ids[origem.slug] : idNpc(de);
      const onde = (K === 'time' ? 'Time ' : 'Box ') + (i + 1);
      if (origem) {
        E.pool.splice(E.pool.indexOf(origem), 1); mudouE = true;
        const to = await readFile(`data/fichas/${origem.slug}.json`, parent);   // avisa também quem tinha enviado
        if (to) tid = tid || idDaFicha(JSON.parse(to));
        if (to) aviso = { f: JSON.parse(to), txt: `Wonder Trade: ${rot(origem.pk)} foi recebido por ${f.nome}` };
      }
      pk = marcarTroca(pk, de, tid);
      if (!teste) {
        const env = { ...x, ot: x.ot || f.nome };   // vai com item, nível e apelido
        if (foto) { env.foto = foto.url; ch.push({ path: foto.path, content: foto.content }); }
        delete env.origem;
        if (eggOf(env.nome)) env.turnos = 0;
        E.pool.push({ id: crypto.randomUUID(), dono, slug, de: f.nome, tid: meuId, pk: env, em: new Date().toISOString() });
        mudouE = true;
      }
      d[K][i] = pk;   // o novo entra no lugar do que saiu
      if (slug !== SEM_LIMITE) { E.semana[slug] = Date.now(); mudouE = true; }
      hist = [`Wonder Trade: enviou ${rot(x)}, que estava em ${onde}`, `Wonder Trade: recebeu ${rot(pk)} de ${de}, em ${onde}`];
      E.hist.push({ em: new Date().toISOString(), slug, teste, de: f.nome, tid: meuId, para: de, tr: tid, e: mini(x), r: mini(pk) });
      E.hist = cortaHist(E.hist); mudouE = true;
      extra = { recebido: { pk, de, onde, tid } };
    }
    if (action === 'wt_cancelar') {
      const t = E.fila.find(y => y.id === b.id && y.slug === slug), p = E.pool.find(y => y.id === b.id);
      if (!t || !p || t.veio) throw erro('Essa troca já está a caminho e não pode ser cancelada.');
      const onde = guardar(d, p.pk);
      if (!onde) throw erro('Time e Box cheios. Libere um espaço primeiro.');
      E.fila.splice(E.fila.indexOf(t), 1); E.pool.splice(E.pool.indexOf(p), 1);
      mudouE = true; hist = [`Wonder Trade: cancelou o envio de ${rot(p.pk)}, devolvido em ${onde}`];
    }
    if (action === 'wt_receber') {
      const t = E.fila.find(y => y.id === b.id && y.slug === slug);
      if (!t || !t.veio) throw erro('Nada para receber ainda.');
      const onde = guardar(d, marcarTroca(t.veio.pk, t.veio.de, t.veio.tid));
      if (!onde) throw erro('Time e Box cheios. Libere um espaço primeiro.');
      E.fila.splice(E.fila.indexOf(t), 1);
      mudouE = true; hist = [`Wonder Trade: recebeu ${rot(t.veio.pk)} de ${t.veio.de}, em ${onde}`];
      extra = { recebido: { pk: t.veio.pk, de: t.veio.de, onde, tid: t.veio.tid } };
    }
    if (casar(E)) mudouE = true;

    if (hist) {
      f.atualizado_em = new Date().toISOString();
      ch.push({ path: caminho, content: JSON.stringify(f) });
      try {
        const linhas = (ficha, por, txts) => entradas(ficha, por, txts.map(txt => ({ cat: 'pokemon', txt })));
        const todas = [...linhas(f, b.por, hist), ...(aviso ? linhas(aviso.f, 'Wonder Trade', [aviso.txt]) : [])];
        const h = await mudancaHist(readFile, parent, todas.map(e => ({ ...e, auto: true })));
        if (h) ch.push(h);
      } catch (e) { console.warn('wondertrade: histórico falhou:', e.message); }
      const novo = idx.filter(x => x.slug !== slug); novo.push(ctx.indexEntry(f));
      ch.push({ path: 'data/index.json', content: JSON.stringify(ctx.sortIdx(novo)) });
    }
    if (mudouE) ch.push({ path: ARQ, content: JSON.stringify(E) });
    saida = { ...resumo(E, slug, npc), ...extra, ficha: hist ? { nome: f.nome, foto: f.foto ?? null, banner: f.banner ?? null, d, atualizado_em: f.atualizado_em } : null };
    return ch;
  }, `wondertrade: ${action.slice(3)} (${slug})`);

  const nf = saida.ficha;
  if (nf) {   // espelho no Supabase (o GitHub é a fonte da verdade)
    try { await ctx.sbRpc('ficha_salvar', { p_token: token, p_slug: slug, p_nome: nf.nome, p_foto: nf.foto, p_banner: nf.banner, p_d: nf.d }); }
    catch (e) { console.warn('wondertrade: espelho Supabase falhou:', e.message); }
    saida.ficha = { time: nf.d.time, box: nf.d.box, inventario: nf.d.inventario || [], atualizado_em: nf.atualizado_em };
  }
  return res.json({ ok: true, ...saida });
};
// a mensagem do Wonder Trade em "Sobre o Pokémon" não pode ser alterada nem apagada: ao salvar, volta para o mesmo Pokémon.
// Pokémon solto ou trocado (não sobra ninguém correspondente) sai junto com a mensagem.
const MSG = /Pokémon do Wonder Trade\. Foi recebido do treinador [^\n]*? no dia \d{1,2}\/\d{1,2}\/\d{4}\./;
function protegerTroca(antes, depois) {
  const lista = d => ['time', 'box'].flatMap(k => (Array.isArray(d?.[k]) ? d[k] : []).map((x, i) => ({ x, pos: k + i }))).filter(o => o.x && (o.x.nome || o.x.apelido));
  const novos = lista(depois), usados = new Set(), faltam = [];
  for (const o of lista(antes)) {
    const msg = String(o.x.sobre || '').match(MSG)?.[0];
    if (!msg) continue;
    const igual = novos.find(n => !usados.has(n) && String(n.x.sobre || '').includes(msg));
    if (igual) usados.add(igual); else faltam.push({ ...o, msg });
  }
  for (const o of faltam) {
    const nota = n => {
      const nome = nk(n.x.nome) === nk(o.x.nome), ot = !!o.x.ot && nk(n.x.ot) === nk(o.x.ot), lugar = n.pos === o.pos;
      if (!(nome && (ot || lugar)) && !(ot && lugar)) return 0;
      return 1 + nome * 4 + ot * 2 + lugar * 2 + (nk(n.x.apelido) === nk(o.x.apelido)) + (n.x.ball === o.x.ball);
    };
    const alvo = novos.filter(n => !usados.has(n) && nota(n)).sort((a, b) => nota(b) - nota(a))[0];
    if (!alvo) continue;
    usados.add(alvo);
    const resto = String(alvo.x.sobre || '').split('\n').filter(t => !/^Pokémon do Wonder Trade/.test(t)).join('\n').trim();
    alvo.x.sobre = resto ? `${o.msg}\n\n${resto}` : o.msg;
  }
}
exports.protegerTroca = protegerTroca;
exports.bloqueio = bloqueio;
exports.casar = casar;
