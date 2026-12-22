// Khione Post: cartas ao Papai Noel (arquivo com "_" não conta como função na Vercel)
// data/khionepost/index.json        -> [{id, criada}]
// data/khionepost/cartas/<id>.json  -> a carta completa (pública no mural)
const { readFile, commit } = require('./_gh');
const { randomInt } = require('crypto');

const INDICE = 'data/khionepost/index.json';
const PRAZO = Date.parse('2026-12-24T18:00:00-03:00');
const codigo = id => 'KP-' + String(id).padStart(4, '0');

// Só devolve campos conhecidos: a carta é escrita por qualquer visitante e vira HTML no mural
const txt = (v, n = 4000) => String(v ?? '').slice(0, n);
const um = (v, ops) => ops.includes(v) ? v : ops[0];
const lista_ = v => Array.isArray(v) ? v.slice(0, 30) : [];
const pct = v => Math.max(0, Math.min(100, Number(v) || 0));
const bloco = k => {
  const t = um(k && k.t, ['text', 'ps', 'wish', 'deeds', 'draw']);
  if (t === 'wish') return { t, items: lista_(k.items).map(i => ({ v: txt(i && i.v, 300), n: Math.max(1, Math.min(3, parseInt(i && i.n, 10) || 1)) })) };
  if (t === 'deeds') return { t, items: lista_(k.items).map(i => txt(i, 300)) };
  if (t === 'draw') return { t, v: /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(k.v) ? k.v : '' };
  return { t, v: txt(k && k.v) };
};
const limpar = ({ id, criada, carta: c }) => ({
  id: 'srv' + Number(id), proto: codigo(Number(id)), kind: 'pc', date: txt(criada, 10),
  from: txt(c.from, 80), place: txt(c.place, 80), to: txt(c.to, 60), greet: txt(c.greet, 80), close: txt(c.close, 80),
  frame: um(c.frame, ['vermelha', 'verde', 'azul', 'dourada', 'mista']), gar: um(c.gar, ['azevinho', 'pinheiro', 'luzes']),
  ink: um(c.ink, ['Caveat', 'Kalam', 'Máquina']),
  stickers: lista_(c.stickers).map(s => ({ e: txt(s && s.e, 8), x: pct(s && s.x), y: pct(s && s.y) })),
  blocks: lista_(c.blocks).map(bloco)
});

// GET ?khione=mural  -> as 200 cartas mais recentes
const mural = async res => {
  const ids = JSON.parse(await readFile(INDICE) || '[]').slice(-200);
  const cartas = [];
  for (let i = 0; i < ids.length; i += 10) {
    const textos = await Promise.all(ids.slice(i, i + 10).map(x => readFile(`data/khionepost/cartas/${x.id}.json`)));
    for (const t of textos) if (t) cartas.push(limpar(JSON.parse(t)));
  }
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
  return res.json(cartas);
};

// GET ?khione=<número>  -> data de postagem e remetente
exports.obter = async (id, res) => {
  if (id === 'mural') return mural(res);
  res.setHeader('Cache-Control', 'no-store');
  const lista = JSON.parse(await readFile(INDICE) || '[]');
  const c = lista.find(x => x.id === Number(id));
  if (!c) return res.status(404).json({ error: 'Código não encontrado.' });
  const arq = JSON.parse(await readFile(`data/khionepost/cartas/${c.id}.json`) || '{}');
  return res.json({ criada: c.criada, remetente: txt(arq.carta && arq.carta.from, 80) });
};

// POST { action:'khione_postar', carta }
exports.postar = async (b, res) => {
  if (Date.now() > PRAZO) return res.status(403).json({ error: 'Postagens encerradas.' });
  const carta = b.carta;
  if (!carta || !String(carta.from || '').trim() || !Array.isArray(carta.blocks)) return res.status(400).json({ error: 'Carta inválida.' });
  if (JSON.stringify(carta).length > 300000) return res.status(413).json({ error: 'Carta grande demais.' });

  let id;
  await commit(async parent => {
    const lista = JSON.parse(await readFile(INDICE, parent) || '[]');
    do id = randomInt(100000, 1000000); while (lista.some(x => x.id === id));
    const criada = new Date().toISOString();
    lista.push({ id, criada });
    return [
      { path: INDICE, content: JSON.stringify(lista) },
      { path: `data/khionepost/cartas/${id}.json`, content: JSON.stringify({ id, criada, carta }, null, 2) }
    ];
  }, 'khionepost: nova carta');
  return res.json({ codigo: codigo(id) });
};
