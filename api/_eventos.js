// Eventos no GitHub, junto com as fichas (arquivo com "_" não conta como função na Vercel).
//   data/eventos/<id>.json   -> evento completo (participantes, equipes, chaves, placares, rodadas)
//   data/eventos/index.json  -> resumo de todos (lista, busca e filtros)
//
// Ligado ao /api/ficha-salvar:
//   GET  ?eventos=1                      -> índice
//   GET  ?evento=xmascup                 -> evento completo
//   POST { action:'evento_salvar',  adm_nome, adm_senha, evento, base?, novo?, de? }   (ADM) cria/edita/renomeia
//   POST { action:'evento_salvar',  token, slug, evento, base?, novo?, de?, por }      (MODERADOR liberado pelo ADM)
//   POST { action:'evento_excluir', adm_nome, adm_senha, id }                           (só ADM)
//   POST { action:'evento_obter',     evento, adm_nome+adm_senha | token+slug }   evento completo com `pk` (organizador) ou só o próprio `pk` (player), se pkVis=false
//   POST { action:'evento_inscrever', token, slug, evento, por, pokemon? }   (dono da ficha ou ADM) `pokemon` obrigatório se o evento tem pkObrig; recusado após inscAte
//   POST { action:'evento_sair',      token, slug, evento, por }   (dono da ficha ou ADM)
//   POST { action:'evento_amigo_sortear', evento, adm_nome+adm_senha | token+slug+por }   (ADM ou moderador do evento) sorteia e guarda CIFRADO; com `desfazer:true`, apaga o sorteio
//   POST { action:'evento_amigo_ver',     token, slug, evento }   (dono da ficha) devolve SÓ o par daquela ficha
//   POST { action:'evento_amigo_status',  evento, adm_nome+adm_senha | token+slug+por }   (ADM ou moderador do evento) devolve só quem já rolou
//   POST { action:'evento_amigo_lista',   evento, adm_nome+adm_senha | token+slug+por }   (ADM ou moderador do evento) devolve TODOS os pares e presentes
//
// Permissões:
//  - ADM: nome + senha conferidos em admin_login. Edita qualquer evento, define `mods` e exclui.
//  - Moderador: player listado em config.evento_organizadores. Cria eventos (vira o `criador`) e
//    edita apenas os que criou ou em que o ADM o colocou em `mods`. Não exclui nem altera `mods`.
//  - Player: token da ficha conferido pelo Supabase. Dados do participante vêm SEMPRE da ficha no GitHub.
const crypto = require('crypto');
const { readFile, listDir, commit } = require('./_gh');

const DIR = 'data/eventos/';
const IDX = DIR + 'index.json';
const ID = /^(?!index$)[a-z0-9][a-z0-9_-]{0,59}$/;   // eventos de rolagens usam o slug (com hífen) como id
const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;
const FORMATOS = ['single', 'rr', 'pontos', 'sorteio', 'liga', 'gincana', 'amigo', 'rolagens'];
const STATUS = ['rascunho', 'inscricao', 'andamento', 'fim'];
const AMIGO = 'data/amigo/';   // sorteio do amigo secreto, cifrado (nunca em texto puro)

// Migração única: a pasta se chamava data/torneios. Se data/eventos ainda não existe, move tudo num só commit.
let migrado = false;
async function migrar() {
  if (migrado) return;
  if ((await readFile(IDX)) == null) await commit(async parent => {
    if ((await readFile(IDX, parent)) != null) return [];
    const ch = [];
    for (const f of await listDir('data/torneios', parent)) {
      const txt = await readFile(f.path, parent);
      if (txt != null) ch.push({ path: DIR + f.name, content: txt }, { path: f.path, content: null });
    }
    return ch;
  }, 'eventos: mover data/torneios para data/eventos');
  migrado = true;
}

const err = (status, msg, code) => Object.assign(new Error(msg), { status, code });
const parse = t => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
const parseIdx = t => { const j = parse(t); return Array.isArray(j) ? j : []; };
const S = (v, n) => String(v ?? '').slice(0, n);
const I = (v, a, b, d) => { const x = Math.floor(Number(v)); return Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : d; };
const num = v => { const x = Number(String(v ?? '').replace(/\./g, '').replace(',', '.')); return Number.isFinite(x) ? x : 0; };

// ---------- sanitização (nada que vem do navegador é gravado sem passar por aqui) ----------
// ---------- eventos de rolagens: antes moravam na tabela `eventos` do Supabase ----------
const CAMPOS_ROL = ['tipo', 'bioma', 'adicionais', 'lock_bioma', 'lock_adicionais', 'dado_lados', 'dado_motivo', 'lock_dado', 'lock_motivo',
  'qtd_modo', 'qtd_valor', 'qtd_max', 'modificador_dados', 'berry_extra', 'pool_modo', 'pool_custom', 'pool_pools', 'pool_itens',
  'pool_titulo', 'pool_obs', 'desc_meses', 'cor', 'emoji', 'tags'];
function cleanRol(r) {
  const o = {};
  if (r && typeof r === 'object') for (const k of CAMPOS_ROL.concat('encerrado')) if (r[k] !== undefined && r[k] !== null) o[k] = r[k];
  if (JSON.stringify(o).length > 1500000) throw err(413, 'Configuração de rolagens grande demais.');
  return o;
}
const ROL_OK = DIR + '_rolagens.json';   // marca de que a cópia única já foi feita
let rolMigrado = false;
// Copia (uma vez) os eventos com slug da tabela `eventos` para cá. A tabela NÃO é alterada.
async function migrarRolagens() {
  if (rolMigrado) return true;
  if ((await readFile(ROL_OK)) != null) return (rolMigrado = true);
  const IU = process.env.INDEX_SUPA_URL, IK = process.env.INDEX_SUPA_KEY;
  if (!IU || !IK) return false;
  const r = await fetch(`${IU}/rest/v1/eventos?slug=not.is.null&select=*`, { headers: { apikey: IK, Authorization: 'Bearer ' + IK } });
  const rows = r.ok ? await r.json().catch(() => null) : null;
  if (!Array.isArray(rows) || !rows.length) return false;   // sem resposta (ou RLS): tenta de novo na próxima
  const hoje = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
  await commit(async parent => {
    if ((await readFile(ROL_OK, parent)) != null) return [];
    const idx = parseIdx(await readFile(IDX, parent)), ch = [], copiados = [];
    for (const e of rows) {
      const id = String(e.slug || '');
      if (!ID.test(id) || idx.some(x => x.id === id)) continue;
      const rol = {}; for (const k of CAMPOS_ROL) if (e[k] !== undefined && e[k] !== null) rol[k] = e[k];
      const fim = String(e.data_fim || '').slice(0, 10), ini = String(e.data_inicio || '').slice(0, 10);
      const t = limpar({ nome: e.nome, formato: 'rolagens', status: !e.ativo ? 'rascunho' : fim && fim < hoje ? 'fim' : 'andamento',
        desc: e.descricao, jog: e.jogabilidade, img: e.imagem, data: ini ? ini + 'T00:00' : '', fim: fim ? fim + 'T23:59' : '', rol }, id, Date.now(), null, false, null);
      if (e.imagem && !t.img) t.img = S(e.imagem, 500);   // capa em caminho relativo
      idx.push(resumo(t)); copiados.push(id);
      ch.push({ path: DIR + id + '.json', content: JSON.stringify(t) });
    }
    ch.push({ path: IDX, content: JSON.stringify(idx) }, { path: ROL_OK, content: JSON.stringify({ at: Date.now(), ids: copiados }) });
    return ch;
  }, 'eventos: copiar eventos de rolagens do Supabase');
  return (rolMigrado = true);
}

// Pokémon escolhido na inscrição (só quando o evento exige: t.pkObrig)
function cleanPk(x) {
  if (!x || typeof x !== 'object') return undefined;
  const nome = S(x.nome, 60).trim();
  if (!nome) return undefined;
  const o = { nome };
  const ap = S(x.apelido, 60).trim(); if (ap) o.apelido = ap;
  if (/^(https?:\/\/|\/)/i.test(x.foto || '')) o.foto = S(x.foto, 500);
  const lvl = S(x.lvl, 10).trim(); if (lvl) o.lvl = lvl;
  const tipos = (Array.isArray(x.tipos) ? x.tipos : []).slice(0, 2).map(v => S(v, 20).trim()).filter(Boolean);
  if (tipos.length) o.tipos = tipos;
  if (x.shiny) o.shiny = true;
  return o;
}
function cleanPart(p) {
  if (!p || typeof p !== 'object' || !p.id) return null;
  const o = {
    id: S(p.id, 80), pid: p.pid == null ? undefined : S(p.pid, 40), nome: S(p.nome, 80),
    foto: /^https?:\/\//i.test(p.foto || '') ? S(p.foto, 500) : '',
    cor: /^#[0-9a-f]{3,8}$/i.test(p.cor || '') ? p.cor : '',
    ranking: Number(p.ranking) || 0, player: S(p.player, 60),
  };
  const pk = cleanPk(p.pk); if (pk) o.pk = pk;
  return o;
}
// prazo de inscrições: o campo vem de <input datetime-local> (sem fuso) → vale o horário de Brasília (UTC-3, sem horário de verão)
// foto do inscrito = miniatura ATUAL da ficha (a gravada no evento é a do dia da inscrição). Cache curto p/ poupar o GitHub
const fotoCache = new Map();
async function fotoAtual(p) {
  if (!p || !SLUG.test(p.id || '')) return p;
  let c = fotoCache.get(p.id);
  if (!c || Date.now() - c.em > 60000) {
    try {
      const f = parse(await readFile(`data/fichas/${p.id}.json`));
      c = { em: Date.now(), foto: (f && (f.thumb || f.foto)) || '' };
      fotoCache.set(p.id, c);
    } catch (e) { return p; }   // falhou a leitura: fica a foto gravada
  }
  return /^https?:\/\//i.test(c.foto) ? { ...p, foto: c.foto } : p;
}
async function comFotos(t) {
  if (!t || !Array.isArray(t.part)) return t;
  const part = [];
  for (let i = 0; i < t.part.length; i += 10) part.push(...await Promise.all(t.part.slice(i, i + 10).map(fotoAtual)));
  return { ...t, part };
}
function prazoVencido(t) {
  const s = t && t.inscAte; if (!s) return false;
  const ms = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + '-03:00');
  return Number.isFinite(ms) && ms <= Date.now();
}
// pk de quem não é organizador: só aparece se o evento libera (pkVis) ou se é o próprio player
function publico(t, pid) {
  if (!t || t.pkVis || !Array.isArray(t.part) || !t.part.some(p => p.pk)) return t;
  return { ...t, part: t.part.map(p => {
    if (!p.pk || (pid != null && String(p.pid) === String(pid))) return p;
    const { pk, ...resto } = p; return resto;
  }) };
}
const sc = v => (v === null || v === undefined || v === '') ? null : I(v, 0, 999, null);
const cm = m => ({ a: m && m.a ? S(m.a, 80) : null, b: m && m.b ? S(m.b, 80) : null, sa: sc(m && m.sa), sb: sc(m && m.sb) });
const cleanEq = e => (e && typeof e === 'object' && e.id) ? {
  id: S(e.id, 40), nome: S(e.nome, 60) || S(e.id, 40),
  membros: (Array.isArray(e.membros) ? e.membros : []).slice(0, 256).map(x => S(x, 80)),
} : null;
const cleanRod = (r, i) => {
  const pts = {};
  if (r && r.pts && typeof r.pts === 'object')
    for (const k of Object.keys(r.pts).slice(0, 300)) { const v = Number(r.pts[k]); if (Number.isFinite(v)) pts[S(k, 80)] = Math.max(-1e9, Math.min(1e9, v)); }
  const o = { nome: S(r && r.nome, 60) || 'Rodada ' + (i + 1), pts };
  // gincana: cada prova tem descrição, modo (colocação | livre), tabela de pontos por colocação e as colocações lançadas
  if (r && (r.modo || r.tab || r.plac || r.desc)) {
    o.desc = S(r.desc, 300);
    o.modo = r.modo === 'livre' ? 'livre' : 'colocacao';
    o.tab = (Array.isArray(r.tab) ? r.tab : []).slice(0, 64).map(Number).filter(Number.isFinite).map(v => Math.max(-1e6, Math.min(1e6, v)));
    o.base = Number.isFinite(Number(r.base)) ? Math.max(-1e6, Math.min(1e6, Number(r.base))) : 0;
    const plac = {};
    if (r.plac && typeof r.plac === 'object') for (const k of Object.keys(r.plac).slice(0, 300)) { const v = Math.floor(Number(r.plac[k])); if (v >= 1 && v <= 999) plac[S(k, 80)] = v; }
    o.plac = plac;
  }
  return o;
};

const mesmosPart = (a, b) => { const x = (a || []).map(p => p.id).sort(), y = (b || []).map(p => p.id).sort(); return x.length === y.length && x.every((v, i) => v === y[i]); };
// participantes editados depois do sorteio: mexe só no necessário, sem sortear tudo de novo
function ajustaPares(par, ids) {
  const p = { ...par }, fica = new Set(ids);
  for (const fora of Object.keys(p).filter(x => !fica.has(x))) {
    const quemDava = Object.keys(p).find(x => p[x] === fora), recebia = p[fora];
    delete p[fora];
    if (quemDava && quemDava !== fora) p[quemDava] = recebia;   // quem tirou o removido herda o amigo dele
  }
  for (const x of Object.keys(p)) if (p[x] === x) delete p[x];   // sobrou sozinho: volta a ser encaixado
  const novos = ids.filter(x => !p[x]);
  if (!Object.keys(p).length) novos.forEach((x, i) => { p[x] = novos[(i + 1) % novos.length]; });
  else for (const x of novos) {
    const chaves = Object.keys(p), a = chaves[crypto.randomInt(chaves.length)];
    p[x] = p[a]; p[a] = x;
  }
  return p;
}
// cur = versão atual gravada (ou null); podeMods = só o ADM altera a lista de moderadores do evento
function limpar(t, id, at, cur, podeMods, criadorNovo) {
  let formato = FORMATOS.includes(t.formato) ? t.formato : 'single';
  if (cur && cur.formato === 'amigo') formato = 'amigo';            // amigo secreto: tipo definido na criação, não muda
  else if (cur && formato === 'amigo') formato = cur.formato;       // e um evento existente não vira amigo secreto
  const arr = Array.isArray(t.m) ? t.m : [];
  const m = formato === 'rr'
    ? arr.slice(0, 4000).map(cm)
    : formato === 'single' || formato === 'liga'
      ? arr.slice(0, 10).map(r => (Array.isArray(r) ? r : []).slice(0, 128).map(cm))
      : [];
  const nEq = formato === 'amigo' ? 0 : I(t.nEquipes, 0, 64, 0);
  const o = {
    id, nome: S(t.nome, 80).trim() || id, formato,
    status: STATUS.includes(t.status) ? t.status : 'inscricao',
    seed: ['ranking', 'aleatorio', 'ordem'].includes(t.seed) ? t.seed : 'ranking',
    jog: S(t.jog, 20000).trim(),
    desc: S(t.desc, 10000), img: /^https?:\/\//.test(t.img) ? S(t.img, 500) : /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(t.img) && t.img.length <= 300000 ? t.img : '', data: S(t.data, 32), fim: S(t.fim, 32),
    vagas: I(t.vagas, 0, 256, 0), porPlayer: I(t.porPlayer, 1, 10, 1),
    md: [1, 3, 5].includes(+t.md) ? +t.md : 1, aberta: !!t.aberta,
    part: (Array.isArray(t.part) ? t.part : []).slice(0, 256).map(cleanPart).filter(Boolean),
    m, champ: t.champ ? S(t.champ, 80) : null, at,
    pkObrig: !!t.pkObrig, pkVis: !!t.pkVis, pkEsp: S(t.pkEsp, 300).trim(), inscAte: S(t.inscAte, 32),
    ambrosia: !!t.ambrosia,   // vinculado à Ambrosia Academy: aparece na aba Eventos do portal de quem está inscrito
  };
  // quem edita pode receber o evento sem os `pk` (pkVis falso); o que já está gravado nunca se perde por isso
  if (cur && Array.isArray(cur.part)) {
    const antes = new Map(cur.part.filter(p => p && p.pk).map(p => [p.id, p.pk]));
    o.part.forEach(p => { if (!p.pk && antes.has(p.id)) p.pk = antes.get(p.id); });
  }
  if (nEq >= 2) {
    o.nEquipes = nEq;
    o.eq = (Array.isArray(t.eq) ? t.eq : []).slice(0, 64).map(cleanEq).filter(Boolean);
    if (formato !== 'sorteio') o.seedEq = t.seedEq === 'ranking' ? 'ranking' : 'aleatorio';
  }
  if (formato === 'rr' || formato === 'liga') { o.pv = I(t.pv, -99, 99, 3); o.pe = I(t.pe, -99, 99, 1); o.pd = I(t.pd, -99, 99, 0); }   // pontos por vitória / empate / derrota
  if (formato === 'liga') {
    // liga: partidas lançadas ao longo da temporada (a x b, placar) + fase (liga | playoffs); os playoffs ficam em `m`
    o.fase = t.fase === 'playoffs' ? 'playoffs' : 'liga';
    o.jogos = (Array.isArray(t.jogos) ? t.jogos : []).slice(0, 5000).map(j => ({ id: S(j && j.id, 24), ...cm(j), at: I(j && j.at, 0, 9e15, 0) })).filter(j => j.id && j.a && j.b);   // sa/sb nulos = partida criada, ainda sem resultado
  }
  if (formato === 'pontos' || formato === 'gincana') o.rod = (Array.isArray(t.rod) ? t.rod : []).slice(0, 200).map(cleanRod);
  if (formato === 'rolagens') { o.rol = cleanRol(t.rol); o.aberta = false; if (o.status === 'inscricao') o.status = 'andamento'; }
  // contador automático: itens que valem pontos (regras) e quantidade de cada um por competidor (cont)
  if (formato === 'pontos') {
    const num = v => Number.isFinite(Number(v)) ? Math.max(-1e6, Math.min(1e6, Number(v))) : 0;
    o.regras = (Array.isArray(t.regras) ? t.regras : []).slice(0, 100).map(r => ({ id: S(r && r.id, 40), nome: S(r && r.nome, 60), pts: num(r && r.pts) })).filter(r => r.id && r.nome);
    const cont = {};
    if (t.cont && typeof t.cont === 'object') for (const pid of Object.keys(t.cont).slice(0, 300)) {
      const q = {};
      for (const rid of Object.keys(t.cont[pid] || {}).slice(0, 100)) q[S(rid, 40)] = num(t.cont[pid][rid]);
      cont[S(pid, 80)] = q;
    }
    o.cont = cont;
  }
  // criador (quem criou) fica fixo; mods só o ADM altera
  const criador = cur && cur.criador != null ? cur.criador : criadorNovo;
  if (criador != null) o.criador = S(criador, 40);
  const mods = podeMods && Array.isArray(t.mods) ? t.mods : (cur && cur.mods) || [];
  if (mods.length) o.mods = mods.slice(0, 50).map(x => S(x, 40));
  // amigo secreto: `amigoSorteio` vem sempre da versão gravada (o navegador não forja)
  if (formato === 'amigo' && cur && cur.amigoSorteio) { o.amigoSorteio = cur.amigoSorteio; o.aberta = false; if (o.status === 'inscricao' || o.status === 'rascunho') o.status = 'andamento'; }   // sorteado: não reabre
  // lista do rolador de presentes do amigo secreto
  if (formato === 'amigo') o.presentes = (Array.isArray(t.presentes) ? t.presentes : (cur && cur.presentes) || []).slice(0, 300).map(x => S(x, 100).trim()).filter(Boolean);
  return o;
}
function resumo(t) {
  const c = (t.part || []).find(p => p.id === t.champ) || (t.eq || []).find(e => e.id === t.champ);
  return {
    id: t.id, nome: t.nome, formato: t.formato, nEquipes: t.nEquipes || undefined, status: t.status,
    desc: t.desc.slice(0, 200), data: t.data, fim: t.fim || '', inscAte: t.inscAte || '', vagas: t.vagas, aberta: t.aberta,
    nPart: t.part.length, avs: t.part.slice(0, 4).map(p => ({ nome: p.nome, foto: p.foto, cor: p.cor })),
    champ: t.champ, champNome: c ? c.nome : '', ambrosia: t.ambrosia || undefined,
    nomes: t.part.map(p => p.nome + ' ' + p.player).join(' ').slice(0, 3000), at: t.at,
    rol: t.rol ? { tipo: t.rol.tipo, cor: t.rol.cor, emoji: t.rol.emoji, tags: t.rol.tags, pool_modo: t.rol.pool_modo, encerrado: t.rol.encerrado } : undefined,
  };
}
const gravar = (idx, t) => {
  const novo = idx.filter(x => x.id !== t.id); novo.push(resumo(t));
  return { path: IDX, content: JSON.stringify(novo.sort((a, b) => (b.at || 0) - (a.at || 0))) };
};

// ---------- ADM (mesma conferência do 'atribuir') ----------
async function admOk(b) {
  const { adm_nome, adm_senha } = b;
  if (!adm_nome || !adm_senha) throw err(401, 'Informe o nome e a senha do organizador.');
  const IU = process.env.INDEX_SUPA_URL, IK = process.env.INDEX_SUPA_KEY;
  if (!IU || !IK) throw err(500, 'Servidor sem configuração (INDEX_SUPA_URL ou INDEX_SUPA_KEY).');
  const a = await fetch(`${IU}/rest/v1/rpc/admin_login`, {
    method: 'POST', headers: { apikey: IK, Authorization: 'Bearer ' + IK, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_nome: adm_nome, p_senha: adm_senha }),
  });
  let adm = a.ok ? await a.json().catch(() => null) : null; adm = Array.isArray(adm) ? adm[0] : adm;
  if (!adm || !adm.nome) throw err(403, 'Nome ou senha de organizador incorretos.');
  return adm;
}

// ---------- Token da ficha (dono da ficha ou ADM) ----------
async function donoDoToken(b, sbRpc) {
  const { token, slug } = b;
  if (!token || typeof token !== 'string') throw err(401, 'Sessão ausente. Entre no site novamente.');
  if (!SLUG.test(slug || '')) throw err(400, 'Ficha inválida.');
  const f = parse(await readFile(`data/fichas/${slug}.json`));
  if (!f) throw err(404, 'Ficha não encontrada.');
  await sbRpc('ficha_salvar', { p_token: token, p_slug: slug, p_nome: f.nome, p_foto: f.foto ?? null, p_banner: f.banner ?? null, p_d: f.d || {} });
  return f;
}
async function fichaDoToken(b, sbRpc) {
  if (!ID.test(String(b.evento || ''))) throw err(400, 'Evento inválido.');
  return donoDoToken(b, sbRpc);
}

// ---------- ADM (nome+senha) OU moderador liberado em config.evento_organizadores ----------
// devolve { adm:true } ou { adm:false, pid } para o moderador
async function ehModerador(pid) {
  if (pid == null || pid === 'admin') return false;
  const IU = process.env.INDEX_SUPA_URL, IK = process.env.INDEX_SUPA_KEY;
  if (!IU || !IK) throw err(500, 'Servidor sem configuração (INDEX_SUPA_URL ou INDEX_SUPA_KEY).');
  // evento_organizadores; enquanto ela não existir, vale a chave antiga
  let v;
  for (const chave of ['evento_organizadores', 'torneio_organizadores']) {
    const r = await fetch(`${IU}/rest/v1/config?chave=eq.${chave}&select=valor`, { headers: { apikey: IK, Authorization: 'Bearer ' + IK } });
    const j = r.ok ? await r.json().catch(() => []) : [];
    if (j && j[0]) { v = j[0].valor; break; }
  }
  if (typeof v === 'string') v = parse(v);
  const L = Array.isArray(v) ? v : [];
  return L.some(o => o && String(o.id) === String(pid));
}
async function orgOk(b, sbRpc) {
  if (b.adm_nome || b.adm_senha) { const a = await admOk(b); return { adm: true, nome: a.nome }; }
  const f = await donoDoToken(b, sbRpc);
  const pid = f.player_id;
  if (!(await ehModerador(pid))) throw err(403, 'Você não tem permissão de organizador.');
  return { adm: false, pid: String(pid), nome: b.por || (f.d && f.d.player) || '' };
}

// ---------- leitura ----------
async function lista(res) {
  await migrar();
  const ok = await migrarRolagens().catch(e => (console.error('[rolagens]', e), false));
  if (ok) res.setHeader('X-Rolagens-Migradas', '1');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(200).send((await readFile(IDX)) || '[]');
}
// amigo secreto: passou o "Inscrições até", sorteia sozinho na primeira vez que alguém abre o evento
const deveSortear = t => !!t && t.formato === 'amigo' && !t.amigoSorteio && t.status === 'inscricao' && prazoVencido(t) && (t.part || []).length >= 2;
async function autoSortear(id) {
  const atual = parse(await readFile(DIR + id + '.json'));
  if (!deveSortear(atual)) return;
  try {
    await commit(async parent => {
      const t = parse(await readFile(DIR + id + '.json', parent));
      if (!deveSortear(t)) throw err(409, 'Sorteio já feito.');   // outra pessoa chegou primeiro
      const at = Date.now(), par = pares(t.part);
      t.amigoSorteio = { at, n: t.part.length }; t.status = 'andamento'; t.aberta = false; t.at = at;
      return [
        { path: AMIGO + id + '.json', content: cifra({ at, ids: t.part.map(p => p.id).sort(), par }) },
        { path: DIR + id + '.json', content: JSON.stringify(t) },
        gravar(parseIdx(await readFile(IDX, parent)), t),
      ];
    }, `evento: amigo secreto automático ${id}`);
  } catch (e) { console.error('amigo secreto automático', id, e.message); }   // a leitura do evento segue mesmo se falhar
}
async function obter(id, res) {
  await migrar();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  id = String(id || '');
  if (!ID.test(id)) return res.status(400).json({ error: 'Evento inválido.' });
  await autoSortear(id);
  const txt = await readFile(DIR + id + '.json');
  if (txt == null) return res.status(404).json({ error: 'Evento não encontrado.' });
  // GET é anônimo: com pkVis falso o Pokémon dos inscritos não sai daqui (organizadores e o próprio player usam 'evento_obter')
  const t = parse(txt);
  if (!t) return res.status(200).send(txt);
  return res.status(200).send(JSON.stringify(publico(await comFotos(t), null)));
}
// POST { action:'evento_obter', evento, adm_nome+adm_senha | token+slug }
// organizador do evento (ADM, criador ou `mods`) recebe tudo; o player recebe só o próprio pk quando pkVis é falso
async function obterAuth(b, res, sbRpc) {
  const id = String(b.evento || '');
  if (!ID.test(id)) throw err(400, 'Evento inválido.');
  const t = parse(await readFile(DIR + id + '.json'));
  if (!t) throw err(404, 'Evento não encontrado.');
  let org = false, pid = null;
  if (b.adm_nome || b.adm_senha) { await admOk(b); org = true; }
  else {
    const f = await donoDoToken(b, sbRpc);
    pid = f.player_id;
    if (await ehModerador(pid)) org = String(t.criador) === String(pid) || (t.mods || []).map(String).includes(String(pid));
  }
  if (t.status === 'rascunho' && !org) throw err(404, 'Evento não encontrado.');
  const atual = await comFotos(t);
  return res.json(org ? atual : publico(atual, pid));
}

// ---------- ADM / moderador: criar / editar / renomear ----------
async function salvar(b, res, sbRpc) {
  const org = await orgOk(b, sbRpc);
  const t0 = b.evento && typeof b.evento === 'object' ? b.evento : {};
  const id = String(t0.id || ''), de = b.de ? String(b.de) : null;
  if (!ID.test(id) || (de && !ID.test(de))) throw err(400, 'Id de evento inválido.');
  let fin = id;
  await commit(async parent => {
    const idx = parseIdx(await readFile(IDX, parent));
    const origem = b.novo ? null : (de || id);
    const cur = origem ? parse(await readFile(DIR + origem + '.json', parent)) : null;
    if (!b.novo && !cur) throw err(404, 'Evento não encontrado.');
    if (cur && b.base != null && String(cur.at) !== String(b.base))
      throw err(409, 'Este evento foi alterado por outra pessoa (por exemplo, uma inscrição). Recarregue e tente de novo.', 'conflito');
    // moderador só edita o que criou ou o que o ADM atribuiu a ele
    if (cur && !org.adm && String(cur.criador) !== org.pid && !(cur.mods || []).map(String).includes(org.pid))
      throw err(403, 'Você não tem permissão para editar este evento.');
    fin = id;
    // clique repetido em "Criar": o mesmo nome criado há menos de 30 s não vira um segundo evento
    if (b.novo && idx.some(x => x.nome === S(t0.nome, 80).trim() && Date.now() - x.at < 30000))
      throw err(409, 'Este evento acabou de ser criado. Recarregue a página.');
    if (!cur || fin !== cur.id) { let n = 2; while (idx.some(x => x.id === fin && x.id !== (cur && cur.id))) fin = id + n++; }
    const t = limpar(t0, fin, Date.now(), cur, org.adm, org.adm ? null : org.pid);
    let sorteioNovo = null;   // organizador mudou os participantes depois do sorteio
    if (cur && cur.amigoSorteio && !mesmosPart(cur.part, t.part)) {
      if (t.part.length < 2) throw err(409, 'O amigo secreto precisa de pelo menos 2 participantes.');
      const s = decifra(await readFile(AMIGO + cur.id + '.json', parent));
      if (!s || !s.par) throw err(409, 'Sorteio indisponível: não dá para editar os participantes.');
      const ids = t.part.map(p => p.id).sort();
      s.par = ajustaPares(s.par, ids); s.ids = ids;
      if (s.pres) for (const x of Object.keys(s.pres)) if (!ids.includes(x)) delete s.pres[x];
      sorteioNovo = cifra(s);
      t.amigoSorteio = { ...t.amigoSorteio, n: ids.length };
    }
    const ch = [{ path: DIR + fin + '.json', content: JSON.stringify(t) }];
    if (cur && cur.id !== fin) { ch.push({ path: DIR + cur.id + '.json', content: null }); idx.splice(0, idx.length, ...idx.filter(x => x.id !== cur.id)); }
    if (cur && cur.id !== fin) {   // renomeou: leva o sorteio cifrado junto
      const a = await readFile(AMIGO + cur.id + '.json', parent);
      if (a != null) ch.push({ path: AMIGO + fin + '.json', content: sorteioNovo || a }, { path: AMIGO + cur.id + '.json', content: null });
    } else if (sorteioNovo) ch.push({ path: AMIGO + fin + '.json', content: sorteioNovo });
    ch.push(gravar(idx, t));
    b._saida = t;
    return ch;
  }, `evento: ${b.novo ? 'criar' : 'salvar'} ${id}`);
  return res.json({ ok: true, id: fin, at: b._saida.at, criador: b._saida.criador, mods: b._saida.mods || [] });
}

// exclusão: só ADM (nome+senha)
async function excluir(b, res) {
  await admOk(b);
  const id = String(b.id || '');
  if (!ID.test(id)) throw err(400, 'Evento inválido.');
  await commit(async parent => {
    const idx = parseIdx(await readFile(IDX, parent)).filter(x => x.id !== id);
    const ch = [{ path: DIR + id + '.json', content: null }, { path: IDX, content: JSON.stringify(idx) }];
    if ((await readFile(AMIGO + id + '.json', parent)) != null) ch.push({ path: AMIGO + id + '.json', content: null });
    return ch;
  }, `evento: excluir ${id}`);
  return res.json({ ok: true });
}

// ---------- Player: inscrever / sair ----------
async function inscrever(b, res, sbRpc) {
  const f = await fichaDoToken(b, sbRpc);
  if (f.d && f.d.desativada) throw err(400, 'Esta ficha está desativada.');
  const id = String(b.evento);
  let saida = null;
  await commit(async parent => {
    const t = parse(await readFile(DIR + id + '.json', parent));
    if (!t) throw err(404, 'Evento não encontrado.');
    saida = t;
    if (t.status === 'rascunho') throw err(404, 'Evento não encontrado.');   // rascunho é invisível para players
    if (t.part.some(p => p.id === f.slug)) return [];
    if (t.amigoSorteio) throw err(409, 'O sorteio do amigo secreto já foi feito: não dá mais para entrar.');
    if (t.status !== 'inscricao') throw err(409, 'As inscrições deste evento já foram encerradas.');
    if (!t.aberta) throw err(403, 'As inscrições deste evento estão fechadas.');
    if (prazoVencido(t)) throw err(409, 'O prazo de inscrições deste evento terminou.');
    if (t.vagas && t.part.length >= t.vagas) throw err(409, 'Evento cheio.');
    const pk = t.pkObrig ? cleanPk(b.pokemon) : undefined;
    if (t.pkObrig && !pk) throw err(400, 'Escolha o Pokémon para se inscrever neste evento.');
    const pid = f.player_id;
    if (pid != null && pid !== 'admin' && t.part.filter(p => String(p.pid) === String(pid)).length >= (t.porPlayer || 1))
      throw err(409, `Você já inscreveu o limite de ${t.porPlayer || 1} personagem(ns) neste evento.`);
    const d = f.d || {};
    t.part.push(cleanPart({ id: f.slug, pid, nome: f.nome, foto: f.thumb || f.foto || '', cor: d.cor_pri, ranking: num(d.pts_ranking), player: d.player, pk }));
    t.at = Date.now();
    return [{ path: DIR + id + '.json', content: JSON.stringify(t) }, gravar(parseIdx(await readFile(IDX, parent)), t)];
  }, `evento: inscrever ${f.slug} em ${id}`);
  return res.json({ ok: true, evento: publico(saida, f.player_id) });
}
async function sair(b, res, sbRpc) {
  const f = await fichaDoToken(b, sbRpc);
  const id = String(b.evento);
  let saida = null;
  await commit(async parent => {
    const t = parse(await readFile(DIR + id + '.json', parent));
    if (!t) throw err(404, 'Evento não encontrado.');
    saida = t;
    if (!t.part.some(p => p.id === f.slug)) return [];
    if (t.amigoSorteio) throw err(409, 'O sorteio do amigo secreto já foi feito: não dá mais para sair.');
    if (t.status !== 'inscricao') throw err(409, 'O evento já começou. Fale com a organização para sair.');
    if (prazoVencido(t)) throw err(409, 'O prazo de inscrições terminou. Fale com a organização para sair.');
    t.part = t.part.filter(p => p.id !== f.slug); t.at = Date.now();
    return [{ path: DIR + id + '.json', content: JSON.stringify(t) }, gravar(parseIdx(await readFile(IDX, parent)), t)];
  }, `evento: sair ${f.slug} de ${id}`);
  return res.json({ ok: true, evento: publico(saida, f.player_id) });
}

// ---------- Amigo secreto ----------
// O sorteio é feito AQUI e gravado cifrado (AES-256-GCM) em data/amigo/<id>.json; o repositório pode ser público.
// O evento público guarda só `amigo:true` e `amigoSorteio:{at,n}`. A chave é a variável de ambiente AMIGO_KEY (Vercel).
const chaveAmigo = () => {
  const k = process.env.AMIGO_KEY;
  if (!k || k.length < 16) throw err(500, 'Servidor sem AMIGO_KEY (variável de ambiente com 16+ caracteres) para guardar o amigo secreto.');
  return crypto.createHash('sha256').update(k).digest();
};
function cifra(obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', chaveAmigo(), iv);
  const d = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), d: d.toString('base64') });
}
function decifra(txt) {
  const j = parse(txt); if (!j || !j.d) return null;
  const key = chaveAmigo();
  try {
    const dc = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(j.iv, 'base64'));
    dc.setAuthTag(Buffer.from(j.tag, 'base64'));
    return parse(Buffer.concat([dc.update(Buffer.from(j.d, 'base64')), dc.final()]).toString('utf8'));
  } catch { return null; }
}
// { idDoQueDa: idDoQueRecebe }. Ninguém tira a si mesmo; evita personagens do mesmo player (se for impossível, relaxa).
function pares(part) {
  const chave = p => (p.pid == null || p.pid === '') ? 'x:' + p.id : String(p.pid);
  const emb = a => { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  for (const forte of [true, false])
    for (let k = 0; k < 3000; k++) {
      const r = emb([...part]);
      if (part.every((p, i) => p.id !== r[i].id && (!forte || chave(p) !== chave(r[i])))) return Object.fromEntries(part.map((p, i) => [p.id, r[i].id]));
    }
  const r = emb([...part]);   // último recurso: um anel (cada um dá para o próximo)
  return Object.fromEntries(r.map((p, i) => [p.id, r[(i + 1) % r.length].id]));
}
async function sortearAmigo(b, res, sbRpc) {
  const org = await orgOk(b, sbRpc);
  const id = String(b.evento || '');
  if (!ID.test(id)) throw err(400, 'Evento inválido.');
  chaveAmigo();   // falha cedo se faltar a chave
  let saida = null;
  await commit(async parent => {
    const t = parse(await readFile(DIR + id + '.json', parent));
    if (!t) throw err(404, 'Evento não encontrado.');
    if (!org.adm && String(t.criador) !== org.pid && !(t.mods || []).map(String).includes(org.pid))
      throw err(403, 'Você não tem permissão para editar este evento.');
    if (t.formato !== 'amigo') throw err(409, 'Este evento não é um amigo secreto.');
    if (b.trocar) {   // troca entre si quem duas fichas tiraram; o resto do sorteio e os presentes ficam como estão
      const [x, y] = Array.isArray(b.trocar) ? b.trocar.map(String) : [];
      if (!t.amigoSorteio || t.status !== 'andamento') throw err(409, 'Só dá para trocar pares de um sorteio em andamento.');
      const s = decifra(await readFile(AMIGO + id + '.json', parent));
      if (!s || !s.par) throw err(409, 'Sorteio indisponível.');
      if (x === y || !Object.hasOwn(s.par, x) || !Object.hasOwn(s.par, y)) throw err(400, 'Escolha dois participantes diferentes.');
      if (s.par[x] === y || s.par[y] === x) throw err(409, 'Essa troca faria alguém tirar a si mesmo.');
      [s.par[x], s.par[y]] = [s.par[y], s.par[x]];
      t.at = Date.now(); saida = t;
      return [
        { path: AMIGO + id + '.json', content: cifra(s) },
        { path: DIR + id + '.json', content: JSON.stringify(t) },
        gravar(parseIdx(await readFile(IDX, parent)), t),
      ];
    }
    if (b.desfazer) {   // apaga o sorteio (pares e presentes rolados) e reabre as inscrições
      if (!t.amigoSorteio) throw err(409, 'Não há sorteio para desfazer.');
      if (t.status !== 'andamento') throw err(409, 'Só dá para desfazer o sorteio de um evento em andamento.');
      delete t.amigoSorteio; t.status = 'inscricao'; t.aberta = true; t.at = Date.now();
      if (prazoVencido(t)) t.inscAte = '';   // prazo vencido faria o sorteio automático rodar de novo na hora
      saida = t;
      return [
        { path: AMIGO + id + '.json', content: null },
        { path: DIR + id + '.json', content: JSON.stringify(t) },
        gravar(parseIdx(await readFile(IDX, parent)), t),
      ];
    }
    if (t.amigoSorteio) throw err(409, 'O sorteio já foi feito e não pode ser refeito.');
    if (t.status !== 'inscricao') throw err(409, 'Publique o evento e deixe-o em inscrição para sortear.');
    if (t.part.length < 2) throw err(409, 'Precisa de pelo menos 2 participantes para sortear.');
    const at = Date.now();
    const par = pares(t.part);
    t.amigoSorteio = { at, n: t.part.length }; t.status = 'andamento'; t.aberta = false; t.at = at;   // sorteio feito: inscrições encerradas
    saida = t;
    return [
      { path: AMIGO + id + '.json', content: cifra({ at, ids: t.part.map(p => p.id).sort(), par }) },
      { path: DIR + id + '.json', content: JSON.stringify(t) },
      gravar(parseIdx(await readFile(IDX, parent)), t),
    ];
  }, `evento: amigo secreto ${b.desfazer ? 'desfazer ' : b.trocar ? 'troca ' : ''}${id}`);
  return res.json({ ok: true, evento: saida });   // só dados públicos; o resultado do sorteio nunca sai daqui
}
// organização: só QUEM já rolou o presente; nunca o par nem o item
async function statusAmigo(b, res, sbRpc) {
  const org = await orgOk(b, sbRpc);
  const id = String(b.evento || '');
  if (!ID.test(id)) throw err(400, 'Evento inválido.');
  const t = parse(await readFile(DIR + id + '.json'));
  if (!t) throw err(404, 'Evento não encontrado.');
  if (!org.adm && String(t.criador) !== org.pid && !(t.mods || []).map(String).includes(org.pid))
    throw err(403, 'Você não tem permissão para ver este evento.');
  if (t.formato !== 'amigo' || !t.amigoSorteio) throw err(409, 'O sorteio do amigo secreto ainda não foi feito.');
  const s = decifra(await readFile(AMIGO + id + '.json'));
  if (!s) throw err(409, 'Sorteio indisponível.');
  return res.json({ ok: true, rolaram: Object.keys(s.pres || {}) });
}
// organização: lista completa (quem tirou quem + presente rolado). Revela o segredo; só sai quando o organizador pede.
async function listaAmigo(b, res, sbRpc) {
  const org = await orgOk(b, sbRpc);
  const id = String(b.evento || '');
  if (!ID.test(id)) throw err(400, 'Evento inválido.');
  const t = parse(await readFile(DIR + id + '.json'));
  if (!t) throw err(404, 'Evento não encontrado.');
  if (!org.adm && String(t.criador) !== org.pid && !(t.mods || []).map(String).includes(org.pid))
    throw err(403, 'Você não tem permissão para ver este evento.');
  if (t.formato !== 'amigo' || !t.amigoSorteio) throw err(409, 'O sorteio do amigo secreto ainda não foi feito.');
  const s = decifra(await readFile(AMIGO + id + '.json'));
  if (!s || !s.par) throw err(409, 'Sorteio indisponível.');
  const lista = (t.part || []).filter(p => s.par[p.id]).map(p => ({ de: p.id, para: s.par[p.id], presente: (s.pres && s.pres[p.id]) || '' }));
  return res.json({ ok: true, lista, at: t.amigoSorteio.at });
}
async function verAmigo(b, res, sbRpc) {
  const f = await fichaDoToken(b, sbRpc);
  const id = String(b.evento);
  const t = parse(await readFile(DIR + id + '.json'));
  if (!t || t.status === 'rascunho') throw err(404, 'Evento não encontrado.');
  if (t.formato !== 'amigo' || !t.amigoSorteio) throw err(409, 'O sorteio do amigo secreto ainda não foi feito.');
  let s = decifra(await readFile(AMIGO + id + '.json'));
  if (!s || !s.par || !Array.isArray(s.ids)) throw err(409, 'Sorteio indisponível. A organização precisa sortear de novo.');
  const ids = t.part.map(p => p.id).sort();
  if (ids.length !== s.ids.length || ids.some((x, i) => x !== s.ids[i])) throw err(409, 'Sorteio inconsistente com os inscritos. Fale com a organização.');
  const alvo = s.par[f.slug];
  if (!alvo) throw err(403, 'Esta ficha não participa do sorteio.');
  let p = t.part.find(x => x.id === alvo);
  if (!p) throw err(409, 'Sorteio desatualizado. A organização precisa sortear de novo.');
  p = await fotoAtual(p);
  // rolador: um presente por ficha, sorteado aqui e guardado cifrado junto com os pares
  if (b.rolar && !(s.pres && s.pres[f.slug])) {
    const lista = t.presentes || [];
    if (!lista.length) throw err(409, 'A organização ainda não cadastrou os presentes.');
    await commit(async parent => {
      s = decifra(await readFile(AMIGO + id + '.json', parent));
      if (!s) throw err(409, 'Sorteio indisponível.');
      s.pres = s.pres || {};
      if (!s.pres[f.slug]) s.pres[f.slug] = lista[crypto.randomInt(lista.length)];
      return [{ path: AMIGO + id + '.json', content: cifra(s) }];
    }, `evento: presente do amigo secreto ${id}`);
  }
  return res.json({ ok: true, amigo: { id: p.id, nome: p.nome, foto: p.foto, cor: p.cor, player: p.player }, presente: (s.pres && s.pres[f.slug]) || '', at: t.amigoSorteio.at });
}

async function acao(nome, b, res, sbRpc) {
  // toda resposta que devolve o evento (salvar, inscrever, sair, sortear…) sai com as fotos atuais
  const json = res.json.bind(res);
  res.json = async corpo => json(corpo && corpo.evento ? { ...corpo, evento: await comFotos(corpo.evento) } : corpo);
  await migrar();
  if (nome === 'evento_salvar') return salvar(b, res, sbRpc);
  if (nome === 'evento_excluir') return excluir(b, res);
  if (nome === 'evento_inscrever') return inscrever(b, res, sbRpc);
  if (nome === 'evento_sair') return sair(b, res, sbRpc);
  if (nome === 'evento_obter') return obterAuth(b, res, sbRpc);
  if (nome === 'evento_amigo_sortear') return sortearAmigo(b, res, sbRpc);
  if (nome === 'evento_amigo_status') return statusAmigo(b, res, sbRpc);
  if (nome === 'evento_amigo_ver') return verAmigo(b, res, sbRpc);
  if (nome === 'evento_amigo_lista') return listaAmigo(b, res, sbRpc);
  throw err(400, 'Ação desconhecida.');
}
module.exports = { lista, obter, acao };
