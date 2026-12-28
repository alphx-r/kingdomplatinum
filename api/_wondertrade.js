// Wonder Trade do Pokétch (arquivo com "_" não conta como função na Vercel)
// data/wondertrade.json -> { pool:[{id,dono,slug,de,pk,em}], fila:[{id,dono,slug,ovo,em,veio?}] }
//   pool = Pokémon depositados esperando um novo treinador; fila = quem tem um Pokémon a receber.
// Cada depósito cria 1 item na pool e 1 lugar na fila. Cada ação só altera a ficha de quem pediu,
// e a ficha + o depósito entram no MESMO commit (não duplica nem some Pokémon).
const crypto = require('crypto');
const { REPO, BRANCH, readFile, commit } = require('./_gh');
const { carregaEvo, entradas, mudancaHist } = require('./_historico');

// ---- REGRAS (ajuste aqui) ----
const CHANCE_OVO = 0.03;   // chance de um depósito poder voltar como Egg
const MAX_ESPERA = 3;      // trocas pendentes por ficha
const EXTRA_LENDARIOS = []; // lendários de Nendo (nomes)
const EXTRA_STARTERS = [];  // iniciais de Nendo (nomes, linha inteira)

const ARQ = 'data/wondertrade.json';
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

const ler = t => { try { const j = JSON.parse(t) || {}; return { pool: j.pool || [], fila: j.fila || [] }; } catch { return { pool: [], fila: [] }; } };
const sorteia = a => a[crypto.randomInt(a.length)];
// entrega, em ordem de chegada, um Pokémon de OUTRO player para cada lugar da fila que ainda espera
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
    t.veio = { pk: p.pk, de: p.de, em: new Date().toISOString() };
    mudou = true;
  }
  return mudou;
}
// o que o navegador pode ver (o Pokémon que vem fica em segredo até abrir)
const resumo = (E, slug) => ({
  noDeposito: E.pool.length,
  minhas: E.fila.filter(t => t.slug === slug).map(t => {
    const meu = E.pool.find(p => p.id === t.id);
    return { id: t.id, pronto: !!t.veio, enviado: t.pk, aindaNoDeposito: !!meu, em: t.em };
  }),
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

// ctx = { donoOk, sbRpc, indexEntry, parseIdx, sortIdx }
exports.acao = async (action, b, res, ctx) => {
  const { token, slug } = b;
  if (!token || !/^[a-z0-9][a-z0-9-]{0,59}$/.test(slug || '')) return res.status(401).json({ error: 'Sessão ausente.' });
  const f0 = await ctx.donoOk(token, slug);   // o Supabase confere token/permissão
  if (f0.d.desativada) throw erro('Ficha desativada.');
  if (!(f0.d.inventario || []).some(x => x && /^poke?tch/.test(nk(x.nome)))) throw erro('Esta ficha não tem Pokétch.');

  const K = b.k === 'box' ? 'box' : 'time', i = Number(b.i);
  let foto = null;
  if (action === 'wt_depositar') foto = await copiaFoto(f0.d[K]?.[i]?.foto);
  if (action !== 'wt_estado') await carregaEvo().catch(() => {});

  const caminho = `data/fichas/${slug}.json`;
  let saida;
  await commit(async parent => {
    const [tf, te, ti] = await Promise.all([readFile(caminho, parent), readFile(ARQ, parent), readFile('data/index.json', parent)]);
    if (tf == null) throw erro('Ficha não encontrada.', 404);
    const f = JSON.parse(tf), d = f.d = f.d || {}, E = ler(te), idx = ctx.parseIdx(ti);
    // fichas excluídas ou desativadas saem da fila (o que ela depositou continua no depósito)
    const ativas = new Set(idx.filter(e => e.desativada !== 'true').map(e => e.slug));
    const antes = E.fila.length;
    E.fila = E.fila.filter(t => t.veio || ativas.has(t.slug));
    let mudouE = E.fila.length !== antes, hist = null, extra = {};
    const ch = [];

    if (action === 'wt_depositar') {
      const x = d[K]?.[i];
      if (!x || x.nome !== b.nome) throw erro('Esse slot mudou. Recarregue a ficha.');
      const motivo = bloqueio(x);
      if (motivo) throw erro(motivo);
      if (E.fila.filter(t => t.slug === slug).length >= MAX_ESPERA) throw erro(`Você já tem ${MAX_ESPERA} trocas em andamento.`);
      if (K === 'time' && !eggOf(x.nome) && !(d.time || []).some((y, j) => j !== i && y && y.nome && !eggOf(y.nome))) throw erro('O time não pode ficar sem nenhum Pokémon.');
      const pk = { ...x, ot: x.ot || f.nome };
      if (foto) { pk.foto = foto.url; ch.push({ path: foto.path, content: foto.content }); }
      delete pk.origem;
      if (eggOf(pk.nome)) pk.turnos = 0;
      d[K][i] = {};
      const id = crypto.randomUUID(), em = new Date().toISOString(), dono = String(f.player_id ?? slug);
      E.pool.push({ id, dono, slug, de: f.nome, pk, em });
      E.fila.push({ id, dono, slug, ovo: crypto.randomInt(10000) < CHANCE_OVO * 10000, em, pk: { nome: pk.nome, apelido: pk.apelido || '', foto: pk.foto || '', feature: pk.feature || '', item: pk.item || '' } });
      mudouE = true; hist = `Enviou ${pk.apelido ? pk.apelido + ' (' + pk.nome + ')' : pk.nome} ao Wonder Trade`;
    }
    if (action === 'wt_cancelar') {
      const t = E.fila.find(y => y.id === b.id && y.slug === slug), p = E.pool.find(y => y.id === b.id);
      if (!t || !p || t.veio) throw erro('Essa troca já está a caminho e não pode ser cancelada.');
      const onde = guardar(d, p.pk);
      if (!onde) throw erro('Time e Box cheios. Libere um espaço primeiro.');
      E.fila.splice(E.fila.indexOf(t), 1); E.pool.splice(E.pool.indexOf(p), 1);
      mudouE = true; hist = `Cancelou o Wonder Trade de ${p.pk.nome} (${onde})`;
    }
    if (action === 'wt_receber') {
      const t = E.fila.find(y => y.id === b.id && y.slug === slug);
      if (!t || !t.veio) throw erro('Nada para receber ainda.');
      const onde = guardar(d, t.veio.pk);
      if (!onde) throw erro('Time e Box cheios. Libere um espaço primeiro.');
      E.fila.splice(E.fila.indexOf(t), 1);
      mudouE = true; hist = `Recebeu ${t.veio.pk.nome} de ${t.veio.de} pelo Wonder Trade (${onde})`;
      extra = { recebido: { pk: t.veio.pk, de: t.veio.de, onde } };
    }
    if (casar(E)) mudouE = true;

    if (hist) {
      f.atualizado_em = new Date().toISOString();
      ch.push({ path: caminho, content: JSON.stringify(f) });
      try {
        const h = await mudancaHist(readFile, parent, entradas(f, b.por, [{ cat: 'pokemon', txt: hist }]).map(e => ({ ...e, auto: true })));
        if (h) ch.push(h);
      } catch (e) { console.warn('wondertrade: histórico falhou:', e.message); }
      const novo = idx.filter(x => x.slug !== slug); novo.push(ctx.indexEntry(f));
      ch.push({ path: 'data/index.json', content: JSON.stringify(ctx.sortIdx(novo)) });
    }
    if (mudouE) ch.push({ path: ARQ, content: JSON.stringify(E) });
    saida = { ...resumo(E, slug), ...extra, ficha: hist ? { nome: f.nome, foto: f.foto ?? null, banner: f.banner ?? null, d, atualizado_em: f.atualizado_em } : null };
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
exports.bloqueio = bloqueio;
exports.casar = casar;
