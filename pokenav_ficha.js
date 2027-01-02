/* pokenav_ficha.js — Fichas das localidades no PokéNav: abas Sobre | Exploração | Pokémon e a edição delas.
   Junta três fontes, cada uma dona do que é seu:
     map_local_fichas (Supabase, _mapaFichas)  imagem, resumo, descrição, pontos importantes em texto, lista de URLs da galeria, cor
     rede.json (RTRotas)                       mini-locais (nome, tipo, posição, altitude), terreno, conexões; altitude do local (clima)
     data/mapa/atlas.json (api/_atlas.js)      núcleo, características, estações, atividades, legendas e o conteúdo de cada ponto
   Um ponto do Atlas com o id de um mini-local É aquele mini-local: a ficha e o marcador do mapa mostram o mesmo registro.
   Tudo aqui é descritivo: não muda clima, viagem nem encontros. Sem o Atlas (arquivo ausente ou erro), a ficha antiga continua inteira.
   Usado por mapa.html e mapa_rotas.js: window.KPFicha. */
(function () {
  'use strict';
  const API = '/api/ficha-salvar', $ = id => document.getElementById(id);
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nrm = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  // descrições antigas podem ter negrito, itálico e <br>: continuam valendo; o resto do HTML vira texto
  const rico = t => esc(String(t || '').replace(/<br\s*\/?>/gi, '\n')).replace(/&lt;(\/?)(b|i|u|em|strong)&gt;/gi, '<$1$2>');
  const limpo = t => String(t || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const trecho = (t, n) => { t = limpo(t); return t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, '') + '…'; };
  const metros = v => Number(v).toLocaleString('pt-BR');
  const tem = v => v != null && v !== '';
  const novoId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  const ESTACOES = [['primavera', 'Primavera'], ['verao', 'Verão'], ['outono', 'Outono'], ['inverno', 'Inverno']];
  const CATEGORIAS = [['panorama', 'Panorama geral'], ['interno', 'Ambiente interno'], ['ponto', 'Ponto de interesse'], ['natural', 'Paisagem natural'], ['urbana', 'Paisagem urbana'], ['sazonal', 'Variação sazonal'], ['meteorologica', 'Variação meteorológica'], ['temporal', 'Variação temporal']];
  const PERIODOS = [['amanhecer', 'Amanhecer'], ['manha', 'Manhã'], ['tarde', 'Tarde'], ['entardecer', 'Entardecer'], ['noite', 'Noite']];
  const CLIMAS = ['Temperado', 'Tropical', 'Frio', 'Polar', 'Desértico', 'Oceânico', 'Vulcânico', 'Subterrâneo'];
  const BIOMAS = ['Campestre', 'Costeiro', 'Desértico', 'Fluvial', 'Florestal', 'Lacustre', 'Marinho', 'Montanhoso', 'Pantanoso', 'Subterrâneo', 'Tundra', 'Urbano', 'Vulcânico'];
  const rotulo = (lista, k) => (lista.find(x => x[0] === k) || [])[1] || '';
  const condicoes = () => Object.values((window.WeathercastCalc && WeathercastCalc.CONDICOES) || {}).map(c => c.nome);

  // ── Ícones (traço, mesma linguagem dos ícones do PokéNav) ──
  const ICO = {
    nucleo: '<path d="M12 21s-7-5.6-7-11a7 7 0 0 1 14 0c0 5.4-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    altitude: '<path d="M3 20 9.5 8l4 7 2.5-4L21 20z"/><path d="M5 4v5M3 6l2-2 2 2"/>',
    faixa: '<path d="M8 4v16M5 7l3-3 3 3M5 17l3 3 3-3M14 5h6M14 12h4M14 19h6"/>',
    clima: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.500M17.5 17.5 19 19M5 19l1.5-1.500M17.5 6.5 19 5"/>',
    bioma: '<path d="M12 22v-7M12 3l6 8h-3l4 5H5l4-5H6z"/>', biomas: '<path d="M8 21v-5M8 5l4 6h-2l3 5H3l3-5H4zM17 21v-4M17 9l3.5 5H19l2 3h-5"/>',
    acesso: '<path d="M7 21 10 3M17 21 14 3M12 6v2M12 12v2M12 18v2"/>',
    primavera: '<circle cx="12" cy="12" r="2.5"/><path d="M12 9.500C9 7 10 3 12 3s3 4 0 6.500zM14.5 12c2.5-3 6.5-2 6.5 0s-4 3-6.5 0zM12 14.500c3 2.5 2 6.5 0 6.500s-3-4 0-6.500zM9.5 12C7 15 3 14 3 12s4-3 6.5 0z"/>',
    outono: '<path d="M20 4C9 4 4 9 5 17c8 1 14-3 15-13z"/><path d="M4 21 13 11"/>', inverno: '<path d="M12 2v20M3.5 7l17 10M20.5 7l-17 10M9.5 4 12 6.5 14.5 4M9.5 20l2.5-2.5 2.5 2.5"/>',
    trilha: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h7a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h7"/>',
    binoculo: '<circle cx="6.5" cy="16" r="3.5"/><circle cx="17.5" cy="16" r="3.5"/><path d="M10 16h4M4 13.5 6 5h3v8M20 13.5 18 5h-3v8"/>',
    camera: '<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.5"/>',
    peixe: '<path d="M3 12c3-5 10-7 15 0-5 7-12 5-15 0zM18 12l4-4v8z"/><path d="M7.5 11.500h.01"/>',
    trigo: '<path d="M12 22V8M12 8c-2-1.5-2-4 0-6 2 2 2 4.5 0 6zM12 13c-3 0-4.5-1.5-5-4 3 0 4.5 1.5 5 4zM12 13c3 0 4.5-1.5 5-4-3 0-4.5 1.5-5 4zM12 18.500c-3 0-4.5-1.5-5-4 3 0 4.5 1.5 5 4zM12 18.500c3 0 4.5-1.5 5-4-3 0-4.5 1.5-5 4z"/>',
    montanha: '<path d="M2 20 9 6l4.5 8L16 10l6 10z"/>', loja: '<path d="M4 10v10h16V10M3 10l2-6h14l2 6zM9 20v-5h6v5"/>',
    mala: '<path d="M4 8h16v12H4zM9 8V4h6v4M9 8v12M15 8v12"/>', gota: '<path d="M12 3s6.5 7 6.5 11.500a6.5 6.5 0 0 1-13 0C5.5 10 12 3 12 3z"/>',
    onda: '<path d="M2 8c2.5-2 4-2 6.5 0s4 2 6.5 0 4-2 7 0M2 14c2.5-2 4-2 6.5 0s4 2 6.5 0 4-2 7 0M2 20c2.5-2 4-2 6.5 0s4 2 6.5 0 4-2 7 0"/>',
    templo: '<path d="M3 9 12 3l9 6zM5 9v9M10 9v9M14 9v9M19 9v9M3 21h18"/>', frasco: '<path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.5 2h12a1.5 1.5 0 0 0 1.5-2L14 9V3M7.5 15h9"/>',
    musica: '<circle cx="7" cy="18" r="3"/><circle cx="18" cy="16" r="3"/><path d="M10 18V5l11-2v13"/>', livro: '<path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z"/>',
    talher: '<path d="M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21V3c-3 1-4 5-4 9h4"/>', barraca: '<path d="M12 4 2 20h20zM12 11l-5 9M12 11l5 9"/>',
    estrela: '<path d="m12 3 2.7 5.8 6.3.8-4.6 4.4 1.2 6.300L12 17.2 6.4 20.300l1.2-6.300L3 9.600l6.3-.8z"/>',
    voltar: '<path d="M15 5l-7 7 7 7"/>', ir: '<path d="M9 5l7 7-7 7"/>', lapis: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>', mapa: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>', alvo: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/>',
  };
  ICO.verao = ICO.clima; ICO.flor = ICO.primavera;
  const ICONES_ATIV = [['trilha', 'Trilha'], ['binoculo', 'Binóculo'], ['camera', 'Câmera'], ['flor', 'Flor'], ['outono', 'Folha'], ['bioma', 'Árvore'], ['peixe', 'Peixe'], ['trigo', 'Trigo'], ['montanha', 'Montanha'], ['barraca', 'Barraca'], ['loja', 'Loja'], ['talher', 'Talheres'], ['mala', 'Mala'], ['gota', 'Gota'], ['onda', 'Onda'], ['templo', 'Templo'], ['livro', 'Livro'], ['frasco', 'Frasco'], ['musica', 'Música'], ['estrela', 'Estrela']];
  const ic = (n, s) => `<svg class="kpf-ic" viewBox="0 0 24 24" width="${s || 16}" height="${s || 16}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[n] || ICO.estrela}</svg>`;
  const img = u => (typeof kpAsset === 'function' ? kpAsset(u) : u);   // sprites/... vem do repositório de dados

  // ── Atlas (dados) ──
  const VAZIO = { nucleos: [], atividades: [], locais: {}, pontos: {} };
  let ATLAS = null, falhou = false;
  const A = () => ATLAS || VAZIO;
  function aplicar(d) {
    if (!d || typeof d !== 'object' || !d.locais || !d.pontos) return;
    if (ATLAS && ATLAS.atualizado_em && (!d.atualizado_em || d.atualizado_em < ATLAS.atualizado_em)) return;   // resposta guardada em cache, mais velha que a da página
    ATLAS = d; falhou = false;
  }
  async function carregar() {
    try {
      const r = await fetch(API + '?atlas=1', { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      aplicar(await r.json());
    } catch (e) { falhou = !ATLAS; console.warn('[atlas] não carregou:', e); }
    redesenhar();
  }
  async function gravar(corpo) {
    if (!window.KPAdm || !KPAdm.cred) throw new Error('Entre como administração para salvar.');
    const c = await KPAdm.cred('Confirme a senha do seu player para salvar a ficha.');
    if (!c) throw new Error('sem a senha, nada foi salvo');
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ adm_nome: c.n, adm_senha: c.s }, corpo)) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { if (r.status === 401 || r.status === 403) KPAdm.credLimpar(); throw new Error(j.error || 'Erro ' + r.status); }
    aplicar(j.atlas); redesenhar();
  }
  const staff = () => typeof admLogado !== 'undefined' && !!admLogado;
  const RTR = () => window.RTRotas || {};
  const fichaDe = id => (typeof _mapaFichas !== 'undefined' && _mapaFichas[id]) || {};
  const localDe = id => (typeof MAPA_LOCAIS !== 'undefined' && MAPA_LOCAIS.find(l => l.id === id)) || null;
  const dadosDe = id => A().locais[id] || {};
  const nucleoDe = id => A().nucleos.find(n => n.id === dadosDe(id).nucleo) || null;
  const minisDe = id => (RTR().minis ? RTR().minis(id) : []);
  const altitudeDe = id => (RTR().altitudeDe ? RTR().altitudeDe(id) : null);   // a mesma do Weather Cast
  const tipos = () => (RTR().tiposPonto ? RTR().tiposPonto() : [{ id: 'ponto', label: 'Ponto' }]);
  const tipoLabel = t => (tipos().find(x => x.id === t) || tipos()[0]).label;
  const MENOR_MAX = 60;
  const rotulosUsados = () => Object.values(A().pontos).flat().map(p => p.rotulo).concat(Object.values(A().locais).flatMap(d => (d.menores || []).map(m => m.tipo)));
  const icPonto = (t, s) => (RTR().icPonto ? RTR().icPonto(t, s) : ic('nucleo', s));
  const conteudoDe = (local, pid) => (A().pontos[local] || []).find(p => p.id === pid) || null;
  const galeriaDe = f => String(f.galeria || '').split(/[\n,]/).map(s => s.trim()).filter(Boolean);

  // linhas "Nome | descrição" do campo antigo de pontos importantes
  const antigosDe = id => String(fichaDe(id).pontos_turisticos || '').split('\n').map(l => l.trim()).filter(Boolean)
    .map(l => { const [n, ...r] = l.split('|'); return { nome: n.trim(), desc: r.join('|').trim() }; }).filter(x => x.nome);

  // Pontos de uma localidade: mini-locais do mapa + pontos sem posição + linhas antigas, cada lugar uma vez só.
  function pontosDe(local) {
    const antigos = antigosDe(local), usados = new Set(), lista = [];
    const antigoDe = (...nomes) => { const k = nomes.filter(Boolean).map(nrm), i = antigos.findIndex(a => k.includes(nrm(a.nome))); if (i >= 0) usados.add(i); return i >= 0 ? antigos[i] : null; };
    const junta = (q, c, mini) => {
      const a = antigoDe(c && c.antigo, q.nome), base = [a && a.desc, mini && q.desc].filter(Boolean).sort((x, y) => y.length - x.length)[0] || '';
      lista.push({ id: q.id, nome: q.nome, tipo: q.tipo || 'ponto', rotulo: (c && c.rotulo) || '', altitude: q.altitude, mini, conteudo: !!c, resumo: (c && c.resumo) || '', desc: (c && c.desc) || base,
        imagem: (c && c.imagem) || '', galeria: (c && c.galeria) || [], atividades: (c && c.atividades) || [] });
    };
    const minis = minisDe(local), ids = new Set(minis.map(q => q.id));
    minis.forEach(q => junta(q, conteudoDe(local, q.id), true));
    (A().pontos[local] || []).filter(p => !ids.has(p.id)).forEach(p => junta(p, p, false));
    antigos.forEach((a, i) => { if (!usados.has(i)) lista.push({ id: 'antigo:' + i, antigo: true, nome: a.nome, tipo: 'marco', desc: a.desc, resumo: '', imagem: '', galeria: [], atividades: [] }); });
    return lista;
  }
  const achar = (local, pid) => pontosDe(local).find(p => p.id === pid) || null;
  const tipoDe = p => p.rotulo || tipoLabel(p.tipo);   // texto livre; sem ele, o nome da categoria
  const resumoDe = p => p.resumo || trecho(p.desc, 110);
  const temFicha = p => !!(p.desc || p.resumo || p.imagem || p.galeria.length || p.atividades.length);

  // ── Visualização ──
  let aberto = null, pontoAberto = null, estSel = null;   // local na tela, ponto aberto e estação consultada

  const atividadesHtml = ids => {
    const l = (ids || []).map(i => A().atividades.find(a => a.id === i)).filter(Boolean);
    return l.length ? `<ul class="kpf-ativ">${l.map(a => `<li>${ic(a.icone, 15)}<span>${esc(a.nome)}</span></li>`).join('')}</ul>` : '';
  };
  function caracteristicas(id) {
    const d = dadosDe(id), n = nucleoDe(id), alt = altitudeDe(id), biomas = d.biomas || [];
    const faixa = tem(d.alt_min) && tem(d.alt_max) ? metros(d.alt_min) + '–' + metros(d.alt_max) + ' m' : tem(d.alt_min) ? 'A partir de ' + metros(d.alt_min) + ' m' : tem(d.alt_max) ? 'Até ' + metros(d.alt_max) + ' m' : '';
    const acesso = d.acesso && typeof MAPA_LOCAIS !== 'undefined' && MAPA_LOCAIS.find(l => nrm(l.nome) === nrm(d.acesso));
    return [
      ['nucleo', 'Núcleo geográfico', n && esc(n.nome)],
      ['altitude', 'Altitude representativa', tem(alt) && metros(alt) + ' m'],
      ['faixa', 'Faixa de altitude', faixa],
      ['clima', 'Clima predominante', esc(d.clima)],
      ['bioma', 'Bioma primário', esc(d.bioma)],
      ['biomas', biomas.length > 1 ? 'Biomas secundários' : 'Bioma secundário', biomas.map(esc).join(', ')],
      ['acesso', 'Acesso principal', acesso && acesso.id !== id ? `<button type="button" class="kpf-link" onclick="abrirMapaPopup('${esc(acesso.id)}')">${esc(d.acesso)}</button>` : esc(d.acesso)],
    ].filter(x => x[2]);
  }
  const sec = (tit, corpo, extra) => corpo ? `<section class="mapa-ficha-section${extra ? ' ' + extra : ''}"><div class="mapa-ficha-section-titulo">${tit}</div>${corpo}</section>` : '';
  function sazonalHtml(id) {
    const s = dadosDe(id).sazonal || {}, com = ESTACOES.filter(([k]) => s[k]);
    if (!com.length) return '';
    const ativa = RTR().estacaoAtiva ? RTR().estacaoAtiva() : null;
    const k = com.some(x => x[0] === estSel) ? estSel : com.some(x => x[0] === ativa) ? ativa : com[0][0], e = s[k];
    return sec('Sazonalidade', `<div class="kpf-est" role="tablist">${com.map(([v, l]) => `<button type="button" role="tab" aria-selected="${v === k}" class="${v === k ? 'on' : ''}" onclick="KPFicha.estacao('${v}')"${v === ativa ? ' title="Estação atual em Nendo"' : ''}>${ic(v, 14)}<span>${l}</span>${v === ativa ? '<i aria-label="estação atual"></i>' : ''}</button>`).join('')}</div>
      <div class="kpf-est-corpo">${e.imagem ? `<img src="${esc(img(e.imagem))}" alt="${esc(rotulo(ESTACOES, k))}" loading="lazy" onclick="KPFicha.ampliar('est')">` : ''}${e.titulo ? `<b>${esc(e.titulo)}</b>` : ''}${e.texto ? `<div class="mapa-ficha-desc">${rico(e.texto)}</div>` : ''}</div>`);
  }
  const mini_ = (u, tipo) => u ? `<img src="${esc(img(u))}" alt="" loading="lazy">` : `<span>${icPonto(tipo, 22)}</span>`;
  function pontosHtml(id) {
    const l = pontosDe(id); if (!l.length) return '';
    return sec('Pontos de interesse', `<ul class="kpf-pontos">${l.map((p, i) => {
      const abre = !p.antigo || p.desc, r = resumoDe(p);
      return `<li><button type="button" ${abre ? `onclick="KPFicha.ponto(${i})"` : 'disabled'}><div class="kpf-mini">${mini_(p.imagem, p.tipo)}</div>
        <div class="kpf-pt"><b>${esc(p.nome)}</b>${p.antigo ? '' : `<small>${esc(tipoDe(p))}</small>`}${r ? `<p>${esc(r)}</p>` : ''}</div>${abre ? ic('ir', 16) : ''}</button></li>`;
    }).join('')}</ul>`);
  }
  // pontos menores: só texto, sem ficha nem marcador
  const menoresHtml = id => sec('Outros lugares', (l => l.length ? `<ul class="kpf-menores">${l.map(m => `<li><b>${esc(m.nome)}</b>${m.tipo ? `<small>${esc(m.tipo)}</small>` : ''}${m.texto ? `<p>${esc(m.texto)}</p>` : ''}</li>`).join('')}</ul>` : '')(dadosDe(id).menores || []));
  const legendaTags = m => [rotulo(CATEGORIAS, m.categoria), rotulo(ESTACOES, m.estacao), rotulo(PERIODOS, m.periodo), m.condicao].filter(Boolean);
  function pontoHtml(local, p) {
    const l = localDe(local) || {};
    return `<button type="button" class="kpf-volta" onclick="KPFicha.voltar()">${ic('voltar', 15)}Pontos de interesse</button>
      ${p.imagem ? `<img class="kpf-capa" src="${esc(img(p.imagem))}" alt="${esc(p.nome)}" onclick="KPFicha.ampliar('ponto', 0)">` : ''}
      <h3 class="kpf-h">${esc(p.nome)}</h3>
      <div class="kpf-sub">${p.antigo ? '' : `<span>${icPonto(p.tipo, 13)}${esc(tipoDe(p))}</span>`}<span>${ic('nucleo', 13)}${esc(l.nome || local)}</span>${tem(p.altitude) ? `<span>${ic('altitude', 13)}${metros(p.altitude)} m</span>` : ''}</div>
      ${p.mini ? `<div class="kpf-acoes"><button type="button" onclick="KPFicha.verNoMapa()">${ic('mapa', 15)}Ver no mapa</button><button type="button" onclick="KPFicha.irAoPonto()">${ic('alvo', 15)}Ir até este ponto</button></div>` : ''}
      ${p.resumo ? `<div class="mapa-ficha-resumo">${esc(p.resumo)}</div>` : ''}
      ${p.desc ? `<div class="mapa-ficha-desc kpf-esp">${rico(p.desc)}</div>` : ''}
      ${sec('Características e atividades', atividadesHtml(p.atividades), 'kpf-esp')}
      ${sec('Galeria', p.galeria.length ? `<div class="kpf-grade">${p.galeria.map((g, i) => `<figure><img src="${esc(img(g.url))}" alt="${esc(g.titulo || p.nome)}" loading="lazy" onclick="KPFicha.ampliar('ponto', ${i + (p.imagem ? 1 : 0)})">${g.titulo ? `<figcaption>${esc(g.titulo)}</figcaption>` : ''}</figure>`).join('')}</div>` : '', 'kpf-esp')}
      ${staff() ? `<button type="button" class="mapa-popup-clima-ed kpf-ed" onclick="KPFicha.editarPonto('${esc(local)}','${esc(p.id)}')">${p.antigo ? 'Completar a ficha deste ponto' : 'Editar a ficha deste ponto'}</button>` : ''}`;
  }
  function desenharExploracao() {
    const box = $('kpfExploracao'), resto = $('kpfExpResto'); if (!box || !aberto) return;
    const p = pontoAberto && achar(aberto, pontoAberto);
    if (!p) pontoAberto = null;
    box.innerHTML = p ? pontoHtml(aberto, p) : pontosHtml(aberto) + menoresHtml(aberto) + sec('Características e atividades', atividadesHtml(dadosDe(aberto).atividades));
    if (resto) resto.style.display = p ? 'none' : '';
  }
  // parte da aba Sobre que vem do Atlas; devolve se há algo para mostrar
  function desenharSobre() {
    if (!aberto) return false;
    const n = nucleoDe(aberto), chip = $('mapaPopupNucleo'), c = caracteristicas(aberto);
    if (chip) { chip.style.display = n ? '' : 'none'; chip.innerHTML = n ? ic('nucleo', 13) + esc(n.nome) : ''; chip.title = n ? n.descricao || 'Núcleo geográfico' : ''; }
    const car = sec('Características geográficas', c.length ? `<dl class="kpf-carac">${c.map(([i, l, v]) => `<div>${ic(i, 17)}<div><dt>${l}</dt><dd>${v}</dd></div></div>`).join('')}</dl>` : ''), saz = sazonalHtml(aberto);
    if ($('kpfCarac')) $('kpfCarac').innerHTML = car;
    if ($('kpfSazonal')) $('kpfSazonal').innerHTML = saz;
    legendaGaleria();
    return !!(car || saz);
  }
  function legendaGaleria() {
    const el = $('mapaGaleriaLegenda'); if (!el || !aberto) return;
    const u = typeof _mapaGaleriaUrls !== 'undefined' ? _mapaGaleriaUrls[_mapaGaleriaIdx] : '', m = (dadosDe(aberto).galeria || {})[u] || {}, tags = legendaTags(m);
    const p = m.ponto && achar(aberto, m.ponto);
    el.innerHTML = (m.titulo ? `<b>${esc(m.titulo)}</b>` : '') + (tags.length ? `<small>${tags.map(esc).join(' · ')}</small>` : '') + (p ? `<button type="button" class="kpf-link" onclick="KPFicha.abrirPonto('${esc(aberto)}','${esc(p.id)}')">${esc(p.nome)}</button>` : '');
    el.style.display = el.innerHTML ? '' : 'none';
  }
  function render(id) { if (id !== aberto) { estSel = null; } aberto = id; pontoAberto = null; desenharExploracao(); return desenharSobre(); }
  // o Atlas chegou ou foi salvo com a ficha aberta
  function redesenhar() {
    const ov = $('mapaPopupOverlay');
    if (!aberto || !ov || !ov.classList.contains('open')) return;
    if (desenharSobre() && $('mapaPopupVazio')) $('mapaPopupVazio').style.display = 'none';
    desenharExploracao();
  }
  function rolarAbas() { const pop = $('mapaPopup'), ab = $('mapaPopupAbas'); if (pop && ab) pop.scrollTop = Math.min(pop.scrollTop, $('mapaPopupCab').offsetHeight); }
  function mostrarPonto(pid) { pontoAberto = pid; desenharExploracao(); rolarAbas(); }
  function abrirPonto(local, pid) {
    if (aberto !== local || !$('mapaPopupOverlay').classList.contains('open')) abrirMapaPopup(local);
    if (aberto !== local) return;
    mapaPopupAba('exp'); mostrarPonto(pid);
  }
  function ampliar(de, i) {
    if (de === 'est') { const s = dadosDe(aberto).sazonal || {}, e = Object.values(s).filter(x => x.imagem), on = document.querySelector('#kpfSazonal .kpf-est-corpo img'); return abrirLightbox(on.getAttribute('src'), e.map(x => img(x.imagem)), e.map(x => x.titulo || '')); }
    const p = achar(aberto, pontoAberto); if (!p) return;
    const g = (p.imagem ? [{ url: p.imagem, titulo: p.nome }] : []).concat(p.galeria);
    abrirLightbox(img(g[i].url), g.map(x => img(x.url)), g.map(x => [x.titulo, ...legendaTags(x)].filter(Boolean).join(' · ')), i);
  }
  const legendasDe = (local, urls) => urls.map(u => { const m = (dadosDe(local).galeria || {})[u] || {}; return [m.titulo, ...legendaTags(m)].filter(Boolean).join(' · '); });

  // ── Edição: campos reutilizados ──
  const opts = (lista, v, vazio) => `<option value="">${vazio || '—'}</option>` + lista.map(([k, l]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const campo = (rot, html, dica) => `<div class="field"><label>${rot}</label>${html}${dica ? `<div class="kpf-dica">${dica}</div>` : ''}</div>`;
  const datalist = (id, base, usados) => { const v = new Map(); base.concat(usados).filter(Boolean).forEach(x => { if (!v.has(nrm(x))) v.set(nrm(x), x); }); return `<datalist id="${id}">${[...v.values()].sort((a, b) => a.localeCompare(b, 'pt-BR')).map(x => `<option value="${esc(x)}">`).join('')}</datalist>`; };
  const ativEditor = sel => `<div class="kpf-marcas">${A().atividades.map(a => `<label><input type="checkbox" data-ativ="${esc(a.id)}"${(sel || []).includes(a.id) ? ' checked' : ''}>${ic(a.icone, 15)}<span>${esc(a.nome)}</span></label>`).join('') || '<div class="kpf-dica">O catálogo está vazio.</div>'}</div>`;
  const lerAtiv = el => [...el.querySelectorAll('[data-ativ]:checked')].map(i => i.dataset.ativ);
  // Lista de URLs (textarea) + uma linha de dados opcionais por imagem. meta = { url: {...} } alterado no lugar.
  function galeriaEditor(box, area, meta, pontos) {
    const desenhar = () => {
      const urls = [...new Set(galeriaDe({ galeria: area.value }))];
      box.innerHTML = urls.map((u, i) => {
        const m = meta[u] || {};
        return `<div class="kpf-gal" data-i="${i}"><img src="${esc(img(u))}" alt="" loading="lazy"><div><input type="text" data-m="titulo" value="${esc(m.titulo || '')}" placeholder="Título ou legenda" maxlength="200" aria-label="Legenda">
          <details${Object.keys(m).some(k => k !== 'titulo' && m[k]) ? ' open' : ''}><summary>Mais dados da imagem</summary><div class="kpf-g2">
          <select data-m="categoria" aria-label="Categoria">${opts(CATEGORIAS, m.categoria, 'Categoria')}</select><select data-m="estacao" aria-label="Estação">${opts(ESTACOES, m.estacao, 'Estação')}</select>
          <select data-m="periodo" aria-label="Período do dia">${opts(PERIODOS, m.periodo, 'Período do dia')}</select><select data-m="condicao" aria-label="Clima representado">${opts(condicoes().map(c => [c, c]), m.condicao, 'Clima representado')}</select>
          ${pontos && pontos.length ? `<select data-m="ponto" aria-label="Ponto de interesse">${opts(pontos.map(p => [p.id, p.nome]), m.ponto, 'Ponto de interesse')}</select>` : ''}</div></details></div></div>`;
      }).join('');
      box.querySelectorAll('[data-m]').forEach(el => { el.oninput = el.onchange = () => { const u = urls[el.closest('.kpf-gal').dataset.i]; (meta[u] = meta[u] || {})[el.dataset.m] = el.value.trim(); }; });
    };
    area.oninput = desenhar; desenhar();
  }
  const metaLimpa = (meta, urls) => { const o = {}; urls.forEach(u => { const m = Object.fromEntries(Object.entries(meta[u] || {}).filter(([, v]) => v)); if (Object.keys(m).length) o[u] = m; }); return o; };
  const copia = o => JSON.parse(JSON.stringify(o || {}));

  // ── Edição da localidade (seções novas do modal "Ficha") ──
  let ed = null;   // { id, rev, antes, meta }
  function secao(k) {
    document.querySelectorAll('#kpfSecoes button').forEach(b => b.classList.toggle('on', b.dataset.sec === k));
    document.querySelectorAll('#mapaAdmForm .kpf-sec').forEach(s => { s.style.display = s.dataset.sec === k ? '' : 'none'; });
  }
  function preencherEditor(id) {
    const d = dadosDe(id), alt = altitudeDe(id), todos = Object.values(A().locais), usados = k => todos.flatMap(x => x[k] || []);
    const s = d.sazonal || {};
    $('kpfEdGeo').innerHTML = (falhou ? '<div class="kpf-aviso">Os dados do Atlas não carregaram. Recarregue a página antes de editar esta parte.</div>' : '') +
      campo('Núcleo geográfico', `<select id="kpfNucleo">${opts(A().nucleos.map(n => [n.id, n.nome]), d.nucleo, 'Sem núcleo')}</select>`) +
      campo('Altitude representativa', `<div class="kpf-fixo"><b>${tem(alt) ? metros(alt) + ' m' : 'Não definida'}</b><button type="button" class="btn btn-sm" onclick="KPFicha.editarClima()">Mudar no clima do local</button></div>`, 'É a mesma altitude usada pelo Weather Cast.') +
      `<div class="kpf-g2">${campo('Faixa de altitude: mínima (m)', `<input type="number" onwheel="this.blur()" id="kpfAltMin" value="${esc(d.alt_min)}" placeholder="Ex.: 80">`)}${campo('Máxima (m)', `<input type="number" onwheel="this.blur()" id="kpfAltMax" value="${esc(d.alt_max)}" placeholder="Ex.: 1100">`)}</div>
      <div class="kpf-g2">${campo('Clima predominante', `<input id="kpfClima" list="kpfLClima" maxlength="60" value="${esc(d.clima)}" placeholder="Ex.: Temperado">`)}${campo('Bioma primário (opcional)', `<input id="kpfBioma" list="kpfLBioma" maxlength="60" value="${esc(d.bioma)}" placeholder="Ex.: Florestal">`)}</div>` +
      campo('Biomas secundários (opcional)', `<input id="kpfBiomas" value="${esc((d.biomas || []).join(', '))}" placeholder="Ex.: Montanhoso, Fluvial">`, 'Separe por vírgula. Campos de bioma vazios não aparecem na ficha.') +
      campo('Acesso principal', `<input id="kpfAcesso" list="kpfLLocais" maxlength="120" value="${esc(d.acesso)}" placeholder="Ex.: Rota 20">`, 'Com o nome exato de um local, vira um atalho para a ficha dele.') +
      datalist('kpfLClima', CLIMAS, usados('clima')) + datalist('kpfLBioma', BIOMAS, usados('bioma').concat(usados('biomas'))) + datalist('kpfLLocais', [], (typeof MAPA_LOCAIS !== 'undefined' ? MAPA_LOCAIS : []).map(l => l.nome));
    $('kpfEdEst').innerHTML = '<div class="kpf-dica">Preencha só as estações que já têm conteúdo. As outras não aparecem na ficha.</div>' + ESTACOES.map(([k, l]) => { const e = s[k] || {};
      return `<fieldset class="kpf-campos" data-est="${k}"><legend>${ic(k, 15)}${l}</legend>${campo('Título (opcional)', `<input data-e="titulo" maxlength="120" value="${esc(e.titulo)}">`)}${campo('Descrição', `<textarea data-e="texto" rows="3">${esc(e.texto)}</textarea>`)}${campo('Imagem (URL, opcional)', `<input data-e="imagem" value="${esc(e.imagem)}" placeholder="https://...">`)}</fieldset>`; }).join('');
    $('kpfEdAtiv').innerHTML = '<div class="kpf-dica">São sugestões de interpretação: não liberam encontros, itens nem acessos. Para criar ou renomear, use a aba Atividades do painel.</div>' + ativEditor(d.atividades);
    $('kpfEdMenores').innerHTML = datalist('kpfLTipos', [], rotulosUsados());
    (d.menores || []).forEach(m => linhaMenor(m));
    galeriaEditor($('kpfEdGaleria'), $('mapaFichaGaleria'), ed.meta, pontosDe(id).filter(p => !p.antigo));
  }
  function linhaMenor(m) {
    const box = $('kpfEdMenores'), el = document.createElement('div'); el.className = 'kpf-menor';
    el.innerHTML = `<div class="kpf-g2"><input data-n="nome" maxlength="80" value="${esc(m.nome)}" placeholder="Nome" aria-label="Nome"><input data-n="tipo" list="kpfLTipos" maxlength="40" value="${esc(m.tipo)}" placeholder="Tipo (opcional). Ex.: Praça" aria-label="Tipo"></div>
      <textarea data-n="texto" rows="2" maxlength="300" placeholder="Uma frase sobre o lugar (opcional)" aria-label="Descrição curta">${esc(m.texto)}</textarea>
      <div class="kpf-pe"><span></span><button type="button" class="btn btn-sm" data-sobe aria-label="Subir">↑</button><button type="button" class="btn btn-sm" data-tira>Excluir</button></div>`;
    el.querySelector('[data-sobe]').onclick = () => { const a = el.previousElementSibling; if (a && a.classList.contains('kpf-menor')) box.insertBefore(el, a); };
    el.querySelector('[data-tira]').onclick = () => el.remove();
    box.appendChild(el); return el;
  }
  const lerMenores = () => [...document.querySelectorAll('#kpfEdMenores .kpf-menor')].map(el => { const m = {}; el.querySelectorAll('[data-n]').forEach(i => { if (i.value.trim()) m[i.dataset.n] = i.value.trim(); }); return m; }).filter(m => Object.keys(m).length);
  function desenharPontosEd() {
    const el = $('kpfEdPontos'); if (!el || !ed) return;
    el.innerHTML = pontosDe(ed.id).map(p => `<div class="kpf-edp"><div class="kpf-mini">${mini_(p.imagem, p.tipo)}</div><div><b>${esc(p.nome)}</b><small>${p.antigo ? 'Só texto, da lista abaixo' : esc(tipoDe(p)) + (p.mini ? ' · no mapa' : ' · sem posição no mapa')}</small></div>
      <button type="button" class="btn btn-sm" onclick="KPFicha.editarPonto('${esc(ed.id)}','${esc(p.id)}')">${p.antigo ? 'Completar' : 'Editar'}</button></div>`).join('') || '<div class="kpf-dica">Nenhum ponto de interesse ainda.</div>';
  }
  function lerEditor() {
    const v = id => $(id).value.trim(), sazonal = {};
    document.querySelectorAll('#kpfEdEst [data-est]').forEach(f => { const e = {}; f.querySelectorAll('[data-e]').forEach(i => { if (i.value.trim()) e[i.dataset.e] = i.value.trim(); }); if (Object.keys(e).length) sazonal[f.dataset.est] = e; });
    const inteiro = id => (v(id) === '' ? null : Number(v(id)));
    return { nucleo: v('kpfNucleo'), alt_min: inteiro('kpfAltMin'), alt_max: inteiro('kpfAltMax'), clima: v('kpfClima'), bioma: v('kpfBioma'), biomas: v('kpfBiomas').split(',').map(x => x.trim()).filter(Boolean),
      acesso: v('kpfAcesso'), atividades: lerAtiv($('kpfEdAtiv')), sazonal, menores: lerMenores(), galeria: metaLimpa(ed.meta, galeriaDe({ galeria: $('mapaFichaGaleria').value })) };
  }
  function abrirEditor(id) {
    const abre = () => { ed = { id, rev: dadosDe(id).rev || null, meta: copia(dadosDe(id).galeria), ok: !!ATLAS }; preencherEditor(id); ed.antes = JSON.stringify(lerEditor()); desenharPontosEd(); };
    abre(); secao('geral');
    // confere se alguém salvou enquanto a página estava aberta; só refaz o formulário se ninguém digitou nada nele
    const meu = ed;
    carregar().then(() => { if (ed === meu && (dadosDe(id).rev || null) !== ed.rev && JSON.stringify(lerEditor()) === ed.antes || ed === meu && !ed.ok && ATLAS) abre(); });
  }
  // conferido antes de gravar qualquer parte; devolve o aviso ou ''
  function validarEditor() {
    if (!ed) return '';
    const d = lerEditor();
    if (tem(d.alt_min) && tem(d.alt_max) && d.alt_min > d.alt_max) { secao('geo'); return 'Na faixa de altitude, a mínima é maior que a máxima.'; }
    if (d.menores.some(m => !m.nome)) { secao('pontos'); return 'Há um ponto menor sem nome. Dê um nome a ele ou exclua a linha.'; }
    const est = Object.entries(d.sazonal).find(([, e]) => e.imagem && !/^(https?:\/\/|\/?sprites\/)/i.test(e.imagem));
    if (est) { secao('est'); return 'A imagem de ' + rotulo(ESTACOES, est[0]) + ' precisa ser um link que comece com https://'; }
    return '';
  }
  let salvando = null;
  const mudouEditor = () => !!ed && JSON.stringify(lerEditor()) !== ed.antes;
  function salvarEditor() {
    if (!ed || !mudouEditor()) return Promise.resolve(false);
    if (salvando) return salvando;
    if (!ATLAS) return Promise.reject(new Error('os dados do Atlas não carregaram; recarregue a página'));
    const d = lerEditor(), meu = ed;
    salvando = gravar({ action: 'atlas_local', id: ed.id, dados: d, rev: ed.rev }).then(() => { meu.rev = dadosDe(meu.id).rev || null; meu.antes = JSON.stringify(d); return true; }).finally(() => { salvando = null; });
    return salvando;
  }

  // ── Edição de um ponto de interesse ──
  function fecharPonto() { const o = $('kpfModal'); if (o) o.remove(); }
  function editarPonto(local, pid) {
    if (!staff()) return;
    if (!ATLAS) { alert('Os dados do Atlas não carregaram. Recarregue a página antes de editar.'); return; }
    const p = pid ? achar(local, pid) : null, mini = !!(p && p.mini), c = pid ? conteudoDe(local, pid) : null;
    const novo = !p || p.antigo, id = novo ? novoId('p') : p.id, antigo = p && p.antigo ? p.nome : (c && c.antigo) || '';
    const meta = {}; ((c && c.galeria) || []).forEach(g => { const { url, ...m } = g; meta[url] = m; });
    fecharPonto();
    const ov = document.createElement('div'); ov.id = 'kpfModal'; ov.className = 'mapa-ficha-modal-overlay open'; ov.style.zIndex = 9300;
    ov.innerHTML = `<div class="mapa-ficha-modal"><div class="mapa-ficha-modal-header"><div class="mapa-ficha-modal-titulo">${p ? esc(p.nome) : 'Novo ponto de interesse'}</div><button class="mapa-ficha-modal-close" data-x aria-label="Fechar">×</button></div>
      <div class="mapa-ficha-modal-body kpf-form">
      ${mini ? `<div class="kpf-fixo"><div><b>${icPonto(p.tipo, 14)} ${esc(tipoLabel(p.tipo))}${tem(p.altitude) ? ' · ' + metros(p.altitude) + ' m' : ''}</b><small>Nome, ícone, altitude e posição vêm do marcador no mapa.</small></div><button type="button" class="btn btn-sm" data-marcador>Editar marcador</button></div>`
        : campo('Nome', `<input data-p="nome" maxlength="80" value="${esc(p ? p.nome : '')}">`) + `<div class="kpf-g2">${campo('Ícone', `<select data-p="tipo">${tipos().map(t => `<option value="${esc(t.id)}"${t.id === (p ? p.tipo : 'ponto') ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}</select>`)}${campo('Altitude (m, opcional)', `<input type="number" onwheel="this.blur()" data-p="altitude" value="${esc(p ? p.altitude : '')}">`)}</div>`}
      ${campo('Tipo (texto livre)', `<input data-p="rotulo" list="kpfLTiposP" maxlength="40" value="${esc((c && c.rotulo) || '')}" placeholder="Ex.: Praia, Templo, Distrito">${datalist('kpfLTiposP', [], rotulosUsados())}`, 'É o texto que aparece abaixo do nome. Vazio, aparece o nome do ícone escolhido.')}
      ${campo('Resumo curto (opcional)', `<textarea data-p="resumo" rows="2" maxlength="300">${esc((c && c.resumo) || '')}</textarea>`, 'Aparece na lista e no marcador do mapa. Sem ele, aparece o começo da descrição.')}
      ${campo('Descrição completa', `<textarea data-p="desc" rows="6">${esc(p ? p.desc : '')}</textarea>`)}
      ${campo('Imagem principal (URL, opcional)', `<input data-p="imagem" value="${esc((c && c.imagem) || '')}" placeholder="https://...">`)}
      ${campo('Galeria (uma URL por linha)', `<textarea data-p="galeria" rows="2" placeholder="https://...">${esc(((c && c.galeria) || []).map(g => g.url).join('\n'))}</textarea>`)}<div data-gal></div>
      <div class="field"><label>Características e atividades</label>${ativEditor(c && c.atividades)}</div>
      ${antigosDe(local).length ? campo('Equivale a este ponto da lista em texto', `<select data-p="antigo">${opts(antigosDe(local).map(a => [a.nome, a.nome]), (antigosDe(local).find(a => nrm(a.nome) === nrm(antigo || (p && p.nome))) || {}).nome, 'Nenhum')}</select>`, 'Evita que o mesmo lugar apareça duas vezes. O texto original continua guardado.') : ''}
      <div class="kpf-pe">${c ? '<button type="button" class="btn kpf-del" data-del>Excluir ficha</button>' : ''}<span></span><button type="button" class="btn" data-x>Cancelar</button><button type="button" class="btn btn-primary" data-ok>Salvar</button></div><div class="fb fb-err" data-erro></div></div></div>`;
    document.body.appendChild(ov);
    const q = k => ov.querySelector(`[data-p="${k}"]`), er = ov.querySelector('[data-erro]'), falha = e => { er.textContent = 'Não foi salvo: ' + e.message; er.style.display = 'block'; };
    galeriaEditor(ov.querySelector('[data-gal]'), q('galeria'), meta);
    ov.querySelectorAll('[data-x]').forEach(b => { b.onclick = fecharPonto; });
    const mk = ov.querySelector('[data-marcador]');
    if (mk) mk.onclick = () => { fecharPonto(); fecharTudo(); RTR().editarMini(pid); };
    const depois = () => { fecharPonto(); desenharPontosEd(); if (RTR().redesenharMinis) RTR().redesenharMinis(); };
    ov.querySelector('[data-ok]').onclick = async function () {
      const nome = mini ? p.nome : q('nome').value.trim(); if (!nome) return falha(new Error('dê um nome ao ponto.'));
      const urls = [...new Set(galeriaDe({ galeria: q('galeria').value }))], m = metaLimpa(meta, urls);
      const alt = mini ? null : q('altitude').value;
      const ponto = { id, nome, tipo: mini ? p.tipo : q('tipo').value, rotulo: q('rotulo').value, altitude: alt === '' ? null : alt, resumo: q('resumo').value, desc: q('desc').value, imagem: q('imagem').value, galeria: urls.map(u => Object.assign({ url: u }, m[u])), atividades: lerAtiv(ov), antigo: q('antigo') ? q('antigo').value : antigo };
      this.disabled = true; er.style.display = 'none';
      try { await gravar({ action: 'atlas_ponto', local, ponto, rev: (c && c.rev) || null }); if (pontoAberto === pid && novo) pontoAberto = id; redesenhar(); depois(); } catch (e) { falha(e); this.disabled = false; }
    };
    const del = ov.querySelector('[data-del]');
    if (del) del.onclick = async () => {
      if (del.dataset.ok !== '1') { del.dataset.ok = '1'; del.textContent = mini ? 'Confirmar: excluir textos e imagens' : 'Confirmar exclusão'; return; }
      del.disabled = true;
      try { await gravar({ action: 'atlas_ponto_apagar', local, id: c.id }); depois(); } catch (e) { falha(e); del.disabled = false; }
    };
  }
  function fecharTudo() {
    const m = $('mapaFichaModalOverlay'); if (m) m.classList.remove('open');
    document.body.style.overflow = '';
    if ($('mapaPopupOverlay').classList.contains('open')) fecharMapaPopup();
    const pn = $("adm-shell-wrap"); if (pn && pn.style.display !== "none" && typeof admTrocarAba === "function") admTrocarAba("mapa");
  }

  // ── Núcleos e atividades (abas do painel) ──
  const cat = {};
  function catalogo(tipo, el) {
    if (!ATLAS) { el.innerHTML = `<div class="kpf-dica">${falhou ? 'Não foi possível carregar o Atlas. Recarregue a página.' : 'Carregando…'}</div>`; if (!falhou) setTimeout(() => catalogo(tipo, el), 500); return; }
    cat[tipo] = { el, lista: copia(A()[tipo]), base: A()[tipo].map(x => x.id) };
    desenharCatalogo(tipo);
  }
  function desenharCatalogo(tipo, msg) {
    const { el, lista } = cat[tipo], nuc = tipo === 'nucleos';
    const uso = x => nuc ? Object.values(A().locais).filter(d => d.nucleo === x.id).length : Object.values(A().locais).concat(Object.values(A().pontos).flat()).filter(d => (d.atividades || []).includes(x.id)).length;
    el.innerHTML = `<div class="kpf-dica">${nuc ? 'Regiões do Atlas usadas para organizar as localidades. Não mudam clima, territórios nem viagens. Renomear aqui atualiza todas as fichas.' : 'Atividades que podem ser marcadas nas localidades e nos pontos de interesse. São só descritivas. Renomear aqui atualiza todas as fichas.'}</div>
      ${lista.map((x, i) => `<div class="kpf-cat" data-i="${i}">${nuc ? `<span class="kpf-num">${i + 1}</span>` : ic(x.icone, 20)}<div class="kpf-g2"><input data-c="nome" maxlength="80" value="${esc(x.nome)}" placeholder="Nome" aria-label="Nome">${nuc ? `<input data-c="descricao" maxlength="1000" value="${esc(x.descricao || '')}" placeholder="Descrição (opcional)" aria-label="Descrição">` : `<select data-c="icone" aria-label="Ícone">${ICONES_ATIV.map(([k, l]) => `<option value="${k}"${k === x.icone ? ' selected' : ''}>${l}</option>`).join('')}</select>`}</div>
        <small>${uso(x)} ficha${uso(x) === 1 ? '' : 's'}</small><button type="button" class="btn btn-sm" data-sobe ${i ? '' : 'disabled'} aria-label="Subir">↑</button><button type="button" class="btn btn-sm" data-tira ${uso(x) ? 'disabled title="Em uso: tire das fichas antes de excluir"' : ''}>Excluir</button></div>`).join('')}
      <div class="kpf-pe"><button type="button" class="btn" data-mais>+ ${nuc ? 'Novo núcleo' : 'Nova atividade'}</button><span></span><button type="button" class="btn btn-primary" data-ok>Salvar lista</button></div><div class="fb ${msg && msg.ok ? 'fb-ok' : 'fb-err'}" style="display:${msg ? 'block' : 'none'}">${msg ? esc(msg.t) : ''}</div>`;
    el.querySelectorAll('.kpf-cat').forEach(r => {
      const i = +r.dataset.i;
      r.querySelectorAll('[data-c]').forEach(f => { f.onchange = f.oninput = () => { lista[i][f.dataset.c] = f.value; if (f.tagName === 'SELECT') desenharCatalogo(tipo); }; });
      r.querySelector('[data-sobe]').onclick = () => { lista.splice(i - 1, 0, lista.splice(i, 1)[0]); desenharCatalogo(tipo); };
      r.querySelector('[data-tira]').onclick = () => { lista.splice(i, 1); desenharCatalogo(tipo); };
    });
    el.querySelector('[data-mais]').onclick = () => { lista.push(nuc ? { id: novoId('n'), nome: '', descricao: '' } : { id: novoId('a'), nome: '', icone: 'estrela' }); desenharCatalogo(tipo); const n = el.querySelectorAll('[data-c="nome"]'); n[n.length - 1].focus(); };
    el.querySelector('[data-ok]').onclick = async function () {
      this.disabled = true;
      try { await gravar({ action: 'atlas_catalogo', tipo, lista, base: cat[tipo].base }); catalogo(tipo, el); desenharCatalogo(tipo, { ok: true, t: '✓ Lista salva!' }); } catch (e) { desenharCatalogo(tipo, { t: 'Não foi salvo: ' + e.message }); }
    };
  }

  const CSS = `
  .kpf-ic{flex-shrink:0;display:block}
  .mapa-popup-nucleo{display:inline-flex;align-items:center;gap:4px;font:600 11.5px var(--font-body);color:var(--muted);flex-basis:100%}
  .kpf-carac{display:grid;grid-template-columns:1fr 1fr;gap:1px;margin:0;background:var(--border);border:1px solid var(--border);border-radius:10px;overflow:hidden}
  .kpf-carac>div{display:flex;gap:9px;align-items:flex-start;padding:9px 11px;background:var(--surface);color:var(--brand-mid)}
  .kpf-carac>div:last-child:nth-child(odd){grid-column:1/-1}
  .kpf-carac dt{font-size:11px;color:var(--muted);line-height:1.3}.kpf-carac dd{margin:1px 0 0;font-size:13px;font-weight:700;color:var(--text);line-height:1.35;overflow-wrap:anywhere}
  @media(max-width:340px){.kpf-carac{grid-template-columns:1fr}}
  .kpf-link{border:0;background:none;padding:0;font:inherit;color:var(--brand-mid);text-decoration:underline;text-underline-offset:2px;cursor:pointer;text-align:left}
  .kpf-est{display:flex;gap:3px;padding:3px;border-radius:10px;background:var(--surface2)}
  .kpf-est button{flex:1;min-width:0;display:flex;align-items:center;justify-content:center;gap:5px;border:0;border-radius:8px;background:none;padding:8px 4px;font:600 12px var(--font-body);color:var(--muted);cursor:pointer;position:relative}
  .kpf-est button.on{background:var(--surface);color:var(--brand);box-shadow:0 1px 4px rgba(15,23,42,.14)}
  .kpf-est i{width:5px;height:5px;border-radius:50%;background:#e8a020;flex-shrink:0}
  @media(max-width:400px){.kpf-est .kpf-ic{display:none}}
  .kpf-est-corpo{margin-top:10px}.kpf-est-corpo>b{display:block;font-size:14px;color:var(--text);margin-bottom:3px}
  .kpf-est-corpo img,.kpf-capa{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:10px;margin-bottom:10px;cursor:pointer}
  .kpf-gleg{margin-top:7px;font-size:12.5px;color:var(--text);text-align:center;line-height:1.4}.kpf-gleg b{font-weight:600;display:block}.kpf-gleg small{color:var(--muted);font-size:11.5px;display:block}
  .kpf-pontos,.kpf-ativ{list-style:none;margin:0;padding:0}
  .kpf-pontos{display:flex;flex-direction:column;gap:2px;margin:0 -8px}
  .kpf-pontos button{display:flex;align-items:center;gap:12px;width:100%;padding:7px 8px;border:0;border-radius:10px;background:none;text-align:left;font-family:var(--font-body);color:var(--text);cursor:pointer;transition:background .15s}
  .kpf-pontos button:disabled{cursor:default}.kpf-pontos button:not(:disabled):hover{background:var(--surface2)}
  .kpf-pontos button>.kpf-ic{color:var(--muted)}
  .kpf-mini{width:72px;height:54px;border-radius:8px;overflow:hidden;flex-shrink:0;background:var(--surface2);color:var(--muted);display:flex;align-items:center;justify-content:center}.kpf-mini img{width:100%;height:100%;object-fit:cover;display:block}
  .kpf-pt{flex:1;min-width:0}.kpf-pt b{display:block;font-size:13.5px;line-height:1.3}.kpf-pt small{display:block;font-size:11.5px;color:var(--brand-mid);font-weight:600}
  .kpf-pt p{margin:1px 0 0;font-size:12px;line-height:1.4;color:var(--muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .kpf-menores{list-style:none;margin:0;padding:0}.kpf-menores li{padding:8px 0;border-top:1px solid var(--border);line-height:1.4}.kpf-menores li:first-child{border-top:0;padding-top:0}
  .kpf-menores b{font-size:13px;color:var(--text)}.kpf-menores small{margin-left:8px;font-size:11.5px;color:var(--brand-mid);font-weight:600}.kpf-menores p{margin:1px 0 0;font-size:12.5px;color:var(--muted);overflow-wrap:anywhere}
  .kpf-menor{display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--border)}.kpf-menor:first-of-type{margin-top:8px}.kpf-menor .kpf-g2{gap:6px}.kpf-menor .kpf-pe{margin-top:0}
  .kpf-ativ{display:flex;flex-wrap:wrap;gap:6px}.kpf-ativ li{display:inline-flex;align-items:center;gap:6px;padding:5px 11px 5px 8px;border-radius:20px;background:var(--surface2);font-size:12px;font-weight:600;color:var(--text)}.kpf-ativ .kpf-ic{color:var(--brand-mid)}
  .kpf-volta{display:inline-flex;align-items:center;gap:4px;border:0;background:none;padding:4px 8px 4px 0;margin:-2px 0 8px;font:700 12.5px var(--font-body);color:var(--brand-mid);cursor:pointer}
  .kpf-h{margin:0;font-family:var(--font-title);font-size:16px;color:var(--text);line-height:1.3}
  .kpf-sub{display:flex;flex-wrap:wrap;gap:4px 14px;margin:5px 0 10px;font-size:12px;color:var(--muted)}.kpf-sub span{display:inline-flex;align-items:center;gap:4px}
  .kpf-acoes{display:flex;gap:8px;margin-bottom:12px}.kpf-acoes button{flex:1;display:flex;align-items:center;justify-content:center;gap:6px;padding:8px;border:1.5px solid var(--border);border-radius:9px;background:var(--surface);font:700 12px var(--font-body);color:var(--brand);cursor:pointer}.kpf-acoes button:hover{background:var(--surface2)}
  .kpf-esp{margin-top:14px}.kpf-ed{margin:14px 0 0!important;width:100%!important}
  .kpf-grade{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}.kpf-grade figure{margin:0}.kpf-grade img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px;cursor:pointer;display:block}.kpf-grade figcaption{font-size:11.5px;color:var(--muted);margin-top:3px;line-height:1.35}
  .mapa-popup-abas{position:sticky;top:0;background:var(--surface);z-index:3}
  .mapa-popup-pe{position:sticky;bottom:0;z-index:3;background:var(--surface);border-top:1px solid var(--border);padding:10px 20px calc(10px + env(safe-area-inset-bottom));margin:0}
  .mapa-popup-pe .mapa-rota-btn{padding:10px 6px;font-size:12.5px;border-radius:9px}.mapa-popup-pe #mapaRotaBtnChegar{flex:2;background:var(--brand);border-color:var(--brand);color:#fff}
  .kpf-staff{display:flex;gap:8px;margin:10px 20px 0}.kpf-staff .mapa-popup-clima-ed{margin:0;width:auto;flex:1}
  .mapa-lightbox-legenda{color:#fff;font:500 13px/1.45 var(--font-body);text-align:center;max-width:min(90vw,720px);min-height:1.4em}
  /* edição */
  .kpf-secoes{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;margin:-6px 0 2px;border-bottom:1px solid var(--border)}.kpf-secoes::-webkit-scrollbar{display:none}
  .kpf-secoes button{border:0;border-bottom:2px solid transparent;background:none;padding:8px 10px;font:600 12.5px var(--font-body);color:var(--muted);cursor:pointer;white-space:nowrap;margin-bottom:-1px}.kpf-secoes button.on{color:var(--brand);border-bottom-color:var(--brand)}
  .kpf-sec{display:flex;flex-direction:column;gap:14px}.kpf-sec .field,.kpf-form .field{margin-bottom:0}.kpf-sec>div:not(.field):not(.kpf-linha){display:flex;flex-direction:column;gap:12px}
  .kpf-g2{display:grid!important;grid-template-columns:1fr 1fr;gap:10px}@media(max-width:480px){.kpf-g2{grid-template-columns:1fr}}
  .kpf-dica{font-size:12px;line-height:1.45;color:var(--muted)}.kpf-aviso{font-size:12.5px;padding:9px 12px;border-radius:9px;background:#fff6e6;color:#8a5a00}
  .kpf-fixo{display:flex!important;flex-direction:row!important;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;border-radius:9px;background:var(--surface2);font-size:13px}.kpf-fixo small{display:block;font-size:12px;color:var(--muted);margin-top:1px}
  .kpf-campos{border:1px solid var(--border);border-radius:10px;padding:8px 12px 12px;margin:0;display:flex;flex-direction:column;gap:10px;min-width:0}.kpf-campos legend{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:700;color:var(--brand);padding:0 5px}
  .kpf-marcas{display:grid!important;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:4px!important}.kpf-marcas label{display:flex;align-items:center;gap:7px;padding:6px 8px;border-radius:8px;font-size:13px!important;font-weight:500!important;text-transform:none!important;letter-spacing:0!important;color:var(--text)!important;cursor:pointer}.kpf-marcas label:hover{background:var(--surface2)}.kpf-marcas input{width:auto!important;margin:0}
  .kpf-gal{display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-top:1px solid var(--border)}.kpf-gal>img{width:84px;height:60px;object-fit:cover;border-radius:7px;background:var(--surface2);flex-shrink:0}.kpf-gal>div{flex:1;min-width:0}
  .kpf-gal input,.kpf-gal select,.kpf-cat input,.kpf-cat select{width:100%;padding:7px 9px;border:1.5px solid var(--border);border-radius:8px;background:var(--surface);font:500 13px var(--font-body);color:var(--text)}
  .kpf-gal summary{font-size:12px;color:var(--brand-mid);cursor:pointer;padding:6px 0 4px}.kpf-gal .kpf-g2{gap:6px}
  .kpf-edp{display:flex;align-items:center;gap:10px;padding:6px 0;border-top:1px solid var(--border)}.kpf-edp>div:nth-child(2){flex:1;min-width:0}.kpf-edp b{display:block;font-size:13px}.kpf-edp small{font-size:12px;color:var(--muted)}.kpf-edp .kpf-mini{width:56px;height:42px}
  .kpf-cat{display:flex;align-items:center;gap:8px;padding:7px 0;border-top:1px solid var(--border);color:var(--brand-mid)}.kpf-cat .kpf-g2{flex:1;min-width:0}.kpf-cat small{font-size:11.5px;color:var(--muted);white-space:nowrap}.kpf-num{width:20px;text-align:center;font-size:12px;font-weight:700;color:var(--muted)}
  @media(max-width:600px){.kpf-cat{flex-wrap:wrap}.kpf-cat .kpf-g2{flex-basis:calc(100% - 40px)}.kpf-cat small{margin-left:auto}}
  .kpf-pe{display:flex;align-items:center;gap:8px;margin-top:10px}.kpf-pe span{flex:1}.kpf-del{color:var(--red,#c0392b)!important}`;
  const st = document.createElement('style'); st.id = 'kpf-css'; st.textContent = CSS; document.head.appendChild(st);

  window.KPFicha = {
    carregar, render, redesenhar, abrirPonto, legendaGaleria, legendasDe, secao, abrirEditor, validarEditor, salvarEditor, mudouEditor, editarPonto, catalogo, pontosDe, desenharPontosEd,
    novoMenor() { if (!ed) return; if (document.querySelectorAll('#kpfEdMenores .kpf-menor').length >= MENOR_MAX) return alert('O limite é de ' + MENOR_MAX + ' pontos menores por localidade.'); linhaMenor({}).querySelector('input').focus(); },
    rotulo: (local, pid) => (conteudoDe(local, pid) || {}).rotulo || '',
    novoPonto: () => ed && editarPonto(ed.id, null),
    estacao(k) { estSel = k; desenharSobre(); },
    ponto(i) { const p = pontosDe(aberto)[i]; if (p) mostrarPonto(p.id); },
    voltar() { mostrarPonto(null); },
    verNoMapa() { RTR().verMini(pontoAberto); },
    irAoPonto() { const id = pontoAberto; fecharMapaPopup(); RTR().destinoMini(id); },
    ampliar,
    editarClima() { const id = ed.id; if (mudouEditor() && !confirm('As mudanças desta ficha ainda não foram salvas. Sair mesmo assim?')) return; fecharTudo(); RTR().editarLugar({ tipo: 'local', id }); },
    // para o mapa (mapa_rotas.js): texto do marcador e se há ficha para abrir
    marcador(local, pid) { const p = achar(local, pid); return p ? { texto: resumoDe(p), ficha: temFicha(p), imagem: p.imagem } : null; },
    temConteudo: (local, pid) => !!conteudoDe(local, pid),
    semPosicao: local => pontosDe(local).filter(p => !p.mini),
    _atlas: () => ATLAS,
  };
})();
