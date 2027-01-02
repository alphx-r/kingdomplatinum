/* lib/mapa_geometria.js — Conferência dos desenhos do mapa (usado no PokéNav, na API e em testes com Node).
   Os contornos são listas de cantos em % da imagem; as contas são em km (x% e y% não têm o mesmo tamanho).

     KPGeo.problemas(pts, esc)    -> [] se o contorno é válido, ou [{ tipo, msg, em:[x%,y%], cantos:[i,j] }]
          tipo: 'estrutura' (canto inválido) · 'poucos' · 'sem_area' · 'cruza' (o contorno passa por cima dele
          mesmo) · 'encosta' (dois trechos do contorno se tocam ou andam juntos, ex.: faixa em anel)
     KPGeo.corrigir(pts, esc)     -> { pts, feito } | null. Mantém o traçado: tira cantos repetidos e a ida e volta
          sobre a mesma linha; onde o contorno encosta nele mesmo, afasta UM canto FOLGA km. Um cruzamento de
          verdade não é corrigido sozinho (não dá para saber qual lado era o pretendido).
     KPGeo.conferirRede(rede)     -> [msg] erros de estrutura que impedem gravar ou importar
     KPGeo.auditar(rede, o)       -> lista de achados, do mais grave para o menos:
          { nivel:'erro'|'aviso'|'ok', grupo, alvo:{tipo,id}|null, msg, em, corrigivel? }
     KPGeo.ehLista(d) / aplicarLista(rede, d, { locais }) -> { rede, erros, motivos } encaixa uma lista de alterações
          [{ acao:'criar'|'alterar'|'remover', tipo, id, campos, motivo, ordem?:'cima'|'baixo' }] numa cópia da rede
     KPGeo.diferencas(antes, depois, o) -> [{ acao, grupo, nome, campos, alvo }]
   alvo.tipo: 'clima' | 'micro' | 'pat' (terreno) | 'terr' | 'trecho'. Nada aqui muda a rede. */
(function (g) {
  var FOLGA = 0.02;       // km: 20 m, menos de um décimo de pixel do mapa
  var PERTO = 1e-6;       // km: dois cantos são o mesmo ponto
  function escala(esc) {
    var M = g.KPMapaCoord || (typeof require === 'function' ? require('./mapa_coord') : null) || { W: 2000, H: 819 }, k = Number(esc && esc.kmPorPx) || 0.25;
    return [M.W * k / 100, M.H * k / 100];
  }
  var km = function (p, e) { return [p[0] * e[0], p[1] * e[1]]; };
  var dist = function (a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  var igual = function (a, b) { return dist(a, b) < PERTO; };
  function area(P) { var s = 0; for (var i = 0, j = P.length - 1; i < P.length; j = i++) s += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return s / 2; }
  function distSeg(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
    return Math.hypot(p[0] - a[0] - dx * u, p[1] - a[1] - dy * u);
  }
  function dentro(p, P) {
    var d = false;
    for (var i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > p[1]) !== (P[j][1] > p[1]) && p[0] < (P[j][0] - P[i][0]) * (p[1] - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) d = !d;
    return d;
  }
  var lado = function (a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); };
  // como a→b e c→d se encontram: null, { cruza:true, em } ou { cruza:false, em } (só encosta)
  function encontro(a, b, c, d) {
    var perto = 1e-7, t = [[a, c, d], [b, c, d], [c, a, b], [d, a, b]];
    for (var i = 0; i < 4; i++) if (distSeg(t[i][0], t[i][1], t[i][2]) < perto) return { cruza: false, em: t[i][0] };
    var s1 = lado(a, b, c), s2 = lado(a, b, d), s3 = lado(c, d, a), s4 = lado(c, d, b);
    if ((s1 > 0) === (s2 > 0) || (s3 > 0) === (s4 > 0)) return null;
    var u = s3 / (s3 - s4); return { cruza: true, em: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u] };
  }
  var ptOk = function (p) { return Array.isArray(p) && p.length >= 2 && typeof p[0] === 'number' && typeof p[1] === 'number' && isFinite(p[0]) && isFinite(p[1]) && Math.abs(p[0]) < 300 && Math.abs(p[1]) < 300; };

  function problemas(pts, esc) {
    if (!Array.isArray(pts) || !pts.every(ptOk)) return [{ tipo: 'estrutura', msg: 'tem canto sem posição válida', em: null }];
    if (pts.length < 3) return [{ tipo: 'poucos', msg: 'tem menos de 3 cantos', em: pts[0] || null }];
    var e = escala(esc), P = pts.map(function (p) { return km(p, e); }), n = P.length, out = [], volta = function (q) { return [q[0] / e[0], q[1] / e[1]]; };
    if (Math.abs(area(P)) < 0.01) return [{ tipo: 'sem_area', msg: 'não tem área (os cantos ficam numa linha)', em: pts[0] }];
    for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) {
      var a = P[i], b = P[(i + 1) % n], c = P[j], d = P[(j + 1) % n];
      if (igual(a, b) || igual(c, d)) { if (igual(a, b) && j === i + 1) out.push({ tipo: 'encosta', repetido: true, msg: 'tem dois cantos no mesmo ponto', em: pts[i], cantos: [i, j] }); continue; }
      if (j === i + 1 || (i === 0 && j === n - 1)) { // arestas vizinhas: só é problema se voltam por cima da mesma linha
        var v = j === i + 1 ? b : a, x = j === i + 1 ? a : b, y = j === i + 1 ? d : c;
        if (distSeg(x, v, y) < 1e-7 || distSeg(y, v, x) < 1e-7) out.push({ tipo: 'encosta', msg: 'vai e volta pela mesma linha', em: volta(v), cantos: [i, j] });
        continue;
      }
      var q = encontro(a, b, c, d);
      if (q) out.push({ tipo: q.cruza ? 'cruza' : 'encosta', msg: q.cruza ? 'o contorno cruza ele mesmo' : 'o contorno encosta nele mesmo', em: volta(q.em), cantos: [i, j] });
    }
    return out.sort(function (x, y) { return (x.tipo === 'cruza' ? 0 : 1) - (y.tipo === 'cruza' ? 0 : 1); });
  }

  function corrigir(pts, esc) {
    if (!Array.isArray(pts) || !pts.every(ptOk) || pts.length < 3) return null;
    var e = escala(esc), feito = [], L = pts.map(function (p) { return p.slice(); });
    var K = function (i) { return km(L[(i + L.length) % L.length], e); };
    // 1) cantos repetidos em sequência e pontas de "ida e volta"
    for (var mudou = true; mudou && L.length > 3;) {
      mudou = false;
      for (var i = 0; i < L.length; i++) {
        var rep = igual(K(i), K(i + 1)), a = K(i - 1), v = K(i), b = K(i + 1);
        if (rep) { L.splice(i, 1); feito.push('canto repetido retirado'); mudou = true; break; }
        if (igual(a, b)) { // vai até v e volta ao mesmo canto: sobra uma linha sem área; tira a volta repetida
          var semVolta = L.slice(), semPonta = L.slice(); semVolta.splice((i + 1) % L.length, 1); semPonta.splice(i, 1);
          var ok = function (l) { return l.length >= 3 && !problemas(l, esc).length; };
          L = ok(semVolta) && Math.abs(area(L.map(function (p) { return km(p, e); }))) < 0.01 ? semVolta : semPonta;
          feito.push('ida e volta sobre a mesma linha retirada'); mudou = true; break;
        }
      }
    }
    // 2) o contorno encosta nele mesmo: afasta um dos cantos do toque, na direção que resolve com menos mudança
    var A0 = Math.abs(area(L.map(function (p) { return km(p, e); }))), pr = problemas(L, esc);
    for (var vez = 0; pr.length && vez < 12; vez++) {
      if (pr[0].tipo !== 'encosta') return null;
      var melhor = null, cands = {};
      pr.forEach(function (p) { (p.cantos || []).forEach(function (c) { cands[c] = 1; cands[(c + 1) % L.length] = 1; }); });
      Object.keys(cands).map(Number).forEach(function (c) {
        var q = L[c], toca = pr.some(function (p) { return p.em && dist(km(p.em, e), km(q, e)) < PERTO * 10; }); if (!toca) return;
        for (var d = 0; d < 16; d++) {
          var t = L.slice(), an = d * Math.PI / 8; t[c] = [q[0] + Math.cos(an) * FOLGA / e[0], q[1] + Math.sin(an) * FOLGA / e[1]].concat(q.slice(2));
          var r = problemas(t, esc), cr = r.length && r[0].tipo !== 'encosta', dif = Math.abs(Math.abs(area(t.map(function (p) { return km(p, e); }))) - A0);
          if (!cr && (!melhor || r.length < melhor.n || (r.length === melhor.n && dif < melhor.dif))) melhor = { n: r.length, dif: dif, L: t };
        }
      });
      if (!melhor || melhor.n >= pr.length) return null;
      L = melhor.L; pr = problemas(L, esc); feito.push('canto afastado 20 m de onde o contorno encostava nele mesmo');
    }
    return pr.length ? null : { pts: L, feito: feito.filter(function (x, i) { return feito.indexOf(x) === i; }) };
  }

  // ── rede inteira ──
  function areas(rede) {
    var o = [], rot = function (z, t) { return z.nome || t; };
    (rede.climas || []).forEach(function (z) { o.push({ grupo: 'Zona climática', tipo: 'clima', id: z.id, k: z.zona, rot: rot(z, z.zona), pts: z.pts }); });
    (rede.microclimas || []).forEach(function (z) { o.push({ grupo: 'Microclima', tipo: 'micro', id: z.id, k: z.tipo, rot: rot(z, z.tipo), pts: z.pts }); });
    (rede.terrenos || []).forEach(function (z) { o.push({ grupo: 'Terreno', tipo: 'pat', id: z.id, k: z.caminho, rot: rot(z, z.caminho === '_voo' ? 'bloqueio de voo' : z.caminho), pts: z.pts }); });
    Object.keys(rede.territorios || {}).forEach(function (id) { var t = rede.territorios[id]; if (t && (t.pts || []).length) o.push({ grupo: 'Território', tipo: 'terr', id: id, k: id, rot: id, pts: t.pts }); });
    return o;
  }
  function conferirRede(rede) {
    var er = [], obj = function (v) { return v && typeof v === 'object' && !Array.isArray(v); };
    if (!obj(rede) || !Array.isArray(rede.trechos)) return ['não é um arquivo de rede do mapa (falta a lista de trechos)'];
    ['terrenos', 'climas', 'microclimas'].forEach(function (k) { if (rede[k] != null && !Array.isArray(rede[k])) er.push('"' + k + '" não é uma lista'); });
    ['locais', 'territorios', 'juncoes', 'pontos', 'lugares_clima'].forEach(function (k) { if (rede[k] != null && !obj(rede[k])) er.push('"' + k + '" está em formato errado'); });
    if (er.length) return er;
    if (rede.km_por_px != null && !(Number(rede.km_por_px) > 0)) er.push('escala (km_por_px) inválida');
    var ids = {};
    areas(rede).forEach(function (a) {
      if (!Array.isArray(a.pts) || !a.pts.every(ptOk)) er.push(a.grupo + ' ' + a.rot + ': canto sem posição válida');
      if (a.tipo !== 'terr') { var c = a.tipo + '|' + a.id; if (!a.id) er.push(a.grupo + ' ' + a.rot + ': sem id'); else if (ids[c]) er.push(a.grupo + ' ' + a.rot + ': id repetido'); ids[c] = 1; }
    });
    rede.trechos.forEach(function (t, i) {
      if (!t || !t.id || !t.a || !t.b) { er.push('trecho ' + (i + 1) + ': sem id, partida ou chegada'); return; }
      if (ids['t|' + t.id]) er.push('trecho ' + t.id + ': id repetido'); ids['t|' + t.id] = 1;
      if (!Array.isArray(t.pts || []) || !(t.pts || []).every(ptOk)) er.push('trecho ' + t.id + ': curva sem posição válida');
    });
    return er;
  }

  // linhas de varredura: marca numa grade (células de `passo` km) quais áreas cobrem cada ponto
  function varrer(P, W, H, passo, cb) {
    for (var j = 0; j < H; j++) {
      var y = (j + 0.5) * passo, xs = [];
      for (var i = 0, k = P.length - 1; i < P.length; k = i++) if ((P[i][1] > y) !== (P[k][1] > y)) xs.push((P[k][0] - P[i][0]) * (y - P[i][1]) / (P[k][1] - P[i][1]) + P[i][0]);
      xs.sort(function (a, b) { return a - b; });
      for (var s = 0; s + 1 < xs.length; s += 2) for (var c = Math.max(0, Math.ceil(xs[s] / passo - 0.5)); c < W && (c + 0.5) * passo < xs[s + 1]; c++) cb(j * W + c);
    }
  }
  function sobreposicoes(rede, o) {
    var esc = { kmPorPx: rede.km_por_px }, e = escala(esc), passo = (o && o.passo) || 0.25, W = Math.ceil(100 * e[0] / passo), H = Math.ceil(100 * e[1] / passo), cel = passo * passo;
    var por = {}; areas(rede).forEach(function (a, i) { if (Array.isArray(a.pts) && a.pts.length >= 3 && a.pts.every(ptOk)) (por[a.tipo] = por[a.tipo] || []).push(Object.assign({ n: i }, a)); });
    var pares = [], grade = null;
    Object.keys(por).forEach(function (t) {
      var l = por[t], cob = {}, tam = l.map(function () { return 0; }), vis = l.map(function () { return 0; });
      l.forEach(function (a, i) { varrer(a.pts.map(function (p) { return km(p, e); }), W, H, passo, function (c) { (cob[c] = cob[c] || []).push(i); tam[i]++; }); });
      var M = {};
      Object.keys(cob).forEach(function (c) {
        var q = cob[c]; vis[q[q.length - 1]]++;
        for (var i = 0; i < q.length; i++) for (var j = i + 1; j < q.length; j++) { var k = q[i] + '|' + q[j], m = M[k] = M[k] || { n: 0, sx: 0, sy: 0 }; m.n++; m.sx += c % W; m.sy += Math.floor(c / W); m.c = +c; }
      });
      Object.keys(M).forEach(function (k) { var ij = k.split('|').map(Number), m = M[k]; pares.push({ tipo: t, a: l[ij[0]], b: l[ij[1]], km2: m.n * cel, pct: m.n / Math.min(tam[ij[0]], tam[ij[1]]) * 100, em: [(m.c % W + 0.5) * passo / e[0], (Math.floor(m.c / W) + 0.5) * passo / e[1]] }); });
      l.forEach(function (a, i) { a.km2 = tam[i] * cel; a.visivel = vis[i] * cel; });
      if (t === 'clima') grade = { cob: cob, W: W, H: H, passo: passo, l: l };
    });
    return { pares: pares.sort(function (a, b) { return b.km2 - a.km2; }), areas: por, grade: grade, e: e };
  }

  function auditar(rede, o) {
    o = o || {}; var out = [], esc = { kmPorPx: rede.km_por_px }, nome = o.nome || function (id) { return id; }, R = function (v) { return v < 10 ? Math.round(v * 10) / 10 : Math.round(v); };
    var tit = function (a) { return a.grupo + ' ' + (a.tipo === 'terr' ? nome(a.id) : a.tipo === 'micro' && a.rot === a.k && o.microLabel ? o.microLabel(a.k) : a.tipo === 'pat' && a.rot === a.k && o.camLabel ? o.camLabel(a.k) : a.rot); };
    conferirRede(rede).forEach(function (m) { out.push({ nivel: 'erro', grupo: 'Estrutura', alvo: null, msg: m }); });
    Object.keys(TIPOS).forEach(function (t) { var T = TIPOS[t], l = T.mapa ? Object.keys(rede[T.k] || {}).map(function (i) { return [i, rede[T.k][i]]; }) : (rede[T.k] || []).map(function (x) { return [x.id, x]; });
      l.forEach(function (p) { valores(t, p[1] || {}).forEach(function (m) { out.push({ nivel: 'erro', grupo: 'Valor', alvo: T.alvo === 'local' ? null : { tipo: T.alvo, id: p[0] }, msg: T.g + ' ' + (T.mapa ? nome(p[0]) : (p[1].nome || p[0])) + ': ' + m + '. O sistema ignora esse valor.' }); }); }); });
    var ids = {}; (o.locais || []).forEach(function (l) { ids[l.id] = l; });
    areas(rede).forEach(function (a) {
      var p = problemas(a.pts, esc); if (!p.length) return;
      var c = corrigir(a.pts, esc);
      out.push({ nivel: p[0].tipo === 'encosta' ? 'aviso' : 'erro', grupo: 'Contorno', alvo: { tipo: a.tipo, id: a.id }, em: p[0].em, corrigivel: !!c, msg: tit(a) + ': ' + p[0].msg + (c ? '' : '. Precisa de ajuste manual dos cantos') + '.' });
    });
    if (o.locais && o.locais.length) {
      var existe = function (id) { return ids[id] || (rede.juncoes || {})[id]; };
      (rede.trechos || []).forEach(function (t) { if (t && (!existe(t.a) || !existe(t.b))) out.push({ nivel: 'erro', grupo: 'Ligação', alvo: { tipo: 'trecho', id: t.id }, msg: 'Trecho ' + (t.nome || nome(t.a) + ' – ' + nome(t.b)) + ': uma das pontas não existe mais, ele não entra em nenhuma viagem.' }); });
      Object.keys(rede.territorios || {}).forEach(function (id) { var t = rede.territorios[id], l = ids[id]; if (!t || (t.pts || []).length < 3) return;
        if (!l) out.push({ nivel: 'aviso', grupo: 'Ligação', alvo: { tipo: 'terr', id: id }, em: t.pts[0], msg: 'Território de um local que não existe mais (' + id + ').' });
        else if (l.x != null && !dentro([l.x, l.y], t.pts)) out.push({ nivel: 'aviso', grupo: 'Ligação', alvo: { tipo: 'terr', id: id }, em: [l.x, l.y], msg: 'O pin de ' + nome(id) + ' está fora do território dele.' }); });
    }
    var S = sobreposicoes(rede, o);
    (S.areas.clima || []).concat(S.areas.pat || []).forEach(function (a) { if (a.km2 > 1 && a.visivel < a.km2 * 0.02) out.push({ nivel: 'aviso', grupo: 'Sobreposição', alvo: { tipo: a.tipo, id: a.id }, em: a.pts[0], msg: tit(a) + ' está toda coberta por outra desenhada depois e não vale em lugar nenhum.' }); });
    S.pares.forEach(function (p) {
      var borda = p.pct < 5, mesmo = p.a.k === p.b.k, m = tit(p.a) + ' e ' + tit(p.b).replace(/^(Zona climática|Microclima|Território|Terreno) /, '') + ': ' + R(p.km2) + ' km² em comum (' + Math.round(p.pct) + '% da menor)', n = 'ok';
      if (p.tipo === 'micro') { if (mesmo && !borda) { n = 'aviso'; m += '. São do mesmo tipo, então o efeito conta em dobro ali.'; } else m += '. Os efeitos se somam.'; }
      else if (p.tipo === 'clima') m += borda ? '. Só a borda: vale ' + p.b.rot + ', desenhada depois.' : mesmo ? '. Mesmo clima: não muda nada.' : '. Vale ' + p.b.rot + ', desenhada depois.';
      else if (p.tipo === 'terr') { m += '. Vale o menor dos dois.'; if (!borda && p.pct < 95) n = 'aviso'; }
      else m += p.a.k === '_voo' || p.b.k === '_voo' ? '. Terreno e bloqueio de voo convivem.' : '. Vale a pintada depois.';
      if (!borda && p.tipo === 'clima' && !mesmo && p.pct > 10) n = 'aviso';
      out.push({ nivel: n, grupo: 'Sobreposição', alvo: { tipo: p.b.tipo, id: p.b.id }, em: p.em, km2: p.km2, msg: m });
    });
    lacunas(rede, S, o).forEach(function (x) { out.push(x); });
    var ord = { erro: 0, aviso: 1, ok: 2 }; return out.sort(function (a, b) { return ord[a.nivel] - ord[b.nivel]; });
  }
  // partes do mapa sem nenhuma zona climática em cima. Até a faixa de transição, o clima vem das vizinhas; além
  // dela não há clima nenhum: é grave se houver um local ali.
  function lacunas(rede, S, o) {
    var G = S.grade, out = [], e = S.e; if (!G) return out;
    var faixa = Number(rede.clima_faixa_km) || 30, nome = o.nome || function (id) { return id; };
    var polys = G.l.map(function (a) { return a.pts.map(function (p) { return km(p, e); }); });
    (o.locais || []).forEach(function (l) {
      if (l.x == null) return; var P = km([l.x, l.y], e); if (polys.some(function (q) { return dentro(P, q); })) return;
      var d = Infinity, longe = true; polys.forEach(function (q, j) { var m = Infinity; for (var i = 0; i < q.length; i++) m = Math.min(m, distSeg(P, q[i], q[(i + 1) % q.length])); if (m < (Number(G.l[j].transicao_km) || faixa)) longe = false; d = Math.min(d, m); });
      out.push({ nivel: longe ? 'erro' : 'aviso', grupo: 'Lacuna', alvo: { tipo: 'local', id: l.id }, em: [l.x, l.y], msg: nome(l.id) + ' não está dentro de nenhuma zona climática' + (longe ? ' e está longe de todas: fica sem clima do mapa.' : ' (a mais próxima está a ' + String(Math.round(d * 10) / 10).replace('.', ',') + ' km). O clima vem só da mistura das zonas vizinhas.') });
    });
    var W = G.W, H = G.H, v = new Uint8Array(W * H);
    for (var c = 0; c < W * H; c++) {
      if (v[c] || G.cob[c]) continue;
      var f = [c], n = 0, borda = false, m = c; v[c] = 1;
      while (f.length) { var q = f.pop(), x = q % W, y = (q - x) / W; n++; if (n === 1) m = q; if (!x || !y || x === W - 1 || y === H - 1) borda = true;
        [x && q - 1, x < W - 1 && q + 1, y && q - W, y < H - 1 && q + W].forEach(function (k) { if (k && !v[k] && !G.cob[k]) { v[k] = 1; f.push(k); } }); }
      var km2 = n * G.passo * G.passo; if (km2 < 10) continue;
      out.push({ nivel: 'ok', grupo: 'Lacuna', alvo: null, em: [(m % W + 0.5) * G.passo / e[0], (Math.floor(m / W) + 0.5) * G.passo / e[1]], km2: km2, msg: Math.round(km2) + ' km² sem zona climática' + (borda ? ', na borda do mapa.' : ', entre zonas vizinhas.') });
    }
    return out;
  }

  // valores que o sistema conhece; um nome fora daqui não quebra nada, mas é ignorado no cálculo
  var VAL = {
    zona: ['Tropical', 'Temperada', 'Fria', 'Polar', 'Desértica', 'Oceânica', 'Vulcânica'],
    micro: ['pantano', 'floresta', 'floresta_fria', 'tundra', 'lago', 'litoral', 'cidade', 'montanha', 'geotermal', 'campo'],
    chao: ['estrada', 'ciclovia', 'trilha', 'montanha', 'caverna', 'neve', 'pantano', 'floresta', 'deserto', 'campo', 'praia', 'metropole', 'cidade', 'vulcanico', 'agua'],
    evento: ['furacao', 'areia', 'calor', 'frio', 'nevasca', 'seca', 'erupcao'], est: ['primavera', 'verao', 'outono', 'inverno'],
    sub: ['Caverna Gelada', 'Caverna Quente', 'Caverna Úmida']
  };
  var TIPOS = {
    clima: { k: 'climas', alvo: 'clima', g: 'Zona climática', campos: ['zona', 'nome', 'pts', 'ajustes', 'eventos', 'transicao_km'], obr: ['zona', 'pts'] },
    microclima: { k: 'microclimas', alvo: 'micro', g: 'Microclima', campos: ['tipo', 'nome', 'pts', 'alt', 'eventos', 'transicao_km'], obr: ['tipo', 'pts'] },
    terreno: { k: 'terrenos', alvo: 'pat', g: 'Terreno', campos: ['caminho', 'nome', 'pts', 'bloqueia_voo'], obr: ['caminho', 'pts'] },
    trecho: { k: 'trechos', alvo: 'trecho', g: 'Trecho', campos: ['a', 'b', 'pts', 'caminho', 'mao_unica', 'status', 'requisito', 'km_manual', 'nota', 'rascunho', 'nome', 'tipo_fixo'], obr: ['a', 'b', 'pts', 'caminho'] },
    territorio: { k: 'territorios', alvo: 'terr', g: 'Território', campos: ['pts', 'caminho'], obr: ['pts'], mapa: true },
    lugar_clima: { k: 'lugares_clima', alvo: 'local', g: 'Clima do local', campos: ['camada', 'altitude', 'perfil_sub', 'ajuste_temp'], obr: [], mapa: true }
  };
  var tem = function (o, k) { return Object.prototype.hasOwnProperty.call(o || {}, k); };
  var objeto = function (v) { return !!v && typeof v === 'object' && !Array.isArray(v); };
  // [msg] de valores desconhecidos num item
  function valores(tipo, x) {
    var e = [], fora = function (v, l, n) { if (v != null && v !== '' && l.indexOf(v) < 0) e.push(n + ' desconhecido: ' + v); }, nu = function (v) { return typeof v === 'number' && isFinite(v); };
    if (tipo === 'clima') {
      fora(x.zona, VAL.zona, 'tipo de zona');
      if (x.ajustes != null) { if (!objeto(x.ajustes)) e.push('ajustes em formato errado'); else Object.keys(x.ajustes).forEach(function (k) { fora(k, VAL.est, 'estação'); Object.keys(x.ajustes[k] || {}).forEach(function (c) { if (['tempMin', 'tempMax', 'umid'].indexOf(c) < 0) e.push('ajuste desconhecido: ' + c); else if (x.ajustes[k][c] !== '' && x.ajustes[k][c] != null && !isFinite(Number(x.ajustes[k][c]))) e.push('ajuste sem número: ' + k + ' ' + c); }); }); }
    }
    if (tipo === 'microclima') { fora(x.tipo, VAL.micro, 'tipo de microclima'); if (x.alt != null && !(nu(x.alt) && x.alt >= 0 && x.alt <= 9000)) e.push('altitude fora de 0 a 9000 m'); }
    if (tipo === 'terreno') fora(x.caminho, VAL.chao.concat('_voo'), 'terreno');
    if (tipo === 'territorio') fora(x.caminho, VAL.chao, 'terreno padrão');
    if (tipo === 'trecho') { fora(x.caminho, VAL.chao.concat('trem'), 'caminho'); fora(x.status, ['aberta', 'fechada'], 'situação'); }
    if (tipo === 'lugar_clima') { fora(x.camada, ['superficie', 'subterraneo'], 'camada'); fora(x.perfil_sub, VAL.sub, 'tipo de caverna'); ['altitude', 'ajuste_temp'].forEach(function (c) { if (x[c] != null && !nu(x[c])) e.push(c + ' precisa ser um número'); }); }
    if (x.transicao_km != null && !(nu(x.transicao_km) && x.transicao_km >= 0.5 && x.transicao_km <= 300)) e.push('faixa de transição fora de 0,5 a 300 km');
    if (x.eventos != null) { if (!objeto(x.eventos)) e.push('eventos em formato errado'); else Object.keys(x.eventos).forEach(function (k) { fora(k, VAL.evento, 'evento'); if (!(nu(x.eventos[k]) && x.eventos[k] >= 0 && x.eventos[k] <= 1)) e.push('chance do evento ' + k + ' fora de 0 a 1'); }); }
    return e;
  }
  var lerLista = function (d) { return Array.isArray(d) ? d : objeto(d) && !Array.isArray(d.trechos) && Array.isArray(d.alteracoes) ? d.alteracoes : null; };
  function ehLista(d) { return !!lerLista(d); }
  function aplicarLista(rede, d, o) {
    var R = JSON.parse(JSON.stringify(rede)), er = [], mot = {}, L = lerLista(d) || [], ids = {}; ((o && o.locais) || []).forEach(function (l) { ids[l.id] = 1; });
    if (!L.length) er.push('a lista de alterações está vazia');
    L.forEach(function (x, i) {
      var n = 'item ' + (i + 1), T = objeto(x) && tem(TIPOS, x.tipo) ? TIPOS[x.tipo] : null, bad = function (m) { er.push(n + ': ' + m); };
      if (!objeto(x)) return bad('não é um objeto');
      if (['criar', 'alterar', 'remover'].indexOf(x.acao) < 0) return bad('ação desconhecida: ' + x.acao);
      if (!T) return bad('tipo desconhecido: ' + x.tipo + ' (use ' + Object.keys(TIPOS).join(', ') + ')');
      if (typeof x.id !== 'string' || !/^[A-Za-z0-9_-]{1,60}$/.test(x.id) || x.id === '__proto__') return bad('id inválido (use letras sem acento, números, _ ou -): ' + x.id);
      n += ' (' + x.tipo + ' ' + x.id + ')';
      if (T.mapa && o && o.locais && !ids[x.id]) return bad('não existe local com este id');
      if (R[T.k] == null) R[T.k] = T.mapa ? {} : [];
      var c = R[T.k], pos = T.mapa ? -1 : c.findIndex(function (q) { return q.id === x.id; }), atual = T.mapa ? (tem(c, x.id) ? c[x.id] : null) : c[pos] || null;
      if (T.alvo === 'terr' && atual && !(atual.pts || []).length && x.acao === 'criar') atual = null;
      if (x.acao === 'criar' && atual) return bad('já existe; use "alterar" ou outro id');
      if (x.acao !== 'criar' && !atual && !(T.alvo === 'local' && x.acao === 'alterar')) return bad('não existe no mapa do site');
      if (x.motivo) mot[T.alvo + '|' + x.id] = String(x.motivo).slice(0, 400);
      if (x.acao === 'remover') { if (T.mapa) delete c[x.id]; else c.splice(pos, 1); return; }
      var f = x.campos; if (f == null && x.ordem) f = {}; if (!objeto(f)) return bad('falta "campos"');
      var desc = Object.keys(f).filter(function (k) { return T.campos.indexOf(k) < 0; }); if (desc.length) return bad('campo desconhecido: ' + desc.join(', ') + ' (aceitos: ' + T.campos.join(', ') + ')');
      if (x.acao === 'criar') { var falta = T.obr.filter(function (k) { return f[k] == null; }); if (falta.length) return bad('falta ' + falta.join(', ')); }
      if (!T.mapa) { var apaga = T.obr.filter(function (k) { return tem(f, k) && f[k] == null; }); if (apaga.length) return bad(apaga.join(', ') + ' não pode ficar vazio'); }
      if (tem(f, 'pts') && !(Array.isArray(f.pts) && f.pts.every(ptOk))) return bad('"pts" tem canto sem posição válida');
      if (tem(f, 'pts') && T.alvo !== 'trecho' && f.pts.length < 3) return bad('o contorno precisa de pelo menos 3 cantos');
      var v = valores(x.tipo, f); if (v.length) return bad(v.join('; '));
      if (x.ordem != null && (['cima', 'baixo'].indexOf(x.ordem) < 0 || (T.alvo !== 'clima' && T.alvo !== 'pat'))) return bad('"ordem" aceita cima ou baixo, só em clima e terreno');
      var novo = atual ? Object.assign({}, atual) : T.mapa ? (T.alvo === 'terr' ? { caminho: '' } : { camada: 'superficie', altitude: null, perfil_sub: null, ajuste_temp: null })
        : T.alvo === 'trecho' ? { id: x.id, mao_unica: false, status: 'aberta', requisito: [], km_manual: 0, nota: '', rascunho: false } : { id: x.id };
      if (T.alvo === 'local' && !atual && f.camada == null && o && o.camada && o.camada(x.id)) novo.camada = o.camada(x.id);
      Object.keys(f).forEach(function (k) { if (f[k] === null && T.alvo !== 'local') delete novo[k]; else novo[k] = f[k]; });
      if (T.alvo === 'trecho') [novo.a, novo.b].forEach(function (p) { if (!ids[p] && !tem(R.juncoes, p) && o && o.locais) bad('a ponta "' + p + '" não é um local nem um entroncamento'); });
      if (T.mapa) c[x.id] = novo; else if (pos >= 0) c[pos] = novo; else c.push(novo);
      if (x.ordem) { var k2 = c.indexOf(novo); c.splice(k2, 1); if (x.ordem === 'cima') c.push(novo); else c.unshift(novo); }
    });
    if (!er.length) er = conferirRede(R);
    return { rede: R, erros: er, motivos: mot };
  }

  // texto estável: a ordem das chaves e campos vazios não contam como mudança
  function firme(v) { if (Array.isArray(v)) return '[' + v.map(firme).join() + ']'; if (objeto(v)) return '{' + Object.keys(v).filter(function (k) { return v[k] !== undefined; }).sort().map(function (k) { return k + ':' + firme(v[k]); }).join() + '}'; return JSON.stringify(v === undefined ? null : v); }
  function diferencas(A, B, o) {
    o = o || {}; var out = [], nome = o.nome || function (i) { return i; };
    var ROT = { pts: 'contorno', zona: 'tipo', tipo: 'tipo', nome: 'nome', transicao_km: 'faixa de transição (km)', alt: 'altitude', altitude: 'altitude', eventos: 'eventos', ajustes: 'faixa por estação', caminho: 'terreno', camada: 'camada', perfil_sub: 'tipo de caverna', ajuste_temp: 'ajuste de temperatura', bloqueia_voo: 'bloqueio de voo', status: 'situação', requisito: 'requisitos', a: 'partida', b: 'chegada' };
    var txt = function (v) { return v == null || v === '' ? 'vazio' : typeof v === 'object' ? null : String(v); };
    var campos = function (a, b) { return Object.keys(Object.assign({}, a, b)).filter(function (k) { return firme(a[k] == null || a[k] === '' ? null : a[k]) !== firme(b[k] == null || b[k] === '' ? null : b[k]); }).map(function (k) { var x = txt(a[k]), y = txt(b[k]); if (k === 'transicao_km') { if (a[k] == null) x = 'global'; if (b[k] == null) y = 'global'; } return (ROT[k] || k) + (k === 'pts' || x === null || y === null ? '' : ' ' + x + ' → ' + y); }).join(', '); };
    Object.keys(TIPOS).forEach(function (t) {
      var T = TIPOS[t], ix = function (R) { var m = {}; if (T.mapa) Object.keys(R[T.k] || {}).forEach(function (i) { if (T.alvo !== 'terr' || ((R[T.k][i] || {}).pts || []).length) m[i] = R[T.k][i]; }); else (R[T.k] || []).forEach(function (x) { m[x.id] = x; }); return m; };
      var a = ix(A), b = ix(B), rot = function (x, i) { return T.mapa ? nome(i) : t === 'trecho' ? x.nome || nome(x.a) + ' – ' + nome(x.b) : x.nome || (t === 'microclima' && o.microLabel ? o.microLabel(x.tipo) : t === 'terreno' && o.camLabel ? o.camLabel(x.caminho) : x.zona || x.tipo || x.caminho); };
      var ver = T.alvo !== 'local', antes = out.length;
      Object.keys(b).forEach(function (i) { if (!tem(a, i)) out.push({ acao: 'criado', grupo: T.g, nome: rot(b[i], i), ver: ver, alvo: { tipo: T.alvo, id: i } }); else { var c = campos(a[i], b[i]); if (c) out.push({ acao: 'alterado', grupo: T.g, nome: rot(b[i], i), campos: c, ver: ver, alvo: { tipo: T.alvo, id: i } }); } });
      Object.keys(a).forEach(function (i) { if (!tem(b, i)) out.push({ acao: 'removido', grupo: T.g, nome: rot(a[i], i), alvo: { tipo: T.alvo, id: i } }); });
      if (T.alvo === 'clima' || T.alvo === 'pat') { var oa = (A[T.k] || []).map(function (x) { return x.id; }).filter(function (i) { return tem(b, i); }), ob = (B[T.k] || []).map(function (x) { return x.id; }).filter(function (i) { return tem(a, i); }); if (oa.join() !== ob.join()) out.push({ acao: 'alterado', grupo: T.g, nome: 'Ordem da lista', campos: 'muda qual vale nas sobreposições', alvo: { tipo: T.alvo, id: '' } }); }
    });
    var jafoi = {}; Object.keys(TIPOS).forEach(function (t) { jafoi[TIPOS[t].k] = 1; });
    Object.keys(Object.assign({}, A, B)).forEach(function (k) { if (jafoi[k] || k === '_locais' || firme(A[k] == null ? null : A[k]) === firme(B[k] == null ? null : B[k])) return; var x = txt(A[k]), y = txt(B[k]); out.push({ acao: 'alterado', grupo: 'Configuração', nome: ({ juncoes: 'Entroncamentos', locais: 'Regras de locais', pontos: 'Mini-locais', clima_faixa_km: 'Faixa de transição entre zonas (km)', micro_entrada_km: 'Entrada do microclima (km)', km_por_px: 'Escala do mapa', eventos_cancelados: 'Eventos naturais cancelados', eventos_teste: 'Eventos forçados no mapa' })[k] || k, campos: x === null || y === null ? '' : x + ' → ' + y, alvo: { tipo: '', id: k } }); });
    return out;
  }

  var api = { ehLista: ehLista, aplicarLista: aplicarLista, diferencas: diferencas, problemas: problemas, corrigir: corrigir, conferirRede: conferirRede, auditar: auditar, sobreposicoes: sobreposicoes, areas: areas, dentro: dentro };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else g.KPGeo = api;
})(typeof window !== 'undefined' ? window : globalThis);
