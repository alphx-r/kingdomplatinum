/* ══════════════════════════════════════════════════════════════════════════════
   REDE DE ROTAS — PROTÓTIPO (só usado em /mapa-teste → mapa_rotas_teste.html)

   Ideia: Nendo vira uma REDE. Cada pin do mapa (cidade, rota, caverna...) é um NÓ e
   cada TRECHO é um pedaço de caminho entre dois nós vizinhos, desenhado sobre a
   imagem. O cálculo de viagem procura os caminhos de MENOR TEMPO pela rede e
   oferece até 4 OPÇÕES BEM DISTINTAS (ex.: por terra × pelo mar × pela caverna),
   respeitando:
     • o tipo de caminho de cada trecho (estrada, ciclovia, trilha, montanha, mar...)
       → cada transporte anda mais rápido/devagar ou é proibido em cada tipo;
     • requisitos (Flash, Surf, Escalada...) de trechos e de locais;
     • trechos fechados (ex.: deslizamento) e trechos de mão única;
     • regras de travessia de locais (ex.: Rush Cave = labirinto, +0,5 a 3 h).
   Caminhos que o grupo não consegue fazer (falta requisito / trecho fechado) aparecem
   à parte, como "indisponíveis", com o motivo.

   Voo (Flying Táxi) vai em linha reta entre locais COM POUSO. Se a partida ou a chegada
   está marcada como "sem pouso", o voo sai/chega no local com pouso mais próximo
   (a pé pela rede) e o itinerário mostra as pernas a pé.

   Tudo fica SÓ no navegador (localStorage 'mapa_rotas_teste_v1'), com exportar /
   importar JSON. Nada é gravado no Supabase nem no GitHub.

   Formato salvo:
   { versao:1, km_por_px:0.25,
     trechos:[{ id, a, b, pts:[[x%,y%],...], caminho, mao_unica, status, requisito, km_manual, nota, rascunho }],
     locais:{ <local_id>:{ requisito, extra_min, extra_max, nota, sem_pouso } } }
   pts = pontos intermediários do traçado, em % da imagem (igual aos pins).
   ══════════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const RT_LS = 'mapa_rotas_teste_v1';

  // Velocidades base (km/h). "voo" ignora a rede e vai em linha reta (entre locais com pouso).
  const RT_TRANSPORTES = [
    { id: 'pe',       label: 'A pé',               vel: 5,  ico: '🚶' },
    { id: 'acrobike', label: 'Acro Bike',          vel: 15, ico: '🚲' },
    { id: 'machbike', label: 'Mach Bike',          vel: 20, ico: '🚴' },
    { id: 'montaria', label: 'Pokémon (montaria)', vel: 40, ico: '🐾' },
    { id: 'voo',      label: 'Flying Táxi',        vel: 80, ico: '✈️', linhaReta: true },
  ];

  // Tipos de caminho: multiplicador de velocidade por transporte (null = proibido).
  // "fixo" = o trecho é feito num meio próprio, seja qual for o transporte (ex.: balsa).
  const RT_CAMINHOS = {
    estrada:  { label: 'Estrada',            cor: '#d9a520', mult: { pe: 1,   acrobike: 1,   machbike: 1,    montaria: 1 } },
    ciclovia: { label: 'Ciclovia',           cor: '#27ae60', mult: { pe: 1,   acrobike: 1.1, machbike: 1.25, montaria: 1 } },
    trilha:   { label: 'Trilha',             cor: '#a0522d', mult: { pe: 0.9, acrobike: 0.9, machbike: 0.5,  montaria: 0.9 } },
    montanha: { label: 'Montanha / escalada', cor: '#6d6d6d', mult: { pe: 0.5, acrobike: null, machbike: null, montaria: 0.6 } },
    caverna:  { label: 'Caverna',            cor: '#6a4c93', mult: { pe: 0.8, acrobike: 0.6, machbike: 0.4,  montaria: 0.7 } },
    neve:     { label: 'Neve',               cor: '#7fb3d5', mult: { pe: 0.6, acrobike: null, machbike: null, montaria: 0.8 } },
    pantano:  { label: 'Pântano',            cor: '#556b2f', mult: { pe: 0.6, acrobike: null, machbike: null, montaria: 0.7 } },
    agua:     { label: 'Marítimo (balsa)',   cor: '#1e88e5', fixo: { vel: 25, label: 'Balsa', ico: '⛴️' } },
  };
  const CAM_VOO = { label: 'Voo', cor: '#e8a020' };

  const RT_REQUISITOS = ['Flash', 'Surf', 'Strength', 'Rock Smash', 'Escalada', 'Mergulho'];
  const RT_HORAS_DIA = 8;     // horas de deslocamento por dia de viagem (para o "≈ N dias")
  const RT_MAX_OPCOES = 4;    // opções possíveis mostradas
  const RT_MAX_BLOQ = 3;      // opções indisponíveis mostradas
  const RT_SOBREPOSICAO = 0.7; // duas opções que dividem mais que isso do trajeto (em km) contam como "a mesma"

  // ── Estado ────────────────────────────────────────────────────────────────
  let RT = carregar();
  let rtDraw = null;          // { a, pts:[], editId, bFixo, mouse:[x,y] }
  let rtOpcoes = null;        // { ok:[opção], bloq:[opção], erro }
  let rtSelChave = null;      // chave da opção escolhida (sobrevive a recálculos)
  let rtAba = 'viagem';
  let rtMostrarRede = true;
  let rtIniciado = false;
  const rtReqs = new Set();   // requisitos que o grupo possui
  let rtTransp = 'pe';
  let rtOrig = '', rtDest = '';

  function vazio() { return { versao: 1, km_por_px: 0.25, trechos: [], locais: {} }; }
  function carregar() {
    try {
      const d = JSON.parse(localStorage.getItem(RT_LS) || 'null');
      if (d && Array.isArray(d.trechos)) return Object.assign(vazio(), d);
    } catch (e) {}
    return vazio();
  }
  function salvar() {
    try { localStorage.setItem(RT_LS, JSON.stringify(RT)); } catch (e) {}
    rtRender();
  }

  // ── Utilidades ────────────────────────────────────────────────────────────
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const novoId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const locais = () => (typeof MAPA_LOCAIS !== 'undefined' ? MAPA_LOCAIS : []);
  const loc = id => locais().find(l => String(l.id) === String(id));
  const nomeDe = id => (loc(id) || {}).nome || id;
  const tipoLabel = t => { const x = (typeof MAPA_TIPOS !== 'undefined' ? MAPA_TIPOS : []).find(m => m.id === t); return x ? x.label : (t || ''); };
  const num = v => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
  const semPouso = id => !!(RT.locais[id] && RT.locais[id].sem_pouso);
  const nomeTrecho = t => nomeDe(t.a) + ' – ' + nomeDe(t.b);

  function imgTam() {
    const img = $('mapaImg');
    return { W: (img && img.naturalWidth) || 1400, H: (img && img.naturalHeight) || 674 };
  }
  // % da imagem → px da imagem (corrige a distorção do cálculo antigo, que tratava
  // 1% da altura igual a 1% da largura numa imagem 1400×674)
  function px(p) { const { W, H } = imgTam(); return [p[0] / 100 * W, p[1] / 100 * H]; }
  function posLocal(id) { const l = loc(id); return l ? [l.x, l.y] : null; }
  function linhaDo(t) {
    const a = posLocal(t.a), b = posLocal(t.b);
    if (!a || !b) return null;
    return [a].concat(t.pts || [], [b]);
  }
  function linhaPasso(p) {
    if (p.voo) { const a = posLocal(p.de), b = posLocal(p.ate); return a && b ? [a, b] : null; }
    return linhaDo(p.trecho);
  }
  function compPx(pontos) {
    let s = 0;
    for (let i = 1; i < pontos.length; i++) {
      const p = px(pontos[i - 1]), q = px(pontos[i]);
      s += Math.hypot(q[0] - p[0], q[1] - p[1]);
    }
    return s;
  }
  function kmMedido(t) { const l = linhaDo(t); return l ? compPx(l) * RT.km_por_px : 0; }
  function kmTrecho(t) { return t.km_manual > 0 ? t.km_manual : kmMedido(t); }
  function kmLinhaReta(a, b) { const p = posLocal(a), q = posLocal(b); return p && q ? compPx([p, q]) * RT.km_por_px : 0; }

  function fmtKm(k) { return (k < 10 ? k.toFixed(1) : Math.round(k).toString()).replace('.', ',') + ' km'; }
  function fmtH(h) {
    if (!Number.isFinite(h)) return '—';
    const min = Math.round(h * 60);
    if (min < 60) return min + ' min';
    if (min < 24 * 60) { const H = Math.floor(min / 60), M = min % 60; return H + ' h' + (M ? ' ' + String(M).padStart(2, '0') + ' min' : ''); }
    const d = Math.floor(min / 1440), H = Math.round((min % 1440) / 60);
    return d + ' d' + (H ? ' ' + H + ' h' : '');
  }
  function fmtFaixa(o) { return Math.abs(o.hmax - o.hmin) < 1 / 60 ? fmtH(o.hmin) : fmtH(o.hmin) + ' a ' + fmtH(o.hmax); }
  // Direção (rosa dos ventos) de A para B. y cresce para baixo na imagem.
  function direcao(a, b) {
    const p = px(posLocal(a)), q = px(posLocal(b));
    const ang = Math.atan2(-(q[1] - p[1]), q[0] - p[0]) * 180 / Math.PI; // 0 = leste, 90 = norte
    const dirs = ['L', 'NE', 'N', 'NO', 'O', 'SO', 'S', 'SE'];
    return dirs[((Math.round(ang / 45) % 8) + 8) % 8];
  }

  // ══ MOTOR DE CÁLCULO ═══════════════════════════════════════════════════════
  // Grafo para um transporte: todos os trechos que o transporte consegue percorrer
  // (fechados e com requisito entram também; quem decide se pode usar é okE).
  function grafo(transpId) {
    const tr = RT_TRANSPORTES.find(t => t.id === transpId) || RT_TRANSPORTES[0];
    const adj = {};
    for (const t of RT.trechos) {
      const cam = RT_CAMINHOS[t.caminho] || RT_CAMINHOS.estrada;
      let vel, mult = 1, meio;
      if (cam.fixo) { vel = cam.fixo.vel; meio = cam.fixo.ico + ' ' + cam.fixo.label; }
      else {
        mult = cam.mult[tr.id];
        if (mult == null) continue; // transporte proibido neste tipo de caminho
        vel = tr.vel * mult; meio = tr.ico + ' ' + tr.label;
      }
      const km = kmTrecho(t);
      if (!(km > 0)) continue;
      const base = { trecho: t, km, horas: km / vel, vel, mult, meio, cam };
      (adj[t.a] = adj[t.a] || []).push(Object.assign({ para: t.b, chave: t.id + '>' }, base));
      if (!t.mao_unica) (adj[t.b] = adj[t.b] || []).push(Object.assign({ para: t.a, chave: t.id + '<' }, base));
    }
    return adj;
  }
  // Grafo invertido (para "do destino para trás", usado no pouso mais próximo do destino)
  function inverter(adj) {
    const r = {};
    for (const u in adj) for (const e of adj[u]) (r[e.para] = r[e.para] || []).push(Object.assign({}, e, { para: u }));
    return r;
  }
  const extraMed = id => { const g = RT.locais[id]; return g ? (num(g.extra_min) + num(g.extra_max)) / 2 : 0; };
  // Motivos que impedem o grupo de usar um trecho / atravessar um local
  function bloqAresta(e, reqs) {
    const r = [];
    if (e.trecho.status === 'fechada') r.push(nomeTrecho(e.trecho) + ' está fechado');
    if (e.trecho.requisito && !reqs.has(e.trecho.requisito)) r.push(nomeTrecho(e.trecho) + ' requer ' + e.trecho.requisito);
    return r;
  }
  function bloqNo(id, reqs) {
    const g = RT.locais[id];
    return g && g.requisito && !reqs.has(g.requisito) ? [nomeDe(id) + ' requer ' + g.requisito] : [];
  }

  // Dijkstra por tempo. A regra de travessia de um local (tempo extra / requisito) é
  // aplicada ao SAIR dele, então vale para locais do meio do caminho, nunca para a
  // partida nem para a chegada. dest = null calcula para todos os locais.
  function dijkstra(adj, orig, dest, o) {
    o = o || {};
    const okE = o.okE || (() => true), okN = o.okN || (() => true);
    const banE = o.banE || new Set(), banN = o.banN || new Set();
    const ini = o.inicioNoMeio; // a partida é um local do meio de um caminho maior (Yen)
    const dist = { [orig]: 0 }, prev = {}, feito = new Set();
    for (;;) {
      let u = null, best = Infinity;
      for (const k in dist) if (!feito.has(k) && dist[k] < best) { best = dist[k]; u = k; }
      if (u == null || u === dest) break;
      feito.add(u);
      const noMeio = u !== orig || ini;
      if (noMeio && !okN(u)) continue;
      const extra = noMeio ? extraMed(u) : 0;
      for (const e of adj[u] || []) {
        if (banE.has(e.chave) || banN.has(e.para) || !okE(e)) continue;
        const c = best + extra + e.horas;
        if (c < (dist[e.para] ?? Infinity)) { dist[e.para] = c; prev[e.para] = { de: u, e }; }
      }
    }
    return { dist, prev };
  }
  function caminhoAte(prev, orig, v) {
    if (v !== orig && !(v in prev)) return null;
    const passos = [];
    for (let x = v; x !== orig; x = prev[x].de) passos.unshift(Object.assign({ de: prev[x].de, ate: x }, prev[x].e));
    return passos;
  }
  function custo(passos) {
    let h = 0;
    passos.forEach((p, i) => { h += p.horas; if (i > 0) h += extraMed(p.de); });
    return h;
  }
  const chaveDe = passos => passos.map(p => p.chave).join(',');

  // k caminhos mais rápidos sem repetir local (algoritmo de Yen)
  function yen(adj, orig, dest, okE, okN, K) {
    const first = caminhoAte(dijkstra(adj, orig, dest, { okE, okN }).prev, orig, dest);
    if (!first || !first.length) return [];
    const A = [first], B = [], vistos = new Set([chaveDe(first)]);
    for (let k = 1; k < K; k++) {
      const ult = A[k - 1];
      const nos = [orig].concat(ult.map(p => p.ate));
      for (let i = 0; i < nos.length - 1; i++) {
        const spur = nos[i], raiz = ult.slice(0, i), raizK = chaveDe(raiz);
        const banE = new Set();
        for (const p of A) if (p.length > i && chaveDe(p.slice(0, i)) === raizK) banE.add(p[i].chave);
        const banN = new Set(nos.slice(0, i));
        const sp = caminhoAte(dijkstra(adj, spur, dest, { okE, okN, banE, banN, inicioNoMeio: i > 0 }).prev, spur, dest);
        if (!sp) continue;
        const tot = raiz.concat(sp), ch = chaveDe(tot);
        if (vistos.has(ch)) continue;
        vistos.add(ch); B.push({ p: tot, c: custo(tot) });
      }
      if (!B.length) break;
      B.sort((x, y) => x.c - y.c);
      A.push(B.shift().p);
    }
    return A;
  }
  // fração do trajeto (em km) que dois caminhos dividem
  function sobreposicao(a, b) {
    const kb = new Map(b.passos.map(p => [p.trecho ? p.trecho.id : 'v', p.km]));
    let comum = 0;
    a.passos.forEach(p => { if (p.trecho && kb.has(p.trecho.id)) comum += p.km; });
    return comum / Math.max(1e-9, Math.min(a.km, b.km));
  }
  // monta a "opção" (resumo de um caminho)
  function opcao(passos, reqs, extra) {
    const nos = passos.length ? [passos[0].de].concat(passos.map(p => p.ate)) : [];
    let km = 0, hmin = 0, hmax = 0;
    passos.forEach(p => { km += p.km; hmin += p.horas; hmax += p.horas; });
    const extras = [];
    nos.slice(1, -1).forEach(id => {
      const g = RT.locais[id];
      if (g && (num(g.extra_min) || num(g.extra_max))) {
        hmin += num(g.extra_min); hmax += num(g.extra_max);
        extras.push({ id, min: num(g.extra_min), max: num(g.extra_max), nota: g.nota });
      }
    });
    const bloq = [];
    passos.forEach(p => { if (p.trecho) bloqAresta(p, reqs).forEach(m => bloq.includes(m) || bloq.push(m)); });
    nos.slice(1, -1).forEach(id => bloqNo(id, reqs).forEach(m => bloq.includes(m) || bloq.push(m)));
    const reqUsados = new Set();
    passos.forEach(p => p.trecho && p.trecho.requisito && reqUsados.add(p.trecho.requisito));
    nos.slice(1, -1).forEach(id => { const g = RT.locais[id]; if (g && g.requisito) reqUsados.add(g.requisito); });
    const temMar = passos.some(p => p.cam && RT_CAMINHOS.agua === p.cam), temTerra = passos.some(p => !p.voo && p.cam !== RT_CAMINHOS.agua);
    const tipo = passos.some(p => p.voo) ? { ico: '✈️', label: 'Aéreo' }
      : temMar && temTerra ? { ico: '🧭', label: 'Misto (terra e mar)' }
      : temMar ? { ico: '⛴️', label: 'Marítimo' } : { ico: '🥾', label: 'Terrestre' };
    return Object.assign({ passos, nos, km, hmin, hmax, hmed: (hmin + hmax) / 2, extras, bloq, reqUsados: [...reqUsados], tipo, chave: chaveDe(passos) }, extra || {});
  }

  // Todas as opções de viagem para (orig, dest, transporte, requisitos do grupo)
  function calcularOpcoes(orig, dest, transpId, reqs) {
    if (!orig || !dest || orig === dest) return null;
    if (transpId === 'voo') return opcoesVoo(orig, dest, reqs);
    const adj = grafo(transpId);
    const okE = e => !bloqAresta(e, reqs).length, okN = id => !bloqNo(id, reqs).length;
    const escolhe = (lista, ja, max) => {
      const out = [];
      for (const o of lista) {
        if (out.length >= max) break;
        if (ja.concat(out).some(x => sobreposicao(o, x) > RT_SOBREPOSICAO && sobreposicao(x, o) > RT_SOBREPOSICAO)) continue;
        out.push(o);
      }
      return out;
    };
    const ok = escolhe(yen(adj, orig, dest, okE, okN, 12).map(p => opcao(p, reqs)), [], RT_MAX_OPCOES);
    // caminhos que só seriam possíveis sem as restrições (fechados / requisitos que faltam)
    const todos = yen(adj, orig, dest, () => true, () => true, 12).map(p => opcao(p, reqs)).filter(o => o.bloq.length);
    // caminhos que existem a pé, mas que ESTE transporte não percorre (ex.: Mach Bike na neve)
    let proib = [];
    if (transpId !== 'pe') {
      const tr = RT_TRANSPORTES.find(t => t.id === transpId);
      const adjPe = grafo('pe');
      proib = yen(adjPe, orig, dest, okE, okN, 8).map(p => opcao(p, reqs)).map(o => {
        const m = [];
        o.passos.forEach(p => {
          if (p.cam && !p.cam.fixo && p.cam.mult[transpId] == null) {
            const txt = `${tr.label} não percorre ${p.cam.label} (${nomeTrecho(p.trecho)})`;
            if (!m.includes(txt)) m.push(txt);
          }
        });
        return m.length ? Object.assign(o, { bloq: o.bloq.concat(m), aPe: true }) : null;
      }).filter(Boolean);
    }
    const bloq = escolhe(todos.concat(proib), ok, RT_MAX_BLOQ);
    return { ok, bloq };
  }

  // Voo: linha reta entre locais com pouso. Partida/chegada sem pouso → perna a pé
  // até/desde o local com pouso mais próximo (pela rede, respeitando o grupo).
  function opcoesVoo(orig, dest, reqs) {
    const tr = RT_TRANSPORTES.find(t => t.id === 'voo');
    const adjPe = grafo('pe');
    const okE = e => !bloqAresta(e, reqs).length, okN = id => !bloqNo(id, reqs).length;
    const pousos = locais().map(l => l.id).filter(id => !semPouso(id));
    let ini = [], fim = [], a = orig, b = dest;
    if (semPouso(orig)) {
      const { dist, prev } = dijkstra(adjPe, orig, null, { okE, okN });
      a = pousos.filter(id => id !== orig && id in dist).sort((x, y) => dist[x] - dist[y])[0];
      if (!a) return { ok: [], bloq: [], erro: `${nomeDe(orig)} não tem pouso de Flying Táxi e nenhum local com pouso é alcançável a pé a partir dele.` };
      ini = caminhoAte(prev, orig, a);
    }
    if (semPouso(dest)) {
      const { dist, prev } = dijkstra(inverter(adjPe), dest, null, { okE, okN });
      b = pousos.filter(id => id !== dest && id in dist).sort((x, y) => dist[x] - dist[y])[0];
      if (!b) return { ok: [], bloq: [], erro: `${nomeDe(dest)} não tem pouso de Flying Táxi e não dá para chegar lá a pé a partir de nenhum local com pouso.` };
      // o caminho veio no grafo invertido (dest → b): desvira
      fim = caminhoAte(prev, dest, b).reverse().map(p => Object.assign({}, p, { de: p.ate, ate: p.de }));
    }
    const passos = ini.slice();
    if (a !== b) {
      const km = kmLinhaReta(a, b);
      passos.push({ de: a, ate: b, voo: true, km, horas: km / tr.vel, vel: tr.vel, mult: 1, meio: tr.ico + ' ' + tr.label, cam: CAM_VOO, chave: 'voo:' + a + '>' + b });
    }
    passos.push(...fim);
    const o = opcao(passos, reqs, {
      avisoVoo: [semPouso(orig) ? `${nomeDe(orig)} não tem pouso: a pé até ${nomeDe(a)}` : '', semPouso(dest) ? `${nomeDe(dest)} não tem pouso: voo até ${nomeDe(b)} e o resto a pé` : ''].filter(Boolean),
    });
    return { ok: [o], bloq: [] };
  }

  // ══ DESENHO NO MAPA (camada SVG) ═══════════════════════════════════════════
  function svg() {
    let s = $('rtSvg');
    if (!s) {
      const canvas = $('mapaCanvas'), pins = $('mapaPins');
      if (!canvas) return null;
      s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.id = 'rtSvg';
      s.setAttribute('preserveAspectRatio', 'none');
      canvas.insertBefore(s, pins || null);
    }
    const { W, H } = imgTam();
    s.setAttribute('viewBox', `0 0 ${W} ${H}`);
    return s;
  }
  const pontosAttr = pontos => pontos.map(p => px(p).map(v => v.toFixed(1)).join(',')).join(' ');
  const painelAberto = () => { const p = $('rtPanel'); return !!(p && p.classList.contains('open')); };
  function opcaoSelecionada() {
    if (!rtOpcoes) return null;
    const todas = rtOpcoes.ok.concat(rtOpcoes.bloq);
    return todas.find(o => o.chave === rtSelChave) || todas[0] || null;
  }

  // O que aparece no mapa:
  //  • painel fechado → nada (só o desenho em andamento, se houver);
  //  • aba Viagem     → SÓ o caminho escolhido (partida → chegada);
  //  • aba Rede       → a rede inteira, para editar.
  function rtRender() {
    const s = svg();
    if (!s) return;
    const aberto = painelAberto();
    let h = '';
    if (aberto && rtAba === 'rede' && rtMostrarRede) {
      for (const t of RT.trechos) {
        const l = linhaDo(t); if (!l) continue;
        const cam = RT_CAMINHOS[t.caminho] || RT_CAMINHOS.estrada;
        const pts = pontosAttr(l);
        const fechada = t.status === 'fechada';
        const dash = fechada ? '10 7' : (t.caminho === 'agua' ? '3 7' : (t.rascunho ? '14 6' : ''));
        const edit = !rtDraw;
        h += `<g class="rt-trecho${edit ? ' rt-clicavel' : ''}" data-id="${esc(t.id)}">` +
          `<title>${esc(nomeDe(t.a))} ${t.mao_unica ? '→' : '↔'} ${esc(nomeDe(t.b))} · ${fmtKm(kmTrecho(t))} · ${esc(cam.label)}${t.requisito ? ' · requer ' + esc(t.requisito) : ''}${fechada ? ' · FECHADA' : ''}</title>` +
          `<polyline points="${pts}" class="rt-hit"/>` +
          `<polyline points="${pts}" class="rt-casing"/>` +
          `<polyline points="${pts}" class="rt-linha" stroke="${fechada ? '#d63031' : cam.cor}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>` +
          (t.mao_unica ? seta(l, fechada ? '#d63031' : cam.cor) : '') +
          `</g>`;
      }
    }
    const sel = aberto && rtAba === 'viagem' ? opcaoSelecionada() : null;
    if (sel) {
      const bloq = sel.bloq.length > 0;
      for (const p of sel.passos) {
        const l = linhaPasso(p); if (!l) continue;
        const pts = pontosAttr(l);
        if (p.voo) h += `<polyline points="${pts}" class="rt-caminho-glow"/><polyline points="${pts}" class="rt-voo"/>`;
        else h += `<polyline points="${pts}" class="rt-caminho-glow"/><polyline points="${pts}" class="rt-caminho${bloq ? ' rt-caminho-bloq' : ''}"${p.cam === RT_CAMINHOS.agua ? ' stroke-dasharray="10 9"' : ''}/>`;
      }
      for (const p of sel.passos) {
        const l = linhaPasso(p); if (!l) continue;
        const m = meio(l);
        h += `<text x="${m[0].toFixed(1)}" y="${m[1].toFixed(1)}" class="rt-rotulo">${esc(fmtKm(p.km))}</text>`;
      }
    }
    if (rtDraw && rtDraw.a) {
      const l = [posLocal(rtDraw.a)].concat(rtDraw.pts);
      if (rtDraw.mouse) l.push(rtDraw.mouse);
      if (l.length > 1) h += `<polyline points="${pontosAttr(l)}" class="rt-desenho"/>`;
      rtDraw.pts.forEach(p => { const q = px(p); h += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="4" class="rt-ponto"/>`; });
    }
    s.innerHTML = h;
    document.querySelectorAll('#mapaPins .mapa-pin').forEach(p => {
      const id = p.dataset.id;
      p.classList.toggle('rt-pin-a', !!(rtDraw && rtDraw.a === id));
      p.classList.toggle('rt-pin-rota', !!(sel && sel.nos.includes(id)));
    });
  }
  // ponto no meio do comprimento da linha (para o rótulo de km)
  function meio(l) {
    const P = l.map(px); let total = 0; const seg = [];
    for (let i = 1; i < P.length; i++) { const d = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); seg.push(d); total += d; }
    let alvo = total / 2;
    for (let i = 1; i < P.length; i++) {
      if (alvo <= seg[i - 1]) { const f = seg[i - 1] ? alvo / seg[i - 1] : 0; return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * f, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * f - 6]; }
      alvo -= seg[i - 1];
    }
    return P[0];
  }
  function seta(l, cor) {
    const P = l.map(px), m = meio(l); m[1] += 6;
    let best = 1, bd = Infinity;
    for (let i = 1; i < P.length; i++) { const cx = (P[i][0] + P[i - 1][0]) / 2, cy = (P[i][1] + P[i - 1][1]) / 2, d = Math.hypot(cx - m[0], cy - m[1]); if (d < bd) { bd = d; best = i; } }
    const ang = Math.atan2(P[best][1] - P[best - 1][1], P[best][0] - P[best - 1][0]) * 180 / Math.PI;
    return `<path d="M-7,-6 L7,0 L-7,6 Z" fill="${cor}" stroke="#fff" stroke-width="1.5" transform="translate(${m[0].toFixed(1)},${m[1].toFixed(1)}) rotate(${ang.toFixed(1)})"/>`;
  }

  // ══ PAINEL ═════════════════════════════════════════════════════════════════
  function opcoesLocais(sel) {
    const grupos = {};
    locais().forEach(l => { (grupos[l.tipo] = grupos[l.tipo] || []).push(l); });
    let h = '<option value="">— escolha —</option>';
    Object.keys(grupos).forEach(t => {
      h += `<optgroup label="${esc(tipoLabel(t))}">` +
        grupos[t].slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
          .map(l => `<option value="${esc(l.id)}"${String(sel) === String(l.id) ? ' selected' : ''}>${esc(l.nome)}</option>`).join('') +
        '</optgroup>';
    });
    return h;
  }

  // cliques dentro destes elementos nunca viram "ponto do traçado" (ver iniciar())
  const pararClique = el => { ['click', 'mousedown', 'touchstart', 'dblclick'].forEach(ev => el.addEventListener(ev, e => e.stopPropagation())); };

  function montarPainel() {
    if ($('rtPanel')) return;
    const ctr = document.querySelector('.mapa-controles');
    if (ctr) {
      const b = document.createElement('button');
      b.className = 'mapa-ctrl-btn'; b.id = 'rtBtn'; b.title = 'Rede de rotas (teste)'; b.textContent = '🛤️';
      b.onclick = () => abrirPainel(!painelAberto());
      ctr.appendChild(b);
    }
    const wrap = $('mapaWrap');
    const tag = document.createElement('div');
    tag.id = 'rtTesteTag';
    tag.innerHTML = '🧪 <b>Página de teste</b> · nada aqui altera o mapa real';
    wrap.appendChild(tag);
    const bar = document.createElement('div');
    bar.id = 'rtDrawBar';
    pararClique(bar);
    wrap.appendChild(bar);
    const p = document.createElement('div');
    p.id = 'rtPanel';
    p.innerHTML = `
      <div class="rt-head">
        <div class="rt-tit">🛤️ Rede de rotas <span class="rt-badge">TESTE</span></div>
        <button class="rt-x" onclick="RTRotas.abrirPainel(false)" title="Fechar">✕</button>
      </div>
      <div class="rt-tabs">
        <button data-aba="viagem" class="on">🧭 Viagem</button>
        <button data-aba="rede">✏️ Rede</button>
        <button data-aba="ajustes">⚙️ Ajustes</button>
      </div>
      <div class="rt-body" id="rtBody"></div>`;
    pararClique(p);
    p.addEventListener('wheel', e => e.stopPropagation());
    wrap.appendChild(p);
    p.querySelectorAll('.rt-tabs button').forEach(b => b.onclick = () => trocarAba(b.dataset.aba));
    const m = document.createElement('div');
    m.id = 'rtModal';
    m.onclick = e => { if (e.target === m) fecharModal(); };
    document.body.appendChild(m);
    const t = document.createElement('div'); t.id = 'rtToast'; document.body.appendChild(t);
  }

  function abrirPainel(abrir) {
    const p = $('rtPanel'); if (!p) return;
    p.classList.toggle('open', !!abrir);
    $('rtBtn') && $('rtBtn').classList.toggle('rt-on', !!abrir);
    if (abrir) desenharPainel();
    rtRender(); // fechado → o caminho some do mapa
  }
  function trocarAba(a) {
    rtAba = a;
    document.querySelectorAll('#rtPanel .rt-tabs button').forEach(b => b.classList.toggle('on', b.dataset.aba === a));
    desenharPainel(); rtRender();
  }
  function desenharPainel() {
    const b = $('rtBody'); if (!b) return;
    if (rtAba === 'viagem') { recalcular(); b.innerHTML = htmlViagem(); }
    else if (rtAba === 'rede') b.innerHTML = htmlRede();
    else b.innerHTML = htmlAjustes();
  }

  // ── Aba Viagem ────────────────────────────────────────────────────────────
  function recalcular() {
    rtOpcoes = rtOrig && rtDest && rtOrig !== rtDest ? calcularOpcoes(rtOrig, rtDest, rtTransp, rtReqs) : null;
    if (rtOpcoes && !rtOpcoes.ok.concat(rtOpcoes.bloq).some(o => o.chave === rtSelChave)) { const t = rtOpcoes.ok.concat(rtOpcoes.bloq); rtSelChave = t[0] ? t[0].chave : null; }
  }
  function htmlViagem() {
    const semRede = !RT.trechos.length;
    return `
      ${semRede ? `<div class="rt-aviso">A rede ainda está vazia. Vá em <b>✏️ Rede</b> e desenhe alguns trechos, ou em <b>⚙️ Ajustes → Gerar rascunho</b> para criar ligações a partir da rosa dos ventos das fichas.</div>` : ''}
      <label class="rt-lbl">Partida</label>
      <select id="rtOrig" onchange="RTRotas.setOD('o',this.value)">${opcoesLocais(rtOrig)}</select>
      <div class="rt-troca"><button onclick="RTRotas.trocarOD()" title="Inverter">⇅</button></div>
      <label class="rt-lbl">Chegada</label>
      <select id="rtDest" onchange="RTRotas.setOD('d',this.value)">${opcoesLocais(rtDest)}</select>
      <label class="rt-lbl">Transporte</label>
      <div class="rt-chips">${RT_TRANSPORTES.map(t => `<button class="${rtTransp === t.id ? 'on' : ''}" onclick="RTRotas.setTransp('${t.id}')">${t.ico} ${esc(t.label)}</button>`).join('')}</div>
      <label class="rt-lbl">O grupo possui</label>
      <div class="rt-chips rt-chips-sm">${RT_REQUISITOS.map(q => `<button class="${rtReqs.has(q) ? 'on' : ''}" onclick="RTRotas.toggleReq('${esc(q)}')">${rtReqs.has(q) ? '✓ ' : ''}${esc(q)}</button>`).join('')}</div>
      <div id="rtRes">${htmlResultado()}</div>`;
  }
  function viaTxt(o) {
    const meio = o.nos.slice(1, -1).map(nomeDe);
    if (!meio.length) return 'direto';
    return 'via ' + (meio.length <= 4 ? meio.join(' › ') : meio.slice(0, 2).join(' › ') + ' › … › ' + meio[meio.length - 1]);
  }
  function cartaoOpcao(o, extraCls, selos) {
    const on = o.chave === (opcaoSelecionada() || {}).chave;
    return `<button class="rt-op${on ? ' on' : ''}${extraCls}" onclick="RTRotas.escolherOpcao('${esc(o.chave)}')">
      <div class="rt-op-top"><span class="rt-op-tipo">${o.tipo.ico} ${esc(o.tipo.label)}</span>${selos.map(s => `<span class="rt-selo">${s}</span>`).join('')}</div>
      <div class="rt-op-num"><b>${fmtFaixa(o)}</b> · ${fmtKm(o.km)}${o.aPe ? ' <small>(tempo a pé)</small>' : ''}</div>
      <div class="rt-op-via">${esc(viaTxt(o))}</div>
      ${o.reqUsados.length ? `<div class="rt-op-reqs">${o.reqUsados.map(q => `<span class="${rtReqs.has(q) ? 'tem' : 'falta'}">${rtReqs.has(q) ? '✓' : '✕'} ${esc(q)}</span>`).join('')}</div>` : ''}
      ${o.bloq.length ? `<div class="rt-op-bloq">🚫 ${o.bloq.map(esc).join(' · ')}</div>` : ''}
    </button>`;
  }
  function htmlResultado() {
    if (!rtOrig || !rtDest) return '<div class="rt-dica">Escolha partida e chegada (ou use “Partir daqui / Ir até aqui” no popup de um local).</div>';
    if (rtOrig === rtDest) return '<div class="rt-dica">Partida e chegada são o mesmo local.</div>';
    const r = rtOpcoes || { ok: [], bloq: [] };
    const reta = kmLinhaReta(rtOrig, rtDest);
    if (r.erro) return `<div class="rt-erro">✈️ ${esc(r.erro)}</div>`;
    let h = '';
    if (r.ok.length) {
      const maisRapida = r.ok.reduce((a, b) => (b.hmed < a.hmed ? b : a));
      const maisCurta = r.ok.reduce((a, b) => (b.km < a.km ? b : a));
      h += `<div class="rt-sub">${r.ok.length > 1 ? r.ok.length + ' caminhos possíveis' : 'Caminho'} <small>· linha reta ${fmtKm(reta)}</small></div>`;
      h += '<div class="rt-opcoes">' + r.ok.map(o => {
        const selos = [];
        if (r.ok.length > 1 && o === maisRapida) selos.push('⚡ Mais rápido');
        if (r.ok.length > 1 && o === maisCurta) selos.push('📏 Mais curto');
        return cartaoOpcao(o, '', selos);
      }).join('') + '</div>';
    } else {
      h += `<div class="rt-erro">Sem caminho possível de ${esc(nomeDe(rtOrig))} até ${esc(nomeDe(rtDest))} com este transporte e o que o grupo possui.</div>
        <div class="rt-dica">Linha reta (referência): ${fmtKm(reta)}. Se faltam ligações, desenhe os trechos em ✏️ Rede.</div>`;
    }
    if (r.bloq.length) {
      h += `<div class="rt-sub rt-sub-bloq">Indisponíveis para o grupo</div><div class="rt-opcoes">` + r.bloq.map(o => cartaoOpcao(o, ' rt-op-off', [])).join('') + '</div>';
    }
    const sel = opcaoSelecionada();
    if (sel) h += htmlDetalhe(sel);
    return h;
  }
  function htmlDetalhe(o) {
    const diasTxt = o.hmax > RT_HORAS_DIA ? `<div class="rt-dias">≈ ${Math.ceil(o.hmax / RT_HORAS_DIA)} dia(s) de viagem, contando ${RT_HORAS_DIA} h de deslocamento por dia</div>` : '';
    const passos = o.passos.map(p => `<li>
        <div class="rt-p-tit">${esc(nomeDe(p.de))} → ${esc(nomeDe(p.ate))}</div>
        <div class="rt-p-det"><span class="rt-cam" style="background:${p.cam.cor}">${esc(p.cam.label)}</span>
          ${fmtKm(p.km)}${p.voo ? ' em linha reta' : ''}${p.trecho && p.trecho.km_manual > 0 ? ' <i title="km definido manualmente">(manual)</i>' : ''} · ${esc(p.meio)} ${Math.round(p.vel)} km/h${p.mult && p.mult !== 1 ? ` <i>(×${String(p.mult).replace('.', ',')})</i>` : ''} · <b>${fmtH(p.horas)}</b>
          ${p.trecho && p.trecho.requisito ? `<span class="rt-req${rtReqs.has(p.trecho.requisito) ? ' rt-req-ok' : ''}">requer ${esc(p.trecho.requisito)}</span>` : ''}
          ${p.trecho && p.trecho.status === 'fechada' ? '<span class="rt-req">fechado</span>' : ''}</div>
        ${p.trecho && p.trecho.nota ? `<div class="rt-p-nota">${esc(p.trecho.nota)}</div>` : ''}
      </li>`).join('');
    const extras = (o.extras || []).map(x => `<li class="rt-extra"><div class="rt-p-tit">⏳ Travessia de ${esc(nomeDe(x.id))}</div><div class="rt-p-det">+${fmtH(x.min)} a ${fmtH(x.max)}${x.nota ? ' · ' + esc(x.nota) : ''}</div></li>`).join('');
    const fichas = typeof _mapaFichas !== 'undefined' ? _mapaFichas : {};
    const biomas = [];
    o.nos.slice(1, -1).forEach(id => {
      const f = fichas[id] || {};
      const bs = [f.bioma1, f.bioma2, f.bioma3].filter(Boolean);
      if (bs.length) biomas.push(`<b>${esc(nomeDe(id))}</b>: ${bs.map(esc).join(', ')}`);
    });
    return `
      <div class="rt-detalhe">
      <div class="rt-total">
        <div><b>${fmtKm(o.km)}</b><span>${o.tipo.ico} ${esc(o.tipo.label)}</span></div>
        <div><b>${fmtFaixa(o)}</b><span>${o.aPe ? 'tempo a pé' : esc((RT_TRANSPORTES.find(t => t.id === rtTransp) || {}).label || '')}</span></div>
      </div>
      ${o.bloq.length ? `<div class="rt-erro">Este caminho não está disponível agora: ${o.bloq.map(esc).join(' · ')}.</div>` : ''}
      ${(o.avisoVoo || []).map(a => `<div class="rt-aviso">✈️ ${esc(a)}.</div>`).join('')}
      ${diasTxt}
      <div class="rt-sub">Passa por</div>
      <div class="rt-nos">${o.nos.map(id => `<span${semPouso(id) ? ' title="sem pouso de Flying Táxi"' : ''}>${esc(nomeDe(id))}</span>`).join('<i>›</i>')}</div>
      <div class="rt-sub">Itinerário</div>
      <ol class="rt-passos">${passos}${extras}</ol>
      ${biomas.length ? `<div class="rt-sub">Encontros possíveis no caminho</div><div class="rt-biomas">${biomas.join('<br>')}</div>` : ''}
      </div>`;
  }
  function atualizarResultado() {
    recalcular();
    const el = $('rtRes'); if (el) el.innerHTML = htmlResultado();
    rtRender();
  }

  // ── Aba Rede ──────────────────────────────────────────────────────────────
  function htmlRede() {
    const lista = RT.trechos.slice().sort((x, y) => nomeDe(x.a).localeCompare(nomeDe(y.a), 'pt-BR'));
    const regras = Object.keys(RT.locais).filter(id => loc(id));
    return `
      <button class="rt-btn rt-btn-pri" onclick="RTRotas.iniciarDesenho()">➕ Desenhar trecho</button>
      <div class="rt-dica">Clique no local de partida, depois clique no mapa para marcar as curvas do caminho (seguindo a estrada/trilha da imagem) e por fim clique no local de chegada. <b>Esc</b> cancela, <b>Backspace</b> desfaz o último ponto. Clique numa linha do mapa para editá-la.</div>
      <label class="rt-check"><input type="checkbox" ${rtMostrarRede ? 'checked' : ''} onchange="RTRotas.mostrarRede(this.checked)"> Mostrar a rede no mapa (só nesta aba)</label>
      <div class="rt-sub">Trechos (${lista.length})</div>
      ${lista.length ? `<ul class="rt-lista">${lista.map(t => {
        const cam = RT_CAMINHOS[t.caminho] || RT_CAMINHOS.estrada;
        return `<li>
          <span class="rt-dot" style="background:${t.status === 'fechada' ? '#d63031' : cam.cor}"></span>
          <div class="rt-li-txt"><b>${esc(nomeDe(t.a))} ${t.mao_unica ? '→' : '↔'} ${esc(nomeDe(t.b))}</b>
            <small>${fmtKm(kmTrecho(t))}${t.km_manual > 0 ? ' (manual)' : ''} · ${esc(cam.label)}${t.requisito ? ' · ' + esc(t.requisito) : ''}${t.status === 'fechada' ? ' · <span style="color:#d63031">fechada</span>' : ''}${t.rascunho ? ' · <i>rascunho</i>' : ''}</small></div>
          <button onclick="RTRotas.editarTrecho('${esc(t.id)}')" title="Editar">✏️</button>
        </li>`;
      }).join('')}</ul>` : '<div class="rt-dica">Nenhum trecho ainda.</div>'}
      <div class="rt-sub">Regras de locais</div>
      <div class="rt-dica">Para lugares com regra própria, ex.: <i>Rush Cave — labirinto: +0,5 a 3 h, requer Flash, sem pouso de Flying Táxi</i>. Tempo extra e requisito valem quando o local é atravessado no meio da viagem.</div>
      <select id="rtRegraLocal" onchange="RTRotas.carregarRegra(this.value)">${opcoesLocais('')}</select>
      <div id="rtRegraForm"></div>
      ${regras.length ? `<ul class="rt-lista">${regras.map(id => { const g = RT.locais[id]; return `<li><span class="rt-dot" style="background:#6a4c93"></span><div class="rt-li-txt"><b>${esc(nomeDe(id))}</b><small>${resumoRegra(g)}</small></div><button onclick="RTRotas.carregarRegra('${esc(id)}', true)" title="Editar">✏️</button></li>`; }).join('')}</ul>` : ''}`;
  }
  function resumoRegra(g) {
    const r = [];
    if (num(g.extra_min) || num(g.extra_max)) r.push('+' + fmtH(num(g.extra_min)) + ' a ' + fmtH(num(g.extra_max)));
    if (g.requisito) r.push('requer ' + esc(g.requisito));
    if (g.sem_pouso) r.push('✈️ sem pouso');
    if (g.nota) r.push(esc(g.nota));
    return r.join(' · ') || '—';
  }
  function carregarRegra(id, selecionar) {
    if (selecionar && $('rtRegraLocal')) $('rtRegraLocal').value = id;
    const f = $('rtRegraForm'); if (!f) return;
    if (!id) { f.innerHTML = ''; return; }
    const g = RT.locais[id] || {};
    f.innerHTML = `
      <label class="rt-check"><input type="checkbox" id="rtRgPouso" ${g.sem_pouso ? 'checked' : ''}> ✈️ Sem pouso de Flying Táxi</label>
      <div class="rt-grid2">
        <div><label class="rt-lbl">Tempo extra mín. (h)</label><input id="rtRgMin" type="number" step="0.25" min="0" value="${esc(g.extra_min || 0)}"></div>
        <div><label class="rt-lbl">Tempo extra máx. (h)</label><input id="rtRgMax" type="number" step="0.25" min="0" value="${esc(g.extra_max || 0)}"></div>
      </div>
      <label class="rt-lbl">Requisito para atravessar</label>
      <select id="rtRgReq"><option value="">Nenhum</option>${RT_REQUISITOS.map(q => `<option${g.requisito === q ? ' selected' : ''}>${esc(q)}</option>`).join('')}</select>
      <label class="rt-lbl">Nota (aparece no itinerário)</label>
      <input id="rtRgNota" value="${esc(g.nota || '')}" placeholder="Ex.: labirinto, rolar 1d4 para a saída">
      <div class="rt-row"><button class="rt-btn rt-btn-pri" onclick="RTRotas.salvarRegra('${esc(id)}')">Salvar regra</button>
      ${RT.locais[id] ? `<button class="rt-btn rt-btn-del" onclick="RTRotas.apagarRegra('${esc(id)}')">Remover</button>` : ''}</div>`;
  }
  function salvarRegra(id) {
    let mn = Math.max(0, num($('rtRgMin').value)), mx = Math.max(0, num($('rtRgMax').value));
    if (mx < mn) { const x = mn; mn = mx; mx = x; }
    const g = { extra_min: mn, extra_max: mx, requisito: $('rtRgReq').value, nota: $('rtRgNota').value.trim(), sem_pouso: $('rtRgPouso').checked };
    if (!mn && !mx && !g.requisito && !g.nota && !g.sem_pouso) delete RT.locais[id];
    else RT.locais[id] = g;
    salvar(); desenharPainel(); toast('Regra salva para ' + nomeDe(id));
  }
  function apagarRegra(id) { delete RT.locais[id]; salvar(); desenharPainel(); }

  // ── Aba Ajustes ───────────────────────────────────────────────────────────
  function htmlAjustes() {
    return `
      <div class="rt-sub">Escala do mapa</div>
      <div class="rt-dica">Quantos km vale um trecho de 100 px da imagem original (1400×674). Padrão: 25 km (equivale ao cálculo antigo, agora sem a distorção vertical).</div>
      <div class="rt-row"><input id="rtEscala" type="number" step="0.5" min="0.1" value="${+(RT.km_por_px * 100).toFixed(2)}" style="max-width:110px"> <span>km por 100 px</span>
        <button class="rt-btn" onclick="RTRotas.salvarEscala()">Aplicar</button></div>
      <div class="rt-dica">Ou calibre por um trecho conhecido (ex.: “a Rota 1 tem 12 km”):</div>
      <select id="rtCalT">${RT.trechos.map(t => `<option value="${esc(t.id)}">${esc(nomeDe(t.a))} ↔ ${esc(nomeDe(t.b))} (${fmtKm(kmMedido(t))})</option>`).join('') || '<option value="">— desenhe um trecho primeiro —</option>'}</select>
      <div class="rt-row"><span>mede</span><input id="rtCalKm" type="number" step="0.5" min="0" style="max-width:90px"><span>km</span><button class="rt-btn" onclick="RTRotas.calibrar()">Calibrar</button></div>

      <div class="rt-sub">Tipos de caminho × transporte</div>
      <table class="rt-tab"><tr><th></th>${RT_TRANSPORTES.filter(t => !t.linhaReta).map(t => `<th title="${esc(t.label)}">${t.ico}</th>`).join('')}</tr>
      ${Object.keys(RT_CAMINHOS).map(k => { const c = RT_CAMINHOS[k]; return `<tr><td><span class="rt-dot" style="background:${c.cor}"></span>${esc(c.label)}</td>${RT_TRANSPORTES.filter(t => !t.linhaReta).map(t => `<td>${c.fixo ? c.fixo.vel : (c.mult[t.id] == null ? '<span style="color:#d63031">✕</span>' : Math.round(t.vel * c.mult[t.id]))}</td>`).join('')}</tr>`; }).join('')}
      </table>
      <div class="rt-dica">Velocidade efetiva em km/h (✕ = proibido). ✈️ Flying Táxi: ${RT_TRANSPORTES.find(t => t.linhaReta).vel} km/h em linha reta, só entre locais com pouso. Esses valores são só uma proposta para o teste.</div>

      <div class="rt-sub">Rascunho automático</div>
      <div class="rt-dica">Cria trechos retos entre cada local e os vizinhos da sua <b>rosa dos ventos</b> (fichas atuais) e usa os km do campo <b>rotas</b> quando existir. Depois é só ajustar o traçado e o tipo de caminho.</div>
      <button class="rt-btn" onclick="RTRotas.gerarRascunho()">🪄 Gerar rascunho pela rosa dos ventos</button>

      <div class="rt-sub">Dados do teste</div>
      <div class="rt-row rt-wrap">
        <button class="rt-btn" onclick="RTRotas.exportar()">⬇️ Exportar JSON</button>
        <button class="rt-btn" onclick="RTRotas.copiar()">📋 Copiar JSON</button>
        <label class="rt-btn">⬆️ Importar<input type="file" accept="application/json,.json" style="display:none" onchange="RTRotas.importar(this.files[0])"></label>
        <button class="rt-btn rt-btn-del" onclick="RTRotas.limpar()">🗑 Limpar tudo</button>
      </div>
      <div class="rt-dica">A rede fica salva só neste navegador. Exporte o JSON para guardar ou enviar para outra pessoa.</div>`;
  }
  function salvarEscala() { const v = num($('rtEscala').value); if (v > 0) { RT.km_por_px = v / 100; salvar(); desenharPainel(); toast('Escala atualizada'); } }
  function calibrar() {
    const t = RT.trechos.find(x => x.id === $('rtCalT').value), km = num($('rtCalKm').value);
    if (!t || !(km > 0)) return toast('Escolha um trecho e informe os km');
    const l = linhaDo(t); const p = l ? compPx(l) : 0;
    if (!(p > 0)) return;
    RT.km_por_px = km / p; salvar(); desenharPainel(); toast('Escala calibrada: ' + (RT.km_por_px * 100).toFixed(1).replace('.', ',') + ' km por 100 px');
  }
  function gerarRascunho() {
    const fichas = typeof _mapaFichas !== 'undefined' ? _mapaFichas : {};
    const porNome = {}; locais().forEach(l => { porNome[String(l.nome).trim().toLowerCase()] = l.id; });
    const existe = (a, b) => RT.trechos.find(t => (t.a === a && t.b === b) || (t.a === b && t.b === a));
    const novo = (a, b) => ({ id: novoId(), a, b, pts: [], caminho: 'estrada', mao_unica: false, status: 'aberta', requisito: '', km_manual: 0, nota: '', rascunho: true });
    let novos = 0, kms = 0;
    locais().forEach(l => {
      const f = fichas[l.id] || {};
      String(f.rosa_ventos || '').split('\n').forEach(linha => {
        const i = linha.indexOf(':'); if (i < 0) return;
        const viz = porNome[linha.slice(i + 1).trim().toLowerCase()];
        if (!viz || viz === l.id || existe(l.id, viz)) return;
        RT.trechos.push(novo(l.id, viz)); novos++;
      });
      String(f.rotas || '').split('\n').forEach(linha => {
        const [id, km] = linha.split(':').map(s => (s || '').trim());
        if (!id || !loc(id) || !(num(km) > 0) || id === l.id) return;
        let t = existe(l.id, id);
        if (!t) { t = novo(l.id, id); RT.trechos.push(t); novos++; }
        if (!(t.km_manual > 0)) { t.km_manual = num(km); kms++; }
      });
    });
    salvar(); desenharPainel();
    toast(novos || kms ? `${novos} trecho(s) criados, ${kms} com km das fichas` : 'Nenhuma ligação nova encontrada nas fichas');
  }
  function exportar() {
    const blob = new Blob([JSON.stringify(RT, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'rede_rotas_nendo.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function copiar() { navigator.clipboard.writeText(JSON.stringify(RT, null, 2)).then(() => toast('JSON copiado'), () => toast('Não foi possível copiar')); }
  function importar(arq) {
    if (!arq) return;
    arq.text().then(txt => {
      const d = JSON.parse(txt);
      if (!d || !Array.isArray(d.trechos)) throw new Error('formato');
      RT = Object.assign(vazio(), d); salvar(); desenharPainel(); toast('Rede importada: ' + RT.trechos.length + ' trechos');
    }).catch(() => toast('Arquivo inválido'));
  }
  function limpar() { if (!confirm('Apagar toda a rede de teste deste navegador?')) return; RT = vazio(); rtOpcoes = null; salvar(); desenharPainel(); }

  // ── Desenho de trechos ────────────────────────────────────────────────────
  function iniciarDesenho(editId) {
    const t = editId ? RT.trechos.find(x => x.id === editId) : null;
    rtDraw = { a: t ? t.a : null, pts: [], editId: editId || null, bFixo: t ? t.b : null, mouse: null };
    document.body.classList.add('rt-desenhando');
    barra(); rtRender();
    if (window.matchMedia('(max-width:768px)').matches) abrirPainel(false);
  }
  function barra() {
    const b = $('rtDrawBar'); if (!b) return;
    if (!rtDraw) { b.style.display = 'none'; return; }
    b.style.display = 'flex';
    const passo = !rtDraw.a ? '1/2 · Clique no <b>local de partida</b>'
      : `2/2 · Saindo de <b>${esc(nomeDe(rtDraw.a))}</b>: clique no mapa para marcar as curvas e depois no <b>local de chegada</b>${rtDraw.bFixo ? ` (<b>${esc(nomeDe(rtDraw.bFixo))}</b>)` : ''} · ${rtDraw.pts.length} ponto(s)`;
    b.innerHTML = `<span>✏️ ${passo}</span>${rtDraw.pts.length ? '<button onclick="RTRotas.desfazer()">↶ Desfazer</button>' : ''}<button onclick="RTRotas.cancelarDesenho()">Cancelar</button>`;
  }
  function cancelarDesenho() { rtDraw = null; document.body.classList.remove('rt-desenhando'); barra(); rtRender(); }
  function desfazer() { if (rtDraw && rtDraw.pts.length) { rtDraw.pts.pop(); barra(); rtRender(); } }
  function cliquePin(id) {
    if (!rtDraw.a) { rtDraw.a = id; barra(); rtRender(); return; }
    if (id === rtDraw.a) return;
    if (rtDraw.bFixo && id !== rtDraw.bFixo) { toast('Termine em ' + nomeDe(rtDraw.bFixo) + ' (redesenhando este trecho)'); return; }
    const d = rtDraw;
    cancelarDesenho();
    if (d.editId) {
      const t = RT.trechos.find(x => x.id === d.editId);
      if (t) { t.pts = d.pts; t.rascunho = false; salvar(); editarTrecho(t.id); }
      return;
    }
    const dup = RT.trechos.find(t => (t.a === d.a && t.b === id) || (t.a === id && t.b === d.a));
    if (dup && !confirm('Já existe um trecho entre esses dois locais. Criar outro (caminho alternativo)?')) return;
    const t = { id: novoId(), a: d.a, b: id, pts: d.pts, caminho: 'estrada', mao_unica: false, status: 'aberta', requisito: '', km_manual: 0, nota: '' };
    RT.trechos.push(t); salvar();
    editarTrecho(t.id, true);
  }
  function pontoDoClique(clientX, clientY) {
    const img = $('mapaImg'); if (!img) return null;
    const r = img.getBoundingClientRect();
    const cl = v => Math.min(100, Math.max(0, v));
    return [+cl((clientX - r.left) / r.width * 100).toFixed(2), +cl((clientY - r.top) / r.height * 100).toFixed(2)];
  }

  // ── Modal do trecho ───────────────────────────────────────────────────────
  function editarTrecho(id, novo) {
    const t = RT.trechos.find(x => x.id === id); if (!t) return;
    const m = $('rtModal');
    m.innerHTML = `<div class="rt-modal">
      <div class="rt-head"><div class="rt-tit">${novo ? 'Novo trecho' : 'Trecho'}</div><button class="rt-x" onclick="RTRotas.fecharModal()">✕</button></div>
      <div class="rt-body">
        <div class="rt-modal-od"><b>${esc(nomeDe(t.a))}</b> <span id="rtMdSeta">${t.mao_unica ? '→' : '↔'}</span> <b>${esc(nomeDe(t.b))}</b></div>
        <div class="rt-dica">Traçado medido: <b>${fmtKm(kmMedido(t))}</b> (${(t.pts || []).length} ponto(s) intermediários) · direção: ${direcao(t.a, t.b)}</div>
        <label class="rt-lbl">Tipo de caminho</label>
        <select id="rtMdCam">${Object.keys(RT_CAMINHOS).map(k => `<option value="${k}"${t.caminho === k ? ' selected' : ''}>${esc(RT_CAMINHOS[k].label)}</option>`).join('')}</select>
        <div class="rt-grid2">
          <div><label class="rt-lbl">Situação</label>
            <select id="rtMdStatus"><option value="aberta"${t.status !== 'fechada' ? ' selected' : ''}>Aberta</option><option value="fechada"${t.status === 'fechada' ? ' selected' : ''}>Fechada (evento)</option></select></div>
          <div><label class="rt-lbl">Requisito</label>
            <select id="rtMdReq"><option value="">Nenhum</option>${RT_REQUISITOS.map(q => `<option${t.requisito === q ? ' selected' : ''}>${esc(q)}</option>`).join('')}</select></div>
        </div>
        <label class="rt-check"><input type="checkbox" id="rtMdMao" ${t.mao_unica ? 'checked' : ''} onchange="document.getElementById('rtMdSeta').textContent=this.checked?'→':'↔'"> Mão única (só de ${esc(nomeDe(t.a))} para ${esc(nomeDe(t.b))})</label>
        <label class="rt-lbl">Km manual <small>(vazio ou 0 = usar o traçado)</small></label>
        <input id="rtMdKm" type="number" step="0.1" min="0" value="${t.km_manual > 0 ? t.km_manual : ''}" placeholder="${fmtKm(kmMedido(t))}">
        <label class="rt-lbl">Nota / descrição do trecho</label>
        <textarea id="rtMdNota" rows="2" placeholder="Ex.: ciclovia entre campos de flores">${esc(t.nota || '')}</textarea>
        <div class="rt-row rt-wrap">
          <button class="rt-btn rt-btn-pri" onclick="RTRotas.salvarTrecho('${esc(t.id)}')">Salvar</button>
          <button class="rt-btn" onclick="RTRotas.redesenhar('${esc(t.id)}')">✏️ Redesenhar traçado</button>
          <button class="rt-btn" onclick="RTRotas.inverterTrecho('${esc(t.id)}')" title="Troca partida e chegada (útil na mão única)">⇄ Inverter</button>
          <button class="rt-btn rt-btn-del" onclick="RTRotas.apagarTrecho('${esc(t.id)}')">🗑 Excluir</button>
        </div>
      </div></div>`;
    m.classList.add('open');
  }
  function fecharModal() { $('rtModal').classList.remove('open'); }
  function depoisDeMudarRede() { if (rtAba === 'viagem') atualizarResultado(); else if (rtAba === 'rede') desenharPainel(); rtRender(); }
  function salvarTrecho(id) {
    const t = RT.trechos.find(x => x.id === id); if (!t) return;
    t.caminho = $('rtMdCam').value; t.status = $('rtMdStatus').value; t.requisito = $('rtMdReq').value;
    t.mao_unica = $('rtMdMao').checked; t.km_manual = Math.max(0, num($('rtMdKm').value)); t.nota = $('rtMdNota').value.trim();
    t.rascunho = false;
    salvar(); fecharModal(); depoisDeMudarRede();
  }
  function apagarTrecho(id) {
    if (!confirm('Excluir este trecho?')) return;
    RT.trechos = RT.trechos.filter(t => t.id !== id); salvar(); fecharModal(); depoisDeMudarRede();
  }
  function redesenhar(id) { fecharModal(); iniciarDesenho(id); }
  function inverterTrecho(id) {
    const t = RT.trechos.find(x => x.id === id); if (!t) return;
    const a = t.a; t.a = t.b; t.b = a; t.pts = (t.pts || []).slice().reverse(); salvar(); editarTrecho(id);
  }

  // ── Popup do local: conexões da rede + regras ─────────────────────────────
  function enriquecerPopup(id) {
    const old = $('rtPopupBox'); if (old) old.remove();
    const btns = $('mapaRotaBtnPartir'); if (!btns) return;
    const ancora = btns.parentElement;
    const viz = [];
    RT.trechos.forEach(t => {
      let outro = null, sentido = '';
      if (t.a === id) { outro = t.b; sentido = t.mao_unica ? ' (só ida)' : ''; }
      else if (t.b === id) { outro = t.a; sentido = t.mao_unica ? ' (só volta)' : ''; }
      if (!outro) return;
      const cam = RT_CAMINHOS[t.caminho] || RT_CAMINHOS.estrada;
      viz.push(`<li><span class="rt-dir">${direcao(id, outro)}</span> <a href="#" onclick="event.preventDefault();abrirMapaPopup('${esc(outro)}')">${esc(nomeDe(outro))}</a> <small>${fmtKm(kmTrecho(t))} · ${esc(cam.label)}${t.requisito ? ' · ' + esc(t.requisito) : ''}${t.status === 'fechada' ? ' · fechada' : ''}${sentido}</small></li>`);
    });
    const g = RT.locais[id];
    if (!viz.length && !g) return;
    const box = document.createElement('div');
    box.id = 'rtPopupBox';
    box.className = 'mapa-ficha-section';
    box.innerHTML = `<div class="rt-pop-tit">🛤️ Conexões <span class="rt-badge">TESTE</span></div>
      ${g ? `<div class="rt-pop-regra">${resumoRegra(g)}</div>` : ''}
      ${viz.length ? `<ul class="rt-pop-lista">${viz.join('')}</ul>` : ''}`;
    ancora.parentElement.insertBefore(box, ancora);
  }

  // ── Toast / avisos ────────────────────────────────────────────────────────
  let toastT = null;
  function toast(msg) {
    const t = $('rtToast'); if (!t) return;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
  }
  window.addEventListener('kp-teste-bloqueio', () => toast('🧪 Página de teste: essa gravação foi bloqueada (o mapa real não muda).'));

  // ══ LIGAÇÃO COM O MAPA EXISTENTE ═══════════════════════════════════════════
  function iniciar() {
    if (rtIniciado) return;
    rtIniciado = true;
    montarPainel();
    const wrap = $('mapaWrap');
    let down = null;
    wrap.addEventListener('mousedown', e => { down = [e.clientX, e.clientY]; }, true);
    wrap.addEventListener('touchstart', e => { if (e.touches[0]) down = [e.touches[0].clientX, e.touches[0].clientY]; }, { capture: true, passive: true });
    wrap.addEventListener('click', e => {
      // Um botão que se redesenha no próprio clique (ex.: "Desfazer") já saiu da página
      // quando o clique chega aqui; sem esta checagem ele virava um ponto novo no mapa.
      if (!e.target.isConnected) return;
      const moveu = down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6;
      if (rtDraw) {
        if (moveu || !rtDraw.a) return;
        // só cliques na própria imagem do mapa (ou nas linhas desenhadas por cima) viram ponto
        if (!e.target.closest('#mapaCanvas') || e.target.closest('.mapa-pin')) return;
        const p = pontoDoClique(e.clientX, e.clientY);
        if (p) { rtDraw.pts.push(p); barra(); rtRender(); }
        return;
      }
      const g = e.target.closest && e.target.closest('.rt-trecho.rt-clicavel');
      if (g && !moveu) editarTrecho(g.dataset.id);
    });
    wrap.addEventListener('mousemove', e => {
      if (!rtDraw || !rtDraw.a) return;
      rtDraw.mouse = e.target.closest && e.target.closest('#mapaCanvas') ? pontoDoClique(e.clientX, e.clientY) : null;
      rtRender();
    });
    document.addEventListener('keydown', e => {
      if (!rtDraw) { if (e.key === 'Escape') fecharModal(); return; }
      if (e.key === 'Escape') cancelarDesenho();
      else if (e.key === 'Backspace' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); desfazer(); }
    });
    rtRender();
  }

  // renderMapaPins: depois de desenhar os pins, liga o módulo e redesenha as linhas
  const renderOrig = window.renderMapaPins;
  window.renderMapaPins = function () { renderOrig.apply(this, arguments); iniciar(); rtRender(); };

  // abrirMapaPopup: durante o desenho, clique no pin escolhe a ponta do trecho
  const popupOrig = window.abrirMapaPopup;
  window.abrirMapaPopup = function (id) {
    if (rtDraw) { cliquePin(id); return; }
    popupOrig.apply(this, arguments);
    enriquecerPopup(id);
  };

  // "Partir daqui" / "Ir até aqui" do popup passam a usar o painel novo
  window.mapaRotaDefinir = function (tipo) {
    const l = typeof _mapaLocalAtual !== 'undefined' ? _mapaLocalAtual : null;
    if (!l) return;
    if (tipo === 'origem') rtOrig = l.id; else rtDest = l.id;
    if (typeof fecharMapaPopup === 'function') fecharMapaPopup();
    rtAba = 'viagem';
    abrirPainel(true); trocarAba('viagem');
  };

  // API usada pelos onclick do painel
  window.RTRotas = {
    abrirPainel, trocarAba, iniciarDesenho, cancelarDesenho, desfazer, editarTrecho, fecharModal, salvarTrecho,
    apagarTrecho, redesenhar, inverterTrecho, carregarRegra, salvarRegra, apagarRegra, salvarEscala, calibrar,
    gerarRascunho, exportar, copiar, importar, limpar,
    mostrarRede(v) { rtMostrarRede = !!v; rtRender(); },
    setOD(q, v) { if (q === 'o') rtOrig = v; else rtDest = v; atualizarResultado(); },
    trocarOD() { const x = rtOrig; rtOrig = rtDest; rtDest = x; desenharPainel(); rtRender(); },
    setTransp(id) { rtTransp = id; desenharPainel(); rtRender(); },
    toggleReq(q) { if (rtReqs.has(q)) rtReqs.delete(q); else rtReqs.add(q); desenharPainel(); rtRender(); },
    escolherOpcao(ch) {
      rtSelChave = ch;
      const el = $('rtRes'); if (el) { const top = $('rtBody').scrollTop; el.innerHTML = htmlResultado(); $('rtBody').scrollTop = top; }
      rtRender();
    },
    // para testes/depuração no console
    _estado: () => RT, _opcoes: calcularOpcoes,
  };
})();
