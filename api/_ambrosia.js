// api/_ambrosia.js — Ambrosia Academy (aulas, avisos, matrículas e inscrições) em JSON no GitHub, no mesmo molde das fichas.
// (arquivo com "_" não conta como função na Vercel; é chamado pelo ficha-salvar.js)
//   GET  /api/ficha-salvar?ambrosia=1   -> { aulas, avisos, alunos, equipe, rematricula:{inicio,fim,aberta} }
//   GET  /api/ficha-salvar?cursos=1     -> data/ambrosia/cursos.json (leitura direta da API do GitHub, sem cache do raw)
//   POST { action:'ambrosia_matricular', token, slug, mod, curso, fmt, duracao?, inicial?, rematricula? }   aluno (token da ficha; vale também após recusa ou desligamento; rematricula:true só no período)
//   POST { action:'ambrosia_rematricula_salvar', nome, senha, inicio, fim }   ADM/MOD (datas AAAA-MM-DD; as duas vazias = sem rematrícula)
//   POST { action:'ambrosia_inscrever',  token, slug, aula_id }                              aluno
//   POST { action:'ambrosia_desligar',   token, slug, motivo? }                              aluno (encerra a própria matrícula: status 'desligada')
//   POST { action:'ambrosia_cancelar',   token, slug, aula_id }                              aluno
//   POST { action:'ambrosia_aula_salvar', nome, senha, aula:{id?,...} }   ADM/MOD
//   POST { action:'ambrosia_aula_apagar', nome, senha, id }               só ADM/chefe
//   POST { action:'ambrosia_aviso_salvar', nome, senha, aviso:{id?,...} } ADM/MOD
//   POST { action:'ambrosia_aviso_apagar', nome, senha, id }              ADM/MOD
//   POST { action:'ambrosia_matricula_status', nome, senha, slug, status, obs?, rem? }  ADM/MOD  (rem:true = age sobre o pedido de rematrícula)
//   POST { action:'ambrosia_matricula_apagar', nome, senha, slug, rem? }  só ADM/chefe (rem:true apaga só o pedido de rematrícula)
//   POST { action:'ambrosia_equipe_salvar', nome, senha, membro:{id?,nome,cargo,npc?} }  ADM/MOD  (npc = slug no NPCdex)
//   POST { action:'ambrosia_equipe_mover', nome, senha, id, dir:-1|1 }    ADM/MOD
//   POST { action:'ambrosia_equipe_importar', nome, senha, itens:[{nome,cargo,npc?}] }   ADM/MOD, só com a equipe vazia
//   POST { action:'ambrosia_equipe_apagar', nome, senha, id }             só ADM/chefe
//   POST { action:'ambrosia_equipe_perfil', nome, senha, id, cor_carimbo?, player? }   cor do carimbo "Recepcionado" (ADM, ou o membro ligado ao próprio player) e player do membro (só ADM)
//   POST { action:'ambrosia_cursos_salvar', nome, senha, cursos:{duracao_padrao,cursos:[...]} }  ADM/MOD (remover curso: só ADM/chefe)
// Curso adicional: quem tem uma modalidade ativa pode somar "Matrícula em Cursos" (ou o contrário). Fica em `extras`, sem mexer na matrícula
// principal; ADM/MOD decidem com ambrosia_matricula_status/apagar + { extra: id }.
// Cada matrícula, inscrição ou cancelamento é UM commit (como nas fichas): o arquivo do aluno e o índice são lidos de dentro
// do commit (`parent`), então pedidos simultâneos de alunos diferentes não se atropelam.
// Arquivos: data/ambrosia/aulas.json, avisos.json, index.json (resumo dos alunos) e alunos/<slug>.json.
const { readFile, commit } = require('./_gh');
const ST = require('./_staff');
const SITE = 'ambrosiacademy';   // nome do site na lista kp_staff (mods[SITE])
const P = { aulas: 'data/ambrosia/aulas.json', avisos: 'data/ambrosia/avisos.json', equipe: 'data/ambrosia/equipe.json', cursos: 'data/ambrosia/cursos.json', idx: 'data/ambrosia/index.json', remat: 'data/ambrosia/rematricula.json', aluno: s => `data/ambrosia/alunos/${s}.json` };
const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;
const SLUG_NPC = /^[\w-]{1,80}$/;   // slug do NPC no NPCdex
const MODS = ['Matrícula Regular', 'Matrícula Parcial', 'Matrícula Temporária', 'Matrícula Livre', 'Matrícula em Cursos'];
const CURSOS = ['Batalha e Estratégia', 'Ecologia dos Biomas', 'Criação e Cuidados', 'Treinamento de Campo', 'Exploração', 'Agricultura e Botânica', 'Ciências Pokémon', 'Tecnologia', 'Culinária', 'Outro (informar à secretaria)'];
const DEPTOS = ['Ecologia e Exploração', 'Treinamento e Desenvolvimento', 'Botânica e Agricultura', 'Tecnologia e Desenvolvimento Técnico', 'Artes, Cultura e Expressão', 'A escolher'];
const FMTS = ['Presencial', 'Remoto', 'Externo (campo)', 'Híbrido'];
const STATUS = ['pendente', 'aprovada', 'recusada', 'desligada'];
// Regular, Parcial e Livre: departamento fixo "Todos" (veem todas as aulas). Temporária e em Cursos: só o departamento escolhido.
const MODS_TODOS = ['Matrícula Regular', 'Matrícula Parcial', 'Matrícula Livre'];
const MODS_DEPTO = ['Matrícula Temporária', 'Matrícula em Cursos'];
const nrm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
// departamento a que a matrícula dá acesso; null = todos (também quando é "Outro", que a secretaria ainda vai definir)
function deptoDe(m) {
  const c = txt(m && m.curso, 80);
  return m && MODS_DEPTO.includes(m.mod) && c && !/^outro\b/i.test(c) ? c : null;
}

const EM_CURSOS = 'Matrícula em Cursos';
const ativa = m => !!m && ['pendente', 'aprovada'].includes(m.status);
// `novo` (aprovado) vira a matrícula principal; um curso que estava como principal continua valendo como adicional
function promover(a, novo) {
  const velha = a.matricula;
  if (velha && velha.mod === EM_CURSOS && novo.mod !== EM_CURSOS && ativa(velha)) a.extras = [...arr(a.extras), { ...velha, id: nid('x') }];
  else if (velha) { a.historico = [...arr(a.historico), velha]; novo.desde = velha.desde || velha.criado; }
  a.matricula = novo;
}

const erro = (status, msg) => Object.assign(new Error(msg), { status });
const arr = x => Array.isArray(x) ? x : [];
const txt = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const txtL = (v, n) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n);
const nid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const escolha = (v, lista, rot) => { if (!lista.includes(v)) throw erro(400, rot + ' inválido.'); return v; };
async function lerJ(path, parent) { const t = await readFile(path, parent); if (t == null) return null; try { return JSON.parse(t); } catch { return null; } }
const entrada = a => ({ slug: a.slug, nome: a.nome, player: a.player || '', player_id: a.player_id ?? null, matricula: a.matricula || null, rematricula: a.rematricula || null, extras: arr(a.extras), inscricoes: arr(a.inscricoes).map(i => i.aula_id), atualizado_em: a.atualizado_em });
const ordena = l => l.sort((x, y) => String(x.nome).localeCompare(String(y.nome), 'pt-BR'));

async function lista(res) {
  res.setHeader('Cache-Control', 'no-store');
  const [aulas, avisos, alunos, equipe, rematricula] = await Promise.all([lerJ(P.aulas), lerJ(P.avisos), lerJ(P.idx), lerJ(P.equipe), periodo()]);
  return res.status(200).json({ aulas: arr(aulas), avisos: arr(avisos), alunos: arr(alunos), equipe: arr(equipe), rematricula });
}

// ---- período de rematrícula (data/ambrosia/rematricula.json), datas no horário de Brasília, fim incluso ----
const REMAT_PADRAO = { inicio: '2026-12-15', fim: '2026-12-31' };   // vale enquanto a Administração não salvar outro
const diaBR = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
async function periodo(parent) {
  const j = (await lerJ(P.remat, parent)) || REMAT_PADRAO, inicio = j.inicio || '', fim = j.fim || '', hoje = diaBR(new Date());
  return { inicio, fim, aberta: !!(inicio && fim && hoje >= inicio && hoje <= fim) };
}

// ---- cursos independentes (data/ambrosia/cursos.json) ----
// Cada curso tem um `id`. Arquivos antigos não têm: o id vem do nome (estável) e passa a ser gravado no 1º salvamento.
const ICONES = ['bussola', 'planta', 'fossil', 'ball', 'chef', 'livro'];
const idCurso = c => (c && c.id) ? String(c.id) : 'c-' + nrm(c && c.nome).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const comIds = l => arr(l).filter(c => c && typeof c === 'object' && txt(c.nome, 80)).map(c => ({ ...c, id: idCurso(c) }));
async function cursos(res) {
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=15');
  const j = await lerJ(P.cursos);
  if (!j || typeof j !== 'object') return res.status(404).json({ error: 'cursos.json não encontrado.' });
  return res.status(200).json({ ...j, cursos: comIds(j.cursos) });
}

// um commit por pedido: lê o aluno e o índice dentro do commit, aplica `fn` e grava os dois juntos.
// f0 = ficha do dono (cria o registro do aluno se ainda não existe); sem f0, o aluno precisa existir (ações de ADM/MOD).
async function mexerAluno(slug, f0, fn, msg) {
  let saida = null;
  await commit(async parent => {
    let a = await lerJ(P.aluno(slug), parent);
    if (!a && !f0) throw erro(404, 'Aluno não encontrado.');
    a = a || { slug, matricula: null, inscricoes: [] };
    if (f0) { a.nome = f0.nome; a.player = (f0.d && f0.d.player) || ''; a.player_id = f0.player_id ?? null; }
    a.inscricoes = arr(a.inscricoes);
    saida = await fn(a, parent);
    if (!saida.mudou) return [];
    a.atualizado_em = new Date().toISOString();
    const idx = arr(await lerJ(P.idx, parent)).filter(x => x && x.slug !== slug);
    idx.push(entrada(a));
    return [{ path: P.aluno(slug), content: JSON.stringify(a) }, { path: P.idx, content: JSON.stringify(ordena(idx)) }];
  }, msg);
  return saida;
}

// ---- aluno: token da ficha, conferido por donoOk (mesma regra de editar a ficha) ----
async function acaoAluno(action, b, res, donoOk) {
  const slug = String(b.slug || '');
  if (!b.token || typeof b.token !== 'string') throw erro(401, 'Sessão ausente.');
  if (!SLUG.test(slug)) throw erro(400, 'Slug inválido.');
  const f0 = await donoOk(b.token, slug);
  if (action === 'ambrosia_matricular') {
    const mod = escolha(b.mod, MODS, 'Modalidade'), fmt = escolha(b.fmt, FMTS, 'Formato');
    // departamentos do formulário e cursos independentes cadastrados na Administração também valem
    const extras = MODS_TODOS.includes(mod) ? [] : arr(((await lerJ(P.cursos)) || {}).cursos).map(c => txt(c && c.nome, 80)).filter(Boolean);
    const curso = MODS_TODOS.includes(mod) ? 'Todos' : escolha(b.curso, [...CURSOS, ...DEPTOS, ...extras], 'Curso');
    const remat = b.rematricula === true;
    const duracao = mod === 'Matrícula Temporária' ? txt(b.duracao, 60) : '', inicial = txt(b.inicial, 60);
    const r = await mexerAluno(slug, f0, async (a, parent) => {
      const pedido = { status: 'pendente', mod, curso, fmt, duracao, inicial, obs: '', criado: new Date().toISOString() };
      // curso além da modalidade normal (ou modalidade normal para quem só tem curso): não substitui nada
      const m = a.matricula;
      if (ativa(m) && ((mod === EM_CURSOS && (m.mod !== EM_CURSOS || nrm(m.curso) !== nrm(curso))) || (mod !== EM_CURSOS && m.mod === EM_CURSOS && !remat))) {
        const igual = x => mod === EM_CURSOS ? x.mod === mod && nrm(x.curso) === nrm(curso) : x.mod !== EM_CURSOS;
        const ja = arr(a.extras).find(x => igual(x) && ativa(x));
        if (ja) return { mudou: false, repetida: true, status: ja.status };
        a.extras = [...arr(a.extras).filter(x => !igual(x)), { id: nid('x'), ...pedido }];
        return { mudou: true, status: 'pendente' };
      }
      if (remat) {
        const p = await periodo(parent);
        if (!p.aberta) throw erro(403, 'O período de rematrícula não está aberto.');
        pedido.rematricula = true;
        // quem está aprovado continua aprovado: o pedido fica à parte até a secretaria decidir
        if (a.matricula && a.matricula.status === 'aprovada') {
          if (a.matricula.rematricula && diaBR(new Date(a.matricula.criado)) >= p.inicio) return { mudou: false, repetida: true, status: 'aprovada' };
          if (a.rematricula && a.rematricula.status === 'pendente') return { mudou: false, repetida: true, status: 'pendente' };
          a.rematricula = pedido;
          return { mudou: true, status: 'pendente' };
        }
      }
      // recusada ou desligada pode pedir matrícula de novo; a anterior vai para o histórico
      if (a.matricula && !['recusada', 'desligada'].includes(a.matricula.status)) return { mudou: false, repetida: true, status: a.matricula.status };
      if (a.matricula && a.matricula.status === 'desligada') a.historico = [...arr(a.historico), a.matricula];
      delete a.rematricula;
      delete a.extras;
      a.matricula = pedido;
      return { mudou: true, status: 'pendente' };
    }, `ambrosia: matrícula (${slug})`);
    return res.json({ ok: true, repetida: !!r.repetida, status: r.status });
  }
  if (action === 'ambrosia_desligar') {
    const motivo = txt(b.motivo, 300);
    const r = await mexerAluno(slug, f0, async (a, parent) => {
      if (!a.matricula || a.matricula.status !== 'aprovada') throw erro(409, 'Só é possível se desligar com a matrícula aprovada.');
      // libera as vagas: some só com as inscrições em aulas que ainda não aconteceram (o histórico das passadas fica)
      const aulas = arr(await lerJ(P.aulas, parent)), agora = Date.now();
      a.inscricoes = a.inscricoes.filter(i => { const au = aulas.find(x => x && x.id === i.aula_id); return au && new Date(au.data).getTime() < agora; });
      a.matricula = { ...a.matricula, status: 'desligada', desligado: new Date().toISOString(), motivo };
      delete a.rematricula;
      delete a.extras;
      return { mudou: true };
    }, `ambrosia: desligamento (${slug})`);
    return res.json({ ok: true, status: 'desligada' });
  }
  const id = txt(b.aula_id, 40);
  if (!id) throw erro(400, 'Aula inválida.');
  if (action === 'ambrosia_inscrever') {
    const r = await mexerAluno(slug, f0, async (a, parent) => {
      if (!a.matricula || a.matricula.status !== 'aprovada') throw erro(403, 'A matrícula ainda não foi aprovada.');
      const aula = arr(await lerJ(P.aulas, parent)).find(x => x && x.id === id);
      if (!aula || !aula.pub) throw erro(404, 'Aula não encontrada.');
      const depto = deptoDe(a.matricula);
      const extra = arr(a.extras).some(x => x.status === 'aprovada' && nrm(x.curso) === nrm(aula.curso));
      if (depto && !extra && nrm(aula.curso) !== nrm(depto)) throw erro(403, 'Esta aula não é do seu departamento (' + depto + ').');
      if (a.inscricoes.some(i => i.aula_id === id)) return { mudou: false, repetida: true };
      if (aula.vagas > 0) {
        const n = arr(await lerJ(P.idx, parent)).filter(x => x && x.slug !== slug && arr(x.inscricoes).includes(id)).length;
        if (n >= aula.vagas) throw erro(409, 'Turma cheia.');
      }
      a.inscricoes.push({ aula_id: id, em: new Date().toISOString() });
      return { mudou: true };
    }, `ambrosia: inscrição ${id} (${slug})`);
    return res.json({ ok: true, repetida: !!r.repetida });
  }
  const r = await mexerAluno(slug, f0, async a => {
    const n = a.inscricoes.length;
    a.inscricoes = a.inscricoes.filter(i => i.aula_id !== id);
    return { mudou: a.inscricoes.length !== n };
  }, `ambrosia: cancelar inscrição ${id} (${slug})`);
  return res.json({ ok: true, removida: !!r.mudou });
}

// ---- ADM/MOD: nome + senha do player, papel lido de config.kp_staff (mods[SITE]) ----
async function quemE(b) {
  const nome = String(b.admin_nome || b.nome || ''), senha = String(b.admin_senha || b.senha || '');
  if (!nome || !senha) throw erro(401, 'Informe o nome e a senha do player.');
  const eu = await ST.verificarPlayer(nome, senha);
  if (!eu) throw erro(403, 'Nome ou senha incorretos.');
  const p = ST.papel(await ST.lerStaff(), eu.nome, SITE);
  if (p !== 'chefe' && p !== 'admin' && p !== 'mod') throw erro(403, 'Acesso restrito a ADM e MOD.');
  return { nome: eu.nome, adm: p === 'chefe' || p === 'admin' };
}

async function acaoStaff(action, b, res) {
  const eu = await quemE(b), agora = new Date().toISOString();
  const soAdm = () => { if (!eu.adm) throw erro(403, 'Só ADM apaga aulas e matrículas.'); };

  if (action === 'ambrosia_aula_salvar') {
    const a = b.aula || {}, data = new Date(a.data), titulo = txt(a.titulo, 120);
    if (!titulo || isNaN(data)) throw erro(400, 'Informe o título e a data da aula.');
    const d = { titulo, disciplina: txt(a.disciplina, 80), curso: txt(a.curso, 80), prof: txt(a.prof, 80), data: data.toISOString(), fmt: txt(a.fmt, 40), local: txt(a.local, 200), enfase: txt(a.enfase, 160),
      vagas: Math.max(0, Math.min(999, parseInt(a.vagas, 10) || 0)), desc: txtL(a.desc, 1500), pub: !!a.pub };
    let id = null;
    await commit(async parent => {
      const l = arr(await lerJ(P.aulas, parent)), i = a.id ? l.findIndex(x => x && x.id === a.id) : -1;
      if (a.id && i < 0) throw erro(404, 'Aula não encontrada.');
      if (i >= 0) { l[i] = { ...l[i], ...d, por: eu.nome, atualizado_em: agora }; id = l[i].id; }
      else { id = nid('a'); l.push({ id, ...d, criado: agora, por: eu.nome }); }
      return [{ path: P.aulas, content: JSON.stringify(l) }];
    }, `ambrosia: aula ${d.titulo}`);
    return res.json({ ok: true, id });
  }

  if (action === 'ambrosia_aula_apagar') {
    soAdm();
    const id = txt(b.id, 40);
    await commit(async parent => {
      const l = arr(await lerJ(P.aulas, parent));
      if (!l.some(x => x && x.id === id)) throw erro(404, 'Aula não encontrada.');
      const ch = [{ path: P.aulas, content: JSON.stringify(l.filter(x => x && x.id !== id)) }];
      const idx = arr(await lerJ(P.idx, parent));
      for (const e of idx) {   // tira a aula das inscrições dos alunos, tudo no mesmo commit
        if (!e || !arr(e.inscricoes).includes(id)) continue;
        const al = await lerJ(P.aluno(e.slug), parent);
        if (al) { al.inscricoes = arr(al.inscricoes).filter(i => i.aula_id !== id); al.atualizado_em = agora; ch.push({ path: P.aluno(e.slug), content: JSON.stringify(al) }); }
        e.inscricoes = arr(e.inscricoes).filter(x => x !== id);
      }
      if (ch.length > 1) ch.push({ path: P.idx, content: JSON.stringify(idx) });
      return ch;
    }, `ambrosia: apagar aula ${id}`);
    return res.json({ ok: true });
  }

  if (action === 'ambrosia_aviso_salvar') {
    const a = b.aviso || {}, titulo = txt(a.titulo, 120), texto = txtL(a.texto, 2000);
    if (!titulo || !texto) throw erro(400, 'Informe o título e o texto do aviso.');
    await commit(async parent => {
      const l = arr(await lerJ(P.avisos, parent)), i = a.id ? l.findIndex(x => x && x.id === a.id) : -1;
      if (a.id && i < 0) throw erro(404, 'Aviso não encontrado.');
      if (i >= 0) l[i] = { ...l[i], titulo, texto, fixado: !!a.fixado, por: eu.nome, atualizado_em: agora };
      else l.unshift({ id: nid('v'), titulo, texto, fixado: !!a.fixado, criado: agora, por: eu.nome });
      return [{ path: P.avisos, content: JSON.stringify(l) }];
    }, `ambrosia: aviso ${titulo}`);
    return res.json({ ok: true });
  }

  if (action === 'ambrosia_aviso_apagar') {
    const id = txt(b.id, 40);
    await commit(async parent => {
      const l = arr(await lerJ(P.avisos, parent));
      if (!l.some(x => x && x.id === id)) throw erro(404, 'Aviso não encontrado.');
      return [{ path: P.avisos, content: JSON.stringify(l.filter(x => x && x.id !== id)) }];
    }, `ambrosia: apagar aviso ${id}`);
    return res.json({ ok: true });
  }

  // ---- equipe da escola (a página Equipe usa esta lista; `npc` liga o membro à ficha no NPCdex) ----
  if (action === 'ambrosia_equipe_salvar') {
    const m = b.membro || {}, nome = txt(m.nome, 80), cargo = txt(m.cargo, 160), npc = txt(m.npc, 80), dinamica = txt(m.dinamica, 200);
    const player = m.player === undefined ? undefined : txt(m.player, 60);   // player que usa este membro na Administração (só ADM mexe)
    const lista = (v, n) => [...new Set(arr(v).map(x => txt(x, 80)).filter(Boolean))].slice(0, n);
    const departamentos = lista(m.departamentos, 12), disciplinas = lista(m.disciplinas, 30);
    if (!nome) throw erro(400, 'Informe o nome do membro da equipe.');
    if (npc && !SLUG_NPC.test(npc)) throw erro(400, 'Vínculo com o NPCdex inválido.');
    let id = null;
    await commit(async parent => {
      const l = arr(await lerJ(P.equipe, parent)), i = m.id ? l.findIndex(x => x && x.id === m.id) : -1;
      if (m.id && i < 0) throw erro(404, 'Membro não encontrado.');
      if (i >= 0) {
        l[i] = { ...l[i], nome, cargo, dinamica, npc, departamentos, disciplinas, por: eu.nome, atualizado_em: agora }; id = l[i].id;
        if (eu.adm && player !== undefined) { if (player) l[i].player = player; else delete l[i].player; }
      }
      else { id = nid('e'); l.push({ id, nome, cargo, dinamica, npc, departamentos, disciplinas, ...(eu.adm && player ? { player } : {}), criado: agora, por: eu.nome }); }
      return [{ path: P.equipe, content: JSON.stringify(l) }];
    }, `ambrosia: equipe ${nome}`);
    return res.json({ ok: true, id });
  }

  // ---- perfil do membro: cor do carimbo "Recepcionado" e player ligado ao membro ----
  // ADM muda a cor de qualquer membro e liga/desliga o player; o membro ligado ao próprio player (MOD) muda só a própria cor.
  if (action === 'ambrosia_equipe_perfil') {
    const id = txt(b.id, 40), cor = b.cor_carimbo === undefined ? undefined : txt(b.cor_carimbo, 7), player = b.player === undefined ? undefined : txt(b.player, 60);
    if (cor !== undefined && cor !== '' && !/^#[0-9a-f]{6}$/i.test(cor)) throw erro(400, 'Cor inválida (use o formato #rrggbb).');
    if (player !== undefined && !eu.adm) throw erro(403, 'Só ADM liga o player ao membro da equipe.');
    const igual = (x, y) => nrm(x).replace(/\s+/g, '') === nrm(y).replace(/\s+/g, '');
    await commit(async parent => {
      const l = arr(await lerJ(P.equipe, parent)), i = l.findIndex(x => x && x.id === id);
      if (i < 0) throw erro(404, 'Membro não encontrado.');
      if (!eu.adm && !(l[i].player && igual(l[i].player, eu.nome))) throw erro(403, 'Você só muda a cor do carimbo do membro ligado ao seu player.');
      const novo = { ...l[i], por: eu.nome, atualizado_em: agora };
      if (cor !== undefined) { if (cor) novo.cor_carimbo = cor.toLowerCase(); else delete novo.cor_carimbo; }
      if (player !== undefined) { if (player) novo.player = player; else delete novo.player; }
      l[i] = novo;
      return [{ path: P.equipe, content: JSON.stringify(l) }];
    }, `ambrosia: perfil da equipe ${id}`);
    return res.json({ ok: true });
  }

  if (action === 'ambrosia_equipe_mover') {
    const id = txt(b.id, 40), dir = Number(b.dir) < 0 ? -1 : 1;
    await commit(async parent => {
      const l = arr(await lerJ(P.equipe, parent)), i = l.findIndex(x => x && x.id === id), j = i + dir;
      if (i < 0) throw erro(404, 'Membro não encontrado.');
      if (j < 0 || j >= l.length) return [];
      [l[i], l[j]] = [l[j], l[i]];
      return [{ path: P.equipe, content: JSON.stringify(l) }];
    }, `ambrosia: ordem da equipe`);
    return res.json({ ok: true });
  }

  if (action === 'ambrosia_equipe_importar') {
    const itens = arr(b.itens).slice(0, 60).map(x => ({ nome: txt(x && x.nome, 80), cargo: txt(x && x.cargo, 160), npc: SLUG_NPC.test(txt(x && x.npc, 80)) ? txt(x.npc, 80) : '' })).filter(x => x.nome);
    if (!itens.length) throw erro(400, 'Nada para importar.');
    await commit(async parent => {
      if (arr(await lerJ(P.equipe, parent)).length) throw erro(409, 'A equipe já tem membros.');
      return [{ path: P.equipe, content: JSON.stringify(itens.map((x, i) => ({ id: nid('e') + i, ...x, criado: agora, por: eu.nome }))) }];
    }, `ambrosia: importar equipe`);
    return res.json({ ok: true });
  }

  if (action === 'ambrosia_equipe_apagar') {
    if (!eu.adm) throw erro(403, 'Só ADM remove membros da equipe.');
    const id = txt(b.id, 40);
    await commit(async parent => {
      const l = arr(await lerJ(P.equipe, parent));
      if (!l.some(x => x && x.id === id)) throw erro(404, 'Membro não encontrado.');
      return [{ path: P.equipe, content: JSON.stringify(l.filter(x => x && x.id !== id)) }];
    }, `ambrosia: remover da equipe ${id}`);
    return res.json({ ok: true });
  }

  if (action === 'ambrosia_cursos_salvar') {
    const c = b.cursos;
    if (!c || typeof c !== 'object' || !Array.isArray(c.cursos)) throw erro(400, 'Lista de cursos inválida.');
    if (c.cursos.length > 60) throw erro(400, 'Cursos demais (máximo 60).');
    const nomes = new Set(), ids = new Set(), novos = [];
    for (const x of c.cursos) {
      if (!x || typeof x !== 'object') continue;
      const nome = txt(x.nome, 80);
      if (!nome) throw erro(400, 'Todo curso precisa de nome.');
      if (nomes.has(nrm(nome))) throw erro(400, `Já existe um curso chamado “${nome}”.`);
      nomes.add(nrm(nome));
      let id = x.id ? txt(x.id, 60) : nid('c');
      if (ids.has(id)) id = nid('c');
      ids.add(id);
      const extra = {};   // campos que o site ainda não conhece não se perdem
      for (const [k, v] of Object.entries(x)) if (!['__proto__', 'constructor', 'prototype'].includes(k) && ['string', 'number', 'boolean'].includes(typeof v)) extra[k] = typeof v === 'string' ? v.slice(0, 300) : v;
      novos.push({ ...extra, id, nome, departamento: txt(x.departamento, 80), professor: txt(x.professor, 80) || 'A definir', duracao: txt(x.duracao, 60),
        icone: ICONES.includes(x.icone) ? x.icone : 'livro', descricao: txtL(x.descricao, 1500), ativo: x.ativo !== false });
    }
    await commit(async parent => {
      const atual = (await lerJ(P.cursos, parent)) || {};
      if (!eu.adm && comIds(atual.cursos).some(v => !ids.has(v.id))) throw erro(403, 'Só ADM remove cursos.');
      const out = { ...atual, duracao_padrao: txt(c.duracao_padrao, 60) || txt(atual.duracao_padrao, 60) || '12 semanas', cursos: novos };
      const novoTxt = JSON.stringify(out, null, 2) + '\n';
      if (await readFile(P.cursos, parent) === novoTxt) return [];
      return [{ path: P.cursos, content: novoTxt }];
    }, 'ambrosia: cursos');
    return res.json({ ok: true, cursos: novos.map(x => ({ id: x.id, nome: x.nome })) });
  }

  if (action === 'ambrosia_rematricula_salvar') {
    const inicio = txt(b.inicio, 10), fim = txt(b.fim, 10);
    const data = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s)) && new Date(s).toISOString().slice(0, 10) === s;
    if ((inicio || fim) && !(data(inicio) && data(fim))) throw erro(400, 'Informe a data de abertura e a de encerramento.');
    if (inicio > fim) throw erro(400, 'O encerramento não pode ser antes da abertura.');
    await commit(async () => [{ path: P.remat, content: JSON.stringify({ inicio, fim, por: eu.nome, atualizado_em: agora }) }], 'ambrosia: período de rematrícula');
    return res.json({ ok: true });
  }

  const slug = String(b.slug || '');
  if (!SLUG.test(slug)) throw erro(400, 'Slug inválido.');

  if (action === 'ambrosia_matricula_status' && b.extra) {
    const status = escolha(b.status, ['pendente', 'aprovada', 'recusada'], 'Status'), obs = txt(b.obs, 300), id = txt(b.extra, 40);
    await mexerAluno(slug, null, async a => {
      const i = arr(a.extras).findIndex(x => x.id === id);
      if (i < 0) throw erro(404, 'Pedido não encontrado.');
      const novo = { ...a.extras[i], status, obs, analisadoPor: eu.nome, analisadoEm: agora };
      if (status === 'aprovada' && novo.mod !== EM_CURSOS) {   // modalidade normal de quem só tinha curso
        a.extras.splice(i, 1);
        delete novo.id;
        promover(a, novo);
      } else a.extras[i] = novo;
      return { mudou: true };
    }, `ambrosia: curso adicional ${status} (${slug})`);
    return res.json({ ok: true });
  }

  if (action === 'ambrosia_matricula_status' && b.rem === true) {
    const status = escolha(b.status, ['pendente', 'aprovada', 'recusada'], 'Status'), obs = txt(b.obs, 300);
    await mexerAluno(slug, null, async a => {
      if (!a.rematricula) throw erro(404, 'Este aluno não tem pedido de rematrícula.');
      const novo = { ...a.rematricula, status, obs, analisadoPor: eu.nome, analisadoEm: agora };
      if (status === 'aprovada') {   // a rematrícula vira a matrícula atual; a anterior vai para o histórico
        promover(a, novo);
        delete a.rematricula;
      } else a.rematricula = novo;
      return { mudou: true };
    }, `ambrosia: rematrícula ${status} (${slug})`);
    return res.json({ ok: true });
  }

  if (action === 'ambrosia_matricula_status') {
    const status = escolha(b.status, STATUS, 'Status'), obs = txt(b.obs, 300);
    await mexerAluno(slug, null, async a => {
      if (!a.matricula) throw erro(404, 'Este aluno não tem matrícula.');
      const { desligado, motivo, ...resto } = a.matricula;   // reativar/aprovar limpa os dados do desligamento
      a.matricula = { ...resto, status, obs, analisadoPor: eu.nome, analisadoEm: agora };
      if (status === 'desligada') { a.matricula.desligado = desligado || agora; if (motivo) a.matricula.motivo = motivo; delete a.rematricula; delete a.extras; }
      return { mudou: true };
    }, `ambrosia: matrícula ${status} (${slug})`);
    return res.json({ ok: true });
  }

  if (action === 'ambrosia_matricula_apagar') {
    soAdm();
    if (b.extra) {   // apaga só o curso adicional
      const id = txt(b.extra, 40);
      await mexerAluno(slug, null, async a => { const n = arr(a.extras).length; a.extras = arr(a.extras).filter(x => x.id !== id); return { mudou: a.extras.length !== n }; }, `ambrosia: apagar curso adicional (${slug})`);
      return res.json({ ok: true });
    }
    if (b.rem === true) {   // apaga só o pedido de rematrícula, nunca o aluno
      await mexerAluno(slug, null, async a => { if (!a.rematricula) return { mudou: false }; delete a.rematricula; return { mudou: true }; }, `ambrosia: apagar rematrícula (${slug})`);
      return res.json({ ok: true });
    }
    await commit(async parent => {
      const idx = arr(await lerJ(P.idx, parent)).filter(x => x && x.slug !== slug);
      return [{ path: P.aluno(slug), content: null }, { path: P.idx, content: JSON.stringify(idx) }];
    }, `ambrosia: apagar aluno (${slug})`);
    return res.json({ ok: true });
  }
  throw erro(400, 'Ação desconhecida.');
}

async function acao(action, b, res, donoOk) {
  if (['ambrosia_matricular', 'ambrosia_inscrever', 'ambrosia_cancelar', 'ambrosia_desligar'].includes(action)) return acaoAluno(action, b, res, donoOk);
  return acaoStaff(action, b, res);
}
module.exports = { lista, cursos, acao };
