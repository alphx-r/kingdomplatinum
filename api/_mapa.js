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
// POST { action:'mapa_viagens', token?, adm_nome?, adm_senha?, salvar:[viagem], remover:[id], por? }
//   - player: token da ficha (o mesmo do Fichário); só mexe nas viagens dos próprios personagens.
//   - administração: nome+senha do player com papel no site "mapa".
//   - partida nova com Flying Táxi / balsa: o dinheiro e os Ferry Tickets saem de cada ficha do grupo no MESMO commit;
//     se faltar, nada é gravado e a viagem não sai.
const { readFile, commit } = require('./_gh');
const { aplicar } = require('./_itens');
const { entradas, eventosItens, mudancaHist } = require('./_historico');
const ST = require('./_staff');

const REDE = 'data/mapa/rede.json', VIAG = 'data/mapa/viagens.json';
const MAX_REDE = 3 * 1024 * 1024;    // corpo da Vercel: 4,5 MB
const POR_FICHA = 30;                // registros guardados por personagem (diário)
const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;
const erro = (status, message) => Object.assign(new Error(message), { status });
const parse = t => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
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
  const [r, v] = await Promise.all([readFile(REDE), readFile(VIAG)]);
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=10');
  return res.status(200).json({ rede: parse(r), viagens: (parse(v) || {}).viagens || [] });
}

// ---------- rede (só administração) ----------
async function salvarRede(b, res) {
  const eu = await staffDe(b);
  if (!eu) throw erro(401, 'Confirme a senha do seu player.');
  const rede = b.rede;
  if (!rede || typeof rede !== 'object' || !Array.isArray(rede.trechos)) throw erro(400, 'Rede inválida.');
  delete rede._locais;
  const txt = JSON.stringify(rede);
  if (txt.length > MAX_REDE) throw erro(413, 'A rede ficou grande demais para salvar.');
  await commit(async () => [{ path: REDE, content: txt }], `mapa: rede de rotas (${eu.nome})`);
  return res.json({ ok: true, atualizado_em: new Date().toISOString() });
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

async function salvarViagens(b, res, ctx) {
  const salvar = (Array.isArray(b.salvar) ? b.salvar : []).slice(0, 50).map(limpaViagem);
  const remover = new Set((Array.isArray(b.remover) ? b.remover : []).map(String).slice(0, 50));
  if (!salvar.length && !remover.size) return res.json({ ok: true, viagens: (parse(await readFile(VIAG)) || {}).viagens || [] });
  const adm = await staffDe(b);
  const token = typeof b.token === 'string' && b.token ? b.token : null;
  if (!adm && !token) throw erro(401, 'Entre no Fichário com o seu player para viajar.');

  const atual = (parse(await readFile(VIAG)) || {}).viagens || [];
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
      for (const s of slugsDe(v)) await confere(s);
      if (old) for (const s of slugsDe(old)) await confere(s);
      if (v.colocado && !old && atual.some(x => x.ficha === v.ficha)) throw erro(403, 'Só a administração pode reposicionar um personagem.');
    }
    for (const id of remover) {
      const old = porId.get(id); if (!old) continue;
      if (ehMarco(old) || old.adm) throw erro(403, 'Só a administração remove marcadores do mapa.');
      for (const s of slugsDe(old)) await confere(s);
      if (!(old.partida > agora)) throw erro(403, 'Só dá para cancelar uma partida que ainda não aconteceu.');
    }
  }

  // ---- cobranças das partidas novas (Flying Táxi em C$, passagens de balsa da Bag), dividido por pessoa ----
  const cobrar = [];
  for (const v of salvar) {
    if (porId.has(v.id) || v.colocado || ehMarco(v) || v.simulada) continue;
    const membros = slugsDe(v), n = membros.length;
    const custo = Math.max(0, Math.round(Number(v.custo) || 0));
    const itens = (Array.isArray(v.consumo) ? v.consumo : [])
      .map(c => ({ nome: String(c && c.nome || '').trim().slice(0, 80), qtd: Math.floor((Number(c && c.qtd) || 0) / n) }))
      .filter(c => c.nome && c.qtd > 0);
    if (!custo && !itens.length) continue;
    for (const slug of membros) cobrar.push({ slug, custo: Math.round(custo / n), itens, op: 'mapa:' + v.id + ':' + slug, rota: `${v.origNome || '?'} → ${v.destNome || '?'}` });
  }

  let viagens = null; const fichasNovas = [];
  await commit(async parent => {
    const base = (parse(await readFile(VIAG, parent)) || {}).viagens || [];
    const m = new Map(base.map(v => [v.id, v]));
    for (const id of remover) m.delete(id);
    for (const v of salvar) m.set(v.id, v);
    viagens = podar([...m.values()]);
    const ch = [{ path: VIAG, content: JSON.stringify({ viagens, atualizado_em: new Date().toISOString() }) }];
    fichasNovas.length = 0;
    const hist = [];
    for (const c of cobrar) {
      const caminho = `data/fichas/${c.slug}.json`;
      const f = parse(await readFile(caminho, parent));
      if (!f) throw erro(404, 'Ficha não encontrada: ' + c.slug);
      let d = f.d || {}, mudou = false;
      if (c.itens.length) {
        try { const r = aplicar(d, 'consumir', c.itens, 0, c.op + ':itens'); if (!r.repetida) { d = r.d; mudou = true; hist.push(...entradas(f, b.por, eventosItens('consumir', c.itens, 0, 'viagem ' + c.rota))); } }
        catch (e) { throw erro(409, `${f.nome || c.slug}: ${e.message}`); }
      }
      if (c.custo > 0) {
        try { const r = aplicar(d, 'adicionar', [], c.custo, c.op + ':taxi'); if (!r.repetida) { d = r.d; mudou = true; hist.push(...entradas(f, b.por, [{ cat: 'compra', txt: `Flying Táxi ${c.rota}: C$ ${String(c.custo).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}` }])); } }
        catch (e) { throw erro(409, `${f.nome || c.slug}: ${e.status === 409 ? 'dinheiro insuficiente para o Flying Táxi.' : e.message}`); }
      }
      if (!mudou) continue;
      f.d = d; f.atualizado_em = new Date().toISOString();
      ch.push({ path: caminho, content: JSON.stringify(f) });
      fichasNovas.push(f);
    }
    if (hist.length) { try { const h = await mudancaHist(readFile, parent, marca(hist, { auto: true })); if (h) ch.push(h); } catch (e) { console.warn('mapa: histórico falhou:', e.message); } }
    return ch;
  }, `mapa: viagens${adm ? ' (' + adm.nome + ')' : ''}`);

  // espelho das fichas cobradas no Supabase (o GitHub continua sendo a fonte da verdade)
  if (token) for (const f of fichasNovas) {
    try { await ctx.sbRpc('ficha_salvar', { p_token: token, p_slug: f.slug, p_nome: f.nome, p_foto: f.foto ?? null, p_banner: f.banner ?? null, p_d: f.d }); }
    catch (e) { console.warn('mapa: espelho Supabase falhou:', e.message); }
  }
  return res.json({ ok: true, viagens, cobradas: fichasNovas.map(f => ({ slug: f.slug, dinheiro: f.d.dinheiro ?? null })) });
}

async function acao(action, b, res, ctx) {
  try {
    if (action === 'mapa_rede') return await salvarRede(b, res);
    if (action === 'mapa_viagens') return await salvarViagens(b, res, ctx);
    return res.status(400).json({ error: 'Ação desconhecida.' });
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message });
  }
}

module.exports = { obter, acao };
