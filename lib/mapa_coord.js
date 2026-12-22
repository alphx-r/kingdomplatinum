/* lib/mapa_coord.js — Sistemas de coordenada do mapa de Nendo (usado no navegador E pela API).
   Tudo que fica no mapa (pins, rotas, zonas, viagens) é gravado em % da imagem. Quando a imagem muda de
   tamanho, o mesmo % cai em outro lugar: cada versão da imagem fica registrada aqui e o que foi gravado
   numa versão antiga é convertido para a atual. Todas têm a MESMA escala (1 px = 1 px); só muda a sobra de mar.
     dx/dy = quantos px o desenho da versão 1 está deslocado dentro da imagem daquela versão.
   Os arquivos de dados levam o campo `mapa` com a versão (sem o campo: ver o padrão em cada função).
   Trocar a imagem de novo: some uma linha em MAPAS, mude ATUAL/IMAGEM e use um NOME DE ARQUIVO novo
   (assim nenhum navegador junta a imagem antiga em cache com as posições novas). */
(function (g) {
  var MAPAS = {
    1: { w: 1400, h: 674, dx: 0, dy: 0 },       // mapa antigo (map_locais no Supabase continua nele)
    2: { w: 1400, h: 963, dx: 0, dy: 174 },     // 1ª versão do novo, só no teste
    3: { w: 1400, h: 819, dx: 0, dy: 110 },     // mapa_nendo.png (dez/2026)
    4: { w: 2000, h: 819, dx: 300, dy: 102 }    // mapa_nendo_2000.png (22/12/2026): 300 px de mar a mais de cada lado, 8 px acima
  };
  var ATUAL = 4, IMAGEM = '/mapa_nendo_2000.png';
  var arred = function (v, casas) { var k = Math.pow(10, casas == null ? 5 : casas); return Math.round(v * k) / k; };
  function eixo(v, de, para, t, d, casas) {
    var a = MAPAS[de], b = MAPAS[para];
    return arred((Number(v) * a[t] / 100 - a[d] + b[d]) / b[t] * 100, casas);
  }
  function x(v, de, para, casas) { return eixo(v, de, para || ATUAL, 'w', 'dx', casas); }
  function y(v, de, para, casas) { return eixo(v, de, para || ATUAL, 'h', 'dy', casas); }
  function versao(d, padrao) { var v = Number(d && d.mapa) || padrao; return MAPAS[v] ? v : padrao; }
  function pt(p, de) { return Array.isArray(p) && p.length >= 2 ? [x(p[0], de), y(p[1], de)].concat(p.slice(2)) : p; }
  function pts(o, de) { if (o && Array.isArray(o.pts)) o.pts = o.pts.map(function (p) { return pt(p, de); }); }
  function xy(o, de) { if (!o) return; if (o.x != null) o.x = x(o.x, de); if (o.y != null) o.y = y(o.y, de); }

  // rede de rotas (sem o campo `mapa` = desenhada no mapa antigo)
  function rede(d) {
    if (!d) return d;
    var de = versao(d, 1); if (de >= ATUAL) return d;
    var cada = function (l) { (l || []).forEach(function (o) { pts(o, de); }); };
    cada(d.trechos); cada(Object.values(d.territorios || {})); cada(d.terrenos); cada(d.climas); cada(d.microclimas);
    Object.values(d.juncoes || {}).forEach(function (j) { xy(j, de); });
    Object.values(d.pontos || {}).forEach(function (l) { (l || []).forEach(function (q) { xy(q, de); }); });
    d.mapa = ATUAL; return d;
  }
  function viagem(v, de) {
    if (!v) return v;
    v.destPt = pt(v.destPt, de); if (v.fimPt) v.fimPt = pt(v.fimPt, de);
    (v.pecas || []).forEach(function (p) { pts(p, de); });
    return v;
  }
  // viagens + convites; padrao = versão quando o arquivo não traz o campo `mapa`
  function viagens(d, padrao) {
    if (!d) return d;
    var de = versao(d, padrao || 1); if (de >= ATUAL) return d;
    (d.viagens || []).forEach(function (v) { viagem(v, de); });
    (d.convites || []).forEach(function (c) { if (c) viagem(c.viagem, de); });
    d.mapa = ATUAL; return d;
  }
  // cadastro de locais (data/locais.json nasceu na versão 3)
  function locais(d) {
    if (!d) return d;
    var de = versao(d, 3); if (de >= ATUAL) return d;
    (d.locais || []).forEach(function (l) { xy(l, de); });
    d.mapa = ATUAL; return d;
  }

  var api = { MAPAS: MAPAS, ATUAL: ATUAL, IMAGEM: IMAGEM, W: MAPAS[ATUAL].w, H: MAPAS[ATUAL].h, x: x, y: y, rede: rede, viagens: viagens, locais: locais };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else g.KPMapaCoord = api;
})(typeof window !== 'undefined' ? window : globalThis);
