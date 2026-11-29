/* ══════════════════════════════════════════════════════════════════════════════
   REDE DE ROTAS — PROTÓTIPO (só usado em /mapa-teste → mapa_rotas_teste.html)

   Ideia: Nendo vira uma REDE. Cada pin do mapa (cidade, rota, caverna...) é um NÓ e
   cada TRECHO é um pedaço de caminho entre dois nós vizinhos, desenhado sobre a
   imagem. O cálculo de viagem procura o caminho de MENOR TEMPO pela rede
   (algoritmo de Dijkstra), respeitando:
     • o tipo de caminho de cada trecho (estrada, ciclovia, trilha, montanha, mar...)
       → cada transporte anda mais rápido/devagar ou é proibido em cada tipo;
     • requisitos (Flash, Surf, Escalada...) de trechos e de locais;
     • trechos fechados (ex.: deslizamento) e trechos de mão única;
     • regras de travessia de locais (ex.: Rush Cave = labirinto, +0,5 a 3 h).
   Voo (Flying Táxi) continua em linha reta.

   Tudo fica SÓ no navegador (localStorage 'mapa_rotas_teste_v1'), com exportar /
   importar JSON. Nada é gravado no Supabase nem no GitHub.

   Formato salvo:
   { versao:1, km_por_px:0.25,
     trechos:[{ id, a, b, pts:[[x%,y%],...], caminho, mao_unica, status, requisito, km_manual, nota, rascunho }],
     locais:{ <local_id>:{ requisito, extra_min, extra_max, nota } } }
   pts = pontos intermediários do traçado, em % da imagem (igual aos pins).
   ══════════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const RT_LS = 'mapa_rotas_teste_v1';

  // Velocidades base (km/h). "voo" ignora a rede e vai em linha reta.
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

  const RT_REQUISITOS = ['Flash', 'Surf', 'Strength', 'Rock Smash', 'Escalada', 'Mergulho'];
  const RT_HORAS_DIA = 8; // horas de deslocamento por dia de viagem (para o "≈ N dias")

  // ── Estado ────────────────────────────────────────────────────────────────
  let RT = carregar();
  let rtDraw = null;          // { a, pts:[], editId, mouse:[x,y] }
  let rtResultado = null;     // último cálculo (para desenhar no mapa)
  let rtAba = 'viagem';
  let rtMostrarRede = true;
  let rtIniciado = false;
  const rtReqs = new Set();   // requisitos que o grupo possui
  let rtTransp = 'pe';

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
  // Direção (rosa dos ventos) de A para B. y cresce para baixo na imagem.
  function direcao(a, b) {
    const p = px(posLocal(a)), q = px(posLocal(b));
    const ang = Math.atan2(-(q[1] - p[1]), q[0] - p[0]) * 180 / Math.PI; // 0 = leste, 90 = norte
    const dirs = ['L', 'NE', 'N', 'NO', 'O', 'SO', 'S', 'SE'];
    return dirs[((Math.round(ang / 45) % 8) + 8) % 8];
  }

  // ── Motor de cálculo (Dijkstra por tempo) ─────────────────────────────────
  // Devolve null se não há caminho. reqs = Set de requisitos que o grupo possui.
  function calcular(orig, dest, transpId, reqs) {
    const tr = RT_TRANSPORTES.find(t => t.id === transpId) || RT_TRANSPORTES[0];
    if (!orig || !dest || orig === dest) return null;
    if (tr.linhaReta) {
      const km = kmLinhaReta(orig, dest);
      return { linhaReta: true, transp: tr, km, horas: km / tr.vel, hmin: km / tr.vel, hmax: km / tr.vel, nos: [orig, dest], passos: [] };
    }
    // Arestas válidas para este transporte e requisitos
    const adj = {};
    const add = (u, v, e) => { (adj[u] = adj[u] || []).push(Object.assign({ para: v }, e)); };
    for (const t of RT.trechos) {
      if (t.status === 'fechada') continue;
      if (t.requisito && !reqs.has(t.requisito)) continue;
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
      const e = { trecho: t, km, horas: km / vel, vel, mult, meio, cam };
      add(t.a, t.b, e);
      if (!t.mao_unica) add(t.b, t.a, e);
    }
    // Regra de travessia de local (requisito / tempo extra) — vale para locais
    // atravessados no meio do caminho, não para a origem nem para o destino.
    const regra = id => RT.locais[id] || null;
    const passa = id => { const r = regra(id); return !(r && r.requisito && !reqs.has(r.requisito)); };
    const extraMed = id => { const r = regra(id); return r ? (num(r.extra_min) + num(r.extra_max)) / 2 : 0; };

    const dist = { [orig]: 0 }, prev = {}, feito = new Set();
    for (;;) {
      let u = null, best = Infinity;
      for (const k in dist) if (!feito.has(k) && dist[k] < best) { best = dist[k]; u = k; }
      if (u == null || u === dest) break;
      feito.add(u);
      for (const e of adj[u] || []) {
        const v = e.para;
        if (v !== dest && !passa(v)) continue;
        const custo = best + e.horas + (v !== dest ? extraMed(v) : 0);
        if (custo < (dist[v] ?? Infinity)) { dist[v] = custo; prev[v] = { de: u, e }; }
      }
    }
    if (!(dest in prev)) return null;
    const passos = [];
    for (let v = dest; v !== orig; v = prev[v].de) passos.unshift(Object.assign({ de: prev[v].de, ate: v }, prev[v].e));
    const nos = [orig].concat(passos.map(p => p.ate));
    let km = 0, hmin = 0, hmax = 0;
    passos.forEach(p => { km += p.km; hmin += p.horas; hmax += p.horas; });
    const extras = [];
    nos.slice(1, -1).forEach(id => {
      const r = regra(id);
      if (r && (num(r.extra_min) || num(r.extra_max))) {
        hmin += num(r.extra_min); hmax += num(r.extra_max);
        extras.push({ id, min: num(r.extra_min), max: num(r.extra_max), nota: r.nota });
      }
    });
    return { transp: tr, passos, nos, km, horas: dist[dest], hmin, hmax, extras };
  }

  // ── Camada SVG (rede + caminho calculado + desenho) ───────────────────────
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

  function rtRender() {
    const s = svg();
    if (!s) return;
    let h = '';
    // 1) rede inteira (clara)
    if (rtMostrarRede) {
      for (const t of RT.trechos) {
        const l = linhaDo(t); if (!l) continue;
        const cam = RT_CAMINHOS[t.caminho] || RT_CAMINHOS.estrada;
        const pts = pontosAttr(l);
        const fechada = t.status === 'fechada';
        const dash = fechada ? '10 7' : (t.caminho === 'agua' ? '3 7' : (t.rascunho ? '14 6' : ''));
        const edit = rtAba === 'rede' && !rtDraw;
        h += `<g class="rt-trecho${edit ? ' rt-clicavel' : ''}" data-id="${esc(t.id)}">` +
          `<title>${esc(nomeDe(t.a))} ${t.mao_unica ? '→' : '↔'} ${esc(nomeDe(t.b))} · ${fmtKm(kmTrecho(t))} · ${esc(cam.label)}${t.requisito ? ' · requer ' + esc(t.requisito) : ''}${fechada ? ' · FECHADA' : ''}</title>` +
          `<polyline points="${pts}" class="rt-hit"/>` +
          `<polyline points="${pts}" class="rt-casing"/>` +
          `<polyline points="${pts}" class="rt-linha" stroke="${fechada ? '#d63031' : cam.cor}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>` +
          (t.mao_unica ? seta(l, fechada ? '#d63031' : cam.cor) : '') +
          `</g>`;
      }
    }
    // 2) caminho calculado (destaque)
    const r = rtResultado;
    if (r) {
      if (r.linhaReta) {
        const l = [posLocal(r.nos[0]), posLocal(r.nos[1])];
        if (l[0] && l[1]) h += `<polyline points="${pontosAttr(l)}" class="rt-voo"/>`;
      } else {
        for (const p of r.passos) {
          const l = linhaDo(p.trecho); if (!l) continue;
          h += `<polyline points="${pontosAttr(l)}" class="rt-caminho-glow"/><polyline points="${pontosAttr(l)}" class="rt-caminho"/>`;
        }
        for (const p of r.passos) {
          const l = linhaDo(p.trecho); if (!l) continue;
          const m = meio(l);
          h += `<text x="${m[0].toFixed(1)}" y="${m[1].toFixed(1)}" class="rt-rotulo">${esc(fmtKm(p.km))}</text>`;
        }
      }
    }
    // 3) desenho em andamento
    if (rtDraw && rtDraw.a) {
      const l = [posLocal(rtDraw.a)].concat(rtDraw.pts);
      if (rtDraw.mouse) l.push(rtDraw.mouse);
      if (l.length > 1) h += `<polyline points="${pontosAttr(l)}" class="rt-desenho"/>`;
      rtDraw.pts.forEach(p => { const q = px(p); h += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="4" class="rt-ponto"/>`; });
    }
    s.innerHTML = h;
    // destaque dos pins de origem/destino/desenho
    document.querySelectorAll('#mapaPins .mapa-pin').forEach(p => {
      const id = p.dataset.id;
      p.classList.toggle('rt-pin-a', !!(rtDraw && rtDraw.a === id));
      p.classList.toggle('rt-pin-rota', !!(r && r.nos && r.nos.includes(id)));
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
    // direção do segmento mais próximo do meio
    let best = 1, bd = Infinity;
    for (let i = 1; i < P.length; i++) { const cx = (P[i][0] + P[i - 1][0]) / 2, cy = (P[i][1] + P[i - 1][1]) / 2, d = Math.hypot(cx - m[0], cy - m[1]); if (d < bd) { bd = d; best = i; } }
    const ang = Math.atan2(P[best][1] - P[best - 1][1], P[best][0] - P[best - 1][0]) * 180 / Math.PI;
    return `<path d="M-7,-6 L7,0 L-7,6 Z" fill="${cor}" stroke="#fff" stroke-width="1.5" transform="translate(${m[0].toFixed(1)},${m[1].toFixed(1)}) rotate(${ang.toFixed(1)})"/>`;
  }

  // ── Painel ────────────────────────────────────────────────────────────────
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

  function montarPainel() {
    if ($('rtPanel')) return;
    // botão nos controles do mapa
    const ctr = document.querySelector('.mapa-controles');
    if (ctr) {
      const b = document.createElement('button');
      b.className = 'mapa-ctrl-btn'; b.id = 'rtBtn'; b.title = 'Rede de rotas (teste)'; b.textContent = '🛤️';
      b.onclick = () => abrirPainel(!$('rtPanel').classList.contains('open'));
      ctr.appendChild(b);
    }
    const wrap = $('mapaWrap');
    // faixa "modo teste"
    const tag = document.createElement('div');
    tag.id = 'rtTesteTag';
    tag.innerHTML = '🧪 <b>Página de teste</b> · nada aqui altera o mapa real';
    wrap.appendChild(tag);
    // barra de instruções do desenho
    const bar = document.createElement('div');
    bar.id = 'rtDrawBar';
    wrap.appendChild(bar);
    // painel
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
    wrap.appendChild(p);
    p.querySelectorAll('.rt-tabs button').forEach(b => b.onclick = () => trocarAba(b.dataset.aba));
    // modal de trecho
    const m = document.createElement('div');
    m.id = 'rtModal';
    m.onclick = e => { if (e.target === m) fecharModal(); };
    document.body.appendChild(m);
    // toast
    const t = document.createElement('div'); t.id = 'rtToast'; document.body.appendChild(t);
  }

  function abrirPainel(abrir) {
    const p = $('rtPanel'); if (!p) return;
    p.classList.toggle('open', !!abrir);
    $('rtBtn') && $('rtBtn').classList.toggle('rt-on', !!abrir);
    if (abrir) desenharPainel();
    rtRender();
  }
  function trocarAba(a) {
    rtAba = a;
    document.querySelectorAll('#rtPanel .rt-tabs button').forEach(b => b.classList.toggle('on', b.dataset.aba === a));
    desenharPainel(); rtRender();
  }
  function desenharPainel() {
    const b = $('rtBody'); if (!b) return;
    if (rtAba === 'viagem') b.innerHTML = htmlViagem();
    else if (rtAba === 'rede') b.innerHTML = htmlRede();
    else b.innerHTML = htmlAjustes();
  }

  // ── Aba Viagem ────────────────────────────────────────────────────────────
  let rtOrig = '', rtDest = '';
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
  function htmlResultado() {
    if (!rtOrig || !rtDest) { rtResultado = null; return '<div class="rt-dica">Escolha partida e chegada (ou use “Partir daqui / Ir até aqui” no popup de um local).</div>'; }
    if (rtOrig === rtDest) { rtResultado = null; return '<div class="rt-dica">Partida e chegada são o mesmo local.</div>'; }
    const r = calcular(rtOrig, rtDest, rtTransp, rtReqs);
    rtResultado = r;
    const reta = kmLinhaReta(rtOrig, rtDest);
    // alternativa se o grupo tivesse todos os requisitos
    const todos = new Set(RT_REQUISITOS);
    const alt = rtTransp === 'voo' ? null : calcular(rtOrig, rtDest, rtTransp, todos);
    const faltam = alt ? requisitosUsados(alt).filter(q => !rtReqs.has(q)) : [];
    let dicaAlt = '';
    if (alt && faltam.length && (!r || alt.horas < r.horas * 0.95)) {
      dicaAlt = `<div class="rt-alt">💡 Com <b>${faltam.map(esc).join(', ')}</b> seria possível ir por ${alt.nos.slice(1, -1).map(id => esc(nomeDe(id))).join(' → ') || 'um atalho'}: <b>${fmtKm(alt.km)} · ${fmtFaixa(alt)}</b></div>`;
    }
    if (!r) {
      return `<div class="rt-erro">Sem caminho possível de ${esc(nomeDe(rtOrig))} até ${esc(nomeDe(rtDest))} com este transporte e estes requisitos.</div>
        ${dicaAlt}
        <div class="rt-dica">Linha reta (referência): ${fmtKm(reta)}. Se faltam ligações, desenhe os trechos em ✏️ Rede.</div>`;
    }
    if (r.linhaReta) {
      return `<div class="rt-total"><div><b>${fmtKm(r.km)}</b><span>em linha reta</span></div><div><b>${fmtH(r.horas)}</b><span>${r.transp.ico} ${esc(r.transp.label)} · ${r.transp.vel} km/h</span></div></div>
        <div class="rt-dica">O voo ignora a rede de caminhos (montanhas, mar) e vai direto.</div>`;
    }
    const diasTxt = r.hmax > RT_HORAS_DIA ? `<div class="rt-dias">≈ ${Math.ceil(r.hmax / RT_HORAS_DIA)} dia(s) de viagem, contando ${RT_HORAS_DIA} h de deslocamento por dia</div>` : '';
    const passos = r.passos.map(p => {
      return `<li>
        <div class="rt-p-tit">${esc(nomeDe(p.de))} → ${esc(nomeDe(p.ate))}</div>
        <div class="rt-p-det"><span class="rt-cam" style="background:${p.cam.cor}">${esc(p.cam.label)}</span>
          ${fmtKm(p.km)}${p.trecho.km_manual > 0 ? ' <i title="km definido manualmente">(manual)</i>' : ''} · ${esc(p.meio)} ${Math.round(p.vel)} km/h${p.mult && p.mult !== 1 ? ` <i>(×${String(p.mult).replace('.', ',')})</i>` : ''} · <b>${fmtH(p.horas)}</b>
          ${p.trecho.requisito ? `<span class="rt-req">requer ${esc(p.trecho.requisito)}</span>` : ''}</div>
        ${p.trecho.nota ? `<div class="rt-p-nota">${esc(p.trecho.nota)}</div>` : ''}
      </li>`;
    }).join('');
    const extras = (r.extras || []).map(x => `<li class="rt-extra"><div class="rt-p-tit">⏳ Travessia de ${esc(nomeDe(x.id))}</div><div class="rt-p-det">+${fmtH(x.min)} a ${fmtH(x.max)}${x.nota ? ' · ' + esc(x.nota) : ''}</div></li>`).join('');
    // biomas dos locais atravessados (para encontros na viagem)
    const fichas = typeof _mapaFichas !== 'undefined' ? _mapaFichas : {};
    const biomas = [];
    r.nos.slice(1, -1).forEach(id => {
      const f = fichas[id] || {};
      const bs = [f.bioma1, f.bioma2, f.bioma3].filter(Boolean);
      if (bs.length) biomas.push(`<b>${esc(nomeDe(id))}</b>: ${bs.map(esc).join(', ')}`);
    });
    return `
      <div class="rt-total">
        <div><b>${fmtKm(r.km)}</b><span>pela rede · reta: ${fmtKm(reta)}</span></div>
        <div><b>${fmtFaixa(r)}</b><span>${r.transp.ico} ${esc(r.transp.label)}</span></div>
      </div>
      ${diasTxt}
      <div class="rt-sub">Passa por</div>
      <div class="rt-nos">${r.nos.map(id => `<span>${esc(nomeDe(id))}</span>`).join('<i>›</i>')}</div>
      <div class="rt-sub">Itinerário</div>
      <ol class="rt-passos">${passos}${extras}</ol>
      ${biomas.length ? `<div class="rt-sub">Encontros possíveis no caminho</div><div class="rt-biomas">${biomas.join('<br>')}</div>` : ''}
      ${dicaAlt}`;
  }
  function fmtFaixa(r) { return Math.abs(r.hmax - r.hmin) < 1 / 60 ? fmtH(r.hmin) : fmtH(r.hmin) + ' a ' + fmtH(r.hmax); }
  function requisitosUsados(r) {
    const s = new Set();
    (r.passos || []).forEach(p => p.trecho.requisito && s.add(p.trecho.requisito));
    (r.nos || []).slice(1, -1).forEach(id => { const g = RT.locais[id]; if (g && g.requisito) s.add(g.requisito); });
    return [...s];
  }
  function atualizarResultado() { const el = $('rtRes'); if (el) el.innerHTML = htmlResultado(); else htmlResultado(); rtRender(); }

  // ── Aba Rede ──────────────────────────────────────────────────────────────
  function htmlRede() {
    const lista = RT.trechos.slice().sort((x, y) => nomeDe(x.a).localeCompare(nomeDe(y.a), 'pt-BR'));
    const regras = Object.keys(RT.locais).filter(id => loc(id));
    return `
      <button class="rt-btn rt-btn-pri" onclick="RTRotas.iniciarDesenho()">➕ Desenhar trecho</button>
      <div class="rt-dica">Clique no local de partida, depois clique no mapa para marcar as curvas do caminho (seguindo a estrada/trilha da imagem) e por fim clique no local de chegada. <b>Esc</b> cancela, <b>Backspace</b> desfaz o último ponto. Clique numa linha do mapa para editá-la.</div>
      <label class="rt-check"><input type="checkbox" ${rtMostrarRede ? 'checked' : ''} onchange="RTRotas.mostrarRede(this.checked)"> Mostrar a rede no mapa</label>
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
      <div class="rt-sub">Regras de travessia de locais</div>
      <div class="rt-dica">Para lugares com regra própria, ex.: <i>Rush Cave — labirinto: +0,5 a 3 h, requer Flash</i>. Vale quando o local é atravessado no meio da viagem.</div>
      <select id="rtRegraLocal" onchange="RTRotas.carregarRegra(this.value)">${opcoesLocais('')}</select>
      <div id="rtRegraForm"></div>
      ${regras.length ? `<ul class="rt-lista">${regras.map(id => { const g = RT.locais[id]; return `<li><span class="rt-dot" style="background:#6a4c93"></span><div class="rt-li-txt"><b>${esc(nomeDe(id))}</b><small>${g.requisito ? 'requer ' + esc(g.requisito) + ' · ' : ''}+${fmtH(num(g.extra_min))} a ${fmtH(num(g.extra_max))}${g.nota ? ' · ' + esc(g.nota) : ''}</small></div><button onclick="RTRotas.carregarRegra('${esc(id)}', true)" title="Editar">✏️</button></li>`; }).join('')}</ul>` : ''}`;
  }
  function carregarRegra(id, selecionar) {
    if (selecionar && $('rtRegraLocal')) $('rtRegraLocal').value = id;
    const f = $('rtRegraForm'); if (!f) return;
    if (!id) { f.innerHTML = ''; return; }
    const g = RT.locais[id] || {};
    f.innerHTML = `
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
    RT.locais[id] = { extra_min: mn, extra_max: mx, requisito: $('rtRgReq').value, nota: $('rtRgNota').value.trim() };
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
      <div class="rt-dica">Velocidade efetiva em km/h (✕ = proibido). ✈️ Flying Táxi: ${RT_TRANSPORTES.find(t => t.linhaReta).vel} km/h em linha reta. Esses valores são só uma proposta para o teste.</div>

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
  function salvarEscala() { const v = num($('rtEscala').value); if (v > 0) { RT.km_por_px = v / 100; salvar(); atualizarSeViagem(); desenharPainel(); toast('Escala atualizada'); } }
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
    let novos = 0, kms = 0;
    locais().forEach(l => {
      const f = fichas[l.id] || {};
      String(f.rosa_ventos || '').split('\n').forEach(linha => {
        const i = linha.indexOf(':'); if (i < 0) return;
        const viz = porNome[linha.slice(i + 1).trim().toLowerCase()];
        if (!viz || viz === l.id || existe(l.id, viz)) return;
        RT.trechos.push({ id: novoId(), a: l.id, b: viz, pts: [], caminho: 'estrada', mao_unica: false, status: 'aberta', requisito: '', km_manual: 0, nota: '', rascunho: true });
        novos++;
      });
      String(f.rotas || '').split('\n').forEach(linha => {
        const [id, km] = linha.split(':').map(s => (s || '').trim());
        if (!id || !loc(id) || !(num(km) > 0) || id === l.id) return;
        let t = existe(l.id, id);
        if (!t) { t = { id: novoId(), a: l.id, b: id, pts: [], caminho: 'estrada', mao_unica: false, status: 'aberta', requisito: '', km_manual: 0, nota: '', rascunho: true }; RT.trechos.push(t); novos++; }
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
  function limpar() { if (!confirm('Apagar toda a rede de teste deste navegador?')) return; RT = vazio(); rtResultado = null; salvar(); desenharPainel(); }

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
      if (t) { t.pts = d.pts; t.rascunho = false; salvar(); atualizarSeViagem(); editarTrecho(t.id); }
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
          <button class="rt-btn" onclick="RTRotas.inverter('${esc(t.id)}')" title="Troca partida e chegada (útil na mão única)">⇄ Inverter</button>
          <button class="rt-btn rt-btn-del" onclick="RTRotas.apagarTrecho('${esc(t.id)}')">🗑 Excluir</button>
        </div>
      </div></div>`;
    m.classList.add('open');
  }
  function fecharModal() { $('rtModal').classList.remove('open'); }
  function salvarTrecho(id) {
    const t = RT.trechos.find(x => x.id === id); if (!t) return;
    t.caminho = $('rtMdCam').value; t.status = $('rtMdStatus').value; t.requisito = $('rtMdReq').value;
    t.mao_unica = $('rtMdMao').checked; t.km_manual = Math.max(0, num($('rtMdKm').value)); t.nota = $('rtMdNota').value.trim();
    t.rascunho = false;
    salvar(); fecharModal(); atualizarSeViagem(); if (rtAba === 'rede') desenharPainel();
  }
  function apagarTrecho(id) {
    if (!confirm('Excluir este trecho?')) return;
    RT.trechos = RT.trechos.filter(t => t.id !== id); salvar(); fecharModal(); atualizarSeViagem(); desenharPainel();
  }
  function redesenhar(id) { fecharModal(); iniciarDesenho(id); }
  function inverter(id) {
    const t = RT.trechos.find(x => x.id === id); if (!t) return;
    const a = t.a; t.a = t.b; t.b = a; t.pts = (t.pts || []).slice().reverse(); salvar(); editarTrecho(id);
  }
  function atualizarSeViagem() { if (rtAba === 'viagem') atualizarResultado(); else { if (rtOrig && rtDest) htmlResultado(); rtRender(); } }

  // ── Popup do local: conexões da rede + regra de travessia ─────────────────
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
      ${g ? `<div class="rt-pop-regra">⏳ Travessia: +${fmtH(num(g.extra_min))} a ${fmtH(num(g.extra_max))}${g.requisito ? ' · requer <b>' + esc(g.requisito) + '</b>' : ''}${g.nota ? ' · ' + esc(g.nota) : ''}</div>` : ''}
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

  // ── Ligação com o mapa existente ──────────────────────────────────────────
  function iniciar() {
    if (rtIniciado) return;
    rtIniciado = true;
    montarPainel();
    const wrap = $('mapaWrap');
    let down = null;
    wrap.addEventListener('mousedown', e => { down = [e.clientX, e.clientY]; }, true);
    wrap.addEventListener('touchstart', e => { if (e.touches[0]) down = [e.touches[0].clientX, e.touches[0].clientY]; }, { capture: true, passive: true });
    wrap.addEventListener('click', e => {
      const moveu = down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6;
      if (rtDraw) {
        if (moveu || !rtDraw.a || e.target.closest('.mapa-pin,.mapa-controles,#rtPanel,#rtDrawBar,.mapa-filtros')) return;
        const p = pontoDoClique(e.clientX, e.clientY);
        if (p) { rtDraw.pts.push(p); barra(); rtRender(); }
        return;
      }
      const g = e.target.closest && e.target.closest('.rt-trecho.rt-clicavel');
      if (g && !moveu) editarTrecho(g.dataset.id);
    });
    wrap.addEventListener('mousemove', e => {
      if (!rtDraw || !rtDraw.a) return;
      rtDraw.mouse = pontoDoClique(e.clientX, e.clientY); rtRender();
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
    apagarTrecho, redesenhar, inverter, carregarRegra, salvarRegra, apagarRegra, salvarEscala, calibrar,
    gerarRascunho, exportar, copiar, importar, limpar,
    mostrarRede(v) { rtMostrarRede = !!v; rtRender(); },
    setOD(q, v) { if (q === 'o') rtOrig = v; else rtDest = v; atualizarResultado(); },
    trocarOD() { const x = rtOrig; rtOrig = rtDest; rtDest = x; desenharPainel(); rtRender(); },
    setTransp(id) { rtTransp = id; desenharPainel(); rtRender(); },
    toggleReq(q) { if (rtReqs.has(q)) rtReqs.delete(q); else rtReqs.add(q); desenharPainel(); rtRender(); },
    // para testes/depuração no console
    _estado: () => RT, _calcular: calcular,
  };
})();
