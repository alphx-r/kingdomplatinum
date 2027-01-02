// api/_atlas.js — Atlas de Nendo: conteúdo descritivo das fichas de localidades (arquivo com "_" não vira rota na Vercel).
// Fica no repositório de dados, em data/mapa/atlas.json. NADA aqui muda clima, viagem ou encontros.
// {
//   versao: 1, atualizado_em,
//   nucleos:    [{ id, nome, descricao }]            (a ordem do array é a ordem das listas)
//   atividades: [{ id, nome, icone }]                catálogo reutilizável, só descritivo
//   locais: { <local_id>: { nucleo, alt_min, alt_max, clima, bioma, biomas[], acesso, atividades[ids],
//                           sazonal: { primavera|verao|outono|inverno: { titulo, texto, imagem } },
//                           menores: [{ nome, tipo, texto }]   pontos menores: só texto, sem marcador, imagem ou ficha própria
//                           galeria: { <url>: { titulo, categoria, estacao, periodo, condicao, ponto } }, rev } }
//   pontos: { <local_id>: [{ id, nome, tipo, rotulo, resumo, desc, imagem, galeria:[{ url, titulo, ... }], altitude, atividades[ids], antigo, rev }] }
// }
// Ponto com o MESMO id de um mini-local da rede (rede.json > pontos) = conteúdo daquele marcador: nome, tipo, posição e altitude valem os da rede.
// `tipo` só define o ícone. `rotulo` = texto livre mostrado como tipo ("Praia", "Templo"); vazio, aparece o nome da categoria. Vale também para mini-local.
// `antigo` = nome da linha equivalente em map_local_fichas.pontos_turisticos (a linha continua lá, só não aparece repetida).
// Imagem principal, resumo, descrição e a lista de URLs da galeria continuam em map_local_fichas; a altitude representativa, no clima do local.
//
// GET  /api/ficha-salvar?atlas=1
// POST { action:'atlas_local',        adm_nome, adm_senha, id, dados, rev }      rev = a do registro aberto (null se novo); outra = 409
// POST { action:'atlas_ponto',        adm_nome, adm_senha, local, ponto, rev }
// POST { action:'atlas_ponto_apagar', adm_nome, adm_senha, local, id }
// POST { action:'atlas_catalogo',     adm_nome, adm_senha, tipo:'nucleos'|'atividades', lista, base:[ids vistos pela página] }
// Quem grava: chefe/ADM ou MOD do site "mapa" (a mesma conferência da rede).
const { readFile, commit } = require('./_gh');
const ST = require('./_staff');

const ARQ = 'data/mapa/atlas.json';
const MAX = 3 * 1024 * 1024;
const ID = /^[a-z0-9][a-z0-9_-]{0,59}$/;
const PROIBIDO = new Set(['constructor', 'prototype']);
const ESTACOES = ['primavera', 'verao', 'outono', 'inverno'];
const CATEGORIAS = ['panorama', 'interno', 'ponto', 'natural', 'urbana', 'sazonal', 'meteorologica', 'temporal'];
const PERIODOS = ['amanhecer', 'manha', 'tarde', 'entardecer', 'noite'];
const erro = (status, message) => Object.assign(new Error(message), { status });
const txt = (v, max) => (v == null ? '' : String(v)).replace(/\r\n?/g, '\n').trim().slice(0, max);
const num = v => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const arr = v => (Array.isArray(v) ? v : []);
const idOk = v => { const s = String(v == null ? '' : v); return ID.test(s) && !PROIBIDO.has(s) ? s : ''; };
const ids = (v, max) => [...new Set(arr(v).map(idOk).filter(Boolean))].slice(0, max);
// só endereços de imagem: https, http ou caminho do próprio site. Endereço inválido avisa (não some calado).
const url = v => {
  const s = txt(v, 1000);
  if (s && !/^(https?:\/\/|\/?sprites\/)[^\n"<>]+$/i.test(s)) throw erro(400, 'Endereço de imagem inválido: ' + s.slice(0, 80) + '. Use um link que comece com https://');
  return s;
};
// tira o que está vazio: campo sem conteúdo não ocupa espaço no arquivo nem na ficha
const enxuga = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null && !(Array.isArray(v) && !v.length) && !(typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)));

const padrao = () => ({
  versao: 1,
  nucleos: [['planicies-meridionais', 'Planícies Meridionais'], ['cadeia-ocidental', 'Cadeia Montanhosa Ocidental'], ['bacia-central', 'Bacia Hidrográfica Central'],
    ['bosques-pantanos', 'Bosques e Pântanos'], ['vulcanica-desertica', 'Região Vulcânica e Desértica'], ['florestal-oriental', 'Região Florestal Oriental'],
    ['extremo-norte', 'Extremo Norte'], ['maritima-insular', 'Região Marítima e Insular']].map(([id, nome]) => ({ id, nome, descricao: '' })),
  atividades: [['trilhas', 'Trilhas naturais', 'trilha'], ['observacao-pokemon', 'Observação Pokémon', 'binoculo'], ['fotografia', 'Contemplação e fotografia', 'camera'],
    ['flora', 'Observação da flora', 'flor'], ['pesca', 'Pesca', 'peixe'], ['agricultura', 'Atividades agrícolas', 'trigo'], ['montanhismo', 'Exploração montanhosa', 'montanha'],
    ['comercio', 'Comércio', 'loja'], ['turismo', 'Turismo', 'mala'], ['agua-doce', 'Ambientes de água doce', 'gota'], ['maritimas', 'Atividades marítimas', 'onda'],
    ['patrimonio', 'Patrimônio histórico', 'templo'], ['pesquisa', 'Pesquisa científica', 'frasco']].map(([id, nome, icone]) => ({ id, nome, icone })),
  locais: {}, pontos: {},
});

function metaImagem(m) {
  m = obj(m);
  return enxuga({
    titulo: txt(m.titulo, 200), categoria: CATEGORIAS.includes(m.categoria) ? m.categoria : '', estacao: ESTACOES.includes(m.estacao) ? m.estacao : '',
    periodo: PERIODOS.includes(m.periodo) ? m.periodo : '', condicao: txt(m.condicao, 40), ponto: idOk(m.ponto),
  });
}
function limpaLocal(d) {
  d = obj(d);
  const sazonal = {}, galeria = {};
  for (const e of ESTACOES) { const s = obj(obj(d.sazonal)[e]), r = enxuga({ titulo: txt(s.titulo, 120), texto: txt(s.texto, 5000), imagem: url(s.imagem) }); if (Object.keys(r).length) sazonal[e] = r; }
  for (const [u, m] of Object.entries(obj(d.galeria)).slice(0, 80)) { const k = txt(u, 1000), r = metaImagem(m); if (k && k !== '__proto__' && Object.keys(r).length) galeria[k] = r; }
  const menores = arr(d.menores).slice(0, 60).map(m => { m = obj(m); return enxuga({ nome: txt(m.nome, 80), tipo: txt(m.tipo, 40), texto: txt(m.texto, 300) }); }).filter(m => Object.keys(m).length);
  if (menores.some(m => !m.nome)) throw erro(400, 'Todo ponto menor precisa de um nome.');
  const min = num(d.alt_min), max = num(d.alt_max);
  if (min != null && max != null && min > max) throw erro(400, 'Na faixa de altitude, a mínima é maior que a máxima.');
  const bioma = txt(d.bioma, 60), vistos = new Set([ST.nrm(bioma)]);
  return enxuga({
    nucleo: idOk(d.nucleo), alt_min: min, alt_max: max, clima: txt(d.clima, 60), bioma,
    biomas: arr(d.biomas).map(b => txt(b, 60)).filter(b => { const k = ST.nrm(b); if (!k || vistos.has(k)) return false; vistos.add(k); return true; }).slice(0, 8),
    acesso: txt(d.acesso, 120), atividades: ids(d.atividades, 30), sazonal, galeria, menores,
  });
}
function limpaPonto(p) {
  p = obj(p);
  const id = idOk(p.id), nome = txt(p.nome, 80);
  if (!id) throw erro(400, 'Ponto de interesse com id inválido.');
  if (!nome) throw erro(400, 'O ponto de interesse precisa de um nome.');
  return enxuga({
    id, nome, tipo: idOk(p.tipo) || 'ponto', rotulo: txt(p.rotulo, 40), resumo: txt(p.resumo, 300), desc: txt(p.desc, 12000), imagem: url(p.imagem),
    galeria: arr(p.galeria).slice(0, 40).map(g => { const u = url(obj(g).url); return u ? { url: u, ...metaImagem(g) } : null; }).filter(Boolean),
    altitude: num(p.altitude), atividades: ids(p.atividades, 30), antigo: txt(p.antigo, 120),
  });
}

// Arquivo ausente = Atlas ainda vazio. Arquivo ilegível = erro (nunca grava por cima do que não conseguiu ler).
async function ler(ref) {
  const t = await readFile(ARQ, ref), p = padrao();
  if (t == null) return p;
  let d; try { d = JSON.parse(t); } catch { throw erro(500, 'O arquivo do Atlas está com erro de formato e não foi alterado.'); }
  return { ...p, ...d, nucleos: Array.isArray(d.nucleos) ? d.nucleos : p.nucleos, atividades: Array.isArray(d.atividades) ? d.atividades : p.atividades, locais: obj(d.locais), pontos: obj(d.pontos) };
}
async function obter(res) {
  const d = await ler();
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=10');
  return res.status(200).json(d);
}
async function staffDe(b) {
  const eu = await ST.verificarPlayer(b.adm_nome, b.adm_senha);
  if (!eu) throw erro(401, 'Nome ou senha incorretos.');
  if (!ST.papel(await ST.lerStaff(), eu.nome, 'mapa')) throw erro(403, 'Só a administração do mapa pode editar as fichas.');
  return eu;
}
async function gravar(msg, muda) {
  let doc = null;
  await commit(async parent => {
    doc = await ler(parent);
    muda(doc);
    doc.atualizado_em = new Date().toISOString();
    const content = JSON.stringify(doc, null, 1);
    if (Buffer.byteLength(content) > MAX) throw erro(413, 'O Atlas ficou grande demais para salvar.');
    return [{ path: ARQ, content }];
  }, msg);
  return doc;
}
// alguém salvou o mesmo registro depois que esta página o abriu: não sobrescreve
const confereRev = (atual, rev) => { if (((atual && atual.rev) || null) !== (rev || null)) throw erro(409, 'Outra pessoa salvou esta ficha depois que você a abriu. Copie o que mudou, recarregue a página e salve de novo.'); };
const novaRev = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

async function salvarLocal(b) {
  const id = idOk(b.id); if (!id) throw erro(400, 'Local inválido.');
  const eu = await staffDe(b), dados = limpaLocal(b.dados);
  return gravar(`atlas: ficha de ${id} (${eu.nome})`, doc => {
    confereRev(doc.locais[id], b.rev);
    doc.locais[id] = { ...dados, rev: novaRev() };   // fica mesmo vazia: a rev impede que uma página antiga traga os dados de volta
  });
}
async function salvarPonto(b) {
  const local = idOk(b.local); if (!local) throw erro(400, 'Local inválido.');
  const eu = await staffDe(b), p = limpaPonto(b.ponto);
  return gravar(`atlas: ponto ${p.nome} em ${local} (${eu.nome})`, doc => {
    const l = doc.pontos[local] = arr(doc.pontos[local]), i = l.findIndex(x => x.id === p.id);
    confereRev(i >= 0 ? l[i] : null, b.rev);
    const novo = { ...p, rev: novaRev() };
    if (i >= 0) l[i] = novo; else l.push(novo);
  });
}
async function apagarPonto(b) {
  const local = idOk(b.local), id = idOk(b.id);
  const eu = await staffDe(b);
  return gravar(`atlas: ponto apagado em ${local} (${eu.nome})`, doc => {
    const l = arr(doc.pontos[local]);
    if (!l.some(x => x.id === id)) throw erro(404, 'Este ponto não existe mais.');
    doc.pontos[local] = l.filter(x => x.id !== id);
    if (!doc.pontos[local].length) delete doc.pontos[local];
  });
}
async function salvarCatalogo(b) {
  const tipo = b.tipo === 'nucleos' || b.tipo === 'atividades' ? b.tipo : null;
  if (!tipo || !Array.isArray(b.lista) || b.lista.length > 200) throw erro(400, 'Lista inválida.');
  const eu = await staffDe(b), vistos = new Set(), nomes = new Set();
  const lista = b.lista.map(x => {
    const id = idOk(obj(x).id), nome = txt(obj(x).nome, 80), k = ST.nrm(nome);
    if (!id || !nome) throw erro(400, 'Todos os itens precisam de um nome.');
    if (vistos.has(id) || nomes.has(k)) throw erro(400, `"${nome}" está repetido na lista.`);
    vistos.add(id); nomes.add(k);
    return tipo === 'nucleos' ? { id, nome, descricao: txt(x.descricao, 1000) } : { id, nome, icone: idOk(x.icone) || 'estrela' };
  });
  return gravar(`atlas: ${tipo === 'nucleos' ? 'núcleos geográficos' : 'atividades'} (${eu.nome})`, doc => {
    const base = new Set(arr(b.base).map(String));
    if (doc[tipo].some(x => !base.has(x.id))) throw erro(409, 'Outra pessoa mudou esta lista. Recarregue a página e tente de novo.');
    for (const x of doc[tipo]) {
      if (vistos.has(x.id)) continue;
      const usa = r => (tipo === 'nucleos' ? r.nucleo === x.id : arr(r.atividades).includes(x.id));
      const n = Object.values(doc.locais).filter(usa).length + Object.values(doc.pontos).flat().filter(usa).length;
      if (n) throw erro(409, `"${x.nome}" não pode ser excluído: está em uso em ${n} ficha${n > 1 ? 's' : ''}.`);
    }
    doc[tipo] = lista;
  });
}
const ACOES = { atlas_local: salvarLocal, atlas_ponto: salvarPonto, atlas_ponto_apagar: apagarPonto, atlas_catalogo: salvarCatalogo };
async function acao(action, b, res) {
  try {
    const f = Object.prototype.hasOwnProperty.call(ACOES, action) && ACOES[action];
    if (!f) throw erro(400, 'Ação desconhecida.');
    return res.json({ ok: true, atlas: await f(b) });
  } catch (e) { return res.status(e.status || 500).json({ error: e.message }); }
}
module.exports = { obter, acao };
