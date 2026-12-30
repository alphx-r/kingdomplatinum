// api/_bank.js — bancos do RPG: Chrysos Bank (moderno) e Banco de Nendo (antiquado).
// Um JSON por personagem e por banco: data/bank/<banco>/<id>.json (GitHub). O arquivo nasce quando o player
// responde onde está o dinheiro dele (primeiro acesso). Cron da Vercel, sem banco de dados.
// Variáveis na Vercel: GITHUB_TOKEN, CRON_SECRET, BANCO_ADM_KEY (chave do painel banco.html) e, se o repo for outro, BANK_REPO
// CommonJS, como o resto de api/ (ficha-salvar.js usa require).
const { randomInt, randomBytes, createHash, createCipheriv, createDecipheriv, timingSafeEqual } = require('node:crypto');
const REPO = process.env.BANK_REPO || 'alphx-r/kpfichas_db';

// Regras de cada banco. Escopo do Nendo: docs/banco-nendo-escopo.md
const BANCOS = {
  chrysos: { nome: 'Chrysos Bank', sufixo: 'CHRYSOS', ativo: true, cartoes: true, juros: { 3: .03, 6: .05, 12: .08 }, limite: 10000, multa: .10,
    // CRÉDITO no cartão: o limite da conta vem da faixa de score (a mesma que libera a cor do cartão: ouro/safira/rubi/platina).
    // As compras entram na fatura do ciclo; a fatura FECHA no dia `corte` e VENCE no dia `venc` do mês seguinte (débito automático).
    // Sem saldo no vencimento: multa única + juros ao mês sobre o saldo devedor (multa incluída) + queda no score.
    credito: { limites: { ouro: 1500, safira: 4000, rubi: 8000, platina: 15000 }, corte: 25, venc: 5, multa: .05, juros: .08,
      // parcelamento da compra: até `semJuros`x sem juros; de aí até `max`x cobra `juros` (simples, ao mês) sobre a compra por parcela. O limite é consumido pelo total.
      parcelas: { semJuros: 3, max: 6, juros: .02 } },
    caixinha: { livre: .01, travada: { 3: .015, 6: .02, 12: .03 }, teto: 50000 } }, // rendimento ao MÊS (juros compostos); teto por caixinha
  nendo: { nome: 'Banco de Nendo', sufixo: 'NENDO', ativo: true, cartoes: false, juros: { 3: .04, 6: .06, 12: .09 }, limite: 12000, multa: .05,
    caixinha: { livre: .005, travada: { 3: .008, 6: .012, 12: .018 }, teto: 20000 } },
};
// Limite semanal de Óbolo: no máximo LIMITE_SEMANAL C$ por semana (domingo a sábado) de um personagem para o MESMO personagem,
// somando os dois bancos. Devolução de Óbolo não conta (e abate do total do personagem que enviou).
const LIMITE_SEMANAL = 5000;
const TAXA_NOME = .05; // Óbolo enviado POR NOME paga 5% (mínimo 1 C$) a mais, paga pelo remetente; pela Chave Óbolo é grátis
const MAX_CAIXINHAS = 5;
const MAX_COBRANCAS = 10; // cobranças pendentes de uma mesma pessoa para outra
const br = n => Number(n).toLocaleString('pt-BR');
// a semana usa a data REAL de Fortaleza: hoje() está 10 anos à frente e isso desloca o dia da semana
const semanaIni = () => {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() - t.getUTCDay()); // getUTCDay: 0 = domingo
  return t.toISOString().slice(0, 10);
};
// quanto esta conta já enviou a `pid` na semana `sem` (c.lim = { sem, para: { <id>: valor } })
const enviadoSemana = (c, pid, sem) => (c.lim?.sem === sem ? c.lim.para?.[pid] || 0 : 0);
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
    const antes = JSON.stringify(c), velhos = new Set(arq ? c.movs : []);
    Object.defineProperty(c, 'arquivar', { value: [] }); // o que sair do extrato (não vai para o JSON da conta)
    const saida = fn(c);
    if (arq && JSON.stringify(c) === antes) return saida;
    const agora = new Date().toISOString(); // timestamp real de cada lançamento novo (`data` continua no calendário do RPG)
    for (const m of [...c.movs, ...c.arquivar]) if (!velhos.has(m)) m.ts ||= agora;
    // primeiro grava o arquivo, só depois tira da conta; se o arquivo falhar, os lançamentos ficam no extrato
    if (c.arquivar.length) {
      try { await arquivar(b, id, c.arquivar); }
      catch (e) { console.warn(`bank: arquivo ${b}/${id} falhou:`, e.message); c.movs.push(...c.arquivar); }
    }
    const w = await gh(b, id, { method: 'PUT', body: JSON.stringify({ message: `${msg} (${b}/${id})`, sha: arq?.sha,
      content: Buffer.from(JSON.stringify(c, null, 1)).toString('base64') }) });
    if (w.ok) return saida;
    if (w.status !== 409 && w.status !== 422) throw new Error(`Gravação da conta: ${w.status}`); // 409/422 = mudou no meio
  }
  throw new Error('Banco ocupado, tente de novo');
}

// Lançamentos que saem do extrato vão para data/bank-arquivo/<banco>/<id>/<ano do RPG>.json (nada é apagado: KP Wrapped).
// Histórico completo de um ano = esse arquivo + c.movs da conta.
async function arquivar(b, id, movs) {
  const anos = {};
  for (const m of movs) (anos[String(m.data || '').slice(0, 4) || 'sem-data'] ||= []).push(m);
  const chave = m => m.id || JSON.stringify(m);
  for (const [ano, novos] of Object.entries(anos)) {
    const url = `https://api.github.com/repos/${REPO}/contents/data/bank-arquivo/${b}/${id}/${ano}.json`;
    const headers = { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' };
    let ok = false;
    for (let t = 0; t < 4 && !ok; t++) {
      const r = await fetch(url, { cache: 'no-store', headers });
      if (!r.ok && r.status !== 404) throw new Error(`leitura ${r.status}`);
      const arq = r.ok ? await r.json() : null;
      const atual = arq ? JSON.parse(Buffer.from(arq.content, 'base64').toString('utf8')) : [];
      const tem = new Set(atual.map(chave)), junto = [...novos.filter(m => !tem.has(chave(m))), ...atual]; // mais novo primeiro
      if (junto.length === atual.length) { ok = true; break; }
      const w = await fetch(url, { method: 'PUT', headers, body: JSON.stringify({ message: `bank: arquivo ${ano} (${b}/${id})`, sha: arq?.sha,
        content: Buffer.from(JSON.stringify(junto)).toString('base64') }) });
      if (w.ok) ok = true;
      else if (w.status !== 409 && w.status !== 422) throw new Error(`gravação ${w.status}`);
    }
    if (!ok) throw new Error('arquivo ocupado');
  }
}

// o RPG se passa 10 anos à frente
const hoje = () => {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  return Number(d.slice(0, 4)) + 10 + d.slice(4);
};
// dia inexistente no mês cai no 1º do mês seguinte (mes começa em 0)
function venc(ano, mes, dia) {
  let d = new Date(Date.UTC(ano, mes, dia));
  if (d.getUTCDate() !== dia) d = new Date(Date.UTC(ano, mes + 1, 1));
  return d.toISOString().slice(0, 10);
}
// Extrato: guarda TODOS os lançamentos dos últimos MOVS_MESES meses (cobre o extrato trimestral em PDF com folga),
// no mínimo MOVS_MIN e no máximo MOVS_MAX (trava de segurança para o arquivo no GitHub não crescer sem limite).
// c.movs fica do mais novo para o mais antigo.
const MOVS_MIN = 50, MOVS_MAX = 1000, MOVS_MESES = 4;
function aparar(c) {
  const [y, m, d] = hoje().split('-').map(Number);
  const corte = new Date(Date.UTC(y, m - 1 - MOVS_MESES, d)).toISOString().slice(0, 10);
  const i = c.movs.findIndex(x => (x.data || '9999-12-31') < corte); // 1º lançamento mais velho que o corte
  const fora = c.movs.splice(Math.min(MOVS_MAX, Math.max(MOVS_MIN, i < 0 ? c.movs.length : i)));
  c.arquivar?.unshift(...fora); // vai para data/bank-arquivo (ver arquivar)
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
  const m = { id: novoId(), t, i, v, data: hoje() };
  c.movs.unshift(m);
  aparar(c); // mantém o arquivo pequeno (ver aparar)
  return m;
}
const novoId = () => randomBytes(6).toString('hex');
const DEVOLUCAO = 'Devolução de Óbolo';
const base = e => Math.min(e.parcela, e.resta);
// a multa vale a do contrato (e.multa); empréstimos antigos usam a padrão do banco
const cobranca = (e, multa) => base(e) + (e.multadas > 0 ? Math.ceil(base(e) * (e.multa ?? multa)) : 0);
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
  rendimentos(c);
  pagas += processarCredito(c);
  while (c.emp && venc(c.emp.ano, c.emp.mes, c.emp.dia) <= h && cobrirParcela(c, cobranca(c.emp, BANCOS[c.banco].multa))) {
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

// tipo do cartão: 'debito' (só débito), 'credito' (só crédito) ou 'ambos'. Cartões antigos, sem tipo, valem como 'ambos'.
const TIPOS_CARTAO = ['debito', 'credito', 'ambos'];
const temDebito = k => k.tipo !== 'credito';
const temCredito = k => k.tipo !== 'debito';
function novoCartao(c, nome, cor, principal = false, tipo = 'ambos') {
  let final;
  do final = String(randomInt(1000, 10000)); while (c.cartoes?.some(k => k.final === final));
  return { id: randomBytes(4).toString('hex'), nome, final, cor, tipo, principal, bloqueado: false, criado: hoje() };
}
// totais acumulados (o extrato guarda os últimos 4 meses de lançamentos, o score precisa de mais memória que isso)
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
  c.cartoes.forEach(k => { if (!TIPOS_CARTAO.includes(k.tipo)) k.tipo = 'ambos'; });
  c.caixinhas ||= []; // [{ id, nome, tipo: 'livre'|'travada', prazo, taxa, saldo, criada, libera, ult, rend }]
  c.faturas ||= []; // faturas do crédito: [{ ref:'AAAA-MM', itens:[{ id, t, v, data, cid }], total, fechada, venc, multa, juros, jurosN }]
  c.cobrancas ||= []; // cobranças recebidas, ainda não pagas: [{ id, de, nome, valor, msg, data }]
  if (BANCOS[c.banco]?.cartoes && !c.cartoes.length) c.cartoes = [novoCartao(c, 'Cartão principal', 'ouro', true)];
}


// ---- CRÉDITO (só no banco com `credito`, o Chrysos) ----
const corPorScore = p => [...CORES].reverse().find(k => p >= COR_MIN[k]) || 'ouro';
const devidoFatura = f => f.total + (f.multa || 0) + (f.juros || 0);
const devidoCredito = c => (c.faturas || []).reduce((s, f) => s + devidoFatura(f), 0);
// o limite sobe e desce com o score: score baixo = faixa menor = limite menor
function limiteCredito(c) {
  const cfg = BANCOS[c.banco]?.credito; if (!cfg) return 0;
  return cfg.limites[corPorScore(score(c).pontos)] || 0;
}
const dispCredito = c => Math.max(0, limiteCredito(c) - devidoCredito(c));
// compra feita hoje cai na fatura do mês em que o ciclo fecha (a partir do dia de corte, vai para o mês seguinte)
function refCiclo(cfg) {
  const [y, m, d] = hoje().split('-').map(Number);
  const t = d >= cfg.corte ? m + 1 : m;
  return `${y + (t > 12 ? 1 : 0)}-${String(t > 12 ? 1 : t).padStart(2, '0')}`;
}
const totalParcelado = (valor, n, pc) => n <= pc.semJuros ? valor : valor + Math.ceil(valor * pc.juros * n);
const somaMes = (ref, k) => { const [y, m] = ref.split('-').map(Number), t = m - 1 + k; return `${y + Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; };
const fechamentoDe = (ref, cfg) => { const [y, m] = ref.split('-').map(Number); return venc(y, m - 1, cfg.corte); };
const vencimentoDe = (ref, cfg) => { const [y, m] = ref.split('-').map(Number); return venc(y, m, cfg.venc); }; // mês seguinte ao do ref
const mesesCheios = (de, ate) => { // meses completos entre duas datas AAAA-MM-DD
  const [y1, m1, d1] = de.split('-').map(Number), [y2, m2, d2] = ate.split('-').map(Number);
  return Math.max(0, (y2 - y1) * 12 + m2 - m1 - (d2 < d1 ? 1 : 0));
};
// fecha as faturas cujo ciclo acabou e cobra (débito automático) as que venceram; atraso = multa + juros + score
function processarCredito(c) {
  const cfg = BANCOS[c.banco]?.credito; if (!cfg) return 0;
  const h = hoje(); let pagas = 0;
  for (const f of c.faturas) if (!f.fechada && fechamentoDe(f.ref, cfg) <= h) { f.fechada = true; f.venc = vencimentoDe(f.ref, cfg); }
  c.faturas.sort((a, b) => a.ref.localeCompare(b.ref));
  for (const f of [...c.faturas]) {
    if (!f.fechada || f.venc > h) continue;
    if (f.total <= 0 && !f.multa && !f.juros) { c.faturas = c.faturas.filter(x => x !== f); continue; }
    if (cobrirParcela(c, devidoFatura(f))) {
      const atrasou = !!(f.multa || f.juros);
      lancar(c, 'Fatura Chrysos', `Fatura ${f.ref.slice(5)}/${f.ref.slice(0, 4)} · Débito automático` + (atrasou ? ' · com multa e juros' : ''), -devidoFatura(f));
      c.est.pagas++; // fatura paga conta como parcela paga no score
      c.faturas = c.faturas.filter(x => x !== f); pagas++;
    } else if (f.venc < h) { // passou do dia sem saldo
      if (!f.multa) { f.multa = Math.ceil(f.total * cfg.multa); c.est.multas++; }
      const n = mesesCheios(f.venc, h);
      f.juros ||= 0;
      for (f.jurosN ||= 0; f.jurosN < n; f.jurosN++) f.juros = (f.juros || 0) + Math.ceil((f.total + f.multa + f.juros) * cfg.juros);
    }
  }
  return pagas;
}
// o que a conta mostra do crédito (limite, usado, faturas)
const infoCredito = (c, pc) => {
  const cfg = BANCOS[c.banco]?.credito; if (!cfg) return null;
  const limite = limiteCredito(c), usado = devidoCredito(c);
  return { cor: corPorScore(score(c).pontos), limite, usado, disponivel: Math.max(0, limite - usado), corte: cfg.corte, venc: cfg.venc, parcelas: pc || cfg.parcelas,
    faturas: c.faturas.map(f => ({ ref: f.ref, total: f.total, fechada: !!f.fechada, venc: f.venc || vencimentoDe(f.ref, cfg), multa: f.multa || 0, juros: f.juros || 0,
      itens: f.itens.slice(0, 30).map(i => ({ t: i.t, v: i.v, data: i.data })) })) };
};

// SCORE CHRYSOS (0–1000) = 300 base
//   + Reserva em conta        0–200  (escala logarítmica: 100.000 C$ em conta = máximo)
//   + Equilíbrio ganhos/gastos 0–150  (ganhos ÷ movimentação total, sem contar crédito de empréstimo; 60% ou mais = máximo; sem histórico = 75)
//   + Atividade e tempo       0–100  (1,2 pt por lançamento até 60 + 4 pts por mês de conta até 40)
//   + Pagamentos de empréstimo 0–250 (10 pts por parcela paga, até 150 + 25 por empréstimo quitado, até 100)
//   − Multas e atrasos        (30 pts por multa paga, até 150 + 50 por parcela atrasada agora, até 150)
//   − Dívida em aberto        (até 60, proporcional ao quanto se deve em relação ao saldo; fatura do cartão só conta se estiver em atraso)
function score(c) {
  const e = c.est, emp = c.emp;
  const ganhos = Math.max(0, e.ent - (e.tomado || 0)), tot = ganhos + e.sai; // dinheiro de empréstimo não conta como ganho
  const [y1, m1] = c.criada.split('-').map(Number), [y2, m2] = hoje().split('-').map(Number);
  const patr = Math.max(0, c.saldo) + guardado(c); // o que está nas caixinhas também é reserva
  const reserva = 200 * Math.min(1, Math.log10(1 + patr) / 5);
  const equilibrio = tot ? 150 * Math.min(1, ganhos / tot / .6) : 75;
  const atividade = Math.min(60, e.n * 1.2) + Math.min(40, Math.max(0, (y2 - y1) * 12 + m2 - m1) * 4);
  const credito = Math.min(150, e.pagas * 10) + Math.min(100, e.quitados * 25);
  const atrasadas = (c.faturas || []).filter(f => f.multa).length; // fatura de crédito vencida e não paga
  const multas = Math.min(150, e.multas * 30) + Math.min(150, ((emp?.multadas || 0) + atrasadas) * 50);
  // crédito do cartão só pesa quando está em atraso: comprar e parcelar em dia não mexe no score
  const devendo = (emp?.resta || 0) + (c.faturas || []).filter(f => f.multa).reduce((t, f) => t + devidoFatura(f), 0);
  const divida = devendo ? Math.min(60, 60 * devendo / (devendo + patr + 1)) : 0;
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
  const t = cs.reduce((s, c) => s + c.saldo + guardado(c), 0);
  return cs.length === 1 ? t + (cs[0].inicial?.resto || 0) : t;
}

// ---- sincronia com a ficha ----
// O dinheiro da ficha é espelho do banco. Quando ALGUÉM mexe no dinheiro da ficha (ADM, loja, evento...), a diferença entra no banco
// em vez de ser desfeita na próxima abertura. `contasDe` = contas abertas do personagem (a principal primeiro).
async function contasDe(id) {
  const cs = (await Promise.all(Object.keys(BANCOS).map(async b => { const c = await lerConta(b, id); return c && { b, c }; }))).filter(Boolean);
  return cs.sort((x, y) => (y.c.principal ? 1 : 0) - (x.c.principal ? 1 : 0));
}
// soma (delta > 0) ou tira (delta < 0) dinheiro do personagem. Ao tirar: saldo da conta principal, saldo da outra conta,
// o que ainda está "no outro banco" (inicial.resto) e por fim as caixinhas. Nada fica negativo; devolve quanto foi aplicado.
async function ajustar(id, delta) {
  delta = Math.trunc(Number(delta) || 0);
  if (!delta) return 0;
  const cs = await contasDe(id);
  if (!cs.length) return 0;
  const T = 'Ajuste', I = 'Dinheiro da ficha alterado';
  if (delta > 0) { await alterar(cs[0].b, id, 'bank: ajuste da ficha', c => { mover(c, T, I, delta); }); return delta; }
  let falta = -delta;
  for (const { b } of cs) {
    if (falta <= 0) break;
    falta -= await alterar(b, id, 'bank: ajuste da ficha', c => { const t = Math.min(Math.max(0, c.saldo), falta); if (t) mover(c, T, I, -t); return t; });
  }
  if (falta > 0 && cs.length === 1) {
    falta -= await alterar(cs[0].b, id, 'bank: ajuste da ficha', c => { const r = Math.min(c.inicial?.resto || 0, falta); if (r) c.inicial.resto -= r; return r; });
  }
  for (const { b } of cs) {
    if (falta <= 0) break;
    falta -= await alterar(b, id, 'bank: ajuste da ficha', c => {
      let t = 0;
      for (const k of [...c.caixinhas.filter(k => k.tipo === 'livre'), ...c.caixinhas.filter(k => k.tipo !== 'livre')]) {
        const x = Math.min(k.saldo, falta - t); if (x > 0) { k.saldo -= x; t += x; }
      }
      if (t) { c.movs.unshift({ id: novoId(), t: T, i: 'Retirado das caixinhas (dinheiro da ficha alterado)', v: -t, data: hoje() }); aparar(c); }
      return t;
    });
  }
  return delta + falta;
}
// A ficha mostra `fichaTotal` e o banco só tinha absorvido até `marcador` (último total espelhado). Se a ficha mudou por fora,
// a diferença (fichaTotal − marcador) entra no banco. true = pode atualizar o marcador; false = personagem sem conta (a ficha manda).
async function reconciliar(id, fichaTotal, marcador) {
  if (!(await contasDe(id)).length) return false;
  if (fichaTotal === await totalBancos(id)) return true;   // já bate (ex.: o marcador só ficou desatualizado)
  await ajustar(id, fichaTotal - marcador);
  return true;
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
    c.movs.forEach(m => { m.id ||= novoId(); }); // movimentações antigas ganham id (usado na devolução)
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

// ---- juros e limites editáveis pelo painel: data/config/banco-<banco>.json (em %; sem o arquivo valem os de BANCOS) ----
const urlRegras = b => `https://api.github.com/repos/${REPO}/contents/data/config/banco-${b}.json`;
const cab = () => ({ Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' });
const padrao = b => ({ limite: BANCOS[b].limite, multa: +(BANCOS[b].multa * 100).toFixed(2),
  juros: Object.fromEntries(Object.entries(BANCOS[b].juros).map(([n, j]) => [n, +(j * 100).toFixed(2)])),
  ...(BANCOS[b].credito ? { parcelamento: { ...BANCOS[b].credito.parcelas, juros: +(BANCOS[b].credito.parcelas.juros * 100).toFixed(2) } } : {}) });
async function lerRegras(b) {
  const r = await fetch(urlRegras(b), { cache: 'no-store', headers: cab() });
  if (r.status === 404) return { sha: undefined, regras: padrao(b) };
  if (!r.ok) throw new Error(`Leitura das regras: ${r.status}`);
  const arq = await r.json();
  return { sha: arq.sha, regras: JSON.parse(Buffer.from(arq.content, 'base64').toString('utf8')) };
}
async function gravarRegras(b, cfg) {
  const pct = x => typeof x === 'number' && x >= 0 && x <= 100;
  if (!cfg || !Number.isSafeInteger(cfg.limite) || cfg.limite < 1 || !pct(cfg.multa) ||
      !Object.keys(BANCOS[b].juros).every(n => pct(cfg.juros?.[n]))) throw new Error('Regras inválidas (juros e multa de 0 a 100%)');
  const regras = { limite: cfg.limite, multa: cfg.multa, juros: Object.fromEntries(Object.keys(BANCOS[b].juros).map(n => [n, cfg.juros[n]])) };
  if (BANCOS[b].credito) { // parcelamento do cartão: até `semJuros`x sem juros, até `max`x com `juros` % ao mês
    const p = cfg.parcelamento || padrao(b).parcelamento;
    if (!Number.isInteger(p.semJuros) || !Number.isInteger(p.max) || p.semJuros < 1 || p.max < p.semJuros || p.max > 12 || !pct(p.juros))
      throw new Error('Parcelamento inválido (sem juros ≥ 1, máximo até 12 e ≥ sem juros, juros de 0 a 100%)');
    regras.parcelamento = { semJuros: p.semJuros, max: p.max, juros: p.juros };
  }
  const { sha } = await lerRegras(b);
  const w = await fetch(urlRegras(b), { method: 'PUT', headers: cab(), body: JSON.stringify({ message: `bank: regras (${b})`, sha,
    content: Buffer.from(JSON.stringify(regras, null, 1)).toString('base64') }) });
  if (!w.ok) throw new Error(`Gravação das regras: ${w.status}`);
}

// parcelamento do cartão em vigor (painel) ou o padrão de BANCOS; juros já em fração (0,02 = 2% ao mês)
async function parcelasDe(b) {
  const cfg = BANCOS[b].credito; if (!cfg) return null;
  const p = (await lerRegras(b)).regras.parcelamento;
  return p ? { semJuros: p.semJuros, max: p.max, juros: p.juros / 100 } : cfg.parcelas;
}

const pedirEmprestimo = async (b, id, valor, n, dia) => {
  const { regras } = await lerRegras(b), { juros, limite } = regras;
  return alterar(b, id, 'bank: empréstimo', c => {
  if (!Object.hasOwn(juros, n) || !Number.isInteger(valor) || valor < 1 || valor > limite ||
      !Number.isInteger(dia) || dia < 1 || dia > 31) throw new Error('Pedido inválido');
  if (c.emp) throw new Error('Já existe um empréstimo ativo');
  const total = Math.round(valor * (1 + juros[n] / 100 * n));
  const [a, m] = hoje().split('-').map(Number); // m (1–12) = índice do mês seguinte
  c.emp = { total, resta: total, parcela: Math.ceil(total / n), dia, ano: a, mes: m, multadas: 0, multa: regras.multa / 100 };
  lancar(c, 'Empréstimo', 'Crédito recebido', valor);
  c.est.tomado = (c.est.tomado || 0) + valor;
    return c;
  });
};

const pagar = (b, id) => alterar(b, id, 'bank: parcela', c => {
  if (!c.emp) throw new Error('Sem empréstimo ativo');
  if (cobranca(c.emp, BANCOS[b].multa) > c.saldo) throw new Error('Saldo insuficiente');
  pagarParcela(c, 'Parcela antecipada');
  return c;
});

// Transferência mexe em dois arquivos: debita quem envia, credita quem recebe e,
// se o crédito falhar, devolve o valor (estorno) para ninguém perder dinheiro.
// Quem recebe precisa já ter conta neste banco.
// Limite semanal: ver LIMITE_SEMANAL. O acumulado fica em c.lim da conta de quem envia, em cada banco.
async function transferir(b, de, p, valor, msg, devolve, opts = {}) {
  if (de === p.id || !idOk(p.id) || !Number.isInteger(valor) || valor < 1) throw new Error('Transferência inválida');
  if (devolve) msg = DEVOLUCAO;
  else if (String(msg || '').trim() === DEVOLUCAO) throw new Error('Use o botão "Devolver Óbolo" para devolver');
  const extra = msg ? ' · ' + String(msg).slice(0, 120) : '';
  if (!await lerConta(b, p.id)) throw new Error(`${p.nome} ainda não abriu conta no ${BANCOS[b].nome}`);
  const nomeDest = p.nome, sem = semanaIni();
  // taxa: só no envio normal (não em devolução nem no pagamento de cobrança) e só se NÃO foi feito pela Chave Óbolo do destinatário
  const k = limpo(opts.q || '').replace(/[^a-z0-9]/g, '');
  const porChave = !!k && Object.keys(BANCOS).some(x => chaveObolo(x, p.id).toLowerCase().replace(/-/g, '') === k);
  let taxa = 0; // calculada dentro da gravação: quem já recebeu por Chave Óbolo antes (em qualquer banco) também é grátis
  // o que já foi enviado a esta pessoa nesta semana pelo(s) OUTRO(s) banco(s); o deste banco é lido dentro da gravação
  let outros = 0, conhecido = false;
  if (!devolve) for (const x of Object.keys(BANCOS).filter(x => x !== b)) {
    const o = await lerConta(x, de);
    if (o) { outros += enviadoSemana(o, p.id, sem); if ((o.viaChave || []).includes(p.id)) conhecido = true; }
  }
  let semOrig = null;
  const a = await alterar(b, de, 'bank: transferência', c => {
    // devolução: a marca no lançamento original e o débito são gravados juntos, então só vale uma vez
    let orig = null;
    if (devolve) {
      orig = c.movs.find(m => m.id && m.id === devolve);
      if (!orig || orig.v <= 0 || !/^Transferência recebida/.test(orig.i)) throw new Error('Esse Óbolo não pode ser devolvido');
      if (orig.dev || orig.i.includes(DEVOLUCAO)) throw new Error('Um Óbolo devolvido não pode ser devolvido de novo');
      if (orig.devolvido) throw new Error('Esse Óbolo já foi devolvido');
      if (orig.v !== valor || (orig.de ? orig.de !== p.id : orig.t !== nomeDest)) throw new Error('A devolução não confere com o Óbolo recebido');
      semOrig = orig.sem || null;
    } else {
      const ja = enviadoSemana(c, p.id, sem) + outros, resta = Math.max(0, LIMITE_SEMANAL - ja);
      if (ja + valor > LIMITE_SEMANAL) throw new Error(`Limite semanal: cada personagem só pode enviar até ${br(LIMITE_SEMANAL)} C$ por semana (domingo a sábado) para o mesmo personagem, somando os dois bancos. Nesta semana você já enviou ${br(ja)} C$ para ${nomeDest}` + (resta ? ` e ainda pode enviar ${br(resta)} C$.` : '. O limite renova no domingo.'));
    }
    if (opts.taxa && !devolve) {
      if (porChave) { c.viaChave = [p.id, ...(c.viaChave || []).filter(x => x !== p.id)].slice(0, 100); } // a partir daí essa pessoa é grátis
      taxa = porChave || conhecido || (c.viaChave || []).includes(p.id) ? 0 : Math.max(1, Math.ceil(valor * TAXA_NOME));
    }
    if (valor + taxa > c.saldo) throw new Error(taxa ? `Saldo insuficiente: o envio por nome custa ${br(valor)} C$ + taxa de ${br(taxa)} C$` : 'Saldo insuficiente');
    if (orig) orig.devolvido = true;
    else {
      if (c.lim?.sem !== sem) c.lim = { sem, para: {} };
      c.lim.para[p.id] = (c.lim.para[p.id] || 0) + valor;
    }
    lancar(c, nomeDest, 'Transferência enviada' + extra, -valor).para = p.id;
    if (taxa) lancar(c, 'Taxa Óbolo', 'Envio por nome (' + Math.round(TAXA_NOME * 100) + '%) · para ' + nomeDest, -taxa);
    return c;
  });
  try {
    await alterar(b, p.id, 'bank: transferência', c => {
      const m = lancar(c, a.nome, 'Transferência recebida' + extra, valor);
      m.de = de; m.sem = sem;
      if (devolve) {
        m.dev = true;
        // devolvido na mesma semana do envio: abate do que quem enviou já usou do limite
        if (semOrig === sem && c.lim?.sem === sem) c.lim.para[de] = Math.max(0, (c.lim.para[de] || 0) - valor);
      }
    });
  } catch (e) {
    await alterar(b, de, 'bank: estorno', c => {
      const orig = devolve && c.movs.find(m => m.id === devolve);
      if (orig) delete orig.devolvido;
      else if (c.lim?.sem === sem) c.lim.para[p.id] = Math.max(0, (c.lim.para[p.id] || 0) - valor);
      lancar(c, nomeDest, 'Estorno' + extra, valor, true);
      if (taxa) lancar(c, 'Taxa Óbolo', 'Estorno da taxa', taxa, true);
    }).catch(() => {});
    throw new Error('Não foi possível concluir a transferência. O valor foi devolvido.');
  }
  return a;
}

// ---- cobranças ("Receber" no app): ficam na conta de QUEM É COBRADO até ele pagar ou recusar ----
// Pagar = uma transferência normal do cobrado para quem cobrou (então vale o limite semanal).
async function cobrar(b, id, perfil, p, valor, msg) {
  if (id === p.id || !idOk(p.id) || !Number.isInteger(valor) || valor < 1) throw new Error('Cobrança inválida');
  if (valor > LIMITE_SEMANAL) throw new Error(`A cobrança não pode passar de ${br(LIMITE_SEMANAL)} C$ (limite semanal entre dois personagens).`);
  if (!await lerConta(b, p.id)) throw new Error(`${p.nome} ainda não abriu conta no ${BANCOS[b].nome}`);
  const texto = String(msg || '').trim().slice(0, 120);
  await alterar(b, p.id, 'bank: cobrança', c => {
    if (c.cobrancas.filter(x => x.de === id).length >= MAX_COBRANCAS) throw new Error(`${p.nome} já tem ${MAX_COBRANCAS} cobranças suas pendentes`);
    c.cobrancas.unshift({ id: novoId(), de: id, nome: perfil.nome || id, valor, msg: texto, data: hoje() });
    c.cobrancas.length = Math.min(c.cobrancas.length, 30);
  });
}
async function pagarCobranca(b, id, cid) {
  let cb = null;
  // tira a cobrança e confere o saldo numa gravação só: um duplo clique não paga duas vezes
  await alterar(b, id, 'bank: cobrança paga', c => {
    const i = c.cobrancas.findIndex(x => x.id === cid);
    if (i < 0) throw new Error('Cobrança não encontrada (já foi paga, recusada ou cancelada)');
    if (c.cobrancas[i].valor > c.saldo) throw new Error('Saldo insuficiente');
    cb = c.cobrancas.splice(i, 1)[0];
  });
  try {
    const conta = await transferir(b, id, { id: cb.de, nome: cb.nome }, cb.valor, cb.msg ? `Cobrança: ${cb.msg}` : 'Cobrança');
    return { conta, de: cb.de };
  } catch (e) { // não saiu (limite semanal, saldo, conta…): a cobrança volta para a lista
    await alterar(b, id, 'bank: cobrança devolvida', c => { if (!c.cobrancas.some(x => x.id === cb.id)) c.cobrancas.unshift(cb); }).catch(() => {});
    throw e;
  }
}
const recusarCobranca = (b, id, cid) => alterar(b, id, 'bank: cobrança recusada', c => {
  const n = c.cobrancas.length;
  c.cobrancas = c.cobrancas.filter(x => x.id !== cid);
  if (c.cobrancas.length === n) throw new Error('Cobrança não encontrada');
  return c;
});

// ---- caixinhas: dinheiro guardado que rende todo mês (juros compostos, na virada do mês) ----
// Livre: aceita depósitos e resgate a qualquer hora. Travada: taxa maior, um único depósito na criação e resgate só depois de `libera`.
// O saldo guardado sai de c.saldo, mas continua sendo do personagem (conta no total e na reserva do score).
// Guardar/resgatar/rendimento NÃO contam como ganho ou gasto nas estatísticas do score.
const guardado = c => (c.caixinhas || []).reduce((s, k) => s + k.saldo, 0);
const mesesEntre = (a, b) => { const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + m2 - m1; };
function mover(c, t, i, v) { // movimento interno: mexe no saldo e no extrato, sem estatística
  c.saldo += v;
  const m = { id: novoId(), t, i, v, data: hoje() };
  c.movs.unshift(m);
  aparar(c);
  return m;
}
function rendimentos(c) {
  const mes = hoje().slice(0, 7);
  for (const k of c.caixinhas) {
    let n = Math.min(36, Math.max(0, mesesEntre(k.ult || mes, mes)));
    for (; n > 0 && k.saldo > 0; n--) { const g = Math.floor(k.saldo * k.taxa); k.saldo += g; k.rend = (k.rend || 0) + g; }
    k.ult = mes;
  }
}
// falta saldo para a parcela: puxa das caixinhas LIVRES (resgate automático) antes de multar; as travadas não entram
function cobrirParcela(c, p) {
  let falta = p - c.saldo;
  if (falta <= 0) return true;
  const livres = c.caixinhas.filter(k => k.tipo === 'livre' && k.saldo > 0);
  if (livres.reduce((s, k) => s + k.saldo, 0) < falta) return false;
  for (const k of livres) {
    if (falta <= 0) break;
    const t = Math.min(k.saldo, falta);
    k.saldo -= t; falta -= t;
    mover(c, 'Caixinha · ' + k.nome, 'Resgate automático para a parcela', t);
  }
  return true;
}
const cfgCaixinha = b => BANCOS[b].caixinha;
const achaCaixinha = (c, cid) => { const k = c.caixinhas.find(x => x.id === cid); if (!k) throw new Error('Caixinha não encontrada'); return k; };
const inteiro = (v, min = 1) => { v = Number(v); if (!Number.isInteger(v) || v < min) throw new Error('Informe um valor inteiro válido'); return v; };
function depositar(c, k, v) {
  const teto = cfgCaixinha(c.banco).teto;
  if (v > c.saldo) throw new Error('Saldo insuficiente');
  if (k.saldo + v > teto) throw new Error(`Cada caixinha guarda no máximo ${br(teto)} C$`);
  mover(c, 'Caixinha · ' + k.nome, 'Guardado', -v);
  k.saldo += v;
}
const criarCaixinha = (b, id, nome, tipo, prazo, valor) => alterar(b, id, 'bank: nova caixinha', c => {
  const cfg = cfgCaixinha(b);
  nome = String(nome ?? '').trim().slice(0, 20);
  if (!nome) throw new Error('Dê um nome à caixinha');
  if (c.caixinhas.length >= MAX_CAIXINHAS) throw new Error(`Limite de ${MAX_CAIXINHAS} caixinhas`);
  if (tipo !== 'livre' && tipo !== 'travada') throw new Error('Tipo de caixinha inválido');
  valor = inteiro(valor || 0, 0);
  let taxa = cfg.livre, libera = '';
  if (tipo === 'travada') {
    prazo = Number(prazo);
    if (!Object.hasOwn(cfg.travada, prazo)) throw new Error('Prazo inválido');
    if (valor < 1) throw new Error('Informe quanto guardar na caixinha travada');
    taxa = cfg.travada[prazo];
    const [a, m, d] = hoje().split('-').map(Number);
    libera = venc(a, m - 1 + prazo, d);
  } else prazo = 0;
  const k = { id: randomBytes(4).toString('hex'), nome, tipo, prazo, taxa, saldo: 0, criada: hoje(), libera, ult: hoje().slice(0, 7), rend: 0 };
  c.caixinhas.push(k);
  if (valor) depositar(c, k, valor);
  return c;
});
const guardarCaixinha = (b, id, cid, valor) => alterar(b, id, 'bank: guardar', c => {
  const k = achaCaixinha(c, cid);
  if (k.tipo !== 'livre') throw new Error('Caixinha travada não recebe novos depósitos');
  depositar(c, k, inteiro(valor));
  return c;
});
const resgatarCaixinha = (b, id, cid, valor) => alterar(b, id, 'bank: resgatar', c => {
  const k = achaCaixinha(c, cid);
  valor = inteiro(valor);
  if (k.tipo === 'travada' && hoje() < k.libera) throw new Error(`Caixinha travada até ${k.libera.split('-').reverse().join('/')}`);
  if (valor > k.saldo) throw new Error('A caixinha não tem esse valor');
  k.saldo -= valor;
  mover(c, 'Caixinha · ' + k.nome, 'Resgatado', valor);
  return c;
});
const excluirCaixinha = (b, id, cid) => alterar(b, id, 'bank: excluir caixinha', c => {
  const k = achaCaixinha(c, cid);
  if (k.saldo > 0) throw new Error('Resgate o dinheiro antes de excluir a caixinha');
  c.caixinhas = c.caixinhas.filter(x => x !== k);
  return c;
});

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
const criarCartao = (b, id, nome, cor, tipo) => alterar(b, id, 'bank: novo cartão', c => {
  if (!BANCOS[b].cartoes) throw new Error('Este banco não tem cartões');
  if (c.cartoes.length >= MAX_CARTOES) throw new Error(`Limite de ${MAX_CARTOES} cartões`);
  if (!TIPOS_CARTAO.includes(tipo)) throw new Error('Escolha se o cartão é de débito, crédito ou os dois');
  if (tipo !== 'debito' && !BANCOS[b].credito) throw new Error(`O ${BANCOS[b].nome} não tem cartão de crédito`);
  exigirCor(c, cor);
  c.cartoes.push(novoCartao(c, nomeCartao(nome), cor, false, tipo));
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

// sugestões enquanto digita: nomes que começam com (ou contêm) o texto, até 5, quem começa vem primeiro
function sugerir(pessoas, eu, q) {
  const t = limpo(q);
  if (t.length < 2) return [];
  const ok = pessoas.filter(p => p.id !== eu);
  const ini = ok.filter(p => limpo(p.nome).startsWith(t));
  const meio = ok.filter(p => !ini.includes(p) && limpo(p.nome).includes(t));
  return [...ini, ...meio].slice(0, 5).map(p => ({ id: p.id, nome: p.nome }));
}

// Chave Óbolo: 15 caracteres, XXXX-OB-CH-XXXX (CH = Chrysos, NE = Nendo), sempre a mesma para a mesma ficha
const ALF_OBOLO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const chaveObolo = (b, slug) => {
  const x = [...sha(`obolo:${b}:${slug}`).subarray(0, 8)].map(n => ALF_OBOLO[n % ALF_OBOLO.length]).join('');
  return `${x.slice(0, 4)}-OB-${BANCOS[b].sufixo.slice(0, 2)}-${x.slice(4)}`;
};

// dados de exibição do personagem, derivados do slug (a ficha não guarda @usuário nem chave)
function perfilDe(b, { slug, nome, classe }) {
  const conta = String(parseInt(createHash('sha1').update(String(slug)).digest('hex').slice(0, 6), 16) % 9000 + 1000);
  return { nome: nome || slug, classe: classe || 'Treinador', usuario: '@' + slug, email: '', conta, nivel: '', desde: '',
    chave: chaveObolo(b, slug) };
}

// ---- chaves de premiação: data/premios/<banco>.json ----
// A chave não fica em texto no repositório: guardamos o hash (para resgatar) e uma cópia cifrada (para o painel listar).
// Sem a BANCO_ADM_KEY ninguém lê as chaves pelo GitHub. Se trocar essa variável, as chaves antigas continuam
// resgatáveis, mas o painel não consegue mais mostrá-las.
const CHAVE_RE = /^PREMIO(-[A-HJKMNP-Z2-9]{10}){5}$/; // 50 caracteres aleatórios
const sha = t => createHash('sha256').update(String(t)).digest();
const admKey = () => {
  const k = process.env.BANCO_ADM_KEY || '';
  if (k.length < 16) throw new Error('Configure BANCO_ADM_KEY (16+ caracteres) na Vercel');
  return k;
};
const cofre = () => sha('premios:' + admKey());
function cifrar(t) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', cofre(), iv);
  const d = Buffer.concat([c.update(t, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), d]).toString('base64');
}
function decifrar(x) {
  try {
    const b = Buffer.from(x, 'base64'), c = createDecipheriv('aes-256-gcm', cofre(), b.subarray(0, 12));
    c.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([c.update(b.subarray(28)), c.final()]).toString('utf8');
  } catch { return null; }
}
const urlPremios = b => `https://api.github.com/repos/${REPO}/contents/data/premios/${b}.json`;
const ghPremios = (b, opts = {}) => fetch(urlPremios(b), { cache: 'no-store', ...opts, headers: {
  Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github.raw+json' } });
async function lerPremios(b) {
  // metadados (sha) + conteúdo bruto: o arquivo pode passar de 1 MB
  const meta = await fetch(urlPremios(b), { cache: 'no-store', headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github.object+json' } });
  if (meta.status === 404) return { sha: undefined, lista: [] };
  if (!meta.ok) throw new Error(`Leitura das chaves: ${meta.status}`);
  const { sha: versao } = await meta.json();
  const r = await ghPremios(b);
  if (!r.ok) throw new Error(`Leitura das chaves: ${r.status}`);
  return { sha: versao, lista: JSON.parse(await r.text()) };
}
async function alterarPremios(b, fn) {
  for (let t = 0; t < 4; t++) {
    const { sha: versao, lista } = await lerPremios(b);
    const { nova, saida } = fn(lista);
    const w = await ghPremios(b, { method: 'PUT', body: JSON.stringify({ message: `bank: chaves de premiação (${b})`, sha: versao,
      content: Buffer.from(JSON.stringify(nova, null, 1)).toString('base64') }) });
    if (w.ok) return saida;
    if (w.status !== 409 && w.status !== 422) throw new Error(`Gravação das chaves: ${w.status}`);
  }
  throw new Error('Banco ocupado, tente de novo');
}
const idChave = k => sha(k).toString('hex');

// chave vinculada a uma pessoa (campo `para`): vale o slug da ficha, o nome, o @usuário ou a Chave Óbolo (de qualquer banco)
function ehPessoa(para, id, perfil = {}) {
  const t = limpo(para).replace(/^@/, ''), k = t.replace(/[^a-z0-9]/g, '');
  if (!t) return true;
  const obolos = Object.keys(BANCOS).map(x => chaveObolo(x, id).toLowerCase().replace(/-/g, ''));
  return t === limpo(id) || t === limpo(perfil.nome) || t === limpo(perfil.usuario).replace(/^@/, '') || (!!k && obolos.includes(k));
}

// ---- chave dos dois bancos (Neo Central Bank) ----
// A mesma chave pode existir nos dois bancos (uma cópia em data/premios/<banco>.json) e vale UMA vez só, somando os dois:
// `max_usos` é o limite total. Quem decide é o livro data/premios/_usos.json (uma linha por resgate), gravado com a checagem
// de versão do GitHub: dois resgates ao mesmo tempo (um em cada banco) não passam juntos. Os resgates antigos (campo `por`
// de cada banco) também contam, então chaves resgatadas antes dessa regra continuam bloqueando.
const LIVRO = '_usos';
const listasDosBancos = async () => Object.fromEntries(await Promise.all(Object.keys(BANCOS).map(async b => [b, (await lerPremios(b)).lista])));
// todos os resgates da chave `h` (hash), sem repetir: [{ id, b, em?, v? }]
function resgatesDe(h, listas, livro) {
  const v = new Map();
  for (const x of livro) if (x.h === h) v.set(`${x.b}/${x.id}`, { id: x.id, b: x.b, em: x.em, v: x.v });
  for (const [b, lista] of Object.entries(listas))
    for (const id of (lista.find(p => p.id === h)?.por || [])) if (!v.has(`${b}/${id}`)) v.set(`${b}/${id}`, { id, b });
  return [...v.values()];
}
// tira o resgate de (b, id) do livro e do `por` do banco
const liberarResgate = async (b, id, h) => {
  await alterarPremios(LIVRO, l => ({ nova: l.filter(x => !(x.h === h && x.id === id && x.b === b)) }));
  await alterarPremios(b, l => { const p = l.find(x => x.id === h); if (p) p.por = (p.por || []).filter(x => x !== id); return { nova: l }; });
};

async function resgatar(b, id, chave, perfil = {}) {
  const k = String(chave || '').trim().toUpperCase();
  if (!CHAVE_RE.test(k)) throw new Error('Chave inválida');
  if (!await lerConta(b, id)) throw new Error('Abra sua conta antes de resgatar');
  const h = idChave(k), dia = hoje();
  const listas = await listasDosBancos(), p0 = listas[b].find(x => x.id === h);
  if (!p0 || p0.revogada) throw new Error('Chave inválida');
  if (p0.para && !ehPessoa(p0.para, id, perfil)) throw new Error('Essa chave foi feita para outra pessoa');
  // a validade é a data real escolhida no painel; hoje() está 10 anos à frente
  if (p0.expira && p0.expira < (Number(dia.slice(0, 4)) - 10) + dia.slice(4)) throw new Error('Chave expirada');
  const valor = p0.valor;
  // 1) reserva o uso no livro (é aqui que a regra "uma vez só nos dois bancos" é garantida)
  await alterarPremios(LIVRO, livro => {
    const usos = resgatesDe(h, listas, livro);
    if (usos.some(u => u.id === id)) throw new Error('Você já resgatou essa chave');
    if (usos.length >= (p0.max_usos || 1)) throw new Error('Essa chave já foi resgatada');
    return { nova: [...livro, { h, id, b, v: valor, em: new Date().toISOString() }] };
  });
  let conta;
  try {
    // 2) marca no banco (é o que o painel lê) e 3) credita; se algo falhar, devolve a reserva
    await alterarPremios(b, lista => {
      const p = lista.find(x => x.id === h);
      if (!p) throw new Error('Chave inválida');
      p.por = [...new Set([...(p.por || []), id])];
      return { nova: lista };
    });
    conta = await alterar(b, id, 'bank: premiação', c => { lancar(c, 'Premiação', 'Prêmio recebido', valor); return c; });
  } catch (e) {
    await liberarResgate(b, id, h).catch(() => {});
    throw e;
  }
  return { conta, valor };
}

// desfaz um prêmio já pago: tira da conta do banco do resgate o que houver de saldo e o resto das outras fontes do personagem
// (ajustar: outra conta, caixinhas). Não conta como gasto no score: só abate a entrada que o prêmio gerou.
function desfazerPremio(c, v) {
  c.saldo -= v;
  const e = c.est, x = (e.mensal[hoje().slice(0, 7)] ||= { e: 0, s: 0 });
  e.ent = Math.max(0, e.ent - v); x.e = Math.max(0, x.e - v);
  c.movs.unshift({ id: novoId(), t: 'Premiação', i: 'Prêmio revertido pela administração', v: -v, data: hoje() });
  aparar(c);
}
async function reverterPremio(b, id, h, valor) {
  const tirado = await alterar(b, id, 'bank: premiação revertida', c => {
    const t = Math.min(Math.max(0, c.saldo), valor);
    if (t) desfazerPremio(c, t);
    return t;
  });
  const resto = valor - tirado;
  const extra = resto > 0 ? -(await ajustar(id, -resto)) : 0;   // ajustar devolve o valor aplicado, negativo
  const faltou = resto - extra;
  try { await liberarResgate(b, id, h); }
  catch (e) { throw new Error(`O valor foi debitado, mas não consegui liberar o resgate (${e.message}). Não repita o débito: apague a linha desse resgate em data/premios.`); }
  return { debitado: valor - faltou, faltou, total: await totalBancos(id) };
}

// aba Contas do painel banco.html: uma entrada por conta aberta, com saldo, empréstimo e extrato (até 50 lançamentos no painel)
async function resumoContas(b) {
  const ids = await contas(b), saida = [];
  for (let i = 0; i < ids.length; i += 8) {   // 8 leituras do GitHub por vez
    saida.push(...await Promise.all(ids.slice(i, i + 8).map(async id => {
      try {
        const c = await lerConta(b, id);
        if (!c) return null;
        const e = c.emp;
        return { id, nome: c.nome || id, saldo: c.saldo, criada: c.criada, principal: !!c.principal, cartoes: c.cartoes.length, guardado: guardado(c),
          ent: c.est.ent, sai: c.est.sai, ultima: c.movs[0]?.data || '',
          emp: e ? { total: e.total, resta: e.resta, parcela: e.parcela, multadas: e.multadas } : null,
          movs: c.movs.slice(0, 50).map(m => ({ t: m.t, i: m.i, v: m.v, data: m.data, msg: m.msg, por: m.por })) };
      } catch (err) { return { id, erro: err.message }; }   // uma conta com problema não esconde as outras
    })));
  }
  return saida.filter(Boolean);
}

// ações do painel banco.html (não usam sessão de ficha: valem só com a BANCO_ADM_KEY)
async function admin(acao, body = {}, res, aposMudar) {
  try {
    if (!timingSafeEqual(sha(body.admin || ''), sha(admKey()))) return res.status(403).json({ error: 'Chave de administrador incorreta.' });
    const b = String(body.banco || '');
    if (!bancoOk(b)) throw new Error('Banco desconhecido');
    const chave = String(body.chave || '').toUpperCase();
    switch (acao) {
      case 'banco_admin_config_get': return res.json({ ok: true, config: (await lerRegras(b)).regras });
      case 'banco_admin_config_set': await gravarRegras(b, body.config); return res.json({ ok: true });
      case 'banco_admin_premios': {
        // `usos` soma os dois bancos (chave do Neo Central Bank); `resgates` lista quem resgatou e em qual banco
        const listas = await listasDosBancos(), livro = (await lerPremios(LIVRO)).lista, nomes = new Map();
        const nomeDe = async (bb, i) => {
          const q = `${bb}/${i}`;
          if (!nomes.has(q)) nomes.set(q, lerConta(bb, i).then(c => c?.nome || i).catch(() => i));
          return nomes.get(q);
        };
        const premios = await Promise.all(listas[b].map(async ({ id, cifra, por, ...p }) => {
          const rs = resgatesDe(id, listas, livro);
          const resgates = await Promise.all(rs.map(async r => ({ ...r, nome: await nomeDe(r.b, r.id) })));
          return { ...p, usos: rs.length, resgates, excesso: rs.length > (p.max_usos || 1), chave: decifrar(cifra) || `(ilegível) ${id.slice(0, 8)}` };
        }));
        return res.json({ ok: true, premios });
      }
      case 'banco_admin_premio_criar': {
        const novas = body.premios;
        if (!Array.isArray(novas) || !novas.length || novas.length > 100) throw new Error('Crie de 1 a 100 chaves por vez');
        const prontas = novas.map(p => {
          if (!CHAVE_RE.test(p.chave) || !Number.isSafeInteger(p.valor) || p.valor < 1 ||
              !Number.isSafeInteger(p.max_usos) || p.max_usos < 1 || !/^(\d{4}-\d{2}-\d{2})?$/.test(p.expira || '')) throw new Error('Chave ou valor inválido');
          return { id: idChave(p.chave), cifra: cifrar(p.chave), valor: p.valor, max_usos: p.max_usos, expira: p.expira || '',
            nota: String(p.nota || '').slice(0, 80), ...(String(p.para || '').trim() ? { para: String(p.para).trim().slice(0, 60) } : {}), revogada: false, criada: new Date().toISOString(), por: [] };
        });
        await alterarPremios(b, lista => ({ nova: [...prontas, ...lista.filter(x => !prontas.some(n => n.id === x.id))] }));
        return res.json({ ok: true });
      }
      case 'banco_admin_premio_vincular':
        await alterarPremios(b, lista => {
          const p = lista.find(x => x.id === idChave(chave));
          if (!p) throw new Error('Chave não encontrada');
          const para = String(body.para || '').trim().slice(0, 60);
          if (para) p.para = para; else delete p.para; // vazio = qualquer pessoa
          return { nova: lista };
        });
        return res.json({ ok: true });
      case 'banco_admin_premio_revogar':
      case 'banco_admin_premio_excluir':
        await alterarPremios(b, lista => {
          const p = lista.find(x => x.id === idChave(chave));
          if (!p) throw new Error('Chave não encontrada');
          if (acao.endsWith('excluir')) return { nova: lista.filter(x => x !== p) };
          p.revogada = body.revogada === true;
          return { nova: lista };
        });
        return res.json({ ok: true });
      case 'banco_admin_premio_reverter': {
        // reverte UM resgate (chave + banco da requisição + id do player): debita o prêmio e libera o uso
        const id = String(body.id || '');
        if (!idOk(id) || !CHAVE_RE.test(chave)) throw new Error('Chave ou conta inválida');
        const h = idChave(chave), listas = await listasDosBancos(), p = listas[b].find(x => x.id === h);
        if (!p) throw new Error('Chave não encontrada neste banco');
        const r = resgatesDe(h, listas, (await lerPremios(LIVRO)).lista).find(x => x.b === b && x.id === id);
        if (!r) throw new Error('Esse resgate não existe neste banco');
        const out = await reverterPremio(b, id, h, r.v ?? p.valor);
        if (aposMudar) await aposMudar([{ id, total: out.total }]);   // o ficha-salvar regrava o dinheiro na ficha
        return res.json({ ok: true, debitado: out.debitado, faltou: out.faltou });
      }
      case 'banco_admin_depositar': {
        // depósito manual: só adiciona, exige justificativa (aparece no extrato do player)
        const id = String(body.id || ''), valor = Number(body.valor);
        const motivo = String(body.motivo || '').replace(/\s+/g, ' ').trim().slice(0, 200);
        if (!idOk(id)) throw new Error('Escolha o personagem');
        if (!Number.isSafeInteger(valor) || valor < 1) throw new Error('Informe um valor inteiro válido');
        if (motivo.length < 3) throw new Error('Escreva a justificativa');
        if (!await lerConta(b, id)) throw new Error(`Esse personagem não tem conta no ${BANCOS[b].nome}`);
        const saldo = await alterar(b, id, 'bank: depósito da administração', c => {
          if (!Number.isSafeInteger(c.saldo + valor)) throw new Error('Saldo ficaria grande demais');
          const m = lancar(c, 'Banco Central', 'Depósito da administração', valor);
          m.msg = motivo; m.por = String(body.por || '').slice(0, 60);
          return c.saldo;
        });
        if (aposMudar) await aposMudar([{ id, total: await totalBancos(id), motivo: `Depósito da administração: ${motivo}` }]);
        return res.json({ ok: true, saldo });
      }
      case 'banco_admin_contas': return res.json({ ok: true, contas: await resumoContas(b) });   // aba Contas do painel
      default: throw new Error('Ação desconhecida');
    }
  } catch (e) { return res.status(400).json({ error: e.message }); }
}

// ---- pagamento nas lojas (stores.html) ----
// forma: 'obolo' (qualquer banco) · 'debito' (só no banco com cartões, o Chrysos; usa um cartão da conta, não bloqueado)
//        · 'credito' (só no Chrysos; a compra vai para a fatura do ciclo e usa o limite, não o saldo)
// valor > 0 = compra (debita) · valor < 0 = venda (credita) · estorno = desfaz um lançamento da loja que não se concretizou
const FORMAS_LOJA = { obolo: 'Óbolo', debito: 'Débito', credito: 'Crédito' };
async function pagarLoja(b, id, { valor, forma, cid, tipo, loja, estorno, parcelas }) {
  valor = Math.trunc(Number(valor));
  if (!Number.isInteger(valor) || valor === 0) throw new Error('Valor inválido');
  forma = String(forma || 'obolo');
  if (!FORMAS_LOJA[forma]) throw new Error('Forma de pagamento inválida');
  if (forma === 'debito' && !BANCOS[b].cartoes) throw new Error(`O ${BANCOS[b].nome} não tem cartão de débito`);
  if (forma === 'credito' && !BANCOS[b].credito) throw new Error(`O ${BANCOS[b].nome} não tem cartão de crédito`);
  if ((forma === 'debito' || forma === 'credito') && valor < 0 && !estorno) throw new Error(`O ${FORMAS_LOJA[forma].toLowerCase()} só vale para compras`);
  const nome = String(loja || 'Loja').slice(0, 60);
  const pcl = forma === 'credito' ? await parcelasDe(b) : null; // regras do painel (lidas antes de travar a conta)
  const rotulo = estorno ? 'Estorno' : valor > 0 ? 'Compra' : 'Venda';
  return alterar(b, id, 'bank: loja', c => {
    let via = FORMAS_LOJA[forma], k;
    if (forma === 'debito' || forma === 'credito') {
      const serve = x => forma === 'debito' ? temDebito(x) : temCredito(x);
      if (cid) {
        k = c.cartoes.find(x => x.id === cid);
        if (k && !serve(k)) throw new Error(`O cartão ${k.nome} é só de ${forma === 'debito' ? 'crédito' : 'débito'}`);
      } else k = c.cartoes.find(x => x.principal && serve(x)) || c.cartoes.find(serve); // sem cartão escolhido: o principal, se servir
      if (!k) throw new Error(c.cartoes.length ? `Você não tem cartão de ${FORMAS_LOJA[forma].toLowerCase()} neste banco` : 'Você não tem cartão neste banco');
      if (k.bloqueado) throw new Error(`O cartão ${k.nome} está bloqueado`);
      via += ` ····${k.final}`;
    }
    if (forma === 'credito') { // não mexe no saldo: a compra entra na fatura do ciclo e consome o limite
      processarCredito(c); // antes de lançar, fecha/cobra o que já venceu
      if (estorno) { // a compra não se concretizou: tira todas as parcelas da última compra com este nome e valor
        let alvo = null;
        for (const f of c.faturas) for (const x of f.itens) if (x.loja === nome && x.v0 === valor && (!alvo || x.ts > alvo.ts)) alvo = x;
        if (!alvo) throw new Error('Compra no crédito não encontrada para estornar');
        for (const f of c.faturas) { f.itens = f.itens.filter(x => x.g !== alvo.g); f.total = f.itens.reduce((t, x) => t + x.v, 0); }
        c.faturas = c.faturas.filter(f => f.itens.length || f.multa || f.juros);
        return c;
      }
      if (c.faturas.some(f => f.multa)) throw new Error('Você tem uma fatura do cartão em atraso. Quite-a para voltar a usar o crédito');
      const cfg = BANCOS[b].credito, pc = pcl, n = Math.trunc(Number(parcelas) || 1);
      if (n < 1 || n > pc.max) throw new Error(`Parcele em até ${pc.max}x`);
      const total = totalParcelado(valor, n, pc), disp = dispCredito(c); // o limite é consumido pelo total (com juros), de uma vez
      if (total > disp) throw new Error(`Limite de crédito insuficiente: disponível ${br(disp)} C$ de ${br(limiteCredito(c))} C$` + (n > 1 ? ` (a compra em ${n}x soma ${br(total)} C$)` : ''));
      const ref0 = refCiclo(cfg), g = novoId(), ts = Date.now(), base = Math.floor(total / n);
      for (let p = 1; p <= n; p++) { // uma parcela por fatura, a partir do ciclo atual; as sobras de centavo vão na 1ª
        const ref = somaMes(ref0, p - 1), v = base + (p === 1 ? total - base * n : 0);
        let f = c.faturas.find(x => x.ref === ref && !x.fechada);
        if (!f) c.faturas.push(f = { ref, itens: [], total: 0, fechada: false });
        f.itens.push({ id: novoId(), t: n > 1 ? `${nome} (${p}/${n})` : nome, v, data: hoje(), cid: k.id, loja: nome, v0: valor, g, ts, p, n });
        f.total += v;
      }
      return c;
    }
    const i = `${rotulo} · ${via}`;
    const e = c.est, x = (e.mensal[hoje().slice(0, 7)] ||= { e: 0, s: 0 });
    if (estorno && valor < 0) { // desfaz uma venda: tira o que tinha entrado
      if (-valor > c.saldo) throw new Error('Saldo insuficiente para estornar');
      c.saldo += valor; e.ent = Math.max(0, e.ent + valor); x.e = Math.max(0, x.e + valor);
      c.movs.unshift({ id: novoId(), t: nome, i, v: valor, data: hoje() }); aparar(c);
    } else if (valor > 0 && !estorno) {
      if (valor > c.saldo) throw new Error(`Saldo insuficiente no ${BANCOS[b].nome}`);
      lancar(c, nome, i, -valor);
    } else lancar(c, nome, i, Math.abs(valor), estorno); // venda (entrada) ou estorno de compra
    return c;
  });
}

// ---- conversão de pontos da ficha em C$ (o ficha-salvar desconta os pontos ANTES de chamar) ----
const VALOR_PONTO = 10;
const converter = (b, id, pontos) => alterar(b, id, 'bank: conversão de pontos', c => {
  lancar(c, 'Conversão de Pontos', `${br(pontos)} ${pontos === 1 ? 'ponto' : 'pontos'} em C$`, pontos * VALOR_PONTO);
});

// ---- ponto único de entrada, para o api/ficha-salvar.js ----
// acao: 'banco_estado' | 'banco_abrir' | 'banco_principal' | 'banco_achar' | 'banco_transferir' | 'banco_cobrar' | 'banco_cobranca_pagar' | 'banco_cobranca_recusar' | 'banco_caixinha_criar' | 'banco_caixinha_guardar' | 'banco_caixinha_resgatar' | 'banco_caixinha_excluir' | 'banco_emprestimo' |
//       'banco_pagar' | 'banco_loja' | 'banco_resgatar' | 'banco_cartao_criar' | 'banco_cartao_editar' | 'banco_cartao_excluir'
// b: 'chrysos' | 'nendo' · id: slug da ficha DONO da sessão (já validado) · body: corpo da requisição
// ctx.perfil: perfilDe(...) · ctx.total: dinheiro total que a ficha tem hoje · ctx.pessoas: [{ id, nome, usuario, email, chave }]
//   (só quem já tem conta neste banco)
// Devolve também `espelhos` [{id, total}]: o novo total de cada ficha que mudou (o ficha-salvar grava em d.dinheiro).
async function banco(acao, b, id, body = {}, { perfil = {}, pessoas = [], total = 0 } = {}) {
  if (!bancoOk(b)) throw new Error('Banco desconhecido');
  if (!BANCOS[b].ativo) throw new Error(`${BANCOS[b].nome} ainda não está disponível`);
  const saida = async (conta, outros = []) => {
    const t = await totalBancos(id), espelhos = [{ id, total: t }];
    const outra = await lerConta(outroDe(b), id), gratis = [...new Set([...(conta.viaChave || []), ...(outra?.viaChave || [])])];
    for (const o of outros) espelhos.push({ id: o, total: await totalBancos(o) });
    return { conta, gratis, perfil: { ...perfil, desde: String(conta.criada || '').slice(0, 4) }, score: score(conta), credito: infoCredito(conta, await parcelasDe(b)),
      banco: { id: b, nome: BANCOS[b].nome, cartoes: BANCOS[b].cartoes, outro: BANCOS[outroDe(b)].nome, caixinha: { ...BANCOS[b].caixinha, max: MAX_CAIXINHAS } }, total: t, espelhos };
  };
  switch (acao) {
    case 'banco_estado': {
      const c = await estado(b, id, perfil);
      return c ? saida(c) : { primeiroAcesso: true, total, banco: { id: b, nome: BANCOS[b].nome, outro: BANCOS[outroDe(b)].nome }, perfil };
    }
    case 'banco_config': return { config: (await lerRegras(b)).regras };
    case 'banco_abrir': return saida(await abrir(b, id, perfil, total, body.tudo === true, body.valor));
    case 'banco_depositar': {
      // o próprio player adiciona dinheiro na conta; a descrição é obrigatória e fica no extrato
      const valor = inteiro(body.valor), motivo = String(body.motivo || '').replace(/\s+/g, ' ').trim().slice(0, 200);
      if (motivo.length < 3) throw new Error('Diga de onde veio o dinheiro');
      if (!await lerConta(b, id)) throw new Error('Abra a conta antes de adicionar dinheiro');
      return saida(await alterar(b, id, 'bank: dinheiro adicionado pelo player', c => {
        if (!Number.isSafeInteger(c.saldo + valor)) throw new Error('Saldo ficaria grande demais');
        lancar(c, 'Depósito', 'Dinheiro adicionado', valor).msg = motivo;
        return c;
      }));
    }
    case 'banco_principal': return saida(await tornarPrincipal(b, id));
    case 'banco_achar': {
      const p = achar(pessoas, id, body.q);
      return { achado: p && { id: p.id, nome: p.nome }, sugestoes: p ? [] : sugerir(pessoas, id, body.q) };
    }
    case 'banco_transferir': {
      const p = pessoas.find(x => x.id === body.para);
      if (!p) throw new Error('Treinador não encontrado');
      return saida(await transferir(b, id, p, Number(body.valor), body.msg, body.devolve ? String(body.devolve) : '', { taxa: true, q: body.q }), [p.id]);
    }
    case 'banco_cobrar': {
      const p = pessoas.find(x => x.id === body.para);
      if (!p) throw new Error('Treinador não encontrado');
      await cobrar(b, id, perfil, p, Number(body.valor), body.msg);
      return saida(await lerConta(b, id));
    }
    case 'banco_cobranca_pagar': {
      const r = await pagarCobranca(b, id, String(body.cid || ''));
      return saida(r.conta, [r.de]);
    }
    case 'banco_cobranca_recusar': return saida(await recusarCobranca(b, id, String(body.cid || '')));
    case 'banco_caixinha_criar': return saida(await criarCaixinha(b, id, body.nome, body.tipo, body.prazo, body.valor));
    case 'banco_caixinha_guardar': return saida(await guardarCaixinha(b, id, String(body.cid || ''), body.valor));
    case 'banco_caixinha_resgatar': return saida(await resgatarCaixinha(b, id, String(body.cid || ''), body.valor));
    case 'banco_caixinha_excluir': return saida(await excluirCaixinha(b, id, String(body.cid || '')));
    case 'banco_resgatar': {
      const r = await resgatar(b, id, body.chave, perfil);
      return { ...await saida(r.conta), premio: { valor: r.valor } };
    }
    case 'banco_emprestimo': return saida(await pedirEmprestimo(b, id, Number(body.valor), Number(body.n), Number(body.dia)));
    case 'banco_pagar': return saida(await pagar(b, id));
    case 'banco_loja': return saida(await pagarLoja(b, id, { valor: body.valor, forma: body.forma, cid: String(body.cid || ''), tipo: body.tipo, loja: body.loja_nome || body.loja, estorno: body.estorno === true, parcelas: body.parcelas }));
    case 'banco_cartao_criar': return saida(await criarCartao(b, id, body.nome, body.cor, body.tipo));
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

module.exports = { converter, VALOR_PONTO, LIMITE_SEMANAL, COR_MIN, admin, banco, cron, debitar, score, perfilDe, contas, totalBancos, reconciliar, ajustar, BANCOS };
