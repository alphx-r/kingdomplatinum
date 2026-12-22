// api/_locais.js — Cadastro ÚNICO de locais de Nendo (arquivo com "_" não vira rota na Vercel).
// Fica no repositório de dados, em data/locais.json. Mapa, Weather Cast, rolador, National Dex e NPCs leem daqui:
// cada local tem um id fixo (o mesmo id do pin do mapa, ex.: "koencity") e qualquer página cria/edita o MESMO registro.
//
// GET  /api/ficha-salvar?locais=1                          -> { versao, mapa, atualizado_em, locais:[...] }
// POST { action:'locais_salvar', adm_nome, adm_senha, local }              -> cria ou atualiza 1 local (por id)
// POST { action:'locais_salvar', adm_nome, adm_senha, locais:[...] }       -> vários de uma vez (ex.: posições do mapa)
// POST { action:'locais_apagar', adm_nome, adm_senha, id }
// POST { action:'locais_importar', adm_nome, adm_senha, locais:[...] }     -> troca a lista inteira (só chefe/ADM)
//
// A ficha rica do pin (fotos, descrição, pontos turísticos) continua em map_local_fichas, ligada pelo MESMO id.
// Quem grava: chefe e ADMs, ou MOD dos sites "mapa", "weathercast" ou "nationaldex".
const { readFile, commit } = require('./_gh');
const ST = require('./_staff');
const MC = require('../lib/mapa_coord');

const ARQ = 'data/locais.json';
const SITES = ['mapa', 'weathercast', 'nationaldex'];
const ID = /^[a-z0-9][a-z0-9_-]{0,59}$/;
const TIPOS = ['cidade', 'rota', 'natureza', 'caverna', 'construcao'];
const erro = (status, message) => Object.assign(new Error(message), { status });
const parse = t => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
const txt = (v, max = 120) => (v == null ? '' : String(v)).trim().slice(0, max);
const num = v => (v === '' || v == null || !Number.isFinite(+v) ? null : Math.round(+v * 1e5) / 1e5);

async function staffDe(b, soAdmin) {
  const eu = await ST.verificarPlayer(b.adm_nome, b.adm_senha);
  if (!eu) throw erro(401, 'Nome ou senha incorretos.');
  const staff = await ST.lerStaff();
  const geral = ST.papel(staff, eu.nome);
  if (geral === 'chefe' || geral === 'admin') return eu;
  if (soAdmin) throw erro(403, 'Só o chefe e os ADMs podem importar a lista inteira.');
  if (SITES.some(s => ST.papel(staff, eu.nome, s))) return eu;
  throw erro(403, 'Só a administração pode editar os locais.');
}

// Normaliza um local vindo do navegador: só campos conhecidos, tamanhos limitados.
function limpa(l) {
  if (!l || typeof l !== 'object') throw erro(400, 'Local inválido.');
  const id = txt(l.id, 60).toLowerCase();
  if (!ID.test(id)) throw erro(400, 'Id de local inválido: ' + id);
  const nome = txt(l.nome, 80);
  if (!nome) throw erro(400, 'O local precisa de um nome.');
  const c = l.clima || {}, r = l.rolador || {}, n = l.npc || {};
  const out = {
    id, nome,
    sigla: txt(l.sigla, 5).toUpperCase(),
    apelidos: [...new Set((Array.isArray(l.apelidos) ? l.apelidos : []).map(a => txt(a, 80)).filter(a => a && a !== nome))].slice(0, 20),
    tipo: TIPOS.includes(l.tipo) ? l.tipo : txt(l.tipo, 30),
    pai: ID.test(txt(l.pai, 60)) ? txt(l.pai, 60) : '',
    x: num(l.x), y: num(l.y),   // % da imagem atual do mapa (lib/mapa_coord.js); null = pin ainda não colocado
    clima: {
      weathercast: c.weathercast !== false,
      camada: c.camada === 'subterraneo' ? 'subterraneo' : 'superficie',
      altitude: num(c.altitude),
      zona: txt(c.zona, 30),   // zona fixa opcional (vale quando o local está fora das zonas desenhadas)
    },
    rolador: { ativo: r.ativo !== false, grupo: txt(r.grupo, 40) },
    npc: { emoji: txt(n.emoji, 8), cor: /^#[0-9a-f]{6}$/i.test(n.cor || '') ? n.cor : '' },
    origem: txt(l.origem, 30),
  };
  if (out.pai === out.id) out.pai = '';
  return out;
}

// gravado com a imagem antiga do mapa (campo `mapa` ausente ou menor): convertido na leitura
async function ler(ref) { return MC.locais(parse(await readFile(ARQ, ref)) || { versao: 1, mapa: MC.ATUAL, locais: [] }); }
// Página aberta antes da troca da imagem: as posições dela são da imagem antiga.
function conferePagina(versao) { if (Number(versao) !== MC.ATUAL) throw erro(409, 'A imagem do mapa foi trocada. Recarregue a página e faça a mudança de novo.'); }
// A prévia da Vercel usa os mesmos dados do site: enquanto o site estiver na imagem antiga, a prévia não grava posições.
async function guardaPrevia(ref) {
  if (process.env.VERCEL_ENV !== 'preview') return;
  const d = parse(await readFile(ARQ, ref));
  if (d && !(d.mapa >= MC.ATUAL)) throw erro(409, 'Esta prévia usa a imagem nova do mapa e não pode gravar por cima dos dados do site.');
}

async function obter(res) {
  const doc = await ler();
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=10');
  return res.status(200).json(doc);
}

async function salvar(b, res) {
  const eu = await staffDe(b);
  conferePagina(b.mapa);
  const novos = (Array.isArray(b.locais) ? b.locais : [b.local]).map(limpa);
  if (!novos.length || novos.length > 300) throw erro(400, 'Nada para salvar.');
  let doc = null;
  await commit(async parent => {
    await guardaPrevia(parent);
    doc = await ler(parent);
    const lista = Array.isArray(doc.locais) ? doc.locais : [];
    for (const l of novos) {
      const nm = ST.nrm(l.nome);
      const dup = lista.find(x => x.id !== l.id && (ST.nrm(x.nome) === nm || (x.apelidos || []).some(a => ST.nrm(a) === nm)));
      if (dup) throw erro(409, `Já existe um local chamado "${l.nome}" (${dup.nome}).`);
      const i = lista.findIndex(x => x.id === l.id);
      if (i >= 0) {
        const antigo = lista[i];
        // renomear guarda o nome antigo como apelido: o que já foi gravado com ele continua achando o local
        if (ST.nrm(antigo.nome) !== nm && !l.apelidos.some(a => ST.nrm(a) === ST.nrm(antigo.nome))) l.apelidos.push(antigo.nome);
        lista[i] = { ...l, origem: antigo.origem || l.origem, criado_em: antigo.criado_em || null, atualizado_em: new Date().toISOString() };
      } else lista.push({ ...l, criado_em: new Date().toISOString() });
    }
    lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    doc = { versao: 1, mapa: MC.ATUAL, atualizado_em: new Date().toISOString(), locais: lista };
    return [{ path: ARQ, content: JSON.stringify(doc, null, 1) }];
  }, `locais: ${novos.length === 1 ? novos[0].nome : novos.length + ' locais'} (${eu.nome})`);
  return res.json({ ok: true, ...doc });
}

async function apagar(b, res) {
  const eu = await staffDe(b);
  const id = txt(b.id, 60);
  let doc = null, nome = id;
  await commit(async parent => {
    await guardaPrevia(parent);
    doc = await ler(parent);
    const l = (doc.locais || []).find(x => x.id === id);
    if (!l) throw erro(404, 'Local não encontrado.');
    nome = l.nome;
    doc.locais = doc.locais.filter(x => x.id !== id).map(x => (x.pai === id ? { ...x, pai: '' } : x));
    doc.atualizado_em = new Date().toISOString();
    return [{ path: ARQ, content: JSON.stringify(doc, null, 1) }];
  }, `locais: apagado ${nome} (${eu.nome})`);
  return res.json({ ok: true, ...doc });
}

async function importar(b, res) {
  const eu = await staffDe(b, true);
  conferePagina(b.mapa);
  if (!Array.isArray(b.locais) || !b.locais.length || b.locais.length > 500) throw erro(400, 'Lista inválida.');
  const lista = b.locais.map(limpa), vistos = new Set();
  for (const l of lista) { if (vistos.has(l.id)) throw erro(400, 'Id repetido: ' + l.id); vistos.add(l.id); l.criado_em = new Date().toISOString(); }
  lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const doc = { versao: 1, mapa: MC.ATUAL, atualizado_em: new Date().toISOString(), importado_por: eu.nome, locais: lista };
  await guardaPrevia();
  await commit(async () => [{ path: ARQ, content: JSON.stringify(doc, null, 1) }], `locais: importação inicial (${eu.nome})`);
  return res.json({ ok: true, ...doc });
}

async function acao(action, b, res) {
  try {
    if (action === 'locais_salvar') return await salvar(b, res);
    if (action === 'locais_apagar') return await apagar(b, res);
    if (action === 'locais_importar') return await importar(b, res);
    return res.status(400).json({ error: 'Ação desconhecida.' });
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message });
  }
}

module.exports = { obter, acao };
