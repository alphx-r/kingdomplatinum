// Khione Post: cartas ao Papai Noel (arquivo com "_" não conta como função na Vercel)
// data/khionepost/index.json        -> [{id, criada}]
// data/khionepost/cartas/<id>.json  -> a carta completa
const { readFile, commit } = require('./_gh');

const INDICE = 'data/khionepost/index.json';
const PRAZO = Date.parse('2026-12-24T23:59:59-03:00');
const codigo = id => 'KP-' + String(id).padStart(4, '0');

// GET ?khione=<número>  -> só a data de postagem, nunca o texto
exports.obter = async (id, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const lista = JSON.parse(await readFile(INDICE) || '[]');
  const c = lista.find(x => x.id === Number(id));
  return c ? res.json({ criada: c.criada }) : res.status(404).json({ error: 'Código não encontrado.' });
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
    id = lista.reduce((m, x) => Math.max(m, x.id), 0) + 1;
    const criada = new Date().toISOString();
    lista.push({ id, criada });
    return [
      { path: INDICE, content: JSON.stringify(lista) },
      { path: `data/khionepost/cartas/${id}.json`, content: JSON.stringify({ id, criada, carta }, null, 2) }
    ];
  }, 'khionepost: nova carta');
  return res.json({ codigo: codigo(id) });
};
