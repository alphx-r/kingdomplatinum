// api/_bank.js — bancos do RPG: Chrysos Bank (moderno) e Banco de Nendo (antiquado).
// Um JSON por personagem e por banco: data/bank/<banco>/<id>.json (GitHub). O arquivo nasce quando o player
// responde onde está o dinheiro dele (primeiro acesso). Cron da Vercel, sem banco de dados.
// Variáveis na Vercel: GITHUB_TOKEN, CRON_SECRET e, se o repo for outro, BANK_REPO
// CommonJS, como o resto de api/ (ficha-salvar.js usa require).
const { randomInt, randomBytes, createHash } = require('node:crypto');
const REPO = process.env.BANK_REPO || 'alphx-r/kpfichas_db';

// Regras de cada banco. O Banco de Nendo está só em RASCUNHO (ativo:false): ver docs/banco-nendo-escopo.md
const BANCOS = {
  chrysos: { nome: 'Chrysos Bank', sufixo: 'CHRYSOS', ativo: true, cartoes: true, juros: { 3: .03, 6: .05, 12: .08 }, limite: 20000, multa: .10 },
  nendo: { nome: 'Banco de Nendo', sufixo: 'NENDO', ativo: false, cartoes: false, juros: { 6: .04, 12: .07, 24: .12 }, limite: 50000, multa: .05 },
};
const bancoOk = b => Object.hasOwn(BANCOS, b);
const outroDe = b => Object.keys(BANCOS).find(x => x !== b);
const DIR = b => `https://api.github.com/repos/${REPO}/contents/data/bank/${b}`;

// o id vira nome de arquivo: só letras, números, _ e -
const idOk = id => typeof id === 'string' && /^[a-z0-9_-]{1,64}$/i.test(id);

const gh = (b, id, opts = {}) => fetch(id ? `${DIR(b)}/${id}.json` : DIR(b), { cache: 'no-store', ...opts, headers: {
  Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' } });

// lê a conta sem criar nada (null = ainda não abriu conta nesse banco)
async function lerConta(b, id) {
  if (!idOk(id)) throw new Error('Conta inválida');
  const r = await gh(b, id);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Leitura da conta: ${r.status}`);
  const c = JSON.parse(Buffer.from((await r.json()).content, 'base64').toString('utf8'));
  c.banco = b; garantir(c);
  return c;
}

// lê a conta, altera e grava; se o arquivo mudou no meio do caminho, refaz.
// `nova` (opcional) cria a conta quando o arquivo ainda não existe.
async function alterar(b, id, msg, fn, nova) {
  if (!idOk(id)) throw new Error('Conta inválida');
  for (let t = 0; t < 4; t++) {
    const r = await gh(b, id);
    if (!r.ok && r.status !== 404) throw new Error(`Leitura da conta: ${r.status}`);
    const arq = r.ok ? await r.json() : null;
    const c = arq ? JSON.parse(Buffer.from(arq.content, 'base64').toString('utf8')) : nova?.();
    if (!c) throw new Error('Conta não encontrada');
    c.banco = b; garantir(c);
    const antes = JSON.stringify(c);
    const saida = fn(c);
    if (arq && JSON.stringify(c) === antes) return saida;
    const w = await gh(b, id, { method: 'PUT', body: JSON.stringify({ message: `${msg} (${b}/${id})`, sha: arq?.sha,
      content: Buffer.from(JSON.stringify(c, null, 1)).toString('base64') }) });
    if (w.ok) return saida;
    if (w.status !== 409 && w.status !== 422) throw new Error(`Gravação da conta: ${w.status}`); // 409/422 = mudou no meio
  }
  throw new Error('Banco ocupado, tente de novo');
}

// o RPG se passa 10 anos à frente
const hoje = () => {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza' }).format(new Date());
  return Number(d.slice(0, 4)) + 10 + d.slice(4);
};
// dia inexistente no mês cai no 1º do mês seguinte (mes começa em 0)
function venc(ano, mes, dia) {
  let d = new Date(Date.UTC(ano, mes, dia));
  if (d.getUTCDate() !== dia) d = new Date(Date.UTC(ano, mes + 1, 1));
  return d.toISOString().slice(0, 10);
}
// `estorno` devolve um débito que não se concretizou: desfaz nas estatísticas em vez de contar como entrada
function lancar(c, t, i, v, estorno) {
  c.saldo += v;
  const e = c.est, x = (e.mensal[hoje().slice(0, 7)] ||= { e: 0, s: 0 });
  if (estorno) { e.sai = Math.max(0, e.sai - v); x.s = Math.max(0, x.s - v); }
  else {
    e.n++;
    if (v > 0) { e.ent += v; x.e += v; } else { e.sai -= v; x.s -= v; }
    Object.keys(e.mensal).sort().slice(0, -12).forEach(k => delete e.mensal[k]); // guarda só 12 meses
  }
  c.movs.unshift({ t, i, v, data: hoje() });
  c.movs.length = Math.min(c.movs.length, 50); // mantém o arquivo pequeno
}
const base = e => Math.min(e.parcela, e.resta);
const cobranca = (e, multa) => base(e) + (e.multadas > 0 ? Math.ceil(base(e) * multa) : 0);
function pagarParcela(c, info) {
  const e = c.emp, b = base(e), p = cobranca(e, BANCOS[c.banco].multa);
  lancar(c, 'Empréstimo', info + (p > b ? ' · com multa' : ''), -p);
  c.est.pagas++; if (p > b) c.est.multas++;
  e.resta -= b; e.mes++; e.multadas = Math.max(0, e.multadas - 1);
  if (!e.resta) { c.emp = null; c.est.quitados++; }
}

// débito automático de UMA conta: cobra o que venceu e multa o que passou do dia sem saldo
function processar(c) {
  const h = hoje();
  let pagas = 0;
  while (c.emp && venc(c.emp.ano, c.emp.mes, c.emp.dia) <= h && c.saldo >= cobranca(c.emp, BANCOS[c.banco].multa)) {
    pagarParcela(c, 'Débito automático'); pagas++;
  }
  const e = c.emp;
  if (e) {
    let n = 0;
    while (e.resta > n * e.parcela && venc(e.ano, e.mes + n, e.dia) < h) n++;
    e.multadas = Math.max(e.multadas, n);
  }
  return pagas;
}

// ---- estrutura da conta: estatísticas (para o score) e cartões ----
const CORES = ['ouro', 'safira', 'rubi', 'platina'], MAX_CARTOES = 5;
// tipos de cartão exclusivos: cada cor exige um score mínimo (ouro = todos)
const COR_MIN = { ouro: 0, safira: 600, rubi: 750, platina: 900 };

function novoCartao(c, nome, cor, principal = false) {
  let final;
  do final = String(randomInt(1000, 10000)); while (c.cartoes?.some(k => k.final === final));
  return { id: randomBytes(4).toString('hex'), nome, final, cor, principal, bloqueado: false, criado: hoje() };
}
// totais acumulados (o extrato guarda só 50 lançamentos, o score precisa de mais memória que isso)
function derivar(c) {
  const e = { ent: 0, sai: 0, tomado: 0, n: c.movs.length, pagas: 0, quitados: 0, multas: 0, mensal: {} };
  for (const m of c.movs) {
    const x = (e.mensal[(m.data || hoje()).slice(0, 7)] ||= { e: 0, s: 0 });
    if (m.v > 0) { e.ent += m.v; x.e += m.v; } else { e.sai -= m.v; x.s -= m.v; }
    if (m.t === 'Empréstimo' && m.v > 0) e.tomado += m.v;
    if (m.t === 'Empréstimo' && m.v < 0) { e.pagas++; if (/com multa/.test(m.i)) e.multas++; }
  }
  return e;
}
// completa contas criadas antes destes recursos
function garantir(c) {
  c.movs ||= [];
  c.criada ||= hoje();
  c.est ||= derivar(c);
  c.cartoes ||= [];
  if (BANCOS[c.banco]?.cartoes && !c.cartoes.length) c.cartoes = [novoCartao(c, 'Cartão principal', 'ouro', true)];
}

// SCORE CHRYSOS (0–1000) = 300 base
//   + Reserva em conta        0–200  (escala logarítmica: 100.000 C$ em conta = máximo)
//   + Equilíbrio ganhos/gastos 0–150  (ganhos ÷ movimentação total, sem contar crédito de empréstimo; 60% ou mais = máximo; sem histórico = 75)
//   + Atividade e tempo       0–100  (1,2 pt por lançamento até 60 + 4 pts por mês de conta até 40)
//   + Pagamentos de empréstimo 0–250 (10 pts por parcela paga, até 150 + 25 por empréstimo quitado, até 100)
//   − Multas e atrasos        (30 pts por multa paga, até 150 + 50 por parcela atrasada agora, até 150)
//   − Dívida em aberto        (até 60, proporcional ao quanto se deve em relação ao saldo)
function score(c) {
  const e = c.est, emp = c.emp;
  const ganhos = Math.max(0, e.ent - (e.tomado || 0)), tot = ganhos + e.sai; // dinheiro de empréstimo não conta como ganho
  const [y1, m1] = c.criada.split('-').map(Number), [y2, m2] = hoje().split('-').map(Number);
  const reserva = 200 * Math.min(1, Math.log10(1 + Math.max(0, c.saldo)) / 5);
  const equilibrio = tot ? 150 * Math.min(1, ganhos / tot / .6) : 75;
  const atividade = Math.min(60, e.n * 1.2) + Math.min(40, Math.max(0, (y2 - y1) * 12 + m2 - m1) * 4);
  const credito = Math.min(150, e.pagas * 10) + Math.min(100, e.quitados * 25);
  const multas = Math.min(150, e.multas * 30) + Math.min(150, (emp?.multadas || 0) * 50);
  const divida = emp ? Math.min(60, 60 * emp.resta / (emp.resta + Math.max(0, c.saldo) + 1)) : 0;
  const pontos = Math.max(0, Math.min(1000, Math.round(300 + reserva + equilibrio + atividade + credito - multas - divida)));
  const faixa = pontos >= 900 ? 'Excelente' : pontos >= 750 ? 'Muito bom' : pontos >= 600 ? 'Bom' : pontos >= 400 ? 'Regular' : 'Baixo';
  const r = Math.round;
  return { pontos, faixa,
    fatores: [{ nome: 'Reserva em conta', pts: r(reserva), max: 200 },
      { nome: 'Equilíbrio entre ganhos e gastos', pts: r(equilibrio), max: 150 },
      { nome: 'Atividade e tempo de conta', pts: r(atividade), max: 100 },
      { nome: 'Pagamentos de empréstimos', pts: r(credito), max: 250 }],
    penalidades: [{ nome: 'Multas e atrasos', pts: r(multas) }, { nome: 'Dívida em aberto', pts: r(divida) }].filter(p => p.pts > 0) };
}

// ---- abertura de conta e totais ----
// Conta nova de verdade: `aqui` = dinheiro que o player diz ter neste banco; `inicial.resto` = o que ficou no outro banco.
// O saldo inicial entra direto, sem contar como "ganho" nas estatísticas do score.
function novaConta(b, perfil, aqui, inicial, principal) {
  const c = { banco: b, nome: perfil.nome, saldo: aqui, criada: hoje(), movs: [], emp: null, inicial, principal,
    est: { ent: 0, sai: 0, tomado: 0, n: 0, pagas: 0, quitados: 0, multas: 0, mensal: {} } };
  if (aqui > 0) c.movs.push({ t: 'Saldo inicial', i: 'Dinheiro que já estava no banco', v: aqui, data: hoje() });
  return c;
}
// total do personagem = saldo de cada banco aberto (+ o que ficou "no outro" enquanto aquele banco não foi aberto)
async function totalBancos(id) {
  const cs = (await Promise.all(Object.keys(BANCOS).map(b => lerConta(b, id)))).filter(Boolean);
  const t = cs.reduce((s, c) => s + c.saldo, 0);
  return cs.length === 1 ? t + (cs[0].inicial?.resto || 0) : t;
}

// ---- operações (só chamar DEPOIS de validar que o player logado é dono da conta `id`) ----

// abre a conta no 2º banco sozinha (usa o que sobrou do 1º) e devolve a conta com o débito automático em dia.
// Sem conta em nenhum banco: devolve null (o site precisa perguntar onde está o dinheiro).
async function estado(b, id, perfil) {
  if (!await lerConta(b, id)) {
    const outra = await lerConta(outroDe(b), id);
    if (!outra) return null;
    const aqui = outra.inicial?.resto || 0;
    await alterar(b, id, 'bank: conta', c => c, () => novaConta(b, perfil, aqui, { aqui, resto: 0, total: aqui }, !outra.principal));
  }
  return alterar(b, id, 'bank: conta', c => {
    if (perfil.nome) c.nome = perfil.nome;
    processar(c);
    return c;
  });
}

// primeiro acesso (nenhum banco aberto): `tudo` ou `valor` = quanto do total da ficha está neste banco
async function abrir(b, id, perfil, totalFicha, tudo, valor) {
  if (await lerConta(b, id) || await lerConta(outroDe(b), id)) throw new Error('Conta já aberta');
  const T = Math.max(0, Math.floor(Number(totalFicha) || 0));
  const aqui = tudo === true ? T : Number(valor);
  if (!Number.isInteger(aqui) || aqui < 0 || aqui > T) throw new Error(`Informe um valor entre 0 e ${T}`);
  return alterar(b, id, 'bank: abrir conta', c => c, () => novaConta(b, perfil, aqui, { aqui, resto: T - aqui, total: T }, true));
}

// banco principal: só um dos dois por personagem (por enquanto escolhido dentro do app; depois, na ficha)
async function tornarPrincipal(b, id) {
  const conta = await alterar(b, id, 'bank: principal', c => { c.principal = true; return c; });
  if (await lerConta(outroDe(b), id)) await alterar(outroDe(b), id, 'bank: principal', c => { c.principal = false; });
  return conta;
}

const pedirEmprestimo = (b, id, valor, n, dia) => alterar(b, id, 'bank: empréstimo', c => {
  const { juros, limite } = BANCOS[b];
  if (!Object.hasOwn(juros, n) || !Number.isInteger(valor) || valor < 1 || valor > limite ||
      !Number.isInteger(dia) || dia < 1 || dia > 31) throw new Error('Pedido inválido');
  if (c.emp) throw new Error('Já existe um empréstimo ativo');
  const total = Math.round(valor * (1 + juros[n] * n));
  const [a, m] = hoje().split('-').map(Number); // m (1–12) = índice do mês seguinte
  c.emp = { total, resta: total, parcela: Math.ceil(total / n), dia, ano: a, mes: m, multadas: 0 };
  lancar(c, 'Empréstimo', 'Crédito recebido', valor);
  c.est.tomado = (c.est.tomado || 0) + valor;
  return c;
});

const pagar = (b, id) => alterar(b, id, 'bank: parcela', c => {
  if (!c.emp) throw new Error('Sem empréstimo ativo');
  if (cobranca(c.emp, BANCOS[b].multa) > c.saldo) throw new Error('Saldo insuficiente');
  pagarParcela(c, 'Parcela antecipada');
  return c;
});

// Transferência mexe em dois arquivos: debita quem envia, credita quem recebe e,
// se o crédito falhar, devolve o valor (estorno) para ninguém perder dinheiro.
// Quem recebe precisa já ter conta neste banco.
async function transferir(b, de, p, valor, msg) {
  if (de === p.id || !idOk(p.id) || !Number.isInteger(valor) || valor < 1) throw new Error('Transferência inválida');
  const extra = msg ? ' · ' + String(msg).slice(0, 120) : '';
  if (!await lerConta(b, p.id)) throw new Error(`${p.nome} ainda não abriu conta no ${BANCOS[b].nome}`);
  const nomeDest = p.nome;
  const a = await alterar(b, de, 'bank: transferência', c => {
    if (valor > c.saldo) throw new Error('Saldo insuficiente');
    lancar(c, nomeDest, 'Transferência enviada' + extra, -valor);
    return c;
  });
  try {
    await alterar(b, p.id, 'bank: transferência', c => { lancar(c, a.nome, 'Transferência recebida' + extra, valor); });
  } catch (e) {
    await alterar(b, de, 'bank: estorno', c => { lancar(c, nomeDest, 'Estorno' + extra, valor, true); }).catch(() => {});
    throw new Error('Não foi possível concluir a transferência. O valor foi devolvido.');
  }
  return a;
}

// ---- cartões (até 5 por conta; sempre exatamente um principal) ----
const nomeCartao = n => {
  n = String(n ?? '').trim().slice(0, 20);
  if (!n) throw new Error('Dê um apelido ao cartão');
  return n;
};
const exigirCor = (c, cor) => {
  if (!CORES.includes(cor)) throw new Error('Cor inválida');
  if (score(c).pontos < COR_MIN[cor]) throw new Error(`O cartão ${cor} exige score ${COR_MIN[cor]}+`);
};
const criarCartao = (b, id, nome, cor) => alterar(b, id, 'bank: novo cartão', c => {
  if (!BANCOS[b].cartoes) throw new Error('Este banco não tem cartões');
  if (c.cartoes.length >= MAX_CARTOES) throw new Error(`Limite de ${MAX_CARTOES} cartões`);
  exigirCor(c, cor);
  c.cartoes.push(novoCartao(c, nomeCartao(nome), cor));
  return c;
});
const editarCartao = (bk, id, cid, b) => alterar(bk, id, 'bank: cartão', c => {
  const k = c.cartoes.find(x => x.id === cid);
  if (!k) throw new Error('Cartão não encontrado');
  if (typeof b.bloqueado === 'boolean') k.bloqueado = b.bloqueado;
  if (b.nome !== undefined) k.nome = nomeCartao(b.nome);
  if (b.cor !== undefined) { if (b.cor !== k.cor) exigirCor(c, b.cor); k.cor = b.cor; }
  if (b.principal === true) c.cartoes.forEach(x => { x.principal = x === k; });
  return c;
});
const excluirCartao = (b, id, cid) => alterar(b, id, 'bank: excluir cartão', c => {
  if (!c.cartoes.some(x => x.id === cid)) throw new Error('Cartão não encontrado');
  if (c.cartoes.length < 2) throw new Error('Você precisa ter ao menos um cartão');
  c.cartoes = c.cartoes.filter(x => x.id !== cid);
  if (!c.cartoes.some(x => x.principal)) c.cartoes[0].principal = true;
  return c;
});

// ---- busca de treinador (nome ou Chave Óbolo) ----
const limpo = s => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function achar(pessoas, eu, q) {
  const t = limpo(q), k = t.replace(/[^a-z0-9]/g, '');
  if (!t) return null;
  return pessoas.find(p => p.id !== eu && (limpo(p.nome) === t ||
    (k && limpo(p.chave).replace(/-/g, '') === k))) || null;
}

// dados de exibição do personagem, derivados do slug (a ficha não guarda @usuário nem chave)
function perfilDe(b, { slug, nome, classe }) {
  const conta = String(parseInt(createHash('sha1').update(String(slug)).digest('hex').slice(0, 6), 16) % 9000 + 1000);
  return { nome: nome || slug, classe: classe || 'Treinador', usuario: '@' + slug, email: '', conta, nivel: '', desde: '',
    chave: `${String(slug).toUpperCase().replace(/[^A-Z0-9]/g, '')}-${BANCOS[b].sufixo}-${conta}` };
}

// ---- ponto único de entrada, para o api/ficha-salvar.js ----
// acao: 'banco_estado' | 'banco_abrir' | 'banco_principal' | 'banco_achar' | 'banco_transferir' | 'banco_emprestimo' |
//       'banco_pagar' | 'banco_cartao_criar' | 'banco_cartao_editar' | 'banco_cartao_excluir'
// b: 'chrysos' | 'nendo' · id: slug da ficha DONO da sessão (já validado) · body: corpo da requisição
// ctx.perfil: perfilDe(...) · ctx.total: dinheiro total que a ficha tem hoje · ctx.pessoas: [{ id, nome, usuario, email, chave }]
//   (só quem já tem conta neste banco)
// Devolve também `espelhos` [{id, total}]: o novo total de cada ficha que mudou (o ficha-salvar grava em d.dinheiro).
async function banco(acao, b, id, body = {}, { perfil = {}, pessoas = [], total = 0 } = {}) {
  if (!bancoOk(b)) throw new Error('Banco desconhecido');
  if (!BANCOS[b].ativo) throw new Error(`${BANCOS[b].nome} ainda não está disponível`);
  const saida = async (conta, outros = []) => {
    const t = await totalBancos(id), espelhos = [{ id, total: t }];
    for (const o of outros) espelhos.push({ id: o, total: await totalBancos(o) });
    return { conta, perfil: { ...perfil, desde: String(conta.criada || '').slice(0, 4) }, score: score(conta),
      banco: { id: b, nome: BANCOS[b].nome, cartoes: BANCOS[b].cartoes, outro: BANCOS[outroDe(b)].nome }, total: t, espelhos };
  };
  switch (acao) {
    case 'banco_estado': {
      const c = await estado(b, id, perfil);
      return c ? saida(c) : { primeiroAcesso: true, total, banco: { id: b, nome: BANCOS[b].nome, outro: BANCOS[outroDe(b)].nome }, perfil };
    }
    case 'banco_abrir': return saida(await abrir(b, id, perfil, total, body.tudo === true, body.valor));
    case 'banco_principal': return saida(await tornarPrincipal(b, id));
    case 'banco_achar': {
      const p = achar(pessoas, id, body.q);
      return { achado: p && { id: p.id, nome: p.nome } };
    }
    case 'banco_transferir': {
      const p = pessoas.find(x => x.id === body.para);
      if (!p) throw new Error('Treinador não encontrado');
      return saida(await transferir(b, id, p, Number(body.valor), body.msg), [p.id]);
    }
    case 'banco_emprestimo': return saida(await pedirEmprestimo(b, id, Number(body.valor), Number(body.n), Number(body.dia)));
    case 'banco_pagar': return saida(await pagar(b, id));
    case 'banco_cartao_criar': return saida(await criarCartao(b, id, body.nome, body.cor));
    case 'banco_cartao_editar': return saida(await editarCartao(b, id, body.cid, body));
    case 'banco_cartao_excluir': return saida(await excluirCartao(b, id, body.cid));
    default: throw new Error('Ação desconhecida');
  }
}

// ---- cron: percorre os arquivos de data/bank/<banco>/ e debita as parcelas ----
async function contas(b) {
  const r = await gh(b);
  if (r.status === 404) return []; // ainda não existe nenhuma conta
  if (!r.ok) throw new Error(`Listagem das contas: ${r.status}`);
  return (await r.json()).filter(f => f.type === 'file' && f.name.endsWith('.json'))
    .map(f => f.name.slice(0, -5)).filter(idOk);
}

async function debitar() {
  let pagas = 0;
  const erros = [];
  for (const b of Object.keys(BANCOS).filter(x => BANCOS[x].ativo)) {
    for (const id of await contas(b)) {
      try { pagas += await alterar(b, id, 'bank: débito automático', processar); }
      catch (e) { erros.push(`${b}/${id}: ${e.message}`); } // uma conta com problema não trava as outras
    }
  }
  return { pagas, erros };
}

async function cron(req, res) {
  const s = process.env.CRON_SECRET;
  if (!s || req.headers.authorization !== `Bearer ${s}`) return res.status(401).json({ erro: 'Não autorizado' });
  try {
    const { pagas, erros } = await debitar();
    if (erros.length) console.error('bank cron:', erros);
    return res.status(200).json({ parcelasPagas: pagas, erros });
  } catch (e) {
    console.error('bank cron:', e);
    return res.status(500).json({ erro: e.message });
  }
}

module.exports = { COR_MIN, banco, cron, debitar, score, perfilDe, contas, totalBancos, BANCOS };
