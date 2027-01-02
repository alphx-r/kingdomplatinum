// api/_mapa.js — Mapa de Nendo: rede de rotas, clima do mapa e viagens em tempo real (arquivo com "_" não vira rota na Vercel).
// Tudo fica no repositório de dados (o mesmo das fichas), em JSON:
//   data/mapa/rede.json     -> rede de rotas (trechos, territórios, terrenos, entroncamentos, mini-locais), clima do mapa
//                               (zonas, microclimas, altitude/camada), eventos da administração e configurações de viagem.
//                               Só a administração grava (chefe/ADM, ou MOD do site "mapa").
//   data/mapa/viagens.json  -> registros de viagem e posições (personagens, NPCs e Pokémon colocados pela administração).
//                               Uma viagem é gravada UMA vez, na partida (e de novo só ao interromper/modificar):
//                               a posição durante a viagem é calculada no navegador pelo relógio.
// GET  /api/ficha-salvar?mapa=1                        -> { rede, viagens }
// POST { action:'mapa_rede', adm_nome, adm_senha, rede }
// POST { action:'mapa_versoes', adm_nome, adm_senha, sha? } -> gravações anteriores da rede
// POST { action:'mapa_viagens', token?, adm_nome?, adm_senha?, salvar:[viagem], remover:[id], por? }
//   - player: token da ficha (o mesmo do Fichário); só mexe nas viagens dos próprios personagens.
//   - administração: nome+senha do player com papel no site "mapa".
//   - partida nova com Flying Táxi / balsa: o dinheiro e os Ferry Tickets saem de cada ficha do grupo no MESMO commit;
//     se faltar, nada é gravado e a viagem não sai.
const { readFile, commit, historico } = require('./_gh');
const { aplicar } = require('./_itens');
const { entradas, eventosItens, mudancaHist } = require('./_historico');
const ST = require('./_staff');
const MC = require('../lib/mapa_coord');
const KG = require('../lib/mapa_geometria');

const REDE = 'data/mapa/rede.json', VIAG = 'data/mapa/viagens.json';
const MAX_REDE = 3 * 1024 * 1024;    // corpo da Vercel: 4,5 MB
const POR_FICHA = 30;                // registros guardados por personagem (diário)
const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;
const erro = (status, message) => Object.assign(new Error(message), { status });
const parse = t => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
// Os arquivos gravados com a imagem antiga do mapa (campo `mapa` menor que o atual) são convertidos na leitura e
// ficam na versão nova na próxima gravação.
const lerRede = async ref => MC.rede(parse(await readFile(REDE, ref)));
const lerViag = async ref => MC.viagens(parse(await readFile(VIAG, ref)) || {}, 3);
// Página aberta antes da troca da imagem: as posições dela são da imagem antiga.
function conferePagina(versao) { if (Number(versao) !== MC.ATUAL) throw erro(409, 'A imagem do mapa foi trocada. Recarregue a página e faça a mudança de novo'); }
// A prévia da Vercel usa os mesmos dados do site: enquanto o site estiver na imagem antiga, a prévia não grava posições.
async function guardaPrevia(arquivo, ref) {
  if (process.env.VERCEL_ENV !== 'preview') return;
  const d = parse(await readFile(arquivo, ref));
  if (d && !(d.mapa >= MC.ATUAL)) throw erro(409, 'Esta prévia usa a imagem nova do mapa e não pode gravar por cima dos dados do site');
}
const marca = (arr, extra) => Array.isArray(arr) ? arr.map(e => (e && typeof e === 'object' ? { ...e, ...extra } : e)) : arr;

async function staffDe(b) {
  if (!b.adm_nome && !b.adm_senha) return null;
  const eu = await ST.verificarPlayer(b.adm_nome, b.adm_senha);
  if (!eu) throw erro(401, 'Nome ou senha incorretos.');
  const p = ST.papel(await ST.lerStaff(), eu.nome, 'mapa');
  if (!p) throw erro(403, 'Só a administração do mapa pode fazer isso.');
  return eu;
}

async function obter(res) {
  const [rede, vj] = await Promise.all([lerRede(), lerViag()]);
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=10');
  return res.status(200).json({ mapa: MC.ATUAL, rede, viagens: vj.viagens || [], convites: vivos(vj.convites) });
}

// ---------- rede (só administração) ----------
async function salvarRede(b, res) {
  const eu = await staffDe(b);
  if (!eu) throw erro(401, 'Confirme a senha do seu player.');
  const rede = b.rede;
  if (!rede || typeof rede !== 'object' || !Array.isArray(rede.trechos)) throw erro(400, 'Rede inválida.');
  conferePagina(rede.mapa);
  // dados quebrados (canto sem posição, id repetido...) não entram; contorno com defeito só gera aviso no PokéNav
  const er = KG.conferirRede(rede);
  if (er.length) throw erro(400, 'O mapa não foi salvo, há dados com problema: ' + er.slice(0, 3).join('; '));
  await guardaPrevia(REDE);
  delete rede._locais;
  const txt = JSON.stringify(rede);
  if (txt.length > MAX_REDE) throw erro(413, 'A rede ficou grande demais para salvar.');
  await commit(async () => [{ path: REDE, content: txt }], `mapa: rede de rotas (${eu.nome})`);
  return res.json({ ok: true, atualizado_em: new Date().toISOString() });
}

// versões gravadas do mapa (histórico do próprio arquivo no repositório; nada novo é guardado)
// POST { action:'mapa_versoes', adm_nome, adm_senha }      -> { versoes:[{ sha, data, msg }] }
// POST { action:'mapa_versoes', adm_nome, adm_senha, sha } -> { rede } (só lê; voltar = gravar com mapa_rede)
async function versoes(b, res) {
  const eu = await staffDe(b);
  if (!eu) throw erro(401, 'Confirme a senha do seu player.');
  if (!b.sha) return res.json({ versoes: await historico(REDE, 30) });
  if (!/^[0-9a-f]{40}$/.test(String(b.sha))) throw erro(400, 'Versão inválida.');
  const rede = await lerRede(b.sha);
  if (!rede) throw erro(404, 'Esta versão não foi encontrada.');
  return res.json({ rede });
}

// cancelar / restaurar um evento natural automático (Weather Cast ADM ou mapa), sem reenviar a rede inteira
// POST { action:'mapa_natural', adm_nome, adm_senha, id, cancelar:true|false }
async function eventoNatural(b, res) {
  const eu = await staffDe(b);
  if (!eu) throw erro(401, 'Confirme o nome e a senha do seu player.');
  const id = String(b.id || '');
  if (!/^nat-[a-z]+-[\w-]+-\-?\d+$/i.test(id)) throw erro(400, 'Evento inválido.');
  let lista = null;
  await commit(async parent => {
    await guardaPrevia(REDE, parent);
    const rede = await lerRede(parent);
    if (!rede) throw erro(404, 'O mapa ainda não tem rede salva.');
    const l = new Set(rede.eventos_cancelados || []);
    if (b.cancelar === false) l.delete(id); else l.add(id);
    rede.eventos_cancelados = lista = [...l].slice(-500);
    return [{ path: REDE, content: JSON.stringify(rede) }];
  }, `mapa: evento natural ${b.cancelar === false ? 'restaurado' : 'cancelado'} (${eu.nome})`);
  return res.json({ ok: true, eventos_cancelados: lista });
}

// ---------- viagens ----------
const slugsDe = v => [v.ficha, ...(Array.isArray(v.grupo) ? v.grupo.map(g => g && g.slug) : [])].filter(Boolean);
const ehMarco = v => v.tipo === 'npc' || v.tipo === 'pokemon';
function limpaViagem(v) {
  if (!v || typeof v !== 'object' || typeof v.id !== 'string' || !/^[a-z0-9_-]{2,60}$/i.test(v.id)) throw erro(400, 'Viagem inválida.');
  if (typeof v.ficha !== 'string' || !v.ficha) throw erro(400, 'Viagem sem personagem.');
  const o = { ...v };
  delete o._lt;
  if (JSON.stringify(o).length > 200000) throw erro(413, 'Viagem grande demais.');
  return o;
}
// guarda os últimos POR_FICHA registros de cada personagem (o mais recente decide onde ele está)
function podar(lista) {
  const por = new Map();
  for (const v of lista) { const k = v.ficha; if (!por.has(k)) por.set(k, []); por.get(k).push(v); }
  const fica = new Set();
  for (const l of por.values()) l.sort((a, b) => (b.partida || 0) - (a.partida || 0)).slice(0, POR_FICHA).forEach(v => fica.add(v.id));
  return lista.filter(v => fica.has(v.id));
}

// Flying Táxi: por pessoa = tarifa base + km voado × tarifa por km (arredondado a C$ 10), igual ao mapa.
// km = comprimento das peças de voo (coordenadas em % da imagem atual do mapa) × km por px da rede.
const IMG_W = MC.W, IMG_H = MC.H;
function precoTaxi(v, rede) {
  if (v.tid !== 'voo') return 0;
  const kmPx = Number(rede.km_por_px) > 0 ? Number(rede.km_por_px) : 0.25;
  let px = 0;
  for (const p of (Array.isArray(v.pecas) ? v.pecas : [])) {
    if (!p || p.cam !== 'voo' || !Array.isArray(p.pts)) continue;
    for (let i = 1; i < p.pts.length; i++) {
      const a = p.pts[i - 1], c = p.pts[i];
      if (!Array.isArray(a) || !Array.isArray(c)) continue;
      px += Math.hypot((c[0] - a[0]) / 100 * IMG_W, (c[1] - a[1]) / 100 * IMG_H) || 0;
    }
  }
  if (!px) return 0;
  const I = Object.assign({ taxi_base: 1000, taxi_km: 20 }, rede.itens_viagem || {});
  const base = Number(I.taxi_base) || 0, porKm = Number(I.taxi_km) || 0;
  return Math.round((base + px * kmPx * porKm) / 10) * 10;
}

// O que cobrar de cada membro numa partida nova. O preço do Flying Táxi é recalculado aqui (o valor do
// navegador não vale) e gravado de volta em v.custo (total do grupo).
function cobrancasDe(v, rede) {
  const membros = slugsDe(v), n = membros.length;
  const pp = rede ? precoTaxi(v, rede) : 0;
  if (pp) v.custo = pp * n; else delete v.custo;
  const itens = (Array.isArray(v.consumo) ? v.consumo : [])
    .map(c => ({ nome: String(c && c.nome || '').trim().slice(0, 80), qtd: Math.floor((Number(c && c.qtd) || 0) / n) }))
    .filter(c => c.nome && c.qtd > 0);
  if (!pp && !itens.length) return [];
  return membros.map(slug => ({ slug, custo: pp, itens, op: 'mapa:' + v.id + ':' + slug, rota: `${v.origNome || '?'} → ${v.destNome || '?'}` }));
}
// Desconta das fichas (no mesmo commit da viagem). Falta dinheiro/passagem → 409 e nada é gravado.
async function aplicarCobrancas(cobrar, parent, por) {
  const ch = [], fichas = [], hist = [];
  for (const c of cobrar) {
    const caminho = `data/fichas/${c.slug}.json`;
    const f = parse(await readFile(caminho, parent));
    if (!f) throw erro(404, 'Ficha não encontrada: ' + c.slug);
    let d = f.d || {}, mudou = false;
    if (c.itens.length) {
      try { const r = aplicar(d, 'consumir', c.itens, 0, c.op + ':itens'); if (!r.repetida) { d = r.d; mudou = true; hist.push(...entradas(f, por, eventosItens('consumir', c.itens, 0, 'viagem ' + c.rota))); } }
      catch (e) { throw erro(409, `${f.nome || c.slug}: ${e.message}`); }
    }
    if (c.custo > 0) {
      try { const r = aplicar(d, 'adicionar', [], c.custo, c.op + ':taxi'); if (!r.repetida) { d = r.d; mudou = true; hist.push(...entradas(f, por, [{ cat: 'compra', txt: `Flying Táxi ${c.rota}: C$ ${String(c.custo).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}` }])); } }
      catch (e) { throw erro(409, `${f.nome || c.slug}: ${e.status === 409 ? 'dinheiro insuficiente para o Flying Táxi.' : e.message}`); }
    }
    if (!mudou) continue;
    f.d = d; f.atualizado_em = new Date().toISOString();
    ch.push({ path: caminho, content: JSON.stringify(f) });
    fichas.push(f);
  }
  if (hist.length) { try { const h = await mudancaHist(readFile, parent, marca(hist, { auto: true })); if (h) ch.push(h); } catch (e) { console.warn('mapa: histórico falhou:', e.message); } }
  return { ch, fichas };
}

async function salvarViagens(b, res, ctx) {
  const salvar = (Array.isArray(b.salvar) ? b.salvar : []).slice(0, 50).map(limpaViagem);
  const remover = new Set((Array.isArray(b.remover) ? b.remover : []).map(String).slice(0, 50));
  if (!salvar.length && !remover.size) return res.json({ ok: true, viagens: (await lerViag()).viagens || [] });
  if (salvar.length) conferePagina(b.mapa);
  const adm = await staffDe(b);
  const token = typeof b.token === 'string' && b.token ? b.token : null;
  if (!adm && !token) throw erro(401, 'Entre no Fichário com o seu player para viajar.');

  const atual = (await lerViag()).viagens || [];
  const porId = new Map(atual.map(v => [v.id, v]));
  const agora = Date.now();

  // ---- permissões do player (a administração pode tudo) ----
  const conferidas = new Map();   // slug -> ficha conferida pelo token
  const confere = async slug => {
    if (!SLUG.test(slug)) throw erro(400, 'Ficha inválida.');
    if (!conferidas.has(slug)) conferidas.set(slug, await ctx.donoOk(token, slug));
    return conferidas.get(slug);
  };
  if (!adm) {
    for (const v of salvar) {
      if (ehMarco(v) || v.adm || v.simulada) throw erro(403, 'Só a administração coloca NPCs e Pokémon no mapa.');
      const old = porId.get(v.id);
      if (old && old.ficha !== v.ficha) throw erro(403, 'Viagem de outro personagem.');
      // quem manda na viagem é o dono do líder; quem já estava no grupo (aceitou um convite) não precisa ser dele
      const orig = v.modificaDe ? porId.get(String(v.modificaDe)) : null;
      const jaNoGrupo = new Set([...(old ? slugsDe(old) : []), ...(orig && orig.ficha === v.ficha ? slugsDe(orig) : [])]);
      await confere(v.ficha);
      for (const s of slugsDe(v)) if (s !== v.ficha && !jaNoGrupo.has(s)) await confere(s);
      if (old) await confere(old.ficha);
      if (v.colocado && !old && atual.some(x => x.ficha === v.ficha)) throw erro(403, 'Só a administração pode reposicionar um personagem.');
    }
    for (const id of remover) {
      const old = porId.get(id); if (!old) continue;
      if (ehMarco(old) || old.adm) throw erro(403, 'Só a administração remove marcadores do mapa.');
      await confere(old.ficha);
      if (!(old.partida > agora)) throw erro(403, 'Só dá para cancelar uma partida que ainda não aconteceu.');
    }
  }

  // ---- cobranças das partidas novas (Flying Táxi em C$, passagens de balsa/trem da Bag), por pessoa ----
  const novas = salvar.filter(v => !porId.has(v.id) && !v.colocado && !ehMarco(v) && !v.simulada);
  const rede = novas.some(v => v.tid === 'voo') ? (parse(await readFile(REDE)) || {}) : null;
  const cobrar = novas.flatMap(v => cobrancasDe(v, rede));

  let viagens = null; const fichasNovas = [];
  await commit(async parent => {
    await guardaPrevia(VIAG, parent);
    const conv = await lerViag(parent), base = conv.viagens || [];
    const m = new Map(base.map(v => [v.id, v]));
    for (const id of remover) m.delete(id);
    for (const v of salvar) m.set(v.id, v);
    viagens = podar([...m.values()]);
    const ch = [{ path: VIAG, content: JSON.stringify({ ...conv, mapa: MC.ATUAL, viagens, convites: vivos(conv.convites), atualizado_em: new Date().toISOString() }) }];
    fichasNovas.length = 0;
    const r = await aplicarCobrancas(cobrar, parent, b.por);
    ch.push(...r.ch); fichasNovas.push(...r.fichas);
    return ch;
  }, `mapa: viagens${adm ? ' (' + adm.nome + ')' : ''}`);

  // espelho das fichas cobradas no Supabase (o GitHub continua sendo a fonte da verdade)
  if (token) for (const f of fichasNovas) {
    try { await ctx.sbRpc('ficha_salvar', { p_token: token, p_slug: f.slug, p_nome: f.nome, p_foto: f.foto ?? null, p_banner: f.banner ?? null, p_d: f.d }); }
    catch (e) { console.warn('mapa: espelho Supabase falhou:', e.message); }
  }
  return res.json({ ok: true, viagens, cobradas: fichasNovas.map(f => ({ slug: f.slug, dinheiro: f.d.dinheiro ?? null })) });
}

// ---------- convites de viagem em grupo ----------
// Um player pode juntar ao grupo personagens de OUTROS players: a viagem fica como convite em
// viagens.json (lista `convites`, fora de `viagens`, então ninguém sai do lugar) até cada dono aceitar.
// Quando o último aceita, a viagem entra em `viagens` com partida = agora (ou a hora agendada, se ainda
// não passou) e as cobranças de todos saem nesse mesmo commit. Uma recusa cancela o convite.
// POST { action:'mapa_convite', op:'criar', token|adm, viagem, convidados:[slug] }
// POST { action:'mapa_convite', op:'responder', token|adm, id, slug, resposta:'aceitar'|'recusar' }
// POST { action:'mapa_convite', op:'cancelar', token|adm, id }
const CONV_DIAS = 3;   // convites respondidos/recusados somem depois de 3 dias; pendentes, depois de 7
function vivos(lista) {
  const agora = Date.now();
  return (Array.isArray(lista) ? lista : []).filter(c => c && (c.estado === 'pendente' ? agora - c.criado < 7 * 864e5 : agora - (c.fim || c.criado) < CONV_DIAS * 864e5));
}
async function convite(b, res, ctx) {
  const adm = await staffDe(b);
  const token = typeof b.token === 'string' && b.token ? b.token : null;
  if (!adm && !token) throw erro(401, 'Entre no Fichário com o seu player para viajar.');
  const dono = async slug => {
    if (!SLUG.test(String(slug))) throw erro(400, 'Ficha inválida.');
    if (adm) return true;
    try { return !!(await ctx.donoOk(token, slug)); } catch (e) { if (e.status === 404) throw e; return false; }
  };
  const op = b.op;
  let resposta = null, fichasNovas = [];

  if (op === 'criar') {
    conferePagina(b.mapa);
    const v = limpaViagem(b.viagem);
    if (ehMarco(v) || v.colocado || v.simulada) throw erro(400, 'Convite inválido.');
    if (!(await dono(v.ficha))) throw erro(403, 'O líder da viagem precisa ser um personagem seu.');
    const membros = slugsDe(v).filter(s => s !== v.ficha);
    const convidados = [...new Set((Array.isArray(b.convidados) ? b.convidados : []).map(String))];
    if (!convidados.length) throw erro(400, 'Nenhum personagem convidado.');
    for (const s of membros) if (!convidados.includes(s) && !(await dono(s))) throw erro(403, 'Personagem de outro player precisa ser convidado.');
    for (const s of convidados) if (!membros.includes(s)) throw erro(400, 'Convidado fora do grupo.');
    const c = { id: 'c' + v.id, viagem: v, estados: Object.fromEntries(convidados.map(s => [s, 'pendente'])), criado: Date.now(), estado: 'pendente', por: b.por || null };
    await commit(async parent => {
      await guardaPrevia(VIAG, parent);
      const vj = await lerViag(parent);
      const lista = vivos(vj.convites).filter(x => x.id !== c.id);
      if (lista.some(x => x.estado === 'pendente' && x.viagem.ficha === v.ficha)) throw erro(409, 'Este personagem já tem um convite de viagem esperando resposta.');
      lista.push(c); resposta = lista;
      return [{ path: VIAG, content: JSON.stringify({ ...vj, mapa: MC.ATUAL, convites: lista, atualizado_em: new Date().toISOString() }) }];
    }, `mapa: convite de viagem (${v.nome || v.ficha})`);
    return res.json({ ok: true, convites: resposta });
  }

  if (op === 'responder' || op === 'cancelar') {
    const id = String(b.id || ''), slug = String(b.slug || '');
    const ok = op === 'cancelar' ? null : String(b.resposta) === 'aceitar';
    let viagens = null, ativada = false;
    // confere a permissão antes de abrir o commit (o donoOk consulta o Supabase)
    const pre = (vivos((await lerViag()).convites)).find(x => x.id === id);
    if (!pre || pre.estado !== 'pendente') throw erro(404, 'Este convite não existe mais.');
    if (op === 'cancelar') { if (!(await dono(pre.viagem.ficha))) throw erro(403, 'Só o dono do líder pode cancelar o convite.'); }
    else { if (!(slug in pre.estados)) throw erro(400, 'Este personagem não foi convidado.'); if (!(await dono(slug))) throw erro(403, 'Só o dono do personagem pode responder.'); }
    const rede = pre.viagem.tid === 'voo' ? (parse(await readFile(REDE)) || {}) : null;
    await commit(async parent => {
      await guardaPrevia(VIAG, parent);
      const vj = await lerViag(parent);
      const lista = vivos(vj.convites), c = lista.find(x => x.id === id);
      if (!c || c.estado !== 'pendente') throw erro(404, 'Este convite não existe mais.');
      const agora = Date.now();
      if (op === 'cancelar') { c.estado = 'cancelado'; c.fim = agora; }
      else if (!ok) { c.estados[slug] = 'recusado'; c.estado = 'recusado'; c.fim = agora; c.recusou = slug; }
      else c.estados[slug] = 'aceito';
      const ch = [];
      let base = vj.viagens || [];
      if (c.estado === 'pendente' && Object.values(c.estados).every(e => e === 'aceito')) {
        const v = JSON.parse(JSON.stringify(c.viagem)), dur = (v.chegada || v.partida) - v.partida;
        const ocup = slugsDe(v).filter(s => base.some(x => slugsDe(x).includes(s) && !x.fimPt && !x.interrompida && (x.chegada || 0) > agora && !x.colocado));
        if (ocup.length) throw erro(409, 'Alguém do grupo já está em outra viagem. O líder precisa cancelar e convidar de novo.');
        if (!(v.partida > agora)) v.partida = agora;
        v.chegada = v.partida + dur;
        const r = await aplicarCobrancas(cobrancasDe(v, rede), parent, b.por);
        ch.push(...r.ch); fichasNovas = r.fichas;
        base = podar([...base.filter(x => x.id !== v.id), v]);
        c.estado = 'aceito'; c.fim = agora; ativada = true;
      }
      viagens = base; resposta = lista;
      ch.unshift({ path: VIAG, content: JSON.stringify({ ...vj, mapa: MC.ATUAL, viagens: base, convites: lista, atualizado_em: new Date().toISOString() }) });
      return ch;
    }, `mapa: convite de viagem ${op === 'cancelar' ? 'cancelado' : ok ? 'aceito' : 'recusado'}`);
    if (token) for (const f of fichasNovas) {
      try { await ctx.sbRpc('ficha_salvar', { p_token: token, p_slug: f.slug, p_nome: f.nome, p_foto: f.foto ?? null, p_banner: f.banner ?? null, p_d: f.d }); } catch (e) {}
    }
    return res.json({ ok: true, ativada, viagens, convites: resposta });
  }
  throw erro(400, 'Operação de convite desconhecida.');
}

async function acao(action, b, res, ctx) {
  try {
    if (action === 'mapa_rede') return await salvarRede(b, res);
    if (action === 'mapa_versoes') return await versoes(b, res);
    if (action === 'mapa_viagens') return await salvarViagens(b, res, ctx);
    if (action === 'mapa_convite') return await convite(b, res, ctx);
    if (action === 'mapa_natural') return await eventoNatural(b, res);
    return res.status(400).json({ error: 'Ação desconhecida.' });
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message });
  }
}

module.exports = { precoTaxi, obter, acao };
