// POST /api/ficha-salvar
//   { action:'save',   token, slug, nome, foto, banner, thumb, player_id, d, sessao?, motivo? }
//   { action:'delete', token, slug, motivo? }
//   { action:'motivo', token, slug, sessao, motivo }   -> anexa o motivo às entradas do histórico daquela edição (sessao) que ainda não têm
// A validação do token/permissão é feita pelas MESMAS funções que já existem no Supabase
// (ficha_salvar / ficha_excluir). Se o Supabase recusar, nada é gravado no GitHub.
const crypto = require('crypto');
const { REPO, BRANCH, readFile, listDir, commit } = require('./_gh');
const { aplicar } = require('./_itens');
const { carregaEvo, diffFicha, entradas, eventosItens, mudancaHist, MAX_MES } = require('./_historico');
const T = require('./_eventos');   // eventos (arquivo com "_" não conta como função na Vercel)
const ST = require('./_staff');     // lista de acesso (chefe/ADM/MOD) — config.kp_staff
const NP = require('./_npcs');       // NPCs do npcdex em JSON (data/npcs/...)
const AM = require('./_ambrosia');   // Ambrosia Academy: aulas, avisos, matrículas e inscrições em JSON (data/ambrosia/...)
const GA = require('./_galeria');    // Galeria da escola (Ambrosia): imagens + galeria.json em data/ambrosia/
const BR = require('./_berries');    // berries do RPG em JSON (data/berries.json)
const BK = require('./_bank');       // Chrysos Bank e Banco de Nendo em JSON (data/bank/<banco>/<id>.json)
const PV = require('./_provas');     // Provas de Valor (página editável) em JSON (data/provasdevalor.json)
const MP = require('./_mapa');       // Mapa de Nendo: rede de rotas e viagens em JSON (data/mapa/...)
const AT = require('./_atlas');      // Atlas: conteúdo descritivo das fichas de localidades (data/mapa/atlas.json)
const LC = require('./_locais');     // Cadastro único de locais (data/locais.json)
const KH = require('./_khionepost'); // cartas ao Papai Noel em JSON (data/khionepost/...)
const WT = require('./_wondertrade'); // Wonder Trade do Pokétch (data/wondertrade.json)
// Uma função só (plano Hobby da Vercel: máx. 12 funções):
//   GET  /api/ficha-salvar?lista=1      -> data/index.json
//   GET  /api/ficha-salvar?slug=zach    -> data/fichas/zach.json
//   GET  /api/ficha-salvar?eventos=1   -> data/eventos/index.json
//   GET  /api/ficha-salvar?evento=id   -> data/eventos/<id>.json
//   POST /api/ficha-salvar              -> salvar / excluir
//   POST {action:'consumir',  token, slug, itens:[{nome,qtd}], op}          -> desconta itens do inventário (index: captura)
//   POST {action:'adicionar', token, slug, itens:[{nome,qtd}], custo?, op}  -> soma itens (e debita `custo` do dinheiro) (loja)
//   POST {action:'capturar', token, slug, pokemon:{nome,nivel,gender,nature,habilidade,shiny,moves}, op, por} -> põe o Pokémon capturado no 1º slot vazio do time (ou da box)
//   POST {action:'desfazer_captura', token, slug, op:'rol:<id>:<pos>', por} -> remove da ficha o Pokémon capturado por aquela `op` (desfaz o toque na pokébola do index). Não mexe na Bag.
//   POST {action:'evento_*', ...}      -> eventos (ver api/_eventos.js)
//   POST {action:'imagem_evento', adm_nome, adm_senha, slug, base64, por} -> grava img/eventos/<slug>-<hash>.jpg e devolve { url }

const SB_URL = process.env.SUPABASE_URL || 'https://whomhpxzkhsdhsxlccvl.supabase.co';
const SB_KEY = process.env.SUPABASE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Indob21ocHh6a2hzZGhzeGxjY3ZsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA5NzcxMzQsImV4cCI6MjEwNjU1MzEzNH0.bgHV3aR3PMSgN6ZvWtC3HICHZWC_xWLmKpY7sf2UFSQ';
const IMG_BASE = (process.env.IMG_BASE || `https://raw.githubusercontent.com/${REPO}/${BRANCH}`).replace(/\/$/, '');
const MAX_IMG = 3 * 1024 * 1024;   // teto real: corpo da requisição na Vercel = 4,5 MB (base64 pesa ~33% a mais)
const LIM_ATIVAS = 2;   // máximo de fichas ativas por player

// MERGE 3-WAY DO INVENTÁRIO (Bag): em vez de tratar a Bag inteira como um campo só (e recusar o save quando
// duas pessoas mexem nela ao mesmo tempo), junta item por item. `base` = como estava quando o navegador carregou,
// `mine` = o que este navegador quer salvar, `theirs` = o que está gravado agora (mudança de outra pessoa/loja/index).
// Identidade do item = todos os campos menos `qtd` (nome, bag, forma, desconto, vinculado...). Por item:
//   - só um lado mudou a quantidade -> vale o lado que mudou
//   - os dois mudaram -> soma as diferenças: mine + theirs - base (nunca abaixo de 0)
// Ordem: a do navegador (o player pode reordenar); itens que só a outra pessoa adicionou entram no fim.
const qtdDe = x => { const n = parseInt(x && x.qtd, 10); return Number.isFinite(n) && n > 0 ? n : 1; };
const idDe = x => { const o = {}; Object.keys(x || {}).sort().forEach(k => { if (k !== 'qtd') o[k] = x[k]; }); return JSON.stringify(o); };
function agrupaInv(a) {
  const m = new Map();
  for (const x of (Array.isArray(a) ? a : [])) {
    if (!x || typeof x !== 'object' || !x.nome) continue;
    const id = idDe(x), e = m.get(id);
    if (e) e.q += qtdDe(x); else m.set(id, { x, q: qtdDe(x) });
  }
  return m;
}
function mesclaInventario(base, mine, theirs) {
  const B = agrupaInv(base), M = agrupaInv(mine), T = agrupaInv(theirs), out = [];
  const qtd = (id) => {
    const b = B.get(id)?.q || 0, m = M.get(id)?.q || 0, t = T.get(id)?.q || 0;
    return m === b ? t : (t === b ? m : Math.max(0, m + t - b));
  };
  const poe = (x, q) => { if (q > 0) out.push({ ...x, qtd: q }); };
  for (const [id, e] of M) poe(e.x, qtd(id));
  for (const [id, e] of T) if (!M.has(id)) poe(e.x, qtd(id));
  return out;
}

// MERGE 3-WAY POR SLOT (time / box): cada posição é independente. Só há conflito se o MESMO slot mudou dos dois lados
// com valores diferentes (ex.: captura no index caiu no slot 3 enquanto o player também mexeu no slot 3).
// Mudar slots diferentes (captura no slot vazio + edição de outro Pokémon) junta sem perguntar.
const slotJ = x => JSON.stringify(x && typeof x === 'object' && Object.keys(x).length ? x : {});
function mesclaSlots(base, mine, theirs, nome) {
  const B = Array.isArray(base) ? base : [], M = Array.isArray(mine) ? mine : [], T = Array.isArray(theirs) ? theirs : [];
  const n = Math.max(B.length, M.length, T.length), out = [], conf = [];
  for (let i = 0; i < n; i++) {
    const b = slotJ(B[i]), m = slotJ(M[i]), t = slotJ(T[i]);
    let v;
    if (m === b) v = T[i];            // só o outro mexeu (ou ninguém)
    else if (t === b || t === m) v = M[i];   // só eu mexi (ou chegamos no mesmo resultado)
    else { conf.push(nome + '[' + (i + 1) + ']'); v = M[i]; }
    out.push(v && typeof v === 'object' ? v : {});
  }
  return { v: out, conf };
}
// DINHEIRO: se os dois lados mudaram, soma as diferenças (mine + theirs - base, mínimo 0), como na Bag.
// Só vale quando os três valores são inteiros; qualquer outro formato continua sendo conflito.
function mesclaDinheiro(base, mine, theirs) {
  const ok = v => /^-?\d+$/.test(String(v ?? '').trim());
  if (!ok(base) || !ok(mine) || !ok(theirs)) return null;
  const v = Math.max(0, parseInt(mine, 10) + parseInt(theirs, 10) - parseInt(base, 10));
  return { v: typeof mine === 'number' ? v : String(v), conf: [] };
}
// escolhe o mesclador do campo (null = campo sem mescla própria → conflito se os dois mexeram)
function mesclaCampo(k, base, mine, theirs) {
  if (k === 'inventario' && Array.isArray(mine) && Array.isArray(theirs)) return { v: mesclaInventario(base, mine, theirs), conf: [] };
  if (k === 'time' || k === 'box') return mesclaSlots(base, mine, theirs, k);
  if (k === 'dinheiro') return mesclaDinheiro(base, mine, theirs);
  return null;
}

// ---- MOTIVO DAS ALTERAÇÕES (histórico) ----
// Cada edição da ficha tem um id (`sessao`). O autosave grava as entradas só com `sessao`; quando a pessoa informa o motivo
// (salvar, sair da edição, trocar de página/aba) ele vai junto no save ou pela ação 'motivo', que preenche as entradas anteriores.
// Ações automáticas (loja, uso de item, captura) levam `auto:true` e não pedem motivo.
const limpaMotivo = v => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
const limpaSessao = v => /^[a-z0-9]{4,40}$/i.test(String(v || '')) ? String(v) : undefined;
const marca = (arr, extra) => Array.isArray(arr) ? arr.map(e => (e && typeof e === 'object' ? { ...e, ...extra } : e)) : arr;
const mesesRecentes = () => {   // mês atual (horário de Brasília) e o anterior
  const d = new Date(Date.now() - 3 * 36e5), f = x => x.getUTCFullYear() + '-' + String(x.getUTCMonth() + 1).padStart(2, '0');
  return [f(d), f(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)))];
};
// preenche `motivo` nas entradas de { slug, sessao } que ainda não têm. Só faz commit se algo mudou.
async function anexarMotivo(slug, sessao, motivo) {
  let n = 0;
  await commit(async parent => {
    const ch = []; n = 0;
    for (const mes of mesesRecentes()) {
      const path = `data/historico/${mes}.json`, t = await readFile(path, parent);
      if (!t) continue;
      let arr; try { arr = JSON.parse(t); } catch { continue; }
      if (!Array.isArray(arr)) continue;
      let mudou = 0;
      for (const e of arr) if (e && e.slug === slug && e.sessao === sessao && !e.motivo) { e.motivo = motivo; mudou++; }
      if (mudou) { n += mudou; ch.push({ path, content: JSON.stringify(arr) }); }
    }
    return ch;
  }, `historico: motivo (${slug})`);
  return n;
}

async function sbRpc(nome, body) {
  const r = await fetch(SB_URL + '/rest/v1/rpc/' + nome, {
    method: 'POST',
    headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  if (!r.ok) { const e = new Error(j?.message || 'Permissão negada (HTTP ' + r.status + ')'); e.status = r.status === 401 || r.status === 403 ? 403 : 400; throw e; }
  return j;
}

// NOME ATUAL do player (tabela players do projeto do index), pelo player_id. Renomear o player não muda o id,
// mas o nome gravado na ficha (d.player) fica velho: aqui ele é sempre corrigido pelo id. Falhou/sem config -> null (mantém o gravado).
async function nomeAtual(pid) {
  try {
    const IU = process.env.INDEX_SUPA_URL, IK = process.env.INDEX_SUPA_KEY;
    if (!IU || !IK || pid == null || pid === '' || pid === 'admin' || pid === 'zero') return null;
    const r = await fetch(`${IU.replace(/\/$/, '')}/rest/v1/players?select=nome&id=eq.${encodeURIComponent(String(pid))}`, { headers: { apikey: IK, Authorization: 'Bearer ' + IK } });
    if (!r.ok) return null;
    const j = await r.json().catch(() => null);
    const n = Array.isArray(j) && j[0] && String(j[0].nome || '').trim();
    return n ? n.slice(0, 60) : null;
  } catch { return null; }
}
// d da ficha com d.player = nome atual do dono (é o que o Supabase vê ao conferir a permissão)
async function dAtual(f) {
  const d = (f && f.d) || {}, n = await nomeAtual(f && f.player_id);
  return n && d.player !== n ? { ...d, player: n } : d;
}

// "data:image/jpeg;base64,..." -> {buf, ext}; URL http(s) -> mantém; vazio -> null
function parseImg(v) {
  if (!v) return null;
  if (typeof v !== 'string') throw new Error('Imagem inválida.');
  if (/^https?:\/\//i.test(v)) return { url: v };
  const m = v.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error('Formato de imagem inválido.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > MAX_IMG) throw new Error('Imagem grande demais.');
  return { buf, ext: m[1] === 'jpeg' ? 'jpg' : m[1] };
}
const hash = b => crypto.createHash('sha1').update(b).digest('hex').slice(0, 10);

function indexEntry(f) {
  const d = f.d || {};
  return {
    slug: f.slug, nome: f.nome,
    foto: f.thumb || f.foto || null,
    classe: d.classe || null, player: d.player || null,
    player_id: f.player_id ?? null,
    desativada: d.desativada ? 'true' : null,
    cor: d.cor_pri || null,
    time: (Array.isArray(d.time) ? d.time : []).slice(0, 6).map(t => ({ nome: t?.nome || '', apelido: t?.apelido || '', feature: t?.feature || '' })),
    atualizado_em: f.atualizado_em,
  };
}
const sortIdx = a => a.sort((x, y) => String(x.nome).localeCompare(String(y.nome), 'pt-BR'));
const parseIdx = t => { try { const j = JSON.parse(t); return Array.isArray(j) ? j : []; } catch { return []; } };

// quantas fichas ATIVAS o dono já tem (sem contar a ficha `slug`).
// Compara por player_id; entradas antigas do índice (sem player_id) caem no nome do player.
async function fichasAtivasDoDono(slug, pid, nomePlayer) {
  const nome = String(nomePlayer || '').trim().toLowerCase();
  return parseIdx(await readFile('data/index.json')).filter(e => e && e.slug !== slug && e.desativada !== 'true'
    && (e.player_id != null ? String(e.player_id) === String(pid) : !!nome && String(e.player || '').trim().toLowerCase() === nome)).length;
}


// ---- migração única (Supabase -> GitHub), chamada pelo navegador ----
// Abra:  /api/ficha-salvar?migrar=1&chave=SUA_CHAVE   (repita até aparecer "restam": 0)
// Precisa da variável MIGRAR_KEY na Vercel. Depois de migrar, apague essa variável.
async function migrar(q, res) {
  const KEY = process.env.MIGRAR_KEY;
  if (!KEY || q.chave !== KEY) return res.status(403).json({ error: 'Chave inválida ou MIGRAR_KEY não configurada.' });
  const lim = Math.max(1, Math.min(+q.n || 3, 6));
  const sbGet = async p => {
    const r = await fetch(SB_URL + '/rest/v1/' + p, { headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY } });
    if (!r.ok) throw new Error('Supabase HTTP ' + r.status);
    return r.json();
  };
  const todas = (await sbGet('fichas?select=slug&order=slug.asc')).map(x => x.slug);
  const validas = todas.filter(sl => /^[a-z0-9][a-z0-9-]{0,59}$/.test(sl || ''));
  const feitas = new Set(parseIdx(await readFile('data/index.json')).map(x => x.slug));
  const pend = validas.filter(sl => !feitas.has(sl));
  const lote = pend.slice(0, lim);
  if (!lote.length) return res.json({ ok: true, restam: 0, total: todas.length, ignoradas: todas.length - validas.length, msg: 'Nada a migrar.' });

  const rows = [];
  for (const sl of lote) { const r = await sbGet('fichas?slug=eq.' + encodeURIComponent(sl)); if (r[0]) rows.push(r[0]); }
  let sharp = null; try { sharp = require('sharp'); } catch {}

  await commit(async parent => {
    const ch = [];
    const idx = parseIdx(await readFile('data/index.json', parent));
    for (const x of rows) {
      const slug = x.slug, urls = {}, d = x.d || {};
      let fotoBuf = null;
      for (const kind of ['foto', 'banner']) {
        let p = null; try { p = parseImg(x[kind]); } catch {}
        if (!p) urls[kind] = null;
        else if (p.url) urls[kind] = p.url;
        else {
          const path = `img/fichas/${slug}/${kind}-${hash(p.buf)}.${p.ext}`;
          ch.push({ path, content: p.buf }); urls[kind] = `${IMG_BASE}/${path}`;
          if (kind === 'foto') fotoBuf = p.buf;
        }
      }
      urls.thumb = null;
      if (sharp && fotoBuf) {
        try {
          const tb = await sharp(fotoBuf).resize(200, 200, { fit: 'inside' }).jpeg({ quality: 80 }).toBuffer();
          const path = `img/fichas/${slug}/thumb-${hash(tb)}.jpg`;
          ch.push({ path, content: tb }); urls.thumb = `${IMG_BASE}/${path}`;
        } catch {}
      }
      const ficha = { slug, nome: x.nome, player_id: x.player_id ?? null, foto: urls.foto, banner: urls.banner, thumb: urls.thumb, d, atualizado_em: x.atualizado_em || new Date().toISOString() };
      ch.push({ path: `data/fichas/${slug}.json`, content: JSON.stringify(ficha) });
      const i = idx.findIndex(e => e.slug === slug); if (i >= 0) idx.splice(i, 1);
      idx.push(indexEntry(ficha));
    }
    ch.push({ path: 'data/index.json', content: JSON.stringify(sortIdx(idx)) });
    return ch;
  }, 'ficha: migrar ' + lote.join(', '));

  return res.json({ ok: true, migradas: rows.map(r => r.slug), restam: pend.length - rows.length, total: todas.length, miniaturas: !!sharp, msg: pend.length - rows.length > 0 ? 'Recarregue esta página para continuar.' : 'Pronto! Todas migradas.' });
}

// ---- ADM atribui a ficha a um player ----
// POST { action:'atribuir', adm_nome, adm_senha, slug, player_id, player, por }
// player_id 'admin' (ou player vazio) = tira o player da ficha.
// Confere o ADM no projeto do index (admin_login, igual ao ficha-token) e troca o dono nos DOIS lugares:
// na tabela `fichas` do Supabase (é lá que o ficha_salvar confere "esta ficha pertence a outro player")
// e no GitHub (JSON da ficha + índice). Precisa das variáveis INDEX_SUPA_URL, INDEX_SUPA_KEY e FICHAS_SUPA_SERVICE_KEY.
async function atribuir(b, res) {
  const { adm_nome, adm_senha, slug } = b;
  if (!adm_nome || !adm_senha) return res.status(401).json({ error: 'Informe o nome e a senha do admin.' });
  if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(slug || '')) return res.status(400).json({ error: 'Slug inválido.' });
  const IU = process.env.INDEX_SUPA_URL, IK = process.env.INDEX_SUPA_KEY, FK = process.env.FICHAS_SUPA_SERVICE_KEY;
  const FU = (process.env.FICHAS_SUPA_URL || SB_URL).replace(/\/$/, '');
  if (!IU || !IK || !FK) return res.status(500).json({ error: 'Servidor sem configuração (INDEX_SUPA_URL, INDEX_SUPA_KEY ou FICHAS_SUPA_SERVICE_KEY).' });
  const H = k => ({ apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' });

  // 1) é ADM mesmo?
  const a = await fetch(`${IU}/rest/v1/rpc/admin_login`, { method: 'POST', headers: H(IK), body: JSON.stringify({ p_nome: adm_nome, p_senha: adm_senha }) });
  if (!a.ok) {   // antes, qualquer falha da RPC virava "senha incorreta": agora separa senha errada de problema de configuração
    const t = await a.text().catch(() => ''); let m = ''; try { m = String(JSON.parse(t).message || ''); } catch {}
    console.warn('ficha-salvar atribuir: admin_login HTTP', a.status, t.slice(0, 200));
    if (a.status === 400) return res.status(403).json({ error: 'Nome ou senha de admin incorretos.' + (m ? ' (' + m.slice(0, 120) + ')' : '') });
    if (m && /operator|function|column|relation|syntax|cast|type/i.test(m)) return res.status(502).json({ error: 'A função admin_login deu erro dentro do Supabase (HTTP ' + a.status + '): ' + m.slice(0, 200) + '. O problema está no SQL da função, não na senha.' });
    return res.status(502).json({ error: 'Não consegui conferir o admin (admin_login: HTTP ' + a.status + (m ? ' – ' + m.slice(0, 120) : '') + '). Confira INDEX_SUPA_URL / INDEX_SUPA_KEY e se a função admin_login existe no projeto do index.' });
  }
  let adm = await a.json().catch(() => null); adm = Array.isArray(adm) ? adm[0] : adm;
  if (!adm || !adm.nome) { console.warn('ficha-salvar atribuir: admin_login sem retorno válido para', adm_nome, '- tipo:', Array.isArray(adm) ? 'array' : typeof adm); return res.status(403).json({ error: 'Nome ou senha de admin incorretos.' }); }

  // 2) novo dono
  const semPlayer = b.player_id === 'admin' || !String(b.player || '').trim();
  const pid = semPlayer ? 'admin' : String(b.player_id ?? '').trim();
  const nomePlayer = semPlayer ? '' : String(b.player).trim().slice(0, 60);
  if (!pid) return res.status(400).json({ error: 'Player inválido.' });

  // 3) ficha atual
  const caminho = `data/fichas/${slug}.json`;
  const atual = await readFile(caminho);
  if (atual == null) return res.status(404).json({ error: 'Ficha não encontrada.' });
  const f0 = JSON.parse(atual);

  // 4) Supabase primeiro: se recusar, nada muda no GitHub
  const p = await fetch(`${FU}/rest/v1/fichas?slug=eq.${encodeURIComponent(slug)}`, {
    method: 'PATCH', headers: { ...H(FK), Prefer: 'return=representation' },
    body: JSON.stringify({ player_id: pid, d: { ...(f0.d || {}), player: nomePlayer } }),
  });
  if (!p.ok) { const t = await p.text().catch(() => ''); return res.status(502).json({ error: 'O Supabase recusou a troca de dono: ' + (t.slice(0, 200) || 'HTTP ' + p.status) }); }
  const linhas = await p.json().catch(() => []);
  // PATCH que não acha a linha devolve 200 com []: o dono NÃO mudou no Supabase (era isso que deixava a ficha "de outro player")
  if (Array.isArray(linhas) && linhas.length === 0) return res.status(404).json({ error: 'A ficha "' + slug + '" não foi achada na tabela fichas do Supabase (ou o acesso foi bloqueado): o dono NÃO foi trocado.' });

  // 5) GitHub: ficha + histórico + índice num commit só
  let saida = null;
  await commit(async parent => {
    const t = await readFile(caminho, parent);
    if (t == null) throw Object.assign(new Error('Ficha não encontrada.'), { status: 404 });
    const f = JSON.parse(t);
    f.d = f.d || {}; f.d.player = nomePlayer; f.player_id = pid; f.atualizado_em = new Date().toISOString();
    saida = f;
    const ch = [{ path: caminho, content: JSON.stringify(f) }];
    try {
      const hist = await mudancaHist(readFile, parent, entradas(f, b.por || adm.nome, [{ cat: 'ficha', txt: semPlayer ? 'Tirou o player da ficha' : `Atribuiu a ficha a ${nomePlayer}` }]));
      if (hist) ch.push(hist);
    } catch (e) { console.warn('ficha-salvar: histórico (atribuir) falhou:', e.message); }
    const idx = parseIdx(await readFile('data/index.json', parent)).filter(x => x.slug !== slug);
    idx.push(indexEntry(f));
    ch.push({ path: 'data/index.json', content: JSON.stringify(sortIdx(idx)) });
    return ch;
  }, `ficha: atribuir ${slug}`);

  return res.json({ ok: true, slug, player_id: pid, player: nomePlayer, atualizado_em: saida.atualizado_em, supabase_linhas: Array.isArray(linhas) ? linhas.length : 0 });
}

// ---- IMAGEM DE EVENTO (index) -> GitHub ----
// POST { action:'imagem_evento', adm_nome, adm_senha, slug, base64 (JPEG, sem o prefixo data:), por }
// Confere o ADM no projeto do index (admin_login, igual ao 'atribuir'), grava img/eventos/<slug>-<hash>.jpg num commit
// e devolve { ok, url }. O index guarda só a URL no campo eventos.imagem.
async function imagemEvento(b, res) {
  const { adm_nome, adm_senha } = b;
  if (!adm_nome || !adm_senha) return res.status(401).json({ error: 'Informe o nome e a senha do admin.' });
  const IU = process.env.INDEX_SUPA_URL, IK = process.env.INDEX_SUPA_KEY;
  if (!IU || !IK) return res.status(500).json({ error: 'Servidor sem configuração (INDEX_SUPA_URL ou INDEX_SUPA_KEY).' });
  const a = await fetch(`${IU.replace(/\/$/, '')}/rest/v1/rpc/admin_login`, { method: 'POST',
    headers: { apikey: IK, Authorization: 'Bearer ' + IK, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_nome: adm_nome, p_senha: adm_senha }) });
  if (!a.ok) return res.status(a.status === 400 ? 403 : 502).json({ error: a.status === 400 ? 'Nome ou senha de admin incorretos.' : 'Não consegui conferir o admin (HTTP ' + a.status + ').' });
  let adm = await a.json().catch(() => null); adm = Array.isArray(adm) ? adm[0] : adm;
  if (!adm || !adm.nome) return res.status(403).json({ error: 'Nome ou senha de admin incorretos.' });

  const slug = String(b.slug || 'evento').toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'evento';
  const b64 = String(b.base64 || '').replace(/^data:image\/\w+;base64,/, '');
  if (!/^[A-Za-z0-9+/=]+$/.test(b64)) return res.status(400).json({ error: 'Imagem inválida.' });
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length || buf.length > MAX_IMG) return res.status(400).json({ error: 'Imagem vazia ou grande demais.' });
  if (!(buf[0] === 0xFF && buf[1] === 0xD8)) return res.status(400).json({ error: 'A imagem precisa ser JPEG.' });   // o index já converte para JPEG
  const path = `img/eventos/${slug}-${hash(buf)}.jpg`;
  await commit(async () => [{ path, content: buf }], `evento: imagem (${slug}) por ${String(b.por || adm.nome).slice(0, 40)}`);
  return res.json({ ok: true, url: `${IMG_BASE}/${path}`, path });
}

// confere nome+senha de ADM no projeto do index (admin_login, o mesmo do 'atribuir'). Devolve o admin ou null.
async function confereAdm(nome, senha) {
  const IU = process.env.INDEX_SUPA_URL, IK = process.env.INDEX_SUPA_KEY;
  if (!nome || !senha || !IU || !IK) return null;
  try {
    const a = await fetch(`${IU.replace(/\/$/, '')}/rest/v1/rpc/admin_login`, { method: 'POST', headers: { apikey: IK, Authorization: 'Bearer ' + IK, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_nome: nome, p_senha: senha }) });
    if (!a.ok) return null;
    let adm = await a.json().catch(() => null); adm = Array.isArray(adm) ? adm[0] : adm;
    return adm && adm.nome ? adm : null;
  } catch { return null; }
}

// confere token/permissão do player na ficha (mesma regra de 'consumir'/'capturar') e devolve a ficha com o d atual
async function donoOk(token, slug) {
  const t0 = await readFile(`data/fichas/${slug}.json`);
  if (t0 == null) throw Object.assign(new Error('Ficha não encontrada.'), { status: 404 });
  const f0 = JSON.parse(t0), d = await dAtual(f0);
  await sbRpc('ficha_salvar', { p_token: token, p_slug: slug, p_nome: f0.nome, p_foto: f0.foto ?? null, p_banner: f0.banner ?? null, p_d: d });
  return { ...f0, d };
}

// BANCOS (Chrysos / Nendo): o token confere que o player é dono da ficha; o banco usa o slug como id da conta.
// d.dinheiro da ficha passa a ser o TOTAL dos dois bancos: depois de cada operação o servidor regrava esse total.
// MARCADOR (data/bank/_espelho/<slug>.json): o último total que o banco gravou na ficha = quanto da ficha o banco já absorveu.
// Se a ficha mostra outro valor, alguém mexeu nela por fora (ADM, loja, evento...) e a diferença entra no banco (reconciliarFicha),
// em vez de o banco desfazer a alteração. O marcador é gravado no MESMO commit que o dinheiro da ficha.
const nDin = v => parseInt(String(v ?? '').replace(/\D/g, ''), 10) || 0;
const fmtDin = n => String(Math.max(0, Math.trunc(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const ESPELHO = slug => `data/bank/_espelho/${slug}.json`;
const lerMarcador = t => { try { const j = t ? JSON.parse(t) : null; return j && Number.isFinite(j.total) ? j.total : null; } catch { return null; } };
// ctx = { por, motivo }: quem aparece no histórico da ficha (o banco) e o que aconteceu
async function espelharDinheiro(slug, total, ctx = {}) {
  const caminho = `data/fichas/${slug}.json`;
  await commit(async parent => {
    const [t, tm] = await Promise.all([readFile(caminho, parent), readFile(ESPELHO(slug), parent)]);
    if (t == null) return [];
    const M = lerMarcador(tm), f = JSON.parse(t), antes = f.d && f.d.dinheiro, atual = nDin(antes);
    // a ficha foi alterada por fora e o banco ainda não absorveu (vira do banco no próximo acesso dela): não sobrescreve
    if (M !== null && atual !== M && atual !== total) return [];
    const ch = [];
    if (atual !== total) {
      f.d = f.d || {}; f.d.dinheiro = typeof antes === 'string' ? fmtDin(total) : total;
      f.atualizado_em = new Date().toISOString();
      ch.push({ path: caminho, content: JSON.stringify(f) });
      try {   // histórico da ficha: "Dinheiro 1.000 → 1.500 (+500)", feito pelo banco
        const dif = total - atual, txt = `Dinheiro ${fmtDin(atual)} → ${fmtDin(total)} (${dif > 0 ? '+' : '−'}${fmtDin(Math.abs(dif))})`;
        const hist = await mudancaHist(readFile, parent, marca(entradas(f, ctx.por || 'Banco', [{ cat: 'dinheiro', txt }]), { auto: true, motivo: limpaMotivo(ctx.motivo) || undefined }));
        if (hist) ch.push(hist);
      } catch (e) { console.warn('banco: histórico do dinheiro falhou:', slug, e.message); }
    }
    if (M !== total) ch.push({ path: ESPELHO(slug), content: JSON.stringify({ total, em: new Date().toISOString() }) });
    return ch;
  }, `banco: total na ficha (${slug})`);
}
// antes de cada ação do banco: a ficha mudou por fora desde o último espelho? Então a diferença entra no banco
async function reconciliarFicha(slug, fichaTotalRapido) {
  const rapido = lerMarcador(await readFile(ESPELHO(slug)));
  if (rapido === null || rapido === fichaTotalRapido) return;   // sem marcador (conta antiga: vale o banco) ou tudo em dia
  let F = null, M = null;   // leitura exata (as de cima podem estar atrasadas)
  await commit(async parent => {
    const [tf, tm] = await Promise.all([readFile(`data/fichas/${slug}.json`, parent), readFile(ESPELHO(slug), parent)]);
    const fj = tf ? JSON.parse(tf) : null;
    F = fj ? nDin(fj.d && fj.d.dinheiro) : null; M = lerMarcador(tm);
    return [];
  }, `banco: ler (${slug})`);
  if (F === null || M === null || F === M) return;
  if (await BK.reconciliar(slug, F, M)) await commit(async () => [{ path: ESPELHO(slug), content: JSON.stringify({ total: F, em: new Date().toISOString() }) }], `banco: absorveu a ficha (${slug})`);
}
// PONTOS → C$: desconta (ou devolve, com n negativo) os pontos na ficha, conferindo o saldo no próprio commit. Devolve o novo saldo.
async function moverPontos(slug, n, por) {
  const caminho = `data/fichas/${slug}.json`;
  let resta = 0;
  await commit(async parent => {
    const t = await readFile(caminho, parent);
    if (t == null) throw Object.assign(new Error('Ficha não encontrada.'), { status: 404 });
    const f = JSON.parse(t), antes = nDin(f.d && f.d.pontos);
    if (n > antes) throw Object.assign(new Error(`Pontos insuficientes: você tem ${antes}.`), { status: 409 });
    resta = antes - n;
    f.d = f.d || {}; f.d.pontos = String(resta);
    f.atualizado_em = new Date().toISOString();
    const ch = [{ path: caminho, content: JSON.stringify(f) }];
    try {
      const txt = `Pontos ${antes} → ${resta} (${n > 0 ? '−' : '+'}${Math.abs(n)})`;
      const motivo = n > 0 ? 'Conversão de pontos em C$' : 'Conversão não concluída: pontos devolvidos';
      const hist = await mudancaHist(readFile, parent, marca(entradas(f, por, [{ cat: 'stats', txt }]), { auto: true, motivo }));
      if (hist) ch.push(hist);
    } catch (e) { console.warn('banco: histórico dos pontos falhou:', slug, e.message); }
    return ch;
  }, `banco: conversão de pontos (${slug})`);
  return resta;
}
// o que aparece no histórico da ficha
const ROT_BANCO = {
  banco_converter: b => `Conversão de ${Number(b.pontos)} pontos`,
  banco_depositar: b => `Dinheiro adicionado (${String(b.motivo || '').slice(0, 80)})`,
  banco_transferir: b => (b.devolve ? 'Devolução de Óbolo enviada' : 'Óbolo enviado'), banco_cobranca_pagar: () => 'Cobrança paga',
  banco_resgatar: () => 'Premiação resgatada', banco_emprestimo: () => 'Empréstimo contratado', banco_pagar: () => 'Parcela do empréstimo paga',
  banco_estado: () => 'Débito automático e rendimentos', banco_caixinha_criar: () => 'Caixinha', banco_caixinha_guardar: () => 'Caixinha',
  banco_caixinha_resgatar: () => 'Caixinha', banco_caixinha_excluir: () => 'Caixinha',
};
const ROT_OUTRO = { banco_transferir: b => (b.devolve ? 'Devolução de Óbolo recebida' : 'Óbolo recebido'), banco_cobranca_pagar: () => 'Cobrança recebida' };
async function bancoAcao(action, b, token, slug, res) {
  const banco = String(b.banco || 'chrysos');
  const f = await donoOk(token, slug), d = f.d || {};
  const perfil = BK.perfilDe(banco, { slug, nome: f.nome, classe: d.classe });
  const total = Number(String(d.dinheiro ?? '').replace(/\D/g, '')) || 0;
  let pessoas = [];
  if (action === 'banco_achar' || action === 'banco_transferir') {   // só quem já abriu conta nesse banco
    const com = new Set(await BK.contas(banco));
    pessoas = parseIdx(await readFile('data/index.json'))
      .filter(e => e && e.slug && e.slug !== slug && e.desativada !== 'true' && com.has(e.slug))
      .map(e => ({ id: e.slug, ...BK.perfilDe(banco, e) }));
  }
  if (action !== 'banco_config') await reconciliarFicha(slug, total);   // o que mudou na ficha por fora entra no banco ANTES da ação
  let pontos = nDin(d.pontos), acaoBanco = action;
  if (action === 'banco_converter') {
    const n = Number(b.pontos), nomeB = BK.BANCOS[banco]?.nome;
    if (!nomeB) return res.status(400).json({ error: 'Banco desconhecido.' });
    if (!Number.isSafeInteger(n) || n < 1) return res.status(400).json({ error: 'Informe quantos pontos converter.' });
    if (!(await BK.contas(banco)).includes(slug)) return res.status(400).json({ error: 'Abra a conta antes de converter.' });
    pontos = await moverPontos(slug, n, nomeB);
    try { await BK.converter(banco, slug, n); }
    catch (e) {
      try { await moverPontos(slug, -n, nomeB); }
      catch { throw new Error(`A conversão falhou e os ${n} pontos não voltaram. Avise a administração.`); }
      throw e;
    }
    acaoBanco = 'banco_estado';
  }
  const out = await BK.banco(acaoBanco, banco, slug, b, { perfil, pessoas, total });
  out.pontos = pontos;
  for (const e of out.espelhos || []) {
    const rot = (e.id === slug ? ROT_BANCO : ROT_OUTRO)[action], nomeB = BK.BANCOS[banco].nome;
    try { await espelharDinheiro(e.id, e.total, { por: nomeB, motivo: `${nomeB}: ${rot ? rot(b) : 'Movimentação'}` }); } catch (x) { console.warn('banco: total na ficha falhou:', e.id, x.message); }
  }
  delete out.espelhos;
  // "Recentes" da Área Óbolo: quem transferiu ou recebeu nas últimas movimentações, com a foto da ficha
  if (out.conta) {
    const idx = parseIdx(await readFile('data/index.json')).filter(e => e && e.slug && e.slug !== slug && e.desativada !== 'true');
    const rec = new Map();
    for (const m of out.conta.movs) {
      if (!/^Transferência/.test(m.i || '')) continue;
      const id = m.de || m.para, e = idx.find(x => id ? x.slug === id : (x.nome || x.slug) === m.t);   // lançamentos antigos só têm o nome
      if (e && !rec.has(e.slug) && rec.size < 8) rec.set(e.slug, { id: e.slug, ...BK.perfilDe(banco, e), foto: e.thumb || e.foto || '' });
    }
    out.recentes = [...rec.values()];
  }
  return res.json({ ok: true, ...out });
}

module.exports = async (req, res) => {
  if (req.method === 'GET') {
    try {
      const q = req.query || {};
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (q.migrar) { res.setHeader('Cache-Control', 'no-store'); return await migrar(q, res); }
      if (q.historico) {   // GET /api/ficha-salvar?historico=2026-10  -> data/historico/2026-10.json
        const mes = String(q.historico);
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return res.status(400).json({ error: 'Mês inválido.' });
        const t = await readFile(`data/historico/${mes}.json`);
        res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=5');
        let lista = []; try { lista = JSON.parse(t || '[]'); } catch {}
        if (q.slug) return res.status(200).send(JSON.stringify(lista.filter(e => e && e.slug === String(q.slug))));   // KP Wrapped: o mês inteiro de um personagem
        // o arquivo guarda tudo; a resposta leva só as mais recentes (limite de tamanho da Vercel)
        return res.status(200).send(lista.length > MAX_MES ? JSON.stringify(lista.slice(-MAX_MES)) : t || '[]');
      }
      if (q.npcmigrar) { res.setHeader('Cache-Control', 'no-store'); return await NP.migrar(q, res); }
      if (q.cursos) return await AM.cursos(res);
      if (q.galeria) return await GA.lista(res);
      if (q.ambrosia) return await AM.lista(res);
      if (q.berries) return await BR.obter(res);
      if (q.provas) return await PV.obter(res);
      if (q.mapa) return await MP.obter(res);
      if (q.locais) return await LC.obter(res);
      if (q.atlas) return await AT.obter(res);
      if (q.khione) return await KH.obter(q.khione, res);
      if (q.npcs) return await NP.lista(res);
      if (q.npc) return await NP.obter(q.npc, res);
      if (q.npchist) return await NP.historico(q.npchist, res);
      if (q.eventos) { res.setHeader('Cache-Control', 'no-store'); return await T.lista(res); }
      if (q.evento) { res.setHeader('Cache-Control', 'no-store'); return await T.obter(q.evento, res); }
      if (q.lista) {
        const t = await readFile('data/index.json');
        res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=15');
        return res.status(200).send(t || '[]');
      }
      const sl = String(q.slug || '');
      if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(sl)) return res.status(400).json({ error: 'Slug inválido.' });
      const t = await readFile(`data/fichas/${sl}.json`);
      if (t == null) { res.setHeader('Cache-Control', 's-maxage=5'); return res.status(404).json({ error: 'Ficha não encontrada.' }); }
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=2');
      return res.status(200).send(t);
    } catch (e) { return res.status(500).json({ error: e.message }); }
  }
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });
  try {
    const b = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const { action = 'save', token, slug } = b;
    if (action === 'staff_salvar') return await ST.salvar(b, res);   // chefe/ADM editam a equipe (nome+senha do player)
    if (action === 'khione_postar') return await KH.postar(b, res);   // qualquer visitante posta uma carta
    if (action === 'atribuir') return await atribuir(b, res);   // usa nome+senha do ADM, não o token das fichas
    if (action === 'imagem_evento') return await imagemEvento(b, res);   // imagem do evento do index (nome+senha do ADM)
    if (/^berries_/.test(action)) return await BR.acao(action, b, res);   // ADM edita as berries com nome+senha do player
    if (/^provas_/.test(action)) return await PV.acao(action, b, res);   // ADM edita as Provas de Valor com nome+senha do player
    if (/^ambrosia_galeria_/.test(action)) return await GA.acao(action, b, res);   // ADM/MOD com nome+senha do player
    if (/^ambrosia_/.test(action)) return await AM.acao(action, b, res, donoOk);   // aluno usa o token da ficha; ADM/MOD usam nome+senha
    if (/^locais_/.test(action)) return await LC.acao(action, b, res);   // ADM/MOD com nome+senha do player
    if (/^atlas_/.test(action)) return await AT.acao(action, b, res);   // ADM/MOD do mapa com nome+senha do player
    if (/^mapa_/.test(action)) return await MP.acao(action, b, res, { donoOk, sbRpc });   // ADM com nome+senha; player com o token da ficha
    if (/^npc_/.test(action)) return await NP.acao(action, b, res);   // ADM edita NPC com nome+senha do player
    if (/^evento_/.test(action)) return await T.acao(action, b, res, sbRpc);   // ADM usa nome+senha; player usa o token da ficha
    if (/^banco_admin_/.test(action)) return await BK.admin(action, b, res, async es => {   // painel banco.html (chave BANCO_ADM_KEY); es = fichas cujo dinheiro mudou
      for (const e of es || []) { try { await espelharDinheiro(e.id, e.total, { por: 'Banco Central', motivo: e.motivo || 'Prêmio revertido pela administração' }); } catch (x) { console.warn('banco: total na ficha falhou:', e.id, x.message); } }
    });   // painel banco.html (chave BANCO_ADM_KEY)
    if (!token || typeof token !== 'string') return res.status(401).json({ error: 'Sessão ausente.' });
    if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(slug || '')) return res.status(400).json({ error: 'Slug inválido.' });

    if (/^wt_/.test(action)) return await WT.acao(action, b, res, { donoOk, sbRpc, indexEntry, parseIdx, sortIdx });

    if (/^banco_/.test(action)) return await bancoAcao(action, b, token, slug, res);   // Chrysos Bank / Banco de Nendo (token da ficha)

    if (action === 'motivo') {   // anexa o motivo às entradas do histórico da edição `sessao`
      const sessao = limpaSessao(b.sessao), motivo = limpaMotivo(b.motivo);
      if (!sessao) return res.status(400).json({ error: 'Sessão inválida.' });
      if (motivo.length < 3) return res.status(400).json({ error: 'Informe o motivo.' });
      const t0 = await readFile(`data/fichas/${slug}.json`);
      if (t0 == null) return res.status(404).json({ error: 'Ficha não encontrada.' });
      const f0 = JSON.parse(t0);
      await sbRpc('ficha_salvar', { p_token: token, p_slug: slug, p_nome: f0.nome, p_foto: f0.foto ?? null, p_banner: f0.banner ?? null, p_d: await dAtual(f0) });   // o Supabase confere token/permissão (regrava os dados iguais)
      return res.json({ ok: true, atualizadas: await anexarMotivo(slug, sessao, motivo) });
    }

    if (action === 'capturar') {
      const p = (b.pokemon && typeof b.pokemon === 'object') ? b.pokemon : {};
      const nomePk = String(p.nome || '').trim().slice(0, 60);
      const op = String(b.op || '').slice(0, 80);
      const bolaNome = String(b.bola || '').trim().slice(0, 60);
      const bolaVal = bolaNome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
      if (!/ball$/.test(bolaVal)) return res.status(400).json({ error: 'Escolha uma Pokébola.' });
      if (!nomePk || nomePk === '???') return res.status(400).json({ error: 'Pokémon inválido.' });
      if (!op) return res.status(400).json({ error: 'Operação ausente.' });
      const caminho = `data/fichas/${slug}.json`;
      const atual = await readFile(caminho);
      if (atual == null) return res.status(404).json({ error: 'Ficha não encontrada.' });
      const f0 = JSON.parse(atual);
      await sbRpc('ficha_salvar', { p_token: token, p_slug: slug, p_nome: f0.nome, p_foto: f0.foto ?? null, p_banner: f0.banner ?? null, p_d: await dAtual(f0) });
      const g = String(p.gender || '').toLowerCase();
      const lv = Math.floor(Number(p.nivel));
      const novo = {
        nome: nomePk,
        gender: g === 'male' || g === '♂' ? 'male' : g === 'female' || g === '♀' ? 'female' : g === 'genderless' || g === '⚲' ? 'genderless' : '',
        ball: bolaVal,
        level: lv >= 1 && lv <= 100 ? String(lv) : '',
        nature: String(p.nature || '').trim().slice(0, 20),
        ability: String(p.habilidade || '').trim().slice(0, 60),
        feature: p.shiny ? 'Shiny' : 'Normal',
        moves: (Array.isArray(p.moves) ? p.moves : []).map(m => String(m || '').trim().slice(0, 60)).filter(Boolean).slice(0, 8).map(n => ({ n, o: '' })),
        stats: {}, ath: {},
        origem: op,
      };
      let saida = null;
      await commit(async parent => {
        const t = await readFile(caminho, parent);
        if (t == null) throw Object.assign(new Error('Ficha não encontrada.'), { status: 404 });
        const f = JSON.parse(t);
        if ([...(f.d?.time || []), ...(f.d?.box || [])].some(x => x && x.origem === op)) { saida = { repetida: true, f }; return []; }
        const r = aplicar(f.d || {}, 'consumir', [{ nome: bolaNome, qtd: 1 }], 0, op + ':bola');   // desconta 1 Pokébola (erra se não tiver)
        const d = f.d = r.d;
        const time = d.time = Array.from({ length: 6 }, (_, i) => (Array.isArray(d.time) && d.time[i]) || {});
        const box = d.box = Array.isArray(d.box) ? d.box : [];
        if ([...time, ...box].some(x => x && x.origem === op)) { saida = { repetida: true, f }; return []; }
        const vazio = x => !x || !x.nome;
        let onde, i = time.findIndex(vazio);
        if (i >= 0) { time[i] = novo; onde = 'time'; }
        else {
          const cap = Math.min(120, 6 + (parseInt(d.box_mini) || 0) * 2 + (parseInt(d.box_up) || 0) * 5);
          while (box.length < cap) box.push({});
          i = box.findIndex((x, k) => k < cap && vazio(x));
          if (i < 0) throw Object.assign(new Error('Time e box estão cheios. Libere um espaço na ficha antes de capturar.'), { status: 409, code: 'cheio' });
          box[i] = novo; onde = 'box';
        }
        f.atualizado_em = new Date().toISOString();
        saida = { repetida: false, f, onde, slot: i };
        const ch = [{ path: caminho, content: JSON.stringify(f) }];
        try {
          const hist = await mudancaHist(readFile, parent, marca(entradas(f, b.por, [...eventosItens('consumir', [{ nome: bolaNome, qtd: 1 }], 0, op), { cat: 'pokemon', txt: `Capturou ${nomePk}${novo.level ? ' lvl ' + novo.level : ''} com ${bolaNome} (${onde === 'time' ? 'time' : 'box'})` }]), { auto: true }));
          if (hist) ch.push(hist);
        } catch (e) { console.warn('ficha-salvar: histórico (capturar) falhou:', e.message); }
        const idx = parseIdx(await readFile('data/index.json', parent)).filter(x => x.slug !== slug);
        idx.push(indexEntry(f));
        ch.push({ path: 'data/index.json', content: JSON.stringify(sortIdx(idx)) });
        return ch;
      }, `ficha: capturar ${nomePk} (${slug})`);
      if (!saida.repetida) {
        try { await sbRpc('ficha_salvar', { p_token: token, p_slug: slug, p_nome: saida.f.nome, p_foto: saida.f.foto ?? null, p_banner: saida.f.banner ?? null, p_d: saida.f.d }); }
        catch (e) { console.warn('ficha-salvar: espelho Supabase falhou:', e.message); }
      }
      return res.json({ ok: true, repetida: saida.repetida, onde: saida.onde || null, inventario: saida.f?.d?.inventario || [], slot: saida.slot ?? null, atualizado_em: saida.f.atualizado_em });
    }

    if (action === 'desfazer_captura') {
      // Só desfaz capturas feitas pela rolagem (origem 'rol:<id>:<pos>'); nunca apaga Pokémon criado/editado na ficha.
      const op = String(b.op || '').slice(0, 80);
      if (!/^rol:.+:\d+$/.test(op)) return res.status(400).json({ error: 'Operação inválida.' });
      const caminho = `data/fichas/${slug}.json`;
      const atual = await readFile(caminho);
      if (atual == null) return res.status(404).json({ error: 'Ficha não encontrada.' });
      const f0 = JSON.parse(atual);
      // o Supabase confere token/permissão (mesma regra de 'capturar'); aqui regrava os dados iguais, sem mudar nada
      await sbRpc('ficha_salvar', { p_token: token, p_slug: slug, p_nome: f0.nome, p_foto: f0.foto ?? null, p_banner: f0.banner ?? null, p_d: await dAtual(f0) });
      let saida = null;
      await commit(async parent => {
        const t = await readFile(caminho, parent);
        if (t == null) throw Object.assign(new Error('Ficha não encontrada.'), { status: 404 });
        const f = JSON.parse(t);
        const d = f.d = f.d || {};
        let onde = null, slot = -1, pk = null;
        for (const K of ['time', 'box']) {
          const arr = Array.isArray(d[K]) ? d[K] : [];
          const k = arr.findIndex(x => x && x.origem === op);
          if (k >= 0) { onde = K; slot = k; pk = arr[k]; arr[k] = {}; d[K] = arr; break; }   // slot volta a ficar vazio
        }
        if (!onde) { saida = { removida: false, f }; return []; }   // já não está na ficha: nada a fazer
        f.atualizado_em = new Date().toISOString();
        saida = { removida: true, f, onde, slot };
        const ch = [{ path: caminho, content: JSON.stringify(f) }];
        try {
          const nomePk = String(pk.nome || 'Pokémon');
          const hist = await mudancaHist(readFile, parent, marca(entradas(f, b.por, [{ cat: 'pokemon', txt: `Desfez a captura de ${nomePk}${pk.level ? ' lvl ' + pk.level : ''} (${onde === 'time' ? 'time' : 'box'})` }]), { auto: true }));
          if (hist) ch.push(hist);
        } catch (e) { console.warn('ficha-salvar: histórico (desfazer_captura) falhou:', e.message); }
        const idx = parseIdx(await readFile('data/index.json', parent)).filter(x => x.slug !== slug);
        idx.push(indexEntry(f));
        ch.push({ path: 'data/index.json', content: JSON.stringify(sortIdx(idx)) });
        return ch;
      }, `ficha: desfazer captura (${slug})`);
      if (saida.removida) {
        try { await sbRpc('ficha_salvar', { p_token: token, p_slug: slug, p_nome: saida.f.nome, p_foto: saida.f.foto ?? null, p_banner: saida.f.banner ?? null, p_d: saida.f.d }); }
        catch (e) { console.warn('ficha-salvar: espelho Supabase falhou:', e.message); }
      }
      return res.json({ ok: true, removida: saida.removida, onde: saida.onde || null, slot: saida.slot ?? null, inventario: saida.f?.d?.inventario || [], atualizado_em: saida.f.atualizado_em });
    }

    if (action === 'consumir' || action === 'adicionar') {
      const itens = (Array.isArray(b.itens) ? b.itens : [])
        .map(i => ({ nome: String(i?.nome || '').trim().slice(0, 80), qtd: Math.floor(Number(i?.qtd) || 0) }))
        .filter(i => i.nome && i.qtd > 0 && i.qtd <= 999).slice(0, 20);
      if (!itens.length) return res.status(400).json({ error: 'Nenhum item informado.' });
      const custo = action === 'adicionar' ? Math.max(0, Math.floor(Number(b.custo) || 0)) : 0;
      const op = String(b.op || '').slice(0, 64);
      const caminho = `data/fichas/${slug}.json`;
      const atual = await readFile(caminho);
      if (atual == null) return res.status(404).json({ error: 'Ficha não encontrada.' });
      const f0 = JSON.parse(atual);
      // o Supabase confere token/permissão (mesma regra de editar a ficha); aqui regrava os dados iguais, sem mudar nada
      await sbRpc('ficha_salvar', { p_token: token, p_slug: slug, p_nome: f0.nome, p_foto: f0.foto ?? null, p_banner: f0.banner ?? null, p_d: await dAtual(f0) });
      let saida = null;
      await commit(async parent => {
        const t = await readFile(caminho, parent);
        if (t == null) throw Object.assign(new Error('Ficha não encontrada.'), { status: 404 });
        const f = JSON.parse(t);
        const r = aplicar(f.d, action, itens, custo, op);
        saida = { f, d: r.d, repetida: !!r.repetida, atualizado_em: f.atualizado_em };
        if (r.repetida) return [];
        f.d = r.d; f.atualizado_em = saida.atualizado_em = new Date().toISOString();
        const ch = [{ path: caminho, content: JSON.stringify(f) }];
        const hist = await mudancaHist(readFile, parent, marca(entradas(f, b.por, eventosItens(action, itens, custo, op)), { auto: true }));
        if (hist) ch.push(hist);
        return ch;
      }, `ficha: ${action === 'consumir' ? 'usar' : 'receber'} item (${slug})`);
      if (!saida.repetida) {   // espelho no Supabase (se falhar, o GitHub continua sendo a fonte da verdade)
        try { await sbRpc('ficha_salvar', { p_token: token, p_slug: slug, p_nome: saida.f.nome, p_foto: saida.f.foto ?? null, p_banner: saida.f.banner ?? null, p_d: saida.d }); }
        catch (e) { console.warn('ficha-salvar: espelho Supabase falhou:', e.message); }
      }
      return res.json({ ok: true, repetida: saida.repetida, inventario: saida.d.inventario || [], dinheiro: saida.d.dinheiro ?? null, atualizado_em: saida.atualizado_em });
    }

    if (action === 'delete') {
      await sbRpc('ficha_excluir', { p_token: token, p_slug: slug });
      await commit(async parent => {
        const ch = [{ path: `data/fichas/${slug}.json`, content: null }];
        try {
          const t = await readFile(`data/fichas/${slug}.json`, parent);
          const hist = await mudancaHist(readFile, parent, marca(entradas(t ? JSON.parse(t) : { slug, nome: slug, d: {} }, b.por, [{ cat: 'ficha', txt: 'Excluiu a ficha' }]), { motivo: limpaMotivo(b.motivo) || undefined }));
          if (hist) ch.push(hist);
        } catch {}
        for (const f of await listDir(`img/fichas/${slug}`, parent)) ch.push({ path: f.path, content: null });
        const idx = parseIdx(await readFile('data/index.json', parent)).filter(x => x.slug !== slug);
        ch.push({ path: 'data/index.json', content: JSON.stringify(idx) });
        return ch;
      }, `ficha: excluir ${slug}`);
      return res.json({ ok: true });
    }

    // ---- salvar ----
    const nome = String(b.nome || '').trim();
    if (!nome) return res.status(400).json({ error: 'Nome obrigatório.' });
    if (!b.d || typeof b.d !== 'object') return res.status(400).json({ error: 'Dados inválidos.' });

    // uma única leitura da ficha atual (serve ao teste de conflito e ao limite de fichas)
    let exCache;
    const lerEx = async () => {
      if (exCache === undefined) { const t = await readFile(`data/fichas/${slug}.json`); exCache = t ? JSON.parse(t) : null; }
      return exCache;
    };

    // a ficha pode ter mudado em outro lugar (index gastou item, loja entregou item): não sobrescreve às cegas
    if (b.base && !Array.isArray(b.mud)) {   // cliente antigo: trava total. Cliente novo manda `mud` e é mesclado dentro do commit
      const atualN = (await lerEx())?.atualizado_em || null;
      // só é conflito se o servidor está MAIS NOVO que a base do cliente; leitura atrasada do GitHub (mais antiga) não deve bloquear
      if (atualN && atualN !== b.base && !(Date.parse(atualN) < Date.parse(b.base))) return res.status(409).json({ error: 'A ficha foi alterada em outro lugar (uso de item, compra...). Recarregue a página antes de salvar para não perder essas mudanças.', code: 'conflito' });
    }

    // DINHEIRO: só a ADM (nome+senha) altera o campo à mão. Para os outros vale sempre o que está gravado; quem mexe no dinheiro
    // é o banco (espelho) e a loja. Única exceção: o bônus inicial do Pokétch (1.000 C$, uma vez, com saldo zero).
    const exD = await lerEx(), dinAtual = exD && exD.d ? exD.d.dinheiro : undefined;
    let liberaDin = true, dinheiroIgnorado = false;
    // LOJA: manda só o valor líquido (positivo = compra, negativo = venda). O servidor faz a conta sobre o saldo gravado.
    const loja = b.loja && Number.isSafeInteger(b.loja.valor) && b.loja.valor !== 0 ? b.loja.valor : null;
    if (loja !== null) {
      if (!exD) return res.status(404).json({ error: 'Ficha não encontrada.' });
      liberaDin = false;
      if (Array.isArray(b.mud)) b.mud = b.mud.filter(k => k !== 'dinheiro');
    } else if (nDin(b.d.dinheiro) !== nDin(dinAtual)) {
      liberaDin = !!(await confereAdm(b.adm_nome, b.adm_senha));
      if (!liberaDin && exD && !exD.d.pkt_bonus && b.d.pkt_bonus === true && nDin(dinAtual) === 0 && nDin(b.d.dinheiro) === 1000) liberaDin = true;
      if (!liberaDin) {
        if (!exD) b.d.dinheiro = '0'; else if (dinAtual !== undefined) b.d.dinheiro = dinAtual; else delete b.d.dinheiro;
        dinheiroIgnorado = Array.isArray(b.mud) ? b.mud.includes('dinheiro') : true;   // só avisa se o navegador de fato mexeu nele
        if (Array.isArray(b.mud)) b.mud = b.mud.filter(k => k !== 'dinheiro');
      }
    }

    // limite: cada player só pode ter LIM_ATIVAS fichas ativas (vale para criar ficha nova e para reativar uma desativada).
    // fichas criadas pelo ADM (player_id 'admin') não têm limite
    if (!b.d.desativada) {
      const ex = await lerEx();
      if (!ex || ex.d?.desativada) {   // ficha nova ou sendo reativada (já ativa e só editando: não conta)
        const pid = ex ? ex.player_id : b.player_id;   // numa ficha existente vale o dono gravado, não o que o navegador mandou
        if (pid != null && pid !== 'admin' && await fichasAtivasDoDono(slug, pid, ex?.d?.player ?? b.d.player) >= LIM_ATIVAS)
          return res.status(409).json({ error: `Limite atingido: cada player só pode ter ${LIM_ATIVAS} fichas ativas. Desative uma das fichas antigas para criar ou reativar outra.`, code: 'limite' });
      }
    }

    const novas = {};   // kind -> {path, buf}
    const urls = {};
    for (const kind of ['foto', 'banner', 'thumb']) {
      const p = parseImg(b[kind]);
      if (!p) urls[kind] = null;
      else if (p.url) urls[kind] = p.url;
      else {
        const path = `img/fichas/${slug}/${kind}-${hash(p.buf)}.${p.ext}`;
        novas[kind] = { path, buf: p.buf };
        urls[kind] = `${IMG_BASE}/${path}`;
      }
    }
    // fotos dos Pokémon "Modified" (d.time[i].foto / d.box[i].foto): data URI vira arquivo no GitHub e o JSON guarda só a URL
    const pkUrls = {}, pkEmUso = [];
    for (const K of ['time', 'box']) {
      const arr = Array.isArray(b.d[K]) ? b.d[K] : [];
      arr.forEach((x, i) => {
        if (!x || typeof x !== 'object' || !x.foto) return;
        let p; try { p = parseImg(x.foto); } catch (e) { e.status = 400; throw e; }
        if (!p) { delete x.foto; return; }
        if (p.url) { pkEmUso.push(p.url); return; }
        const path = `img/fichas/${slug}/pk-${hash(p.buf)}.${p.ext}`;
        novas['pk' + K + i] = { path, buf: p.buf };
        x.foto = `${IMG_BASE}/${path}`; pkUrls[K + '.' + i] = x.foto; pkEmUso.push(x.foto);
      });
    }
    const atualizado_em = new Date().toISOString();

    // 1) o Supabase confere o token e a permissão. Guarda só texto e URLs (sem base64).
    await sbRpc('ficha_salvar', { p_token: token, p_slug: slug, p_nome: nome, p_foto: urls.foto, p_banner: urls.banner, p_d: (await lerEx()) ? await dAtual(await lerEx()) : b.d });

    // 2) um único commit no GitHub: JSON + imagens novas + índice (+ apaga imagens antigas)
    const ficha = { slug, nome, player_id: b.player_id ?? null, foto: urls.foto, banner: urls.banner, thumb: urls.thumb, d: b.d, atualizado_em };
    let mesclado = null;   // {d, outros} quando houve merge com mudanças de outra pessoa
    let urlsFinal = urls, imagens = { mantidas: [], descartadas: [] };   // imagens que valem de fato depois da regra "nunca sobrescrever"
    await commit(async parent => {
      let fin = ficha; mesclado = null; urlsFinal = urls; imagens = { mantidas: [], descartadas: [] };
      // DONO: salvar nunca troca o dono de uma ficha que já existe (quem troca é a ação 'atribuir').
      // Vale o que está gravado no commit-pai; o player_id/d.player que o navegador mandou só vale para ficha NOVA.
      const tCur = await readFile(`data/fichas/${slug}.json`, parent);
      const cur0 = tCur ? JSON.parse(tCur) : null;
      if (cur0) { ficha.player_id = cur0.player_id ?? null; b.d.player = (await nomeAtual(cur0.player_id)) ?? cur0.d?.player ?? ''; }   // nome do player vem do id (sobrevive a renomear)
      // MERGE POR CAMPO: se a ficha mudou desde que o navegador a carregou (b.base), aplica por cima da versão atual
      // só os campos de `d` que ESTE usuário mexeu (b.mud). Só há conflito se o mesmo campo mudou dos dois lados.
      if (Array.isArray(b.mud) && b.base) {
        const cur = cur0;   // leitura exata do commit-pai (nunca atrasada)
        if (cur && cur.atualizado_em && cur.atualizado_em !== b.base) {
          const J = v => JSON.stringify(v);
          const sd = cur.d || {}, bd = (b.bd && typeof b.bd === 'object') ? b.bd : {}, nd = { ...sd }, conf = [];
          const mud = b.mud.map(String).filter(k => !['__proto__', 'constructor', 'prototype', 'player'].includes(k));
          const juntados = [];   // campos unificados item a item (o navegador precisa receber o resultado)
          for (const k of mud) {
            if (J(sd[k]) !== J(bd[k]) && J(sd[k]) !== J(b.d[k])) {   // mudou no servidor E no navegador, com valores diferentes
              const m = mesclaCampo(k, bd[k], b.d[k], sd[k]);   // Bag item a item · time/box slot a slot · dinheiro por diferença
              if (m && !m.conf.length) { nd[k] = m.v; juntados.push(k); continue; }
              conf.push(...(m ? m.conf : [k])); continue;
            }
            if (b.d[k] === undefined) delete nd[k]; else nd[k] = b.d[k];
          }
          if (conf.length) throw Object.assign(new Error(`Os campos (${conf.join(', ')}) foram alterados em outro lugar ao mesmo tempo que você (uso de item, compra, outra pessoa...). Recarregue a página antes de salvar para não perder essas mudanças.`), { status: 409, code: 'conflito', campos: conf });
          const outros = {};   // campos que a outra pessoa mudou e que o navegador ainda não tem
          for (const k of Object.keys(nd)) if ((!mud.includes(k) || juntados.includes(k)) && J(nd[k]) !== J(b.d[k])) outros[k] = nd[k];
          fin = { ...ficha, d: nd };
          mesclado = { d: nd, outros };
        }
      }
      // IMAGENS (foto/banner/thumb) NUNCA sobrescrevem uma imagem trocada em outro lugar: se a ficha mudou desde que o navegador a
      // carregou E a imagem gravada é diferente da que o navegador conhecia (b.bi), vale a gravada. O navegador recebe o motivo em
      // `imagens` e avisa na tela. `mantidas` = ele só reenviou a versão velha; `descartadas` = ele tinha enviado uma imagem NOVA.
      let nv = novas, uf = urls;
      if (cur0 && b.base && cur0.atualizado_em && cur0.atualizado_em !== b.base) {
        nv = { ...novas }; uf = { ...urls };
        const bi = b.bi && typeof b.bi === 'object' ? b.bi : null, mantem = new Set();
        for (const kind of ['foto', 'banner', 'thumb']) {
          const gravada = cur0[kind] ?? null, minha = uf[kind] ?? null;
          const fora = bi && kind in bi ? gravada !== (bi[kind] ?? null)   // mudou em outro lugar desde que eu carreguei
                                        : !nv[kind] && minha !== gravada;   // sem `bi`: URL diferente da gravada = versão velha reenviada
          if (fora && minha !== gravada) mantem.add(kind);
        }
        if (mantem.has('foto') || mantem.has('thumb')) { mantem.add('foto'); mantem.add('thumb'); }   // thumb é derivada da foto: andam juntas
        for (const kind of mantem) {
          if (nv[kind]) { delete nv[kind]; imagens.descartadas.push(kind); } else imagens.mantidas.push(kind);
          uf[kind] = cur0[kind] ?? null;
        }
        if (mantem.size) fin = { ...fin, foto: uf.foto, banner: uf.banner, thumb: uf.thumb };
      }
      urlsFinal = uf;
      if (!liberaDin && cur0) {   // sem permissão: o dinheiro é o que está gravado NESTE commit (o banco pode ter mexido há pouco)
        fin = { ...fin, d: { ...fin.d } };
        if (cur0.d && cur0.d.dinheiro !== undefined) fin.d.dinheiro = cur0.d.dinheiro; else delete fin.d.dinheiro;
        if (loja !== null) {   // item e dinheiro entram no MESMO commit
          const novo = nDin(cur0.d && cur0.d.dinheiro) - loja;
          if (novo < 0) throw Object.assign(new Error('Saldo insuficiente na ficha.'), { status: 409, code: 'saldo' });
          fin.d.dinheiro = b.d.dinheiro = fmtDin(novo);
        }
      }
      if (cur0) WT.protegerTroca(cur0.d, fin.d);   // a mensagem do Wonder Trade é fixa, para qualquer um
      const ch = [{ path: `data/fichas/${slug}.json`, content: JSON.stringify(fin) }];
      // as 3 leituras são independentes: disparam juntas (antes eram em fila)
      const pExist = listDir(`img/fichas/${slug}`, parent);
      const pIdx = readFile('data/index.json', parent);
      const pHist = (async () => {   // histórico: compara com a versão que está no GitHub agora
        try {
          const t = await readFile(`data/fichas/${slug}.json`, parent);
          await carregaEvo();   // linha evolutiva (evoluiu/desevoluiu); se falhar, segue sem
          return await mudancaHist(readFile, parent, marca(entradas(fin, b.por, diffFicha(t ? JSON.parse(t) : null, fin)), { sessao: limpaSessao(b.sessao), motivo: limpaMotivo(b.motivo) || undefined }));
        } catch (e) { console.warn('ficha-salvar: histórico falhou:', e.message); return null; }
      })();
      const [hist, existentes, idxTxt] = await Promise.all([pHist, pExist, pIdx]);
      if (hist) ch.push(hist);
      const manter = new Set(Object.values(nv).map(n => n.path));
      for (const [kind, n] of Object.entries(nv)) {
        ch.push({ path: n.path, content: n.buf });
      }
      // fotos de Pokémon em uso = as do resultado FINAL (inclui as que vieram de outra pessoa na mescla), não só as do navegador
      const pkFin = [];
      for (const K of ['time', 'box']) (Array.isArray(fin.d?.[K]) ? fin.d[K] : []).forEach(x => { if (x && typeof x === 'object' && typeof x.foto === 'string' && x.foto) pkFin.push(x.foto); });
      for (const f of existentes) {
        const kind = f.name.split('-')[0];
        const emUso = Object.values(uf).some(u => u && u.endsWith('/' + f.path)) || pkEmUso.some(u => u.endsWith('/' + f.path)) || pkFin.some(u => u.endsWith('/' + f.path));
        if (!manter.has(f.path) && !emUso && ['foto', 'banner', 'thumb', 'pk'].includes(kind)) ch.push({ path: f.path, content: null });
      }
      const idx = parseIdx(idxTxt).filter(x => x.slug !== slug);
      idx.push(indexEntry(fin));
      ch.push({ path: 'data/index.json', content: JSON.stringify(sortIdx(idx)) });
      return ch;
    }, `ficha: ${slug}`);

    // veio o motivo: também preenche as entradas anteriores da mesma edição (as que o autosave já gravou sem motivo)
    if (limpaSessao(b.sessao) && limpaMotivo(b.motivo).length >= 3) { try { await anexarMotivo(slug, limpaSessao(b.sessao), limpaMotivo(b.motivo)); } catch (e) { console.warn('ficha-salvar: motivo (anexar) falhou:', e.message); } }

    try { await sbRpc('ficha_salvar', { p_token: token, p_slug: slug, p_nome: nome, p_foto: urlsFinal.foto, p_banner: urlsFinal.banner, p_d: mesclado ? mesclado.d : b.d }); }
    catch (e) { console.warn('ficha-salvar: espelho Supabase falhou:', e.message); }   // o GitHub é a fonte da verdade

    return res.json({ ok: true, slug, foto: urlsFinal.foto, banner: urlsFinal.banner, thumb: urlsFinal.thumb, imagens, pk: pkUrls, atualizado_em, outros: mesclado ? mesclado.outros : undefined, player_id: ficha.player_id, player: (mesclado ? mesclado.d : b.d).player ?? '', dinheiro_ignorado: dinheiroIgnorado || undefined, dinheiro: loja !== null ? b.d.dinheiro : dinheiroIgnorado ? ((mesclado ? mesclado.d : b.d).dinheiro ?? null) : undefined });
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message || 'Erro ao salvar.', code: e.code, campos: e.campos });
  }
};
