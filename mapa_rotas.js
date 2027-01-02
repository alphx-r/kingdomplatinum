/* ══════════════════════════════════════════════════════════════════════════════
   REDE DE ROTAS, VIAGENS E CLIMA DO MAPA (usado em /mapa → mapa.html)

   Ideia: Nendo vira uma REDE. Cada pin do mapa (cidade, rota, caverna...) é um NÓ e
   cada TRECHO é um pedaço de caminho entre dois nós vizinhos, desenhado sobre a
   imagem. O cálculo de viagem procura os caminhos de MENOR TEMPO pela rede e
   oferece até 4 OPÇÕES BEM DISTINTAS (ex.: por terra × pelo mar × pela caverna).

   TERRITÓRIOS E TERRENOS
   • Cada local pode ter um TERRITÓRIO (polígono). O pin vira só uma referência:
     a viagem TERMINA ao entrar no território do destino e COMEÇA na saída do
     território de origem (com uma faixa: “de X a Y”, porque o grupo pode estar em
     qualquer ponto da área de partida).
   • O território pode ter um TERRENO PADRÃO (ex.: Rota 8 = Montanha) e é possível
     PINTAR áreas de terreno por cima (ex.: uma faixa de Neve dentro da Rota 4).
     Cada pedaço de um trecho usa o terreno do lugar por onde passa:
       área pintada  →  terreno padrão do território  →  tipo do trecho.
     (trecho marítimo continua sendo balsa o tempo todo)
   • CAMINHO PRÓPRIO: uma via construída ou escavada (ciclovia, caverna) não vira o chão em
     volta: vale o tipo do trecho do começo ao fim, mesmo dentro de um território ou sobre
     água. A administração liga ou desliga isso em cada trecho (campo tipo_fixo).
   • Requisitos e tempo extra de um local valem quando o caminho ATRAVESSA o
     território dele, mesmo sem passar pelo pin.
   • Partida/chegada podem ser um PONTO qualquer clicado no mapa (o sistema diz em
     qual território ele fica e liga o ponto ao trecho mais próximo).

   Outras regras: tipo de caminho × transporte, requisitos (Flash, Surf...), trechos
   fechados e de mão única, tempo extra de travessia (labirinto). Voo (Flying Táxi)
   vai em linha reta entre locais COM POUSO; sem pouso → perna a pé até o mais próximo.

   ONDE FICA: no repositório de dados (kpfichas_db), via /api/ficha-salvar (api/_mapa.js):
     data/mapa/rede.json    → esta rede + clima do mapa + configurações (só a administração grava;
                              cada mudança é enviada sozinha ~2 s depois, com a senha do player)
     data/mapa/viagens.json → viagens e posições (o player grava as dos próprios personagens com o
                              token do Fichário; a administração grava qualquer uma)
   O navegador guarda só uma cópia para abrir rápido (mapa_rede_cache / mapa_viagens_cache).
   Exportar / importar JSON continuam na aba Ajustes (importar substitui a rede oficial).

   Formato salvo:
   { versao:1, km_por_px:0.25,
     trechos:[{ id, a, b, nome?, pts:[[x%,y%],...], caminho, mao_unica, status, requisito, km_manual, nota, rascunho, tipo_fixo? }],
     locais:{ <local_id>:{ requisito, extra_min, extra_max, nota, sem_pouso } },
     territorios:{ <local_id>:{ pts:[[x%,y%],...], caminho } },
     terrenos:[{ id, caminho, pts:[[x%,y%],...] }],
     juncoes:{ <id>:{ x, y, nome } },
     climas:[{ id, zona, nome?, ajustes?:{ <estação>:{ tempMin, tempMax, umid } }, transicao_km?, pts:[[x%,y%],...] }], clima_faixa_km,
     microclimas:[{ id, tipo, nome?, alt?, transicao_km?, pts }], micro_entrada_km, micro_terrenos,
     lugares_clima:{ <local_id>:{ camada, altitude } } }   (mini-locais guardam camada/altitude neles mesmos)

   ZONAS CLIMÁTICAS (aba Clima): polígonos de zona do Weather Cast (Desértica, Tropical...).
   O clima de qualquer ponto vem de WeathercastCalc.climaNoPonto (weathercast_calc.js), que
   mistura as zonas vizinhas numa faixa de transição.

   ENTRONCAMENTOS: um ponto da rede que não é local (ex.: onde o canal que sai de Koen se
   divide para Yukon e Hartford). Ao desenhar um trecho, clicar EM CIMA de uma linha
   existente divide essa linha ali e cria um entroncamento; cada ramo vira um trecho
   próprio (tipo, requisito e mão única independentes). Para o jogador ele é invisível.
   ══════════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const RT_LS = 'mapa_rede_cache';
  const API = '/api/ficha-salvar';

  // Velocidades base (km/h). "voo" ignora a rede e vai em linha reta (entre locais com pouso).
  const RT_TRANSPORTES = [
    { id: 'pe',       label: 'A pé',               vel: 5,  ico: '🚶' },
    { id: 'acrobike', label: 'Acro Bike',          vel: 15, ico: '🚲' },
    { id: 'machbike', label: 'Mach Bike',          vel: 20, ico: '🚴' },
    { id: 'montaria', label: 'Pokémon (montaria)', vel: 40, ico: '🐾' },
    { id: 'voo',      label: 'Flying Táxi',        vel: 80, ico: '✈️', linhaReta: true },
  ];
  // Transportes com Pokémon do Time: a velocidade vem do Pokémon escolhido (tabela de capacidades)
  function trDe(id) {
    if (id === 'ride') { const p = pkEf('ride'); return p ? { id: 'ride', base: 'montaria', label: 'Ride · ' + p.rotulo, vel: p.vel } : Object.assign({}, RT_TRANSPORTES.find(t => t.id === 'montaria'), { id: 'ride', base: 'montaria' }); }
    if (id === 'fly') { const p = pkEf('fly'); return { id: 'fly', label: p ? 'Fly · ' + p.rotulo : 'Fly', vel: p ? p.vel : 80, linhaReta: true }; }
    return RT_TRANSPORTES.find(t => t.id === id) || RT_TRANSPORTES[0];
  }
  // Pokémon escolhido por modo (só do Time Principal): { nome, apelido, rotulo, vel }
  const rtPk = { ride: null, surf: null, fly: null, escalada: null, mergulho: null };
  const MODOS_PK = [
    { id: 'ride', label: 'Ride', dica: 'em terra, no lugar da montaria' },
    { id: 'surf', label: 'Surf', dica: 'no mar, no lugar da balsa; libera trechos que pedem Surf' },
    { id: 'fly', label: 'Fly', dica: 'voo em linha reta entre locais com pouso' },
    { id: 'escalada', label: 'Climb', dica: 'em montanha; libera trechos que pedem Climb' },
    { id: 'mergulho', label: 'Dive', dica: 'debaixo d’água; libera trechos que pedem Mergulho e ignora o tempo na superfície' },
  ];

  // Tipos de caminho/terreno: multiplicador de velocidade por transporte (null = proibido).
  // "fixo" = feito num meio próprio, seja qual for o transporte (ex.: balsa).
  const RT_CAMINHOS = {
    // Bicicletas andam em qualquer terreno fora d'água. Acro Bike (manobras) rende mais no terreno técnico
    // (trilha, montanha, rochoso, floresta, caverna); Mach Bike (velocidade) rende mais no plano, na estrada,
    // na ciclovia e na areia (embala nas dunas). Ciclovia: só bicicletas, e com bônus. Valores editáveis em Ajustes.
    estrada:  { label: 'Estrada',            cor: '#d9a520', mult: { pe: 1,   acrobike: 1,    machbike: 1,    montaria: 1 } },
    ciclovia: { label: 'Ciclovia',           cor: '#27ae60', mult: { pe: null, acrobike: 1.25, machbike: 1.4, montaria: null } }, // só bicicletas
    trilha:   { label: 'Trilha',             cor: '#a0522d', mult: { pe: 0.9, acrobike: 1,    machbike: 0.55, montaria: 0.9 } },
    montanha: { label: 'Montanha / Climb', cor: '#6d6d6d', mult: { pe: 0.5, acrobike: 0.45, machbike: 0.2,  montaria: 0.6 } },
    caverna:  { label: 'Caverna',            cor: '#6a4c93', mult: { pe: 0.8, acrobike: 0.7,  machbike: 0.4,  montaria: 0.7 } },
    neve:     { label: 'Neve',               cor: '#7fb3d5', mult: { pe: 0.6, acrobike: 0.35, machbike: 0.3,  montaria: 0.8 } },
    pantano:  { label: 'Pântano',            cor: '#556b2f', mult: { pe: 0.6, acrobike: 0.3,  machbike: 0.2,  montaria: 0.7 } },
    floresta: { label: 'Floresta densa',     cor: '#2e7d32', mult: { pe: 0.7, acrobike: 0.65, machbike: 0.35, montaria: 0.7 } },
    deserto:  { label: 'Deserto / areia',    cor: '#e0b060', mult: { pe: 0.6, acrobike: 0.35, machbike: 0.6,  montaria: 0.7 } },
    campo:    { label: 'Planície / campo',   cor: '#9ccc65', mult: { pe: 1,   acrobike: 0.85, machbike: 1,    montaria: 1.1 } },
    praia:    { label: 'Praia / litoral',    cor: '#f2d98c', mult: { pe: 0.8, acrobike: 0.55, machbike: 0.7,  montaria: 0.8 } },
    metropole:{ label: 'Metrópole (trânsito)', cor: '#8e9aaf', mult: { pe: 0.9, acrobike: 0.85, machbike: 0.75, montaria: 0.6 } },
    cidade:   { label: 'Cidade / vila',      cor: '#c08457', mult: { pe: 1,   acrobike: 0.95, machbike: 0.9,  montaria: 0.9 } },
    vulcanico:{ label: 'Vulcânico / rochoso', cor: '#b23a2a', mult: { pe: 0.6, acrobike: 0.55, machbike: 0.3,  montaria: 0.6 } },
    agua:     { label: 'Água (mar, oceano, lago)', cor: '#1e88e5', fixo: { vel: 25, label: 'Balsa', ico: '⛴️' } },
    // trecho de ferrovia: todo mundo vai de trem (paga a passagem), seja qual for o transporte escolhido
    trem:     { label: 'Ferrovia (trem)', cor: '#5d4037', fixo: { vel: 60, label: 'Trem', ico: '🚆' }, soTrecho: true },
  };
  // multiplicador terreno × transporte, com os ajustes da administração (RT.mult[terreno][transporte]; 0 = proibido)
  function multDe(caminho, trId) {
    const o = RT.mult && RT.mult[caminho];
    if (o && o[trId] !== undefined && o[trId] !== '') { const v = Number(o[trId]); return v > 0 ? v : null; }
    const c = RT_CAMINHOS[caminho]; return c && c.mult ? c.mult[trId] : undefined;
  }
  const velTrem = () => num(RT.trem_vel) > 0 ? num(RT.trem_vel) : RT_CAMINHOS.trem.fixo.vel;
  const camDe = k => RT_CAMINHOS[k] || RT_CAMINHOS.estrada;
  const CAM_VOO = { label: 'Voo', cor: '#e8a020' };

  const RT_REQUISITOS = ['Flash', 'Surf', 'Strength', 'Rock Smash', 'Escalada', 'Mergulho'];
  // Requisitos de um TRECHO são alternativas: basta o grupo ter um ("Surf ou Mergulho ou Balsa").
  // "Balsa" = o trecho aceita a balsa (paga a passagem); antes era um texto só, ainda aceito.
  // "Trem" = o trecho inteiro é feito de trem (paga a passagem), qualquer que seja o terreno por baixo
  const RT_REQ_TRECHO = RT_REQUISITOS.concat(['Balsa', 'Trem']);
  const REQ_PASSAGEM = { Balsa: 'Balsa (passagem)', Trem: 'Trem (passagem)' };
  const baseTrecho = t => (t.caminho !== 'agua' && reqsT(t).includes('Trem')) ? 'trem' : t.caminho;
  // caminho próprio: o tipo do trecho vale do começo ao fim, sem ser trocado por território ou terreno pintado
  const CAM_PROPRIO = ['ciclovia', 'caverna'];
  const tipoFixo = t => !!t && t.caminho !== 'agua' && (typeof t.tipo_fixo === 'boolean' ? t.tipo_fixo : CAM_PROPRIO.includes(t.caminho));
  const reqsT = t => !t ? [] : Array.isArray(t.requisito) ? t.requisito.filter(Boolean) : t.requisito ? [t.requisito] : [];
  const reqRot = q => q === 'Escalada' ? 'Climb' : q;   // 'Escalada' é o valor salvo na rede; na tela aparece "Climb"
  const reqTxt = t => reqsT(t).map(reqRot).join(' ou ');
  const reqOk = (t, reqs) => { const l = reqsT(t); return !l.length || l.some(q => q === 'Balsa' || q === 'Trem' || reqs.has(q)); };
  // como o grupo atravessa um pedaço de mar deste trecho: o mais rápido que ele pode usar
  function modoAgua(t) {
    const L = reqsT(t), livre = !L.length, op = [];
    if ((livre || L.includes('Surf')) && pkEf('surf')) op.push({ m: 'surf', vel: pkEf('surf').vel, pk: pkEf('surf') });
    if ((livre || L.includes('Mergulho')) && pkEf('mergulho')) op.push({ m: 'mergulho', vel: pkEf('mergulho').vel, pk: pkEf('mergulho') });
    if (livre || L.includes('Balsa')) op.push({ m: 'balsa', vel: RT_CAMINHOS.agua.fixo.vel });
    if (!op.length) { const q = L.find(q => rtReqs.has(q)); op.push({ m: q === 'Mergulho' ? 'mergulho' : q === 'Surf' ? 'surf' : 'balsa', vel: RT_CAMINHOS.agua.fixo.vel, manual: !!q }); }
    return op.sort((a, b) => b.vel - a.vel)[0];
  }
  const MODO_AGUA_TXT = { surf: 'Surf', mergulho: 'Dive', balsa: 'Balsa' };
  // pedaço de água pintada (mar/lago) dentro de um trecho de terra: Surf, Dive ou balsa, sem depender dos requisitos do trecho
  const T_AGUA_LIVRE = { requisito: [] };
  const modoPeca = (x, t) => modoAgua(x && x.aguaAuto ? T_AGUA_LIVRE : t);
  const RT_HORAS_DIA = 8;      // horas de deslocamento por dia de viagem (para o "≈ N dias")
  const RT_MAX_OPCOES = 4;     // opções possíveis mostradas
  const RT_MAX_BLOQ = 3;       // opções indisponíveis mostradas
  const RT_SOBREPOSICAO = 0.7; // duas opções que dividem mais que isso do trajeto (em km) contam como "a mesma"
  const RT_ZOOM_MINI = 3;      // a partir deste zoom (máx. do mapa = 4) os mini-locais aparecem direto no mapa
  const RT_IMA_PX = 10;        // "ímã" ao desenhar polígonos: gruda em vértices a menos de N px de tela

  // Ícones de linha (estilo "lucide") usados no painel e nos mini-locais
  const ICO = {
    rota: '<circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.5 19h8a3.5 3.5 0 0 0 0-7h-9a3.5 3.5 0 0 1 0-7h8"/>',
    bussola: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    lapis: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    ajustes: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    troca: '<path d="M7 3v18M3 7l4-4 4 4M17 21V3M13 17l4 4 4-4"/>',
    pin: '<path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
    mais: '<path d="M12 5v14M5 12h14"/>',
    lixo: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/>',
    lupa: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    voltar: '<path d="M15 18l-6-6 6-6"/>',
    seta: '<path d="m6 9 6 6 6-6"/>',
    alvo: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/>',
    pe: '<circle cx="13" cy="4" r="1.6"/><path d="m9 21 2.5-6 2.5 2.5V21M7.5 12l2.5-3.5 4 1 2.5 3.5M10 8.5 9 14"/>',
    bike: '<circle cx="5.5" cy="17" r="3.5"/><circle cx="18.5" cy="17" r="3.5"/><path d="M15 5h2l1.5 12M5.5 17 9 9h7.5M9 9 7.5 6H5"/>',
    pata: '<circle cx="7" cy="9" r="1.8"/><circle cx="11" cy="5.5" r="1.8"/><circle cx="15.5" cy="6.5" r="1.8"/><circle cx="18" cy="11" r="1.8"/><path d="M8.5 17.5c0-3 2-5 4-5s4.5 2 4.5 4.5-2 3.5-4 3-1.5-1-2.5-1-2 1.5-2-1.5z"/>',
    barco: '<path d="M2 20c2 1 4 1 6 0s4-1 6 0 4 1 6 0M4 17l-1-5h18l-1 5M6 12V7h12v5M12 7V3"/>',
    aviao: '<path d="M10.5 13.5 3 11l1-1.5 8 .5 4.5-5c1-1 2.5-1.5 3-1s0 2-1 3l-5 4.5.5 8L16.5 20 14 12.5"/>',
    ponto: '<circle cx="12" cy="12" r="4"/>',
    lab: '<path d="M9 3h6M10 3v6L4.6 18.5A1.6 1.6 0 0 0 6 21h12a1.6 1.6 0 0 0 1.4-2.5L14 9V3M7 15h10"/>',
    loja: '<path d="M3 9 4.5 4h15L21 9M3 9h18v11H3zM9 20v-6h6v6"/>',
    cura: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 7.5v9M7.5 12h9"/>',
    ginasio: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v1.5a3.5 3.5 0 0 1-3.5 3.5M7 5H4v1.5A3.5 3.5 0 0 0 7.5 10"/>',
    casa: '<path d="M3 11 12 4l9 7M5.5 9.5V20h13V9.5M10 20v-5h4v5"/>',
    natureza: '<path d="M12 22v-5M12 2l6 8h-3l4 7H5l4-7H6z"/>',
    marco: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    menos: '<path d="M5 12h14"/>',
    restaurar: '<rect x="4" y="4" width="16" height="16" rx="3"/>',
    termo: '<path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"/>',
    juncao: '<circle cx="12" cy="12" r="3"/><path d="M12 3v6M12 15v6M5 19l5-5M19 19l-5-5"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    grupo: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 4.6a3.2 3.2 0 0 1 0 6.3M18 14.3c1.8.8 3 2.7 3 5.7"/>',
    misterio: '<path d="M9.2 9a3 3 0 1 1 4 2.8c-.7.3-1.2 1-1.2 1.7V15M12 18.5h.01"/>',
  };
  const ic = (n, s) => `<svg class="rt-ic" viewBox="0 0 24 24" width="${s || 16}" height="${s || 16}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[n] || ''}</svg>`;
  const TR_ICO = { pe: 'pe', acrobike: 'bike', machbike: 'bike', montaria: 'pata', voo: 'aviao' };
  // Mini-locais: pontos internos de um local (só aparecem na visão da área; não entram na viagem)
  const RT_TIPOS_PONTO = [
    { id: 'ponto', label: 'Ponto' }, { id: 'marco', label: 'Ponto turístico' }, { id: 'lab', label: 'Laboratório' },
    { id: 'cura', label: 'Centro Pokémon' }, { id: 'loja', label: 'Loja / mercado' }, { id: 'ginasio', label: 'Ginásio' },
    { id: 'casa', label: 'Casa / prédio' }, { id: 'natureza', label: 'Natureza' }, { id: 'misterio', label: 'Mistério' },
  ];
  const tipoPonto = id => RT_TIPOS_PONTO.find(t => t.id === id) || RT_TIPOS_PONTO[0];
  // texto do tipo: o campo livre da ficha ("Praia", "Templo"); vazio, o nome da categoria. A categoria em si só define o ícone.
  const tipoTxt = (local, q) => (window.KPFicha && KPFicha.rotulo(local, q.id)) || tipoPonto(q.tipo).label;

  // ── Estado ────────────────────────────────────────────────────────────────
  // versão da imagem do mapa em que tudo é gravado; o que veio de uma versão antiga é convertido (lib/mapa_coord.js)
  const MAPA_ATUAL = KPMapaCoord.ATUAL;
  let RT = carregar();
  let rtVer = 0;              // muda a cada salvar() (invalida caches de geometria)
  let rtDraw = null;          // trecho: { modo:'trecho', a, pts, editId, bFixo, mouse } · polígono: { modo:'poli', alvo, pts, mouse }
  let rtVert = null;          // polígono com vértices em edição: { tipo:'terr'|'pat', id }
  let rtArrasto = null;       // vértice sendo arrastado: { i }
  let rtMarcar = null;        // 'o' | 'd' → próximo clique no mapa marca partida/chegada
  const rtPonto = { o: null, d: null }; // pontos livres ([x%,y%])
  let rtOpcoes = null;        // { ok:[opção], bloq:[opção], erro, jaLa }
  let rtSelChave = null;
  let rtAba = 'viagem';
  const rtVer_ = { trechos: true, territorios: true, terrenos: true, climas: true }; // o que mostrar na aba Rede
  let rtIniciado = false;
  const rtReqs = new Set();
  let rtTransp = 'pe';
  let rtOrig = '', rtDest = '';
  let rtTerSel = '';          // local escolhido na seção Territórios
  let rtPatCam = 'neve';      // terreno escolhido para pintar
  let rtArea = null;          // local aberto na VISÃO DA ÁREA (mini-locais)
  let rtAddPonto = null;      // { pre:{nome,desc} } ou { mover:id } → próximo clique posiciona um mini-local
  let rtPontoSel = null;      // mini-local selecionado (id)
  let rtOrigMini = null;      // partida escolhida num mini-local: { id }
  let rtDestMini = null;      // chegada escolhida num mini-local: { id }
  let rtGrupoOn = null;       // grupo de mini-locais deixado aberto por clique/toque (id de um dos mini-locais)
  let rtGrupoSig = '';        // agrupamento desenhado na tela (muda com o zoom)
  let rtZoomMini = false;     // zoom alto o bastante para mostrar os mini-locais
  const rtSecAbertas = new Set(['trechos']); // seções abertas na aba Rede
  let rtMin = false;          // painel minimizado (continua "aberto": nada do trabalho se perde)
  let rtAutoMin = false;      // minimizado sozinho ao começar um desenho → volta ao terminar
  let rtMoverJ = null;        // entroncamento sendo reposicionado (próximo clique no mapa)
  // Aba Clima
  let rtZonaSel = 'Desértica'; // zona escolhida para desenhar
  let rtClimaOn = false;      // modo "consultar clima": cada clique no mapa mostra o clima do ponto
  let rtClimaPt = null;       // último ponto consultado: { p:[x%,y%], ref?:{ tipo:'local'|'mini', id } }
  let rtCalor = false;        // camada de temperatura ligada
  let rtCalorEst = 'ativa';   // estação da camada ('ativa' = a estação do RPG)
  let rtCalorCache = null;    // { chave, url }
  let rtMicroSel = 'pantano'; // microclima escolhido para pintar

  const migrarRT = d => KPMapaCoord.rede(d), migrarVJ = d => KPMapaCoord.viagens(d);
  function vazio() { return { versao: 1, mapa: MAPA_ATUAL, km_por_px: 0.25, trechos: [], locais: {}, territorios: {}, terrenos: [], pontos: {}, juncoes: {}, climas: [], clima_faixa_km: 30, microclimas: [], micro_entrada_km: 8, micro_terrenos: false, lugares_clima: {} }; }
  function carregar() {
    try {
      const d = JSON.parse(localStorage.getItem(RT_LS) || 'null');
      if (d && Array.isArray(d.trechos)) { const m = !(d.mapa >= MAPA_ATUAL), r = Object.assign(vazio(), migrarRT(d)); if (m) try { localStorage.setItem(RT_LS, JSON.stringify(r)); } catch (e) {} return r; }
    } catch (e) {}
    return vazio();
  }
  // ── Modo de teste ── um arquivo importado abre só nesta aba: enquanto rtTeste existe, NADA do mapa é gravado
  // (nem no site, nem na cópia do navegador) e a sincronização com o site fica parada. Só salvarTeste() grava.
  let rtTeste = null;   // { nome, base: rede do site quando o teste começou (texto), motivos: {alvo: texto} }
  function salvar() {
    rtVer++;
    if (rtTeste) { statusRede('Teste: não salvo'); barraTeste(); rtRender(); return; }
    if (staffOk()) { try { localStorage.setItem(RT_LS, JSON.stringify(RT)); } catch (e) {} agendarRede(); }
    rtRender();
  }

  // ── Gravação no servidor ──────────────────────────────────────────────────
  // Rede: só a administração. Cada salvar() agenda um envio da rede inteira ~2 s depois
  // (várias mudanças seguidas viram um envio só). A senha do player é pedida uma vez por aba.
  let redeT = null, redePend = false, redeEnviando = false;
  function statusRede(t) { const el = $('rtSalvoSt'); if (el) { el.textContent = t; el.className = 'rt-salvo-st' + (redePend ? ' pend' : ''); } }
  function agendarRede() { redePend = true; statusRede('Salvando…'); clearTimeout(redeT); redeT = setTimeout(enviarRede, 2000); }
  async function enviarRede() {
    if (rtTeste) return false;
    if (redeEnviando) { clearTimeout(redeT); redeT = setTimeout(enviarRede, 1500); return; }
    if (!window.KPAdm || !KPAdm.cred) return;
    const c = await KPAdm.cred('Confirme a senha do seu player para salvar o mapa.');
    if (!c) { statusRede('Não salvo'); toast('As mudanças do mapa NÃO foram salvas (sem senha). Faça outra mudança para tentar de novo.'); return; }
    redeEnviando = true; redePend = false;
    try {
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'mapa_rede', adm_nome: c.n, adm_senha: c.s, rede: RT }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { if (r.status === 401 || r.status === 403) KPAdm.credLimpar(); throw new Error(j.error || 'Erro ' + r.status); }
      statusRede(redePend ? 'Salvando…' : 'Salvo ✓');
      return true;
    } catch (e) { redePend = true; statusRede('Não salvo'); toast('Erro ao salvar o mapa: ' + e.message); }
    finally { redeEnviando = false; }
  }
  window.addEventListener('beforeunload', e => { if (redePend || rtTeste) { e.preventDefault(); e.returnValue = ''; } });

  // Viagens: cada mudança manda só os registros novos/alterados/removidos (comparando com a
  // última versão do servidor). Se o servidor recusar (sem dinheiro, sem permissão...), volta
  // ao que estava gravado.
  let vjBase = new Map();     // id -> JSON gravado no servidor
  let vjFila = Promise.resolve();
  const jsonV = v => JSON.stringify(v, (k, x) => (k === '_lt' ? undefined : x));
  function baseVJ() { vjBase = new Map(VJ.viagens.map(v => [v.id, jsonV(v)])); }
  function tokenFicha() {
    for (const S of [localStorage, sessionStorage]) { try { const v = JSON.parse(S.getItem('kp_ficha_sessao')); if (v && v.token) return v.token; } catch (e) {} }
    return null;
  }
  function salvarVJ() {
    const ids = new Set(VJ.viagens.map(v => v.id));
    const salvarL = VJ.viagens.filter(v => vjBase.get(v.id) !== jsonV(v)).map(v => JSON.parse(jsonV(v)));
    const remover = [...vjBase.keys()].filter(id => !ids.has(id));
    try { localStorage.setItem(VJ_LS, JSON.stringify(VJ)); } catch (e) {}
    if (!salvarL.length && !remover.length) return Promise.resolve(true);
    if (rtTeste) return Promise.resolve().then(() => {   // depois do aviso de quem chamou, para este ser o último
      VJ.viagens = [...vjBase.values()].map(t => JSON.parse(t)); try { localStorage.setItem(VJ_LS, JSON.stringify(VJ)); } catch (e) {}
      toast('No modo de teste nenhuma viagem é gravada. Dá para calcular as rotas normalmente.'); atualizarViajantes(); if (rtAba === 'viagem' && painelAberto()) desenharPainel(); rtRender(); return false;
    });
    const p = vjFila.then(async () => {
      const body = await comAuth({ action: 'mapa_viagens', mapa: MAPA_ATUAL, salvar: salvarL, remover, por: (sessaoPlayer() || {}).nome || undefined }, 'Confirme a senha do seu player para salvar as viagens.');
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { if (body.adm_nome && (r.status === 401 || r.status === 403)) KPAdm.credLimpar(); throw new Error(j.error || 'Erro ' + r.status); }
      if (Array.isArray(j.viagens)) { VJ.viagens = j.viagens; baseVJ(); try { localStorage.setItem(VJ_LS, JSON.stringify(VJ)); } catch (e) {} }
      (j.cobradas || []).forEach(c => { if (c.slug === rtFicha) rtDin = c.dinheiro; const g = rtGrupo.find(x => x.slug === c.slug); if (g) g.din = c.dinheiro; });
      return true;
    }).catch(e => {
      VJ.viagens = [...vjBase.values()].map(t => JSON.parse(t));
      try { localStorage.setItem(VJ_LS, JSON.stringify(VJ)); } catch (x) {}
      toast('Não foi possível gravar a viagem: ' + e.message + '.');
      return false;
    }).then(ok => { atualizarViajantes(); if (rtAba === 'viagem' && painelAberto()) desenharPainel(); rtRender(); if ($('rtModal') && $('rtModal').classList.contains('vj')) jogadores(); return ok; });
    vjFila = p;
    return p;
  }
  // credenciais para gravar: staff (nome+senha do player) ou token da ficha
  async function comAuth(body, msg) {
    if (staffOk()) {
      const c = await KPAdm.cred(msg || 'Confirme a senha do seu player.');
      if (!c) throw new Error('sem senha, nada foi gravado');
      body.adm_nome = c.n; body.adm_senha = c.s;
    } else {
      const tk = tokenFicha();
      if (!tk) throw new Error('entre no Fichário com o seu player para viajar');
      body.token = tk;
    }
    return body;
  }

  // ── Convites de viagem em grupo (personagem de outro player só entra se o dono aceitar) ──
  // Ficam no servidor fora da lista de viagens: ninguém sai do lugar até todos aceitarem (api/_mapa.js).
  let VJC = [];
  const CONV_VISTO = 'mapa_convites_vistos';
  const convVistos = () => { try { return JSON.parse(localStorage.getItem(CONV_VISTO) || '[]'); } catch (e) { return []; } };
  const meuSlug = slug => (rtFichas || []).some(e => e.slug === slug) && !staffOk();
  async function apiConvite(body) {
    if (rtTeste) throw new Error('saia do modo de teste do mapa primeiro');
    await comAuth(body, 'Confirme a senha do seu player para responder ao convite.');
    body.action = 'mapa_convite'; body.mapa = MAPA_ATUAL; body.por = (sessaoPlayer() || {}).nome || undefined;
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { if (body.adm_nome && (r.status === 401 || r.status === 403)) KPAdm.credLimpar(); throw new Error(j.error || 'Erro ' + r.status); }
    if (Array.isArray(j.convites)) VJC = j.convites;
    if (Array.isArray(j.viagens)) { VJ.viagens = j.viagens; baseVJ(); try { localStorage.setItem(VJ_LS, JSON.stringify(VJ)); } catch (e) {} }
    return j;
  }
  async function responderConvite(id, slug, aceitar) {
    try {
      const j = await apiConvite({ op: 'responder', id, slug, resposta: aceitar ? 'aceitar' : 'recusar' });
      toast(!aceitar ? 'Convite recusado.' : j.ativada ? 'Todos aceitaram: a viagem começou!' : 'Convite aceito. A viagem sai quando todos aceitarem.');
    } catch (e) { toast('Não foi possível responder: ' + e.message + '.'); }
    desenharConvites(); atualizarViajantes(); rtRender(); if (rtAba === 'viagem' && painelAberto()) desenharPainel();
  }
  async function cancelarConvite(id) {
    if (!await confirmar('Cancelar este convite de viagem?')) return;
    try { await apiConvite({ op: 'cancelar', id }); toast('Convite cancelado.'); } catch (e) { toast('Não foi possível cancelar: ' + e.message + '.'); }
    desenharConvites();
  }
  function fecharAvisoConvite(id) { const v = convVistos(); v.push(id); try { localStorage.setItem(CONV_VISTO, JSON.stringify(v.slice(-100))); } catch (e) {} desenharConvites(); }
  let convNotificados = new Set();
  function desenharConvites() {
    let box = $('rtConvites');
    if (!box) { box = document.createElement('div'); box.id = 'rtConvites'; document.body.appendChild(box); }
    const vistos = new Set(convVistos()), itens = [];
    const desc = v => `${esc(v.origNome || '?')} → ${esc(v.destNome || '?')} · ${esc(v.transp || '')}${v.chegada && v.partida ? ' · ' + fmtH((v.chegada - v.partida) / H_MS) : ''}${v.partida > agora() + 60000 ? ' · saída ' + new Date(v.partida).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}`;
    for (const c of VJC) {
      const v = c.viagem || {}, lider = esc(v.nome || v.ficha), quem = (v.dono && v.dono.nome) ? ' (' + esc(v.dono.nome) + ')' : '';
      const meus = Object.keys(c.estados || {}).filter(meuSlug);
      if (c.estado === 'pendente') {
        meus.filter(sl => c.estados[sl] === 'pendente').forEach(sl => {
          itens.push(`<div class="rt-conv"><div><b>${lider}</b>${quem} convidou <b>${esc(nomeFicha(sl))}</b> para viajar junto.<small>${desc(v)}</small></div>
            <div class="rt-conv-bts"><button class="rt-btn rt-btn-p" onclick="RTRotas.responderConvite('${esc(c.id)}','${esc(sl)}',true)">Aceitar</button><button class="rt-btn" onclick="RTRotas.responderConvite('${esc(c.id)}','${esc(sl)}',false)">Recusar</button></div></div>`);
          if (!convNotificados.has(c.id + sl)) { convNotificados.add(c.id + sl); if (vjNotif && 'Notification' in window && Notification.permission === 'granted') { try { new Notification('Mapa de Nendo', { body: `${v.nome || v.ficha} convidou ${nomeFicha(sl)} para viajar: ${v.origNome || ''} → ${v.destNome || ''}`, tag: 'rtc-' + c.id }); } catch (e) {} } }
        });
        if (meuSlug(v.ficha)) {
          const falta = Object.keys(c.estados).filter(k => c.estados[k] !== 'aceito').map(k => esc(nomeFicha(k)));
          itens.push(`<div class="rt-conv rt-conv-esp"><div>Convite de <b>${lider}</b> esperando resposta de ${falta.join(', ')}.<small>${desc(v)}</small></div>
            <div class="rt-conv-bts"><button class="rt-btn" onclick="RTRotas.cancelarConvite('${esc(c.id)}')">Cancelar convite</button></div></div>`);
        }
      } else if (meuSlug(v.ficha) && !vistos.has(c.id)) {
        const txt = c.estado === 'recusado' ? `<b>${esc(nomeFicha(c.recusou))}</b> recusou o convite de viagem de <b>${lider}</b>.` : c.estado === 'aceito' ? `Todos aceitaram: a viagem de <b>${lider}</b> começou.` : '';
        if (txt) itens.push(`<div class="rt-conv rt-conv-fim"><div>${txt}<small>${desc(v)}</small></div><div class="rt-conv-bts"><button class="rt-btn" onclick="RTRotas.fecharAvisoConvite('${esc(c.id)}')">OK</button></div></div>`);
      }
    }
    box.innerHTML = itens.join('');
    box.style.display = itens.length ? '' : 'none';
  }

  // relê rede e viagens do servidor (ao abrir, a cada 2 min com a aba visível e ao voltar para a aba)
  let syncEm = 0;
  async function sincronizar() {
    syncEm = Date.now();
    let j = null;
    try { const r = await fetch(API + '?mapa=1'); if (r.ok) j = await r.json(); } catch (e) {}
    if (!j) return;
    if (j.rede && Array.isArray(j.rede.trechos) && !redePend && !redeEnviando && !rtTeste && !rtDraw && !rtArrasto) {
      const txt = JSON.stringify(j.rede);
      if (txt !== JSON.stringify(RT)) {
        RT = Object.assign(vazio(), migrarRT(j.rede)); rtVer++; rtOpcoes = null;
        try { localStorage.setItem(RT_LS, JSON.stringify(RT)); } catch (e) {}
        rtClimaCache.clear(); aplicarEventos();
        if (painelAberto()) desenharPainel();
      }
    }
    if (Array.isArray(j.viagens)) {
      await vjFila;
      const pend = VJ.viagens.some(v => vjBase.get(v.id) !== jsonV(v));
      if (!pend) { VJ.viagens = j.viagens; baseVJ(); try { localStorage.setItem(VJ_LS, JSON.stringify(VJ)); } catch (e) {} if (VJ.viagens.length) carregarFichas(); checarChegadas(); }
    }
    if (Array.isArray(j.convites)) { VJC = j.convites; if (VJC.length && !rtFichas) await carregarFichas(); desenharConvites(); }
    atualizarViajantes(); rtRender();
    if ($('rtModal') && $('rtModal').classList.contains('vj')) jogadores();
  }

  // ── Utilidades ────────────────────────────────────────────────────────────
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const novoId = p => (p || 't') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const locais = () => (typeof MAPA_LOCAIS !== 'undefined' ? MAPA_LOCAIS : []);
  const loc = id => locais().find(l => String(l.id) === String(id));
  const virtual = id => id === '__o' || id === '__d';
  const ehJunc = id => !!(id && RT.juncoes && RT.juncoes[id]);
  function nomeDe(id) {
    if (ehJunc(id)) return RT.juncoes[id].nome || 'Entroncamento';
    if (virtual(id)) {
      const mm = id === '__o' ? rtOrigMini : rtDestMini;
      if (mm) { const m = acharMini(mm.id); if (m) return m.q.nome + ' · ' + nomeDe(m.local); }
      const p = rtPonto[id === '__o' ? 'o' : 'd'], t = p ? terrEm(px(p)) : null;
      return 'Ponto marcado' + (t ? ' em ' + nomeDe(t) : '');
    }
    return (loc(id) || {}).nome || id;
  }
  const tipoLabel = t => { const x = (typeof MAPA_TIPOS !== 'undefined' ? MAPA_TIPOS : []).find(m => m.id === t); return x ? x.label : (t || ''); };
  const corTipo = t => (typeof TIPO_CONFIG !== 'undefined' && TIPO_CONFIG[t] && TIPO_CONFIG[t].cor) || '#2563a8';
  const num = v => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
  const semPouso = id => virtual(id) || ehJunc(id) || !!(RT.locais[id] && RT.locais[id].sem_pouso);
  const semPousoTaxi = semPouso;
  const nomeTrecho = t => t ? (t.nome || nomeDe(t.a) + ' – ' + nomeDe(t.b)) : 'ligação ao ponto marcado';
  const temTerr = id => !!(id && !virtual(id) && RT.territorios[id] && (RT.territorios[id].pts || []).length >= 3 && loc(id));

  function imgTam() {
    const img = $('mapaImg');
    return { W: (img && img.naturalWidth) || KPMapaCoord.W, H: (img && img.naturalHeight) || KPMapaCoord.H };
  }
  // % da imagem ↔ px da imagem
  function px(p) { const { W, H } = imgTam(); return [p[0] / 100 * W, p[1] / 100 * H]; }
  function pct(q) { const { W, H } = imgTam(); return [+(q[0] / W * 100).toFixed(3), +(q[1] / H * 100).toFixed(3)]; }
  function posLocal(id) {
    if (virtual(id)) return rtPonto[id === '__o' ? 'o' : 'd'];
    if (ehJunc(id)) { const j = RT.juncoes[id]; return [j.x, j.y]; }
    const l = loc(id); return l ? [l.x, l.y] : null;
  }
  function linhaDo(t) {
    const a = posLocal(t.a), b = posLocal(t.b);
    if (!a || !b) return null;
    return [a].concat(t.pts || [], [b]);
  }
  function compPx(pontos) {
    let s = 0;
    for (let i = 1; i < pontos.length; i++) { const p = px(pontos[i - 1]), q = px(pontos[i]); s += Math.hypot(q[0] - p[0], q[1] - p[1]); }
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
  const quase = (a, b) => Math.abs(a - b) < 1 / 60;
  function fmtFaixa(o) { return quase(o.hmax, o.hmin) ? fmtH(o.hmin) : fmtH(o.hmin) + ' a ' + fmtH(o.hmax); }
  function fmtKmFaixa(o) { return o.kmMax - o.km < 0.5 ? fmtKm(o.km) : fmtKm(o.km) + ' a ' + fmtKm(o.kmMax); }
  function direcao(a, b) {
    const pa = posLocal(a), pb = posLocal(b); if (!pa || !pb) return '';   // local sem pin no mapa: sem direção (antes quebrava o popup)
    const p = px(pa), q = px(pb);
    const ang = Math.atan2(-(q[1] - p[1]), q[0] - p[0]) * 180 / Math.PI;
    const dirs = ['L', 'NE', 'N', 'NO', 'O', 'SO', 'S', 'SE'];
    return dirs[((Math.round(ang / 45) % 8) + 8) % 8];
  }

  // ══ GEOMETRIA (em px da imagem) ════════════════════════════════════════════
  function dentro(pt, poly) {
    let d = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) d = !d;
    }
    return d;
  }
  function areaPx(poly) { let s = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]); return Math.abs(s / 2); }
  // parâmetros t (0..1) em que o segmento a→b cruza as bordas do polígono
  function cruzamentos(a, b, poly) {
    const ts = [], r = [b[0] - a[0], b[1] - a[1]];
    for (let i = 0; i < poly.length; i++) {
      const c = poly[i], d = poly[(i + 1) % poly.length], s = [d[0] - c[0], d[1] - c[1]];
      const den = r[0] * s[1] - r[1] * s[0];
      if (Math.abs(den) < 1e-9) continue;
      const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
      const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
      if (t > 1e-9 && t < 1 - 1e-9 && u >= 0 && u <= 1) ts.push(t);
    }
    return ts;
  }
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  function centroide(poly) { let x = 0, y = 0; poly.forEach(p => { x += p[0]; y += p[1]; }); return [x / poly.length, y / poly.length]; }

  let geoCache = null;
  function geo() {
    const k = rtVer + '|' + imgTam().W + '|' + RT.km_por_px;
    if (geoCache && geoCache.k === k) return geoCache;
    const terr = Object.keys(RT.territorios || {}).filter(temTerr).map(id => {
      const p = RT.territorios[id].pts.map(px); return { id, px: p, area: areaPx(p) };
    });
    const pat = (RT.terrenos || []).filter(p => (p.pts || []).length >= 3 && p.caminho !== '_voo').map(p => ({ id: p.id, caminho: p.caminho, px: p.pts.map(px) }));
    // áreas onde ninguém voa nem pousa (terreno marcado "bloqueia voo" ou área só de bloqueio aéreo)
    const semVoo = (RT.terrenos || []).filter(p => (p.pts || []).length >= 3 && (p.bloqueia_voo || p.caminho === '_voo')).map(p => ({ id: p.id, nome: p.nome || '', px: p.pts.map(px) }));
    geoCache = { k, terr, pat, semVoo, todos: terr.map(t => t.px).concat(pat.map(p => p.px)), pecas: new Map() };
    return geoCache;
  }
  // território que contém o ponto (o menor, se houver sobreposição)
  function terrEm(pt) {
    let best = null;
    for (const t of geo().terr) if (dentro(pt, t.px) && (!best || t.area < best.area)) best = t;
    return best ? best.id : null;
  }
  // terreno pintado no ponto (a área pintada por último vence)
  function terrenoEm(pt) {
    const pat = geo().pat;
    for (let i = pat.length - 1; i >= 0; i--) if (dentro(pt, pat[i].px)) return pat[i].caminho;
    return null;
  }

  // Corta uma linha (em %) nos pontos em que cruza territórios/terrenos e devolve os
  // PEDAÇOS: { pts(px), a, b, km, terr, caminho }. fator = km manual / km medido.
  function pecasDe(linhaPct, base, agua, fator, fixo) {
    const G = geo(), L = linhaPct.map(px), out = [];
    for (let i = 1; i < L.length; i++) {
      const a = L[i - 1], b = L[i], ts = [0, 1];
      for (const pol of G.todos) ts.push(...cruzamentos(a, b, pol));
      ts.sort((x, y) => x - y);
      for (let k = 1; k < ts.length; k++) {
        const t0 = ts[k - 1], t1 = ts[k];
        if (t1 - t0 < 1e-7) continue;
        const p0 = lerp(a, b, t0), p1 = lerp(a, b, t1), m = lerp(a, b, (t0 + t1) / 2);
        const terr = terrEm(m);
        const caminho = agua ? 'agua' : base === 'trem' || fixo ? base : (terrenoEm(m) || (terr && RT.territorios[terr].caminho) || base);
        const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        const ult = out[out.length - 1];
        if (ult && ult.terr === terr && ult.caminho === caminho) { ult.b = p1; ult.px += len; ult.pts.push(p1); }
        else out.push({ a: p0, b: p1, px: len, terr, caminho, pts: [p0, p1], aguaAuto: !agua && caminho === 'agua' });
      }
    }
    out.forEach(x => { x.km = x.px * RT.km_por_px * (fator || 1); });
    return out;
  }
  const inverterPecas = ps => ps.slice().reverse().map(x => Object.assign({}, x, { a: x.b, b: x.a, pts: x.pts.slice().reverse() }));
  function fatorTrecho(t) { const med = kmMedido(t); return t.km_manual > 0 && med > 0 ? t.km_manual / med : 1; }
  function pecasTrecho(t) {
    const G = geo();
    if (G.pecas.has(t.id)) return G.pecas.get(t.id);
    const l = linhaDo(t);
    const ps = l ? pecasDe(l, baseTrecho(t), t.caminho === 'agua', fatorTrecho(t), tipoFixo(t)) : [];
    G.pecas.set(t.id, ps);
    return ps;
  }
  function velPeca(x, tr, t) {
    if (x.voo) return tr.vel;
    const cam = camDe(x.caminho);
    if (cam.fixo) return x.caminho === 'agua' ? modoPeca(x, t).vel : x.caminho === 'trem' ? velTrem() : cam.fixo.vel;
    const m = multDe(x.caminho, tr.base || tr.id);
    let v = m == null ? null : tr.vel * m;
    // Pokémon de escalada leva o grupo montanha acima (qualquer que seja o transporte em terra)
    if (x.caminho === 'montanha' && pkEf('escalada')) v = Math.max(v || 0, pkEf('escalada').vel);
    return v;
  }

  // ══ MOTOR DE CÁLCULO ═══════════════════════════════════════════════════════
  // Liga um ponto livre à rede: projeção nos trechos mais próximos (o mais perto e os
  // que estão quase tão perto quanto ele, até 4) — assim um trecho bloqueado ao lado
  // não isola o ponto — e, se o ponto está num território, ao pin desse local.
  function conectar(pt) {
    const P = px(pt), porTrecho = [];
    for (const t of RT.trechos) {
      const L = linhaDo(t); if (!L) continue;
      const Lp = L.map(px); let best = null;
      for (let i = 1; i < Lp.length; i++) {
        const a = Lp[i - 1], b = Lp[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
        const u = l2 ? Math.max(0, Math.min(1, ((P[0] - a[0]) * dx + (P[1] - a[1]) * dy) / l2)) : 0;
        const Q = [a[0] + dx * u, a[1] + dy * u], d = Math.hypot(P[0] - Q[0], P[1] - Q[1]);
        if (!best || d < best.d) best = { t, i, Q, d, L };
      }
      if (best) porTrecho.push(best);
    }
    porTrecho.sort((a, b) => a.d - b.d);
    if (!porTrecho.length) return [];
    const lim = Math.max(porTrecho[0].d * 2, porTrecho[0].d + 30);
    return porTrecho.filter(c => c.d <= lim).slice(0, 4);
  }
  // há algum território que contém os dois pontos (em %)?
  function mesmoTerr(a, b) {
    const A = px(a), B = px(b);
    return geo().terr.some(t => dentro(A, t.px) && dentro(B, t.px));
  }
  // Saídas de um território: os lugares onde algum trecho cruza a borda dele.
  function saidas(T) {
    const pol = geo().terr.find(t => t.id === T); if (!pol) return [];
    const out = [];
    for (const t of RT.trechos) {
      const L = linhaDo(t); if (!L) continue;
      const Lp = L.map(px);
      for (let i = 1; i < Lp.length; i++) cruzamentos(Lp[i - 1], Lp[i], pol.px).forEach((u, k) => out.push({ t, i, k, Q: lerp(Lp[i - 1], Lp[i], u), L }));
    }
    return out;
  }
  // Liga os pontos livres (partida/chegada) à rede.
  //  • Ponto DENTRO de um território: vai em linha reta até cada SAÍDA do território e segue
  //    pelo trecho dali (não passa pelo pin do local). O cálculo escolhe a saída que levar
  //    mais rápido ao destino. Na chegada é o inverso: entra pela melhor entrada e vai direto.
  //  • Ponto fora de território (ou território sem saídas): liga aos trechos mais próximos.
  function arestasVirtuais(virt) {
    const out = [];
    const lado = (pt, ehOrigem) => {
      const T = terrEm(px(pt)), sai = T ? saidas(T) : [];
      const cands = sai.length ? sai.map(c => Object.assign({ tag: '@' + c.i + '.' + c.k }, c)) : conectar(pt).map(c => Object.assign({ tag: '~' }, c));
      cands.forEach(c => {
        const X = pct(c.Q), t = c.t, ag = t.caminho === 'agua', f = fatorTrecho(t);
        if (ehOrigem) {
          const lig = pecasDe([pt, X], 'trilha', false, 1);
          out.push({ de: '__o', para: t.b, chave: '__o>' + t.id + c.tag + 'b', trecho: t, pecas: lig.concat(pecasDe([X].concat(c.L.slice(c.i)), baseTrecho(t), ag, f, tipoFixo(t))) });
          if (!t.mao_unica) out.push({ de: '__o', para: t.a, chave: '__o>' + t.id + c.tag + 'a', trecho: t, pecas: lig.concat(pecasDe([X].concat(c.L.slice(0, c.i).reverse()), baseTrecho(t), ag, f, tipoFixo(t))) });
        } else {
          const lig = pecasDe([X, pt], 'trilha', false, 1);
          out.push({ de: t.a, para: '__d', chave: t.id + c.tag + 'a>__d', trecho: t, pecas: pecasDe(c.L.slice(0, c.i).concat([X]), baseTrecho(t), ag, f, tipoFixo(t)).concat(lig) });
          if (!t.mao_unica) out.push({ de: t.b, para: '__d', chave: t.id + c.tag + 'b>__d', trecho: t, pecas: pecasDe(c.L.slice(c.i).reverse().concat([X]), baseTrecho(t), ag, f, tipoFixo(t)).concat(lig) });
        }
      });
      // sem saídas desenhadas: também liga ao pin do território
      if (T && !sai.length && posLocal(T)) {
        const lig = pecasDe(ehOrigem ? [pt, posLocal(T)] : [posLocal(T), pt], 'trilha', false, 1);
        out.push(ehOrigem ? { de: '__o', para: T, chave: '__o>pin' + T, trecho: null, pecas: lig } : { de: T, para: '__d', chave: 'pin' + T + '>__d', trecho: null, pecas: lig });
      }
    };
    if (virt.o) lado(virt.o, true);
    if (virt.d) lado(virt.d, false);
    // partida e chegada dentro do MESMO território (inclusive um dentro do outro, como Zarude's Dome em
    // Koen City, ou o pin de um local que fica dentro da cidade): caminhada direta, sem passar por pins
    if (virt.o && virt.d && mesmoTerr(virt.o, virt.d)) out.push({ de: '__o', para: '__d', chave: '__o>__d', trecho: null, pecas: pecasDe([virt.o, virt.d], 'trilha', false, 1) });
    if (virt.o && virt.dReal) { const q = posLocal(virt.dReal); if (q && mesmoTerr(virt.o, q)) out.push({ de: '__o', para: virt.dReal, chave: '__o>>' + virt.dReal, trecho: null, pecas: pecasDe([virt.o, q], 'trilha', false, 1) }); }
    if (virt.d && virt.oReal) { const q = posLocal(virt.oReal); if (q && mesmoTerr(q, virt.d)) out.push({ de: virt.oReal, para: '__d', chave: virt.oReal + '>>__d', trecho: null, pecas: pecasDe([q, virt.d], 'trilha', false, 1) }); }
    return out;
  }
  // Grafo para um transporte. Arestas com algum pedaço que o transporte não percorre ficam de fora.
  function grafo(transpId, virt) {
    const tr = trDe(transpId), adj = {};
    const add = e => { (adj[e.de] = adj[e.de] || []).push(e); };
    const mk = (de, para, chave, trecho, pecas) => {
      let horas = 0;
      for (const x of pecas) { const v = velPeca(x, tr, trecho); if (v == null) return null; horas += x.km / v; }
      const cruza = [...new Set(pecas.map(x => x.terr).filter(x => x && x !== de && x !== para))];
      return { de, para, chave, trecho, pecas, km: pecas.reduce((s, x) => s + x.km, 0), horas, cruza, tr: tr.id };
    };
    for (const t of RT.trechos) {
      const ps = pecasTrecho(t); if (!ps.length) continue;
      const e1 = mk(t.a, t.b, t.id + '>', t, ps); if (e1) add(e1);
      if (!t.mao_unica) { const e2 = mk(t.b, t.a, t.id + '<', t, inverterPecas(ps)); if (e2) add(e2); }
    }
    if (virt) arestasVirtuais(virt).forEach(v => { const e = mk(v.de, v.para, v.chave, v.trecho, v.pecas); if (e) add(e); });
    return adj;
  }
  function inverterGrafo(adj) {
    const r = {};
    for (const u in adj) for (const e of adj[u]) (r[e.para] = r[e.para] || []).push(Object.assign({}, e, { de: e.para, para: u, pecas: inverterPecas(e.pecas) }));
    return r;
  }
  const extraMed = id => { const g = RT.locais[id]; return g ? (num(g.extra_min) + num(g.extra_max)) / 2 : 0; };
  function reqLocal(id, reqs) { const g = RT.locais[id]; return g && g.requisito && !reqs.has(g.requisito) ? nomeDe(id) + ' requer ' + reqRot(g.requisito) : null; }
  function bloqAresta(e, reqs) {
    const r = [], t = e.trecho;
    if (t && t.status === 'fechada') r.push(nomeTrecho(t) + ' está fechado');
    if (t && !reqOk(t, reqs)) r.push(nomeTrecho(t) + ' requer ' + reqTxt(t));
    (e.cruza || []).forEach(id => { const m = reqLocal(id, reqs); if (m) r.push(m); });
    return r;
  }
  const bloqNo = (id, reqs) => { const m = reqLocal(id, reqs); return m ? [m] : []; };

  // Dijkstra por tempo. Regra de travessia (tempo extra / requisito) de um local é
  // aplicada ao SAIR do nó, e ao CRUZAR o território dele numa aresta.
  function dijkstra(adj, orig, dest, o) {
    o = o || {};
    const okE = o.okE || (() => true), okN = o.okN || (() => true);
    const banE = o.banE || new Set(), banN = o.banN || new Set();
    const dist = { [orig]: 0 }, prev = {}, feito = new Set();
    for (;;) {
      let u = null, best = Infinity;
      for (const k in dist) if (!feito.has(k) && dist[k] < best) { best = dist[k]; u = k; }
      if (u == null || u === dest) break;
      feito.add(u);
      const noMeio = u !== orig || o.inicioNoMeio;
      if (noMeio && !okN(u)) continue;
      const extra = noMeio ? extraMed(u) : 0;
      for (const e of adj[u] || []) {
        if (banE.has(e.chave) || banN.has(e.para) || !okE(e)) continue;
        const c = best + extra + e.horas + e.cruza.reduce((s, id) => s + extraMed(id), 0);
        if (c < (dist[e.para] ?? Infinity)) { dist[e.para] = c; prev[e.para] = { de: u, e }; }
      }
    }
    return { dist, prev };
  }
  function caminhoAte(prev, orig, v) {
    if (v !== orig && !(v in prev)) return null;
    const passos = [];
    for (let x = v; x !== orig; x = prev[x].de) passos.unshift(Object.assign({}, prev[x].e, { de: prev[x].de, ate: x }));
    return passos;
  }
  const custo = ps => ps.reduce((h, p, i) => h + p.horas + (i > 0 ? extraMed(p.de) : 0), 0);
  const chaveDe = ps => ps.map(p => p.chave).join(',');
  // k caminhos mais rápidos sem repetir local (algoritmo de Yen)
  function yen(adj, orig, dest, okE, okN, K) {
    const first = caminhoAte(dijkstra(adj, orig, dest, { okE, okN }).prev, orig, dest);
    if (!first || !first.length) return [];
    const A = [first], B = [], vistos = new Set([chaveDe(first)]);
    for (let k = 1; k < K; k++) {
      const ult = A[k - 1], nos = [orig].concat(ult.map(p => p.ate));
      for (let i = 0; i < nos.length - 1; i++) {
        const spur = nos[i], raiz = ult.slice(0, i), raizK = chaveDe(raiz), banE = new Set();
        for (const p of A) if (p.length > i && chaveDe(p.slice(0, i)) === raizK) banE.add(p[i].chave);
        const sp = caminhoAte(dijkstra(adj, spur, dest, { okE, okN, banE, banN: new Set(nos.slice(0, i)), inicioNoMeio: i > 0 }).prev, spur, dest);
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
  function sobreposicao(a, b) {
    const kb = new Set(b.passos.map(p => p.trecho && p.trecho.id).filter(Boolean));
    let comum = 0;
    a.passos.forEach(p => { if (p.trecho && kb.has(p.trecho.id)) comum += p.km; });
    return comum / Math.max(1e-9, Math.min(a.kmBruto, b.kmBruto));
  }

  // Monta a OPÇÃO a partir dos passos: aplica território de partida/chegada, terrenos,
  // regras dos locais atravessados e calcula km/tempo (com faixa).
  function opcao(passos, reqs, ctx, extra) {
    const { orig, dest } = ctx;
    const pecas = [];
    passos.forEach((p, i) => {
      if (p.voo) { const a = px(posLocal(p.de)), b = px(posLocal(p.ate)), pts = p.ptsVoo || [a, b]; pecas.push({ voo: true, a, b, pts, desvio: !!p.ptsVoo && p.ptsVoo.length > 2, px: Math.hypot(b[0] - a[0], b[1] - a[1]), km: p.km, terr: null, caminho: 'voo', passo: i, tr: p.tr || 'voo' }); }
      else p.pecas.forEach(x => pecas.push(Object.assign({}, x, { passo: i, tr: p.tr })));
    });
    // chegada: ao ENTRAR no território do destino · partida: ao SAIR do território de origem
    let ini = 0, fim = pecas.length, kOrig = -1;
    if (temTerr(dest)) { const k = pecas.findIndex(x => x.terr === dest); if (k >= 0) fim = k; }
    if (temTerr(orig)) { for (let i = 0; i < fim; i++) if (pecas[i].terr === orig) kOrig = i; ini = kOrig + 1; }
    const cont = pecas.slice(ini, fim);
    let km = 0, horas = 0;
    cont.forEach(x => { const t = passos[x.passo] && passos[x.passo].trecho, v = velPeca(x, trDe(x.tr), t); if (x.caminho === 'agua' && !x.voo) x.modo = modoPeca(x, t).m; x.vel = v; x.horas = v ? x.km / v : 0; km += x.km; horas += x.horas; });
    // clima do dia da partida em cada pedaço: deixa mais lento ou fecha (Fly/Surf/balsa/terra)
    const cl = climaNaRota(cont, passos);
    horas += cl.extraH;
    // faixa da partida: o grupo pode estar em qualquer ponto do território de origem
    let origKm = 0, origH = 0;
    if (kOrig >= 0) {
      const saida = cont.length ? cont[0].a : pecas[kOrig].b;
      const pol = geo().terr.find(t => t.id === orig);
      if (pol) {
        origKm = Math.max(...pol.px.map(v => Math.hypot(v[0] - saida[0], v[1] - saida[1]))) * RT.km_por_px;
        const trx = trDe((passos[0] && passos[0].tr) || 'pe');
        const v = velPeca({ caminho: RT.territorios[orig].caminho || 'estrada' }, trx) || trDe('pe').vel;
        origH = origKm / v;
      }
    }
    // por onde passa (territórios atravessados + pins de junção), em ordem
    const seq = [orig];
    let pv = cont.length ? cont[0].passo : null;
    cont.forEach(x => {
      for (let j = pv; j < x.passo; j++) seq.push(passos[j].ate);
      pv = x.passo;
      if (x.terr) seq.push(x.terr);
    });
    seq.push(dest);
    const seqV = seq.filter(id => !ehJunc(id)); // entroncamentos não aparecem para o jogador
    const nos = seqV.filter((id, i) => id && id !== seqV[i - 1]);
    // ponto marcado já diz em qual território está ("Ponto marcado em Rota 1"): não repete
    if (virtual(orig) && rtPonto.o && nos[1] === terrEm(px(rtPonto.o))) nos.splice(1, 1);
    if (virtual(dest) && rtPonto.d && nos.length > 2 && nos[nos.length - 2] === terrEm(px(rtPonto.d))) nos.splice(nos.length - 2, 1);
    const inter = [...new Set(nos.slice(1, -1).filter(id => id !== orig && id !== dest && !virtual(id)))];
    let hmin = horas, hmax = horas + origH;
    const extras = [];
    inter.forEach(id => {
      const g = RT.locais[id];
      if (g && (num(g.extra_min) || num(g.extra_max))) { hmin += num(g.extra_min); hmax += num(g.extra_max); extras.push({ id, min: num(g.extra_min), max: num(g.extra_max), nota: g.nota }); }
    });
    const usados = [...new Set(cont.map(x => x.passo))].map(i => passos[i]);
    const bloq = cl.bloq.slice(), reqUsados = new Set();
    usados.forEach(p => {
      const t = p.trecho; if (!t) return;
      if (t.status === 'fechada') { const m = nomeTrecho(t) + ' está fechado'; if (!bloq.includes(m)) bloq.push(m); }
      const rl = reqsT(t);
      if (rl.length) { const ok = reqOk(t, reqs); rl.filter(q => q !== 'Balsa' && q !== 'Trem' && (!ok || reqs.has(q))).forEach(q => reqUsados.add(q)); if (!ok) { const m = nomeTrecho(t) + ' requer ' + reqTxt(t); if (!bloq.includes(m)) bloq.push(m); } }
    });
    inter.forEach(id => { const g = RT.locais[id]; if (g && g.requisito) { reqUsados.add(g.requisito); const m = reqLocal(id, reqs); if (m && !bloq.includes(m)) bloq.push(m); } });
    const temMar = cont.some(x => x.caminho === 'agua'), temTerra = cont.some(x => !x.voo && x.caminho !== 'agua');
    const tipo = cont.some(x => x.voo) ? { i: 'aviao', label: 'Aéreo' }
      : temMar && temTerra ? { i: 'bussola', label: 'Misto · terra e mar' }
      : temMar ? { i: 'barco', label: 'Marítimo' } : { i: 'pe', label: 'Terrestre' };
    return Object.assign({
      passos, pecas, ini, fim, cont, nos, km, kmMax: km + origKm, origKm, hmin, hmax, hmed: (hmin + hmax) / 2,
      kmBruto: passos.reduce((s, p) => s + p.km, 0), extras, bloq, reqUsados: [...reqUsados], tipo, chave: chaveDe(passos), orig, dest, climaAv: cl.av,
    }, extra || {});
  }

  function virtDe(orig, dest) {
    const v = {};
    if (orig === '__o' && rtPonto.o) v.o = rtPonto.o;
    if (dest === '__d' && rtPonto.d) v.d = rtPonto.d;
    if (v.o && !virtual(dest)) v.dReal = dest;     // o outro lado é um local/entroncamento de verdade
    if (v.d && !virtual(orig)) v.oReal = orig;
    return v.o || v.d ? v : null;
  }
  // já está no destino? (ponto de partida dentro do território de chegada, ou vice-versa)
  function jaNoDestino(orig, dest) {
    const pO = virtual(orig) ? rtPonto.o : null, pD = virtual(dest) ? rtPonto.d : null;
    const dentroDe = (p, id) => { const t = geo().terr.find(x => x.id === id); return !!t && dentro(px(p), t.px); };
    if (pO && temTerr(dest) && dentroDe(pO, dest)) return true;
    if (pD && temTerr(orig) && dentroDe(pD, orig)) return true;
    return false;
  }

  function calcularOpcoes(orig, dest, transpId, reqs) {
    if (!orig || !dest || orig === dest) return null;
    if (jaNoDestino(orig, dest)) return { ok: [], bloq: [], jaLa: true };
    const ctx = { orig, dest }, virt = virtDe(orig, dest);
    if (trDe(transpId).linhaReta) return opcoesVoo(orig, dest, reqs, virt, transpId);
    const adj = grafo(transpId, virt);
    const okE = e => !bloqAresta(e, reqs).length, okN = id => !bloqNo(id, reqs).length;
    const escolhe = (lista, ja, max) => {
      const out = [];
      for (const o of lista) {
        if (out.length >= max) break;
        if (ja.concat(out).some(x => x.chave === o.chave || sobreposicao(o, x) > RT_SOBREPOSICAO)) continue;
        out.push(o);
      }
      return out;
    };
    const ord = l => l.sort((a, b) => a.hmed - b.hmed);
    const ok = escolhe(ord(yen(adj, orig, dest, okE, okN, 12).map(p => opcao(p, reqs, ctx)).filter(o => !o.bloq.length)), [], RT_MAX_OPCOES);
    const todos = ord(yen(adj, orig, dest, () => true, () => true, 12).map(p => opcao(p, reqs, ctx)).filter(o => o.bloq.length));
    // caminhos que existem a pé, mas que ESTE transporte não percorre (ex.: Mach Bike na neve)
    let proib = [];
    if (transpId !== 'pe') {
      const tr = trDe(transpId);
      proib = ord(yen(grafo('pe', virt), orig, dest, okE, okN, 8).map(p => opcao(p, reqs, ctx))).map(o => {
        const m = [];
        o.cont.forEach(x => {
          if (!x.voo && velPeca(x, tr) == null) {
            const onde = x.terr ? 'em ' + nomeDe(x.terr) : nomeTrecho(o.passos[x.passo].trecho);
            const txt = `${tr.label} não percorre ${camDe(x.caminho).label} (${onde})`;
            if (!m.includes(txt)) m.push(txt);
          }
        });
        return m.length ? Object.assign(o, { bloq: o.bloq.concat(m), aPe: true }) : null;
      }).filter(Boolean);
    }
    return { ok, bloq: escolhe(todos.concat(proib), ok, RT_MAX_BLOQ) };
  }

  // Voo: linha reta entre locais com pouso; partida/chegada sem pouso → perna a pé.
  function opcoesVoo(orig, dest, reqs, virt, tid) {
    const tr = trDe(tid || 'voo'), adjPe = grafo('pe', virt);
    const okE = e => !bloqAresta(e, reqs).length, okN = id => !bloqNo(id, reqs).length;
    // Fly com Pokémon do Time: sai de onde o grupo está e pousa onde quiser (só locais marcados "sem pouso" ficam de fora)
    // "sem pouso" é regra do Flying Táxi; com o próprio Pokémon o grupo pousa onde quiser, menos em área perigosa
    // local com os voos fechados por um evento regional também conta como sem pouso: voa até o mais perto e segue a pé
    const catV = tr.id === 'fly' ? 'fly' : 'taxi', fechado = id => { const p = perigoVoo(px(posLocal(id)), dataPartida(), catV); return !!(p && p.evento); };
    const semPouso = id => (tr.id === 'fly' ? false : semPousoTaxi(id)) || fechado(id);
    const pousos = locais().map(l => l.id).filter(id => !semPouso(id));
    let ini = [], fim = [], a = orig, b = dest;
    if (semPouso(orig)) {
      const { dist, prev } = dijkstra(adjPe, orig, null, { okE, okN });
      a = pousos.filter(id => id !== orig && id in dist).sort((x, y) => dist[x] - dist[y])[0];
      if (!a) return { ok: [], bloq: [], erro: `${nomeDe(orig)} não tem pouso de Flying Táxi e nenhum local com pouso é alcançável a pé a partir dele.` };
      ini = caminhoAte(prev, orig, a);
    }
    if (semPouso(dest)) {
      const { dist, prev } = dijkstra(inverterGrafo(adjPe), dest, null, { okE, okN });
      b = pousos.filter(id => id !== dest && id in dist).sort((x, y) => dist[x] - dist[y])[0];
      if (!b) return { ok: [], bloq: [], erro: `${nomeDe(dest)} não tem pouso de Flying Táxi e não dá para chegar lá a pé a partir de nenhum local com pouso.` };
      fim = caminhoAte(prev, dest, b).reverse().map(p => Object.assign({}, p, { de: p.ate, ate: p.de, pecas: inverterPecas(p.pecas) }));
    }
    const passos = ini.slice();
    let desvioTxt = '';
    if (a !== b) {
      const rv = rotaVoo(px(posLocal(a)), px(posLocal(b)), tr.id === 'fly' ? 'fly' : 'taxi', dataPartida());
      if (rv.erro) return { ok: [], bloq: [], erro: rv.erro };
      const km = compPx(rv.pts.map(pct)) * RT.km_por_px;
      if (rv.motivo) desvioTxt = `Desvio de +${fmtKm(Math.max(0, km - kmLinhaReta(a, b)))} para contornar ${rv.motivo}`;
      passos.push({ de: a, ate: b, voo: true, km, horas: km / tr.vel, tr: tr.id, chave: 'voo:' + a + '>' + b, ptsVoo: rv.pts });
    }
    passos.push(...fim);
    const o = opcao(passos, reqs, { orig, dest }, {
      avisoVoo: [semPouso(orig) ? `${nomeDe(orig)} ${fechado(orig) ? 'está sem voos por causa do evento climático' : 'não tem pouso'}: a pé até ${nomeDe(a)}` : '', semPouso(dest) ? `${nomeDe(dest)} ${fechado(dest) ? 'está sem voos por causa do evento climático' : 'não tem pouso'}: voo até ${nomeDe(b)} e o resto a pé` : '', desvioTxt].filter(Boolean),
    });
    return o.bloq.length ? { ok: [], bloq: [o] } : { ok: [o], bloq: [] };
  }

  // ── Rota aérea: linha reta, contornando áreas perigosas e o mau tempo do dia ──
  // Bloqueia: terrenos marcados "bloqueia voo" e, no dia da partida, condições/eventos que fecham este voo.
  // Se a linha reta passa, voa reto; senão procura o contorno mais curto numa grade (A*) e alisa o traçado.
  // velocidade que sobra por meio de viagem: tabela do clima ou do evento, mais o que o evento regional fecha (ev.bloqueia)
  function tabClima(c) {
    const t = (c.ev && c.ev.efeito) || CLIMA_VIAGEM[c.icon], b = c.ev && c.ev.bloqueia;
    return b ? Object.assign({}, t, ...b.map(k => ({ [k]: null }))) : t;
  }
  function perigoVoo(q, data, cat) {
    for (const a of geo().semVoo) if (dentro(q, a.px)) return { tipo: 'area', nome: a.nome || 'uma área perigosa' };
    const c = climaRota(q, data); if (!c) return null;
    if (c.ev && c.ev.fecha_trechos) return { tipo: 'clima', nome: 'o evento ' + nomeEvento(c.ev) };
    const tab = tabClima(c), ev = c.ev && c.ev.bloqueia && c.ev.bloqueia.includes(cat);
    return tab && cat in tab && tab[cat] == null ? { tipo: 'clima', evento: ev, nome: (ev || c.ev && c.ev.efeito ? nomeEvento(c.ev) : c.nome).toLowerCase() } : null;
  }
  const txtPerigo = (r, staff) => r.tipo === 'area' ? (staff ? r.nome : 'uma área perigosa') : (staff ? r.nome : 'o mau tempo');
  function rotaVoo(a, b, cat, data) {
    const { W, H } = imgTam(), cel = Math.max(W, H) / 140, staff = staffOk();
    const cache = new Map(), perigo = q => { const k = Math.round(q[0] / (cel / 2)) + ',' + Math.round(q[1] / (cel / 2)); if (!cache.has(k)) cache.set(k, perigoVoo(q, data, cat)); return cache.get(k); };
    const livre = (p, q, ignIni) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.ceil(d / (cel / 2))); for (let k = 1; k <= n; k++) { const r = perigo(lerp(p, q, k / n)); if (r && !(ignIni && dentroIni(lerp(p, q, k / n)))) return r; } return null; };
    const ini = perigo(a), dentroIni = q => ini && Math.hypot(q[0] - a[0], q[1] - a[1]) < cel * 6 && perigo(q); // decolando de dentro de uma área ruim: deixa sair
    if (ini && ini.evento) return { erro: `Não dá para decolar daqui: ${staff ? 'o evento ' + ini.nome : 'o evento climático'} fecha os voos neste local.` };
    const fim = perigo(b);
    if (fim && fim.evento) return { erro: `Não dá para pousar no destino: ${staff ? 'o evento ' + fim.nome : 'o evento climático'} fecha os voos neste local.` };
    if (fim) return { erro: `Não dá para pousar no destino: ${txtPerigo(fim, staff)} cobre o local de chegada${fim.tipo === 'clima' ? ' neste dia' : ''}.` };
    const reto = livre(a, b, true);
    if (!reto) return { pts: [a, b] };
    // A* numa grade de ~140 colunas
    const cols = Math.ceil(W / cel), rows = Math.ceil(H / cel), id = (i, j) => j * cols + i, cen = (i, j) => [(i + 0.5) * cel, (j + 0.5) * cel];
    const ci = q => [Math.min(cols - 1, Math.max(0, Math.floor(q[0] / cel))), Math.min(rows - 1, Math.max(0, Math.floor(q[1] / cel)))];
    const [si, sj] = ci(a), [gi, gj] = ci(b), g = new Map([[id(si, sj), 0]]), de = new Map(), feito = new Set();
    const heap = [[Math.hypot(gi - si, gj - sj), si, sj]];
    const push = e => { heap.push(e); let k = heap.length - 1; while (k) { const m = (k - 1) >> 1; if (heap[m][0] <= heap[k][0]) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } };
    const pop = () => { const top = heap[0], ult = heap.pop(); if (heap.length) { heap[0] = ult; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    let achou = false, passos = 0;
    while (heap.length && passos++ < 40000) {
      const [, i, j] = pop(), k = id(i, j); if (feito.has(k)) continue; feito.add(k);
      if (i === gi && j === gj) { achou = true; break; }
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= cols || nj >= rows) continue;
        const nk = id(ni, nj); if (feito.has(nk)) continue;
        const c = cen(ni, nj); if (perigo(c) && !dentroIni(c) && !(ni === gi && nj === gj)) continue;
        const ng = g.get(k) + (di && dj ? Math.SQRT2 : 1);
        if (ng < (g.get(nk) ?? Infinity)) { g.set(nk, ng); de.set(nk, k); push([ng + Math.hypot(gi - ni, gj - nj), ni, nj]); }
      }
    }
    if (!achou) return { erro: `Não há como voar até lá: ${txtPerigo(reto, staff)} fecha o caminho${reto.tipo === 'clima' ? ' neste dia' : ''} e não dá para contornar.` };
    const cam = []; for (let k = id(gi, gj); k != null; k = de.get(k)) cam.unshift(cen(k % cols, Math.floor(k / cols)));
    cam[0] = a; cam[cam.length - 1] = b;
    // alisa: liga cada ponto ao mais distante que dá para alcançar em linha reta
    const out = [a]; let i = 0;
    while (i < cam.length - 1) { let j = cam.length - 1; while (j > i + 1 && livre(cam[i], cam[j], true)) j--; out.push(cam[j]); i = j; }
    // tudo o que a linha reta atravessaria (para explicar o desvio)
    const nomes = new Set(), d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(d / (cel / 2)));
    for (let k = 1; k <= n; k++) { const r = perigo(lerp(a, b, k / n)); if (r) nomes.add(txtPerigo(r, staff)); }
    return { pts: out, motivo: [...nomes].join(' e ') || txtPerigo(reto, staff) };
  }

  // ── Clima na rota (protótipo) ──
  // Condição do DIA da partida no meio de cada pedaço. Fator = velocidade que sobra; null = não dá.
  // Para o player o aviso é genérico ("o tempo deixa X mais lento"); a condição exata só a administração vê
  // (a regra do mapa: o player só vê o clima de onde o próprio personagem está).
  const CLIMA_VIAGEM = {
    tempestade: { terra: 0.6, fly: null, taxi: null, surf: null, balsa: 0.5 },
    neve:       { terra: 0.6, fly: 0.7, taxi: 0.8, surf: 0.8, balsa: 0.9 },
    vento:      { terra: 0.9, fly: 0.6, taxi: 0.75, surf: 0.6, balsa: 0.7 },
    neblina:    { terra: 0.85, fly: 0.7, taxi: 0.8, surf: 0.85, balsa: 0.8 },
    chuva:      { terra: 0.85, fly: 0.85, taxi: 0.9, surf: 0.9, balsa: 0.95 },
    cinzas:     { terra: 0.7, fly: null, taxi: null, surf: 0.8, balsa: 0.8 },
    garoa:      { terra: 0.95, fly: 0.95, taxi: 1, surf: 1, balsa: 1 },
    granizo:    { terra: 0.7, fly: null, taxi: 0.7, surf: 0.8, balsa: 0.8 },
    areia:      { terra: 0.6, fly: 0.6, taxi: 0.7, surf: 1, balsa: 1 },
  };
  const CAT_LABEL = { terra: 'por terra', fly: 'Fly', taxi: 'Flying Táxi', surf: 'Surf', mergulho: 'Dive', balsa: 'a balsa', trem: 'o trem' };
  Object.values(CLIMA_VIAGEM).forEach(r => { r.mergulho = 1; if (!('trem' in r)) r.trem = 1; }); // debaixo d'água o tempo não atrapalha
  Object.assign(CLIMA_VIAGEM.neve, { trem: 0.7 }); Object.assign(CLIMA_VIAGEM.tempestade, { trem: 0.8 }); Object.assign(CLIMA_VIAGEM.cinzas, { trem: 0.8 });
  if (CLIMA_VIAGEM.granizo) CLIMA_VIAGEM.granizo.trem = 0.85; if (CLIMA_VIAGEM.areia) CLIMA_VIAGEM.areia.trem = 0.8;
  const rtClimaCache = new Map();
  function catPeca(x) { if (x.voo) return x.tr === 'fly' ? 'fly' : 'taxi'; if (x.caminho === 'trem') return 'trem'; if (x.caminho === 'agua') return x.modo || (pkEf('surf') ? 'surf' : 'balsa'); return 'terra'; }
  const dataPartida = () => new Date(rtPartidaEm && rtPartidaEm > agora() ? rtPartidaEm : agora());
  // caverna = pedaço de trecho do tipo Caverna: clima de caverna (do tipo do local, se houver), não o da superfície em cima
  function climaRota(q, data, caverna) {
    if (!WC() || !(RT.climas || []).length || RT.clima_rota === false) return null;
    const T = terrEm(q), nome = T ? nomeDe(T) : undefined;
    const k = [rtVer, rtEvVer, Math.round(q[0] / 4), Math.round(q[1] / 4), WC().fmtData(WC().brDe(data)), nome, caverna ? 'sub' : ''].join('|');
    if (rtClimaCache.has(k)) return rtClimaCache.get(k);
    let c = null;
    try {
      const pp = pct(q), r = climaPt({ x: pp[0], y: pp[1] }, data, Object.assign(optsClima(), { nomeLocal: nome }, caverna ? { camada: 'subterraneo', perfilSub: T ? lugarClima({ tipo: 'local', id: T }).perfil_sub : null } : null));
      if (r) c = { icon: r.condicao.icon, nome: r.condicao.nome, ev: (r._debug && r._debug.forcado) || null };
    } catch (e) {}
    if (rtClimaCache.size > 3000) rtClimaCache.clear();
    rtClimaCache.set(k, c); return c;
  }
  const nomeEvento = ev => ev.nota || ((WC() && WC().CONDICOES[ev.condicao]) || {}).nome || 'Evento climático';
  function climaNaRota(cont, passos) {
    const out = { extraH: 0, bloq: [], av: [] };
    if (!WC() || !(RT.climas || []).length || RT.clima_rota === false) return out;
    const data = dataPartida(), staff = staffOk(), add = (l, t) => { if (!l.includes(t)) l.push(t); };
    cont.forEach(x => {
      if (!x.horas || !x.pts || x.pts.length < 2) return;
      // amostra o pedaço a cada ~40 km (até 8 pontos) e fica com o pior: um voo longo atravessa várias zonas
      const t = passos[x.passo] && passos[x.passo].trecho, cat = catPeca(x), ptsP = x.pts.map(q => pct(q)), n = Math.max(1, Math.min(8, Math.ceil((x.km || 0) / 40)));
      const ondeDe_ = q => x.terr ? nomeDe(x.terr) : t ? nomeTrecho(t) : x.voo ? (terrEm(q) ? 'a rota aérea perto de ' + nomeDe(terrEm(q)) : 'a rota aérea') : 'o caminho';
      let pior = null;
      for (let k = 0; k < n; k++) {
        const q = pontoNaLinha(ptsP, (k + 0.5) / n).q, c = climaRota(q, data, !x.voo && x.caminho === 'caverna'); if (!c) continue;
        if (c.ev && c.ev.fecha_trechos) { if (x.voo) continue; pior = { fecha: true, c, q }; break; }
        const tab = tabClima(c); if (!tab || !(cat in tab)) continue;
        const f = tab[cat];
        if (f == null) { if (!x.voo && (!pior || pior.f != null)) pior = { f: null, c, q }; continue; }
        if (!pior || (pior.f != null && f < pior.f)) pior = { f, c, q };
      }
      if (!pior) return;
      const em = o => /^a /.test(o) ? 'n' + o : 'em ' + o;
      const c = pior.c, onde = ondeDe_(pior.q), f = pior.f, cn = c.ev && c.ev.efeito ? nomeEvento(c.ev) : c.nome;
      if (pior.fecha) return add(out.bloq, staff ? `Evento "${nomeEvento(c.ev)}" fecha ${onde}` : `${onde} está fechado por um evento climático`);
      if (f == null) return add(out.bloq, staff ? `${cn} ${em(onde)}: sem ${CAT_LABEL[cat]} neste dia` : `O tempo não permite ${CAT_LABEL[cat]} ${em(onde)} neste dia`);
      if (f >= 1) return;
      const extra = x.horas / f - x.horas; x.horas += extra; x.vel = (x.vel || 0) * f; x.climaF = f; out.extraH += extra;
      add(out.av, staff ? `${cn} ${em(onde)}: ${CAT_LABEL[cat]} ${Math.round((1 - f) * 100)}% mais lento` : `O tempo deixa ${onde} mais lento neste dia (${CAT_LABEL[cat]})`);
    });
    return out;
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
      ligarVertices(s);
    }
    const { W, H } = imgTam();
    s.setAttribute('viewBox', `0 0 ${W} ${H}`);
    return s;
  }
  const ptsPct = pontos => pontos.map(p => px(p).map(v => v.toFixed(1)).join(',')).join(' ');
  const ptsPx = pontos => pontos.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
  const painelAberto = () => { const p = $('rtPanel'); return !!(p && p.classList.contains('open')); };
  function opcaoSelecionada() {
    if (!rtOpcoes) return null;
    const todas = rtOpcoes.ok.concat(rtOpcoes.bloq);
    return todas.find(o => o.chave === rtSelChave) || todas[0] || null;
  }
  // Camada HTML de etiquetas (km, nomes, mini-locais). Fica FORA da camada ampliada do mapa
  // (senão o texto sai borrado no zoom): cada etiqueta é posicionada em coordenadas de tela
  // a partir do zoom/deslocamento atuais (--sc, --px, --py, atualizados a cada movimento).
  function labels() {
    let d = $('rtLabels');
    if (!d) {
      const canvas = $('mapaCanvas');
      if (!canvas) return null;
      d = document.createElement('div'); d.id = 'rtLabels';
      canvas.parentNode.insertBefore(d, canvas.nextSibling);
    }
    return d;
  }
  const lab = (q, html, cls) => `<div class="rt-lab${cls ? ' ' + cls : ''}" style="--x:${q[0].toFixed(1)}px;--y:${q[1].toFixed(1)}px">${html}</div>`;
  // some com as etiquetas durante uma animação de zoom (elas não acompanham a transição)
  function esconderEtiquetas(ms) { const d = labels(); if (!d) return; d.classList.add('rt-anim'); clearTimeout(d._t); d._t = setTimeout(() => d.classList.remove('rt-anim'), ms); }
  function svgTerritorio(id, cls) {
    const cor = corTipo((loc(id) || {}).tipo);
    return `<polygon points="${ptsPct(RT.territorios[id].pts)}" class="${cls}" style="fill:${cor};stroke:${cor}"/>`;
  }
  function labTerritorio(id) {
    const t = RT.territorios[id];
    return lab(centroide(t.pts.map(px)), `<span class="rt-lab-ter"><i style="background:${corTipo((loc(id) || {}).tipo)}"></i>${esc(nomeDe(id))}${t.caminho ? '<em>' + esc(camDe(t.caminho).label) + '</em>' : ''}</span>`);
  }
  // hachuras dos terrenos pintados (menos "pesadas" que uma mancha de cor)
  function defs() {
    const hach = (id, c, ang) => `<pattern id="${id}" patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(${ang})"><rect width="7" height="7" fill="${c}" fill-opacity=".10"/><line x1="0" y1="0" x2="0" y2="7" stroke="${c}" stroke-width="2.4" stroke-opacity=".55"/></pattern>`;
    return '<defs>' + Object.keys(RT_CAMINHOS).map(k => hach('rt-h-' + k, RT_CAMINHOS[k].cor, 45)).join('')
      + Object.keys(MICRO_COR).map(k => hach('rt-m-' + k, MICRO_COR[k], -45)).join('') + '</defs>';
  }

  // O que aparece no mapa:
  //  • painel fechado → nada (só um desenho em andamento, se houver);
  //  • aba Viagem     → SÓ o caminho escolhido + territórios de partida/chegada;
  //  • aba Rede       → territórios, terrenos e trechos (para editar);
  //  • visão da área  → o resto do mapa escurecido + os mini-locais do local.
  function rtRender() {
    const s = svg(), Ld = labels();
    if (!s || !Ld) return;
    const aberto = painelAberto() && !rtArea, rede = aberto && rtAba === 'rede';
    let h = defs(), l = '';
    if (rede && rtVer_.territorios) Object.keys(RT.territorios).filter(temTerr).forEach(id => { h += svgTerritorio(id, 'rt-ter' + (rtVert && rtVert.tipo === 'terr' && rtVert.id === id ? ' rt-sel' : '')); l += labTerritorio(id); });
    const abaClima = aberto && rtAba === 'clima';
    if (abaClima && rtCalor) { const c = camadaCalor(); if (c) h += `<image href="${c}" x="0" y="0" width="${imgTam().W}" height="${imgTam().H}" preserveAspectRatio="none" class="rt-calor"/>`; }
    if (abaClima && rtVer_.climas) (RT.climas || []).forEach(z => {
      if ((z.pts || []).length < 3) return;
      const cor = corZona(z.zona), sel = rtVert && rtVert.tipo === 'clima' && rtVert.id === z.id;
      h += `<polygon points="${ptsPct(z.pts)}" class="rt-clima${sel ? ' rt-sel' : ''}${rtCalor ? ' rt-clima-calor' : ''}" style="fill:${cor};stroke:${cor}"><title>${esc(nomeZona(z))}</title></polygon>`;
      l += lab(centroide(z.pts.map(px)), `<span class="rt-lab-ter"><i style="background:${cor}"></i>${esc(z.nome || z.zona)}${z.nome ? '<em>' + esc(z.zona) + '</em>' : ''}${temAjuste(z) ? ' ✎' : ''}</span>`);
    });
    if (abaClima && rtVer_.climas) (RT.microclimas || []).forEach(z => {
      if ((z.pts || []).length < 3) return;
      const cor = MICRO_COR[z.tipo] || '#555', sel = rtVert && rtVert.tipo === 'micro' && rtVert.id === z.id;
      h += `<polygon points="${ptsPct(z.pts)}" class="rt-micro${sel ? ' rt-sel' : ''}" style="fill:url(#rt-m-${esc(z.tipo)});stroke:${cor}"><title>${esc(z.nome || microLabel(z.tipo))}</title></polygon>`;
      l += lab(centroide(z.pts.map(px)), `<span class="rt-lab-ter rt-lab-micro"><i style="background:${cor}"></i>${esc(z.nome || microLabel(z.tipo))}${z.tipo === 'montanha' ? '<em>' + fmtAlt(z.alt) + '</em>' : ''}</span>`);
    });
    if (abaClima) Object.entries(lugaresProprios()).forEach(([id, g]) => { const q = posLocal(id); if (q && g) l += lab(px(q), `<span class="rt-lab-camada">${g.camada === 'subterraneo' ? '⬇ subterrâneo' : ''}${g.camada === 'subterraneo' && g.altitude ? ' · ' : ''}${g.altitude ? '▲ ' + fmtAlt(g.altitude) : ''}</span>`, 'rt-lab-cam'); });
    if (abaClima && rtClimaPt) l += lab(px(rtClimaPt.p), cartaoClima(rtClimaPt), 'rt-lab-clima');
    if (rede && rtVer_.terrenos) (RT.terrenos || []).forEach(p => {
      if ((p.pts || []).length < 3) return;
      const sv = p.caminho === '_voo', cam = sv ? { label: 'Bloqueio de voo', cor: '#dc2626' } : camDe(p.caminho), sel = rtVert && rtVert.tipo === 'pat' && rtVert.id === p.id ? ' rt-sel' : '';
      h += `<polygon points="${ptsPct(p.pts)}" class="rt-pat${sel}" style="fill:${sv ? 'rgba(220,38,38,.14)' : `url(#rt-h-${esc(p.caminho)})`};stroke:${cam.cor}"><title>${esc(p.nome || cam.label)}${!sv && p.bloqueia_voo ? ' · bloqueia voo' : ''}</title></polygon>`;
      if (sv || p.bloqueia_voo) h += `<polygon points="${ptsPct(p.pts)}" class="rt-semvoo"/>`;
    });
    if (rede && rtVer_.trechos) {
      for (const t of RT.trechos) {
        const l2 = linhaDo(t); if (!l2) continue;
        const cam = camDe(t.caminho), pts = ptsPct(l2), fechada = t.status === 'fechada';
        const dash = fechada ? 'rt-d-fechada' : (t.caminho === 'agua' ? 'rt-d-agua' : baseTrecho(t) === 'trem' ? 'rt-d-trem' : (t.rascunho ? 'rt-d-rasc' : ''));
        const edit = !rtDraw && !rtVert;
        h += `<g class="rt-trecho${edit ? ' rt-clicavel' : ''}" data-id="${esc(t.id)}">` +
          `<title>${t.nome ? esc(t.nome) + ' · ' : ''}${esc(nomeDe(t.a))} ${t.mao_unica ? '→' : '↔'} ${esc(nomeDe(t.b))} · ${fmtKm(kmTrecho(t))} · ${esc(cam.label)}${reqsT(t).length ? ' · requer ' + esc(reqTxt(t)) : ''}${fechada ? ' · FECHADA' : ''}</title>` +
          `<polyline points="${pts}" class="rt-hit"/><polyline points="${pts}" class="rt-casing"/>` +
          `<polyline points="${pts}" class="rt-linha ${dash}" stroke="${fechada ? '#e5484d' : cam.cor}"/>` +
          (t.mao_unica ? seta(l2.map(px), fechada ? '#e5484d' : cam.cor) : '') + `</g>`;
      }
    }
    const viagem = aberto && rtAba === 'viagem';
    const sel = viagem ? opcaoSelecionada() : null;
    if (viagem) [rtOrig, rtDest].forEach(id => { if (temTerr(id)) h += svgTerritorio(id, 'rt-ter rt-ter-od'); });
    if (sel) {
      const bloq = sel.bloq.length > 0;
      sel.pecas.forEach((x, i) => {
        const conta = i >= sel.ini && i < sel.fim, pts = ptsPx(x.pts);
        if (!conta) { h += `<polyline points="${pts}" class="rt-fora"/>`; return; }
        h += `<polyline points="${pts}" class="rt-caminho-glow"/>`;
        h += x.voo ? `<polyline points="${pts}" class="rt-voo"/>`
          : `<polyline points="${pts}" class="rt-caminho${bloq ? ' rt-caminho-bloq' : ''}${x.caminho === 'agua' ? ' rt-d-agua2' : ''}"/>`;
      });
      const porPasso = new Map();
      sel.cont.forEach(x => { const g = porPasso.get(x.passo) || { km: 0, maior: null }; g.km += x.km; if (!g.maior || x.px > g.maior.px) g.maior = x; porPasso.set(x.passo, g); });
      porPasso.forEach(g => { if (g.km < 0.05) return; const m = meio(g.maior.pts); m[1] += 6; l += lab(m, `<span class="rt-lab-km${bloq ? ' bloq' : ''}">${esc(fmtKm(g.km))}</span>`); });
    }
    if (viagem) ['__o', '__d'].forEach(id => { if ((id === rtOrig || id === rtDest) && posLocal(id)) l += lab(px(posLocal(id)), `<span class="rt-lab-marca${id === '__d' ? ' d' : ''}"></span>`); });
    if (rtDraw && rtDraw.modo === 'trecho' && rtDraw.a) {
      const l2 = [posLocal(rtDraw.a)].concat(rtDraw.pts);
      if (rtDraw.mouse) l2.push(rtDraw.mouse);
      if (l2.length > 1) h += `<polyline points="${ptsPct(l2)}" class="rt-desenho"/>`;
      rtDraw.pts.forEach(p => { const q = px(p); h += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" class="rt-ponto"/>`; });
    }
    if (rtDraw && rtDraw.modo === 'poli') {
      const l2 = rtDraw.pts.slice(); if (rtDraw.mouse) l2.push(rtDraw.mouse);
      if (l2.length > 2) h += `<polygon points="${ptsPct(l2)}" class="rt-poli-novo"/>`;
      else if (l2.length > 1) h += `<polyline points="${ptsPct(l2)}" class="rt-desenho"/>`;
      rtDraw.pts.forEach((p, i) => { const q = px(p); h += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" class="rt-ponto${i === 0 && rtDraw.pts.length >= 3 ? ' rt-ponto-1' : ''}"/>`; });
    }
    if (rtVert) {
      const P = (polAlvo(rtVert) || []).map(px);
      P.forEach((q, i) => { const r = P[(i + 1) % P.length]; h += `<circle cx="${((q[0] + r[0]) / 2).toFixed(1)}" cy="${((q[1] + r[1]) / 2).toFixed(1)}" class="rt-mid" data-i="${i}"><title>Arraste para criar um vértice</title></circle>`; });
      P.forEach((q, i) => { h += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" class="rt-vert" data-i="${i}"><title>Arraste · duplo clique remove</title></circle>`; });
    }
    if (rtArea) h += areaMascara();
    l += minisHtml() + juncoesHtml();
    h += '<g id="rtVjG"></g>'; l += '<div id="rtVjL"></div>';
    s.innerHTML = h; Ld.innerHTML = l;
    Ld.querySelectorAll('.rt-mg.on').forEach(posicionarGrupo);
    atualizarViajantes();
    // cartão de clima perto do topo da tela: abre para baixo do ponto
    const cc = Ld.querySelector('.rt-lab-clima'), wr = $('mapaWrap');
    if (cc && wr && cc.getBoundingClientRect().top < wr.getBoundingClientRect().top + 8) cc.classList.add('rt-baixo');
    document.body.classList.toggle('rt-poli', !!(rtDraw && rtDraw.modo === 'poli') || !!rtVert);
    document.body.classList.toggle('rt-area-on', !!rtArea);
    document.body.classList.toggle('rt-pondo', !!rtAddPonto);
    document.body.classList.toggle('rt-marca-o', rtMarcar === 'o');
    document.body.classList.toggle('rt-zoom-mini', rtZoomMini && !rtArea);
    document.querySelectorAll('#mapaPins .mapa-pin').forEach(p => {
      const id = p.dataset.id;
      p.classList.toggle('rt-pin-a', !!(rtDraw && rtDraw.modo === 'trecho' && rtDraw.a === id));
      p.classList.toggle('rt-pin-rota', !!(sel && sel.nos.includes(id)));
    });
  }
  function meio(P) {
    let total = 0; const seg = [];
    for (let i = 1; i < P.length; i++) { const d = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); seg.push(d); total += d; }
    let alvo = total / 2;
    for (let i = 1; i < P.length; i++) {
      if (alvo <= seg[i - 1]) { const f = seg[i - 1] ? alvo / seg[i - 1] : 0; return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * f, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * f - 6]; }
      alvo -= seg[i - 1];
    }
    return P[0];
  }
  function seta(P, cor) {
    const m = meio(P); m[1] += 6;
    let best = 1, bd = Infinity;
    for (let i = 1; i < P.length; i++) { const cx = (P[i][0] + P[i - 1][0]) / 2, cy = (P[i][1] + P[i - 1][1]) / 2, d = Math.hypot(cx - m[0], cy - m[1]); if (d < bd) { bd = d; best = i; } }
    const ang = Math.atan2(P[best][1] - P[best - 1][1], P[best][0] - P[best - 1][0]) * 180 / Math.PI;
    return `<path d="M-7,-6 L7,0 L-7,6 Z" fill="${cor}" stroke="#fff" stroke-width="1.5" transform="translate(${m[0].toFixed(1)},${m[1].toFixed(1)}) rotate(${ang.toFixed(1)})"/>`;
  }

  // ── Edição de vértices (arrastar / criar / remover) ──────────────────────
  function polAlvo(a) {
    if (!a) return null;
    if (a.tipo === 'terr') return RT.territorios[a.id] && RT.territorios[a.id].pts;
    if (a.tipo === 'clima') { const z = (RT.climas || []).find(x => x.id === a.id); return z && z.pts; }
    if (a.tipo === 'micro') { const z = (RT.microclimas || []).find(x => x.id === a.id); return z && z.pts; }
    const p = (RT.terrenos || []).find(x => x.id === a.id); return p && p.pts;
  }
  function ligarVertices(s) {
    const down = e => {
      const el = e.target.closest && e.target.closest('.rt-vert,.rt-mid');
      if (!el || !rtVert) return;
      e.stopPropagation(); e.preventDefault();
      const pts = polAlvo(rtVert), antes = pts.map(p => p.slice()); let i = +el.dataset.i;
      if (el.classList.contains('rt-mid')) { const q = pts[(i + 1) % pts.length]; pts.splice(i + 1, 0, [(pts[i][0] + q[0]) / 2, (pts[i][1] + q[1]) / 2]); i = i + 1; }
      rtArrasto = { i, antes };
    };
    s.addEventListener('mousedown', down);
    s.addEventListener('touchstart', down, { passive: false });
    s.addEventListener('dblclick', e => {
      const el = e.target.closest && e.target.closest('.rt-vert');
      if (!el || !rtVert) return;
      e.stopPropagation();
      const pts = polAlvo(rtVert);
      if (pts.length > 3) { const antes = pts.map(p => p.slice()); pts.splice(+el.dataset.i, 1); if (!cruzou(pts, antes)) salvar(); } else toast('Um polígono precisa de pelo menos 3 vértices');
    });
    const move = (x, y) => {
      if (!rtArrasto || !rtVert) return;
      const pts = polAlvo(rtVert);
      pts[rtArrasto.i] = ima(x, y, pts[rtArrasto.i]) || pontoDoClique(x, y);
      rtRender();
    };
    window.addEventListener('mousemove', e => move(e.clientX, e.clientY));
    window.addEventListener('touchmove', e => { if (rtArrasto && e.touches[0]) { e.preventDefault(); move(e.touches[0].clientX, e.touches[0].clientY); } }, { passive: false });
    // mudança que faz o contorno cruzar ele mesmo volta atrás (um contorno antigo que já cruzava pode ser mexido)
    const nCruza = p => window.KPGeo ? KPGeo.problemas(p, escKm()).filter(x => x.tipo !== 'encosta').length : 0;
    const cruzou = (pts, antes) => {
      if (nCruza(pts) <= nCruza(antes)) return false;
      pts.splice(0, pts.length, ...antes); rtRender(); toast('Assim o contorno cruzaria ele mesmo: o canto voltou para onde estava.'); return true;
    };
    const up = () => { if (rtArrasto) { const a = rtArrasto.antes; rtArrasto = null; const pts = rtVert && polAlvo(rtVert); if (pts && a && cruzou(pts, a)) return; salvar(); depoisDeMudarRede(); } };
    window.addEventListener('mouseup', up);
    window.addEventListener('touchend', up);
  }
  // "ímã": gruda num vértice de outro polígono que esteja perto (para as bordas encaixarem)
  function ima(clientX, clientY, ignorar) {
    const img = $('mapaImg'); if (!img) return null;
    const r = img.getBoundingClientRect();
    let best = null, bd = RT_IMA_PX;
    const testa = p => {
      if (p === ignorar) return;
      const cx = r.left + p[0] / 100 * r.width, cy = r.top + p[1] / 100 * r.height, d = Math.hypot(cx - clientX, cy - clientY);
      if (d < bd) { bd = d; best = p; }
    };
    Object.values(RT.territorios || {}).forEach(t => (t.pts || []).forEach(testa));
    (RT.terrenos || []).forEach(t => (t.pts || []).forEach(testa));
    (RT.climas || []).forEach(t => (t.pts || []).forEach(testa));
    (RT.microclimas || []).forEach(t => (t.pts || []).forEach(testa));
    if (rtDraw && rtDraw.modo === 'poli') rtDraw.pts.forEach(testa);
    return best ? best.slice() : null;
  }

  // ══ PAINEL ═════════════════════════════════════════════════════════════════
  function opcoesLocais(sel, lado) {
    const grupos = {};
    locais().forEach(l => { (grupos[l.tipo] = grupos[l.tipo] || []).push(l); });
    let h = '<option value="">— escolha —</option>';
    const vid = lado === 'o' ? '__o' : '__d';
    if (lado && rtPonto[lado]) h += `<option value="${vid}"${sel === vid ? ' selected' : ''}>${esc(nomeDe(vid))}</option>`;
    Object.keys(grupos).forEach(t => {
      h += `<optgroup label="${esc(tipoLabel(t))}">` +
        grupos[t].slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
          .map(l => `<option value="${esc(l.id)}"${String(sel) === String(l.id) ? ' selected' : ''}>${esc(l.nome)}${temTerr(l.id) ? ' ▣' : ''}</option>`).join('') +
        '</optgroup>';
    });
    return h;
  }
  const pararClique = el => { ['click', 'mousedown', 'touchstart', 'dblclick'].forEach(ev => el.addEventListener(ev, e => e.stopPropagation())); };

  function montarPainel() {
    if ($('rtPanel')) return;
    const ctr = document.querySelector('.mapa-controles');
    if (ctr) {
      const b = document.createElement('button');
      b.className = 'mapa-ctrl-btn'; b.id = 'rtBtn'; b.title = 'Rotas e viagens'; b.innerHTML = ic('rota', 18);
      b.onclick = () => abrirPainel(!painelAberto());
      ctr.appendChild(b);
      const j = document.createElement('button');
      j.className = 'mapa-ctrl-btn'; j.id = 'rtJogBtn'; j.title = 'Jogadores no mapa'; j.innerHTML = ic('grupo', 18);
      j.onclick = () => jogadores();
      ctr.appendChild(j);
    }
    const wrap = $('mapaWrap');
    const bar = document.createElement('div');
    bar.id = 'rtDrawBar';
    pararClique(bar);
    wrap.appendChild(bar);
    const p = document.createElement('div');
    p.id = 'rtPanel';
    p.innerHTML = `
      <div class="rt-head">
        <div class="rt-tit"><span class="rt-tit-ic">${ic('rota', 16)}</span>Rotas de Nendo <span id="rtSalvoSt" class="rt-salvo-st"></span></div>
        <div class="rt-head-acoes">
          <button class="rt-x rt-menos" onclick="RTRotas.minimizar(true)" title="Minimizar (o trabalho em andamento continua)">${ic('menos', 16)}</button>
          <button class="rt-x rt-mais" onclick="RTRotas.minimizar(false)" title="Restaurar painel">${ic('restaurar', 15)}</button>
          <button class="rt-x" onclick="RTRotas.abrirPainel(false)" title="Fechar">${ic('x', 16)}</button>
        </div>
      </div>
      <div class="rt-tabs">
        <button data-aba="viagem" class="on">${ic('bussola', 15)}Viagem</button>
        <button data-aba="rede" class="rt-so-adm">${ic('lapis', 15)}Rede</button>
        <button data-aba="clima" class="rt-so-adm">${ic('termo', 15)}Clima</button>
        <button data-aba="ajustes" class="rt-so-adm">${ic('ajustes', 15)}Ajustes</button>
      </div>
      <div class="rt-body" id="rtBody"></div>`;
    pararClique(p);
    p.addEventListener('wheel', e => e.stopPropagation());
    wrap.appendChild(p);
    p.querySelectorAll('.rt-tabs button').forEach(b => b.onclick = () => trocarAba(b.dataset.aba));
    // minimizado: clicar na barra do título restaura
    p.querySelector('.rt-head').addEventListener('click', e => { if (rtMin && !e.target.closest('button')) minimizar(false); });
    const ac = document.createElement('div');
    ac.id = 'rtAreaCard';
    pararClique(ac);
    ac.addEventListener('wheel', e => e.stopPropagation());
    wrap.appendChild(ac);
    const m = document.createElement('div');
    m.id = 'rtModal';
    m.onclick = e => {
      if (m.classList.contains('min')) { if (!e.target.closest('button')) minModal(false); return; }
      if (e.target === m) fecharModal();
    };
    document.body.appendChild(m);
    const t = document.createElement('div'); t.id = 'rtToast'; document.body.appendChild(t);
  }

  // Minimizar: o painel vira só a barra do título; abas, desenho, marcação e vértices em
  // edição continuam como estavam (e a rede continua aparecendo no mapa).
  function minimizar(v, auto) {
    const p = $('rtPanel'); if (!p) return;
    rtMin = v === undefined ? !rtMin : !!v;
    rtAutoMin = rtMin && !!auto;
    p.classList.toggle('min', rtMin);
    if (!rtMin) desenharPainel();
  }
  function abrirPainel(abrir) {
    const p = $('rtPanel'); if (!p) return;
    minimizar(false);
    if (abrir && rtArea) { rtArea = null; rtPontoSel = null; rtAddPonto = null; desenharArea(); }
    p.classList.toggle('open', !!abrir);
    $('rtBtn') && $('rtBtn').classList.toggle('rt-on', !!abrir);
    if (!abrir) { rtVert = null; rtMarcar = null; barra(); }
    if (abrir && rtAba === 'viagem' && !rtPonto.o) rtMarcar = 'o';
    if (abrir) { barra(); desenharPainel(); }
    rtRender();
  }
  function trocarAba(a) {
    if (a === 'clima' && !staffOk()) { toast('A aba Clima é só da administração. O clima de qualquer lugar fica no Weather Cast.'); a = 'viagem'; }
    if ((a === 'rede' || a === 'ajustes') && !staffOk()) a = 'viagem';
    rtAba = a;
    if (rtVert && (a === 'clima') !== (rtVert.tipo === 'clima' || rtVert.tipo === 'micro')) rtVert = null;
    if (a !== 'clima' && rtClimaOn) { rtClimaOn = false; rtClimaPt = null; }
    if (a !== 'viagem') rtMarcar = null;
    else if (!rtPonto.o && !rtMarcar) rtMarcar = 'o';
    barra();
    document.querySelectorAll('#rtPanel .rt-tabs button').forEach(b => b.classList.toggle('on', b.dataset.aba === a));
    desenharPainel(); rtRender();
  }
  function desenharPainel() {
    if (!pkTranspOk(rtTransp)) { rtTransp = 'pe'; rtOpcoes = null; }
    document.querySelectorAll('#rtPanel .rt-so-adm').forEach(x => { x.style.display = staffOk() ? '' : 'none'; });
    // Rede, Clima e Ajustes são só da administração (no modo player fica só a Viagem)
    if (rtAba !== 'viagem' && !staffOk()) { rtAba = 'viagem'; rtDraw = null; rtVert = null; document.querySelectorAll('#rtPanel .rt-tabs button').forEach(x => x.classList.toggle('on', x.dataset.aba === 'viagem')); }
    const b = $('rtBody'); if (!b) return;
    const top = b.scrollTop;
    if (rtAba === 'viagem') { recalcular(); b.innerHTML = htmlViagem(); }
    else if (rtAba === 'rede') b.innerHTML = htmlRede();
    else if (rtAba === 'clima') b.innerHTML = htmlClima();
    else b.innerHTML = htmlAjustes();
    b.scrollTop = top;
  }


  // ── Personagem e Pokémon do Time (ficha) ────────────────────────────────────
  // Lê a ficha pelo mesmo endpoint do Fichário (só leitura) e cruza o TIME PRINCIPAL com a
  // campo Locomoção da National Dex.
  let rtFichas = null;        // índice das fichas visíveis (do player logado; staff vê todas)
  let rtTodas = [];           // todas as fichas ativas (para convidar personagens de outros players)
  let rtFicha = '';           // slug escolhido
  let rtTime = null;          // [{ nome, apelido, level }] do Time Principal
  let rtFichaErro = '';
  let rtInv = null;           // inventário da ficha escolhida (para conferir os custos antes da partida)
  let rtDin = null;           // dinheiro da ficha escolhida (só leitura)
  const nrmPk = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  function sessaoPlayer() {
    for (const k of ['kp_ficha_sessao', 'player_session']) for (const S of [localStorage, sessionStorage]) {
      try { const v = JSON.parse(S.getItem(k)); if (v && (v.player_id != null || v.id != null || v.nome)) return { id: v.player_id ?? v.id ?? null, nome: v.nome || '' }; } catch (e) {}
    }
    return null;
  }
  // 'admin' é o id genérico de todo login da administração (não de um player): com ele, só o nome diz quem é
  const mesmoPlayer = (a, b) => {
    if (!a || !b) return false;
    const id = x => x.id != null && x.id !== '' && String(x.id) !== 'admin' ? String(x.id) : '';
    return (!!id(a) && id(a) === id(b)) || (!!nrmPk(a.nome) && nrmPk(a.nome) === nrmPk(b.nome));
  };
  async function carregarFichas() {
    if (rtFichas) return;
    rtFichas = [];
    try {
      const r = await fetch('/api/ficha-salvar?lista=1'); const j = await r.json();
      const lista = (Array.isArray(j) ? j : (j && (j.fichas || j.lista || j.index)) || []).filter(e => e && e.slug && e.desativada !== 'true');
      rtTodas = lista.slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
      const ses = sessaoPlayer(), staff = window.KPAdm && (KPAdm.isAdm() || KPAdm.pode());
      rtFichas = staff ? lista : lista.filter(e => mesmoPlayer(ses, { id: e.player_id, nome: e.player }));
      rtFichas.sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
    } catch (e) { rtFichaErro = 'Não foi possível ler a lista de fichas.'; }
    if (rtAba === 'viagem') desenharPainel();
    atualizarViajantes(); // fotos dos marcadores
  }
  const FICHA_TESTE = '__teste__'; // (só existia no mapa-teste; nenhuma ficha usa este slug)
  const timeTeste = () => [];
  async function escolherFicha(slug) {
    if (rtModif && rtModif.ficha !== slug) rtModif = null;
    rtFicha = slug; rtTime = null; rtFichaErro = ''; rtGrupo = []; rtInv = null; rtDin = null;
    Object.keys(rtPk).forEach(k => { rtPk[k] = null; });
    if (rtTransp === 'ride' || rtTransp === 'fly') rtTransp = 'pe';
    if (slug === FICHA_TESTE) { rtTime = timeTeste(); MODOS_PK.forEach(m => { const c = capazes(m.id); rtPk[m.id] = c[0] || null; }); partidaNaPosicao(true); desenharPainel(); rtRender(); return; }
    desenharPainel();
    if (!slug) return;
    try {
      const [r] = await Promise.all([fetch('/api/ficha-salvar?slug=' + encodeURIComponent(slug)), carregarDexCap()]); const f = await r.json();
      rtTime = ((f && f.d && f.d.time) || []).filter(x => x && x.nome).map(x => ({ nome: x.nome, apelido: x.apelido || '', level: x.level || '' }));
      rtInv = (f && f.d && f.d.inventario) || []; rtDin = (f && f.d && f.d.dinheiro) ?? '0';
      // escolhe sozinho o mais rápido de cada modo
      MODOS_PK.forEach(m => { const c = capazes(m.id); rtPk[m.id] = c[0] || null; });
      partidaNaPosicao(true);
    } catch (e) { rtFichaErro = 'Não foi possível ler esta ficha.'; }
    desenharPainel(); rtRender();
  }
  // Capacidades de locomoção: campo `locomocao` da National Dex (pokemon.json no kpfichas_db, preenchido na
  // National Dex adm, também por forma). A antiga tabela de Ajustes (RT.capacidades) saiu.
  let DEX_CAP = null, dexCapP = null, DEX_RAW = [];
  function carregarDexCap() {
    if (dexCapP) return dexCapP;
    dexCapP = (async () => {
      const m = {};
      const put = (nome, l) => {
        if (!nome || !l || typeof l !== 'object') return;
        const c = { nome: String(nome) }; let ok = false;
        MODOS_PK.forEach(x => { const v = num(l[x.id]); if (v > 0) { c[x.id] = v; ok = true; } });
        if (l.ritmo) c.ritmo = String(l.ritmo);
        if (ok) m[nrmPk(nome)] = c;
      };
      for (const u of ['https://raw.githubusercontent.com/alphx-r/kpfichas_db/main/pokemon.json?v=' + Math.floor(Date.now() / 600000), '/pokemon.json']) {
        try {
          const r = await fetch(u); if (!r.ok) continue;
          const d = await r.json(); if (!Array.isArray(d)) continue;
          DEX_RAW = d;
          d.forEach(p => { put(p.name, p.locomocao); (p.formas_alt || []).forEach(f => { if (f && f.nome) put(f.nome, f.locomocao && Object.keys(f.locomocao).length ? f.locomocao : p.locomocao); }); });
          break;
        } catch (e) {}
      }
      DEX_CAP = m; return m;
    })();
    return dexCapP;
  }
  const capDe = especie => (DEX_CAP && DEX_CAP[nrmPk(especie)]) || null;
  function capazes(modo) {
    return (rtTime || []).map((x, i) => { const c = capDe(x.nome), v = c ? num(c[modo]) : 0; return v > 0 ? { i, nome: x.nome, apelido: x.apelido, rotulo: x.apelido && nrmPk(x.apelido) !== nrmPk(x.nome) ? x.apelido + ' (' + x.nome + ')' : x.nome, vel: v, ritmo: c.ritmo || '' } : null; })
      .filter(Boolean).sort((a, b) => b.vel - a.vel);
  }
  function reqPorPk(q) { return q === 'Surf' ? pkEf('surf') : q === 'Escalada' ? pkEf('escalada') : q === 'Mergulho' ? pkEf('mergulho') : null; }
  function reqsEf() { const s = new Set(rtReqs); if (pkEf('surf')) s.add('Surf'); if (pkEf('escalada')) s.add('Escalada'); if (pkEf('mergulho')) s.add('Mergulho'); return s; }
  // ── Viagem em grupo: outros personagens partem junto com o escolhido, num só registro ──
  // Cada um usa o próprio Pokémon; o grupo anda na velocidade do MAIS LENTO de cada função.
  let rtGrupo = [];           // [{ slug, nome, time:[{nome}], erro? }]
  const melhorVel = (time, m) => Math.max(0, ...(time || []).map(x => { const c = capDe(x.nome); return c ? num(c[m]) : 0; }));
  function pkEf(m) {
    const p = rtPk[m]; if (!p) return null;
    if (!rtGrupo.length) return p;
    let vel = p.vel, falta = '';
    rtGrupo.forEach(g => { const b = melhorVel(g.time, m); if (!b) falta = falta || g.nome; else vel = Math.min(vel, b); });
    if (falta) return null;
    return vel === p.vel ? p : Object.assign({}, p, { vel, limitado: true });
  }
  const faltaNoGrupo = m => rtPk[m] ? (rtGrupo.find(g => !melhorVel(g.time, m)) || {}).nome || '' : '';
  async function addGrupo(slug) {
    if (!slug || slug === rtFicha || rtGrupo.some(g => g.slug === slug)) return;
    const proprio = (rtFichas || []).some(x => x.slug === slug);
    const e = (rtFichas || []).find(x => x.slug === slug) || rtTodas.find(x => x.slug === slug);
    const g = { slug, nome: (e && e.nome) || nomeFicha(slug), time: null, img: (e && e.foto) || '', dono: e ? { id: e.player_id ?? null, nome: e.player || '' } : null, convidado: !proprio && !staffOk() };
    rtGrupo.push(g); desenharPainel();
    try {
      if (slug === FICHA_TESTE) g.time = timeTeste();
      else { const [r] = await Promise.all([fetch('/api/ficha-salvar?slug=' + encodeURIComponent(slug)), carregarDexCap()]); const f = await r.json(); g.time = ((f && f.d && f.d.time) || []).filter(x => x && x.nome).map(x => ({ nome: x.nome })); g.inv = (f && f.d && f.d.inventario) || []; g.din = (f && f.d && f.d.dinheiro) ?? '0'; }
    } catch (e) { g.erro = true; g.time = []; }
    if (rtTransp === 'ride' && !pkEf('ride')) rtTransp = 'pe';
    if (rtTransp === 'fly' && !pkEf('fly')) rtTransp = 'pe';
    desenharPainel(); rtRender();
  }
  // todos do grupo precisam estar livres e no mesmo lugar da partida (~2 km)
  function erroGrupo() {
    if (!rtGrupo.length) return '';
    const pq = rtPonto.o ? px(rtPonto.o) : null, raio = 2 / (RT.km_por_px || 0.25);
    for (const g of rtGrupo) {
      if (!g.time) return 'Ainda lendo a ficha de ' + g.nome + '.';
      if (ocupadoFora(g.slug)) return g.nome + ' já está em viagem (ou com partida agendada) e não pode entrar no grupo.';
      const p = posAtual(g.slug);
      if (p && pq && Math.hypot(p.q[0] - pq[0], p.q[1] - pq[1]) > raio) return `${g.nome} não está no mesmo lugar (está em ${p.onde}). Para viajar junto, o grupo precisa estar no ponto de partida.`;
    }
    return '';
  }
  function tirarGrupo(slug) { rtGrupo = rtGrupo.filter(g => g.slug !== slug); desenharPainel(); rtRender(); }
  function htmlGrupo() {
    if (!rtFicha || !rtTime) return '';
    const fichas = (rtFichas || []).filter(e => e.slug !== rtFicha && !rtGrupo.some(g => g.slug === e.slug));
    const outras = staffOk() ? [] : rtTodas.filter(e => e.slug !== rtFicha && !fichas.some(x => x.slug === e.slug) && !rtGrupo.some(g => g.slug === e.slug) && !(rtFichas || []).some(x => x.slug === e.slug));
    const opt = e => `<option value="${esc(e.slug)}">${esc(e.nome)}${e.player ? ' · ' + esc(e.player) : ''}</option>`;
    const lim = MODOS_PK.filter(m => rtPk[m.id] && pkEf(m.id) && pkEf(m.id).limitado).map(m => `${m.label} a ${pkEf(m.id).vel} km/h`);
    const sem = MODOS_PK.map(m => faltaNoGrupo(m.id) ? `${faltaNoGrupo(m.id)} não tem Pokémon de ${m.label}` : '').filter(Boolean);
    return `<label class="rt-lbl">Viajam juntos <small>(um só registro; cada um usa o próprio Pokémon, na velocidade do mais lento)</small></label>
      <div class="rt-grupo">${rtGrupo.map(g => `<span${g.convidado ? ' class="rt-convidado" title="De outro player: precisa aceitar o convite"' : ''}>${esc(g.nome)}${g.convidado ? ' ✉' : ''}${g.time ? '' : ' …'}<button onclick="RTRotas.tirarGrupo('${esc(g.slug)}')" title="Tirar do grupo">${ic('x', 11)}</button></span>`).join('')}
        <select onchange="RTRotas.addGrupo(this.value);this.value=''"><option value="">+ adicionar personagem</option>${outras.length ? `<optgroup label="Seus personagens">${fichas.map(opt).join('')}</optgroup><optgroup label="De outros players (recebem um convite)">${outras.map(opt).join('')}</optgroup>` : fichas.map(opt).join('')}</select></div>
      ${rtGrupo.some(g => g.convidado) ? '<div class="rt-dica">✉ Personagem de outro player recebe um convite no mapa. A viagem só sai, e só cobra, quando todos aceitarem; até lá ninguém sai do lugar.</div>' : ''}
      ${lim.length ? `<div class="rt-dica">O grupo anda no ritmo do mais lento: ${esc(lim.join(' · '))}.</div>` : ''}
      ${sem.length ? `<div class="rt-aviso">${esc(sem.join(' · '))}: essa função fica indisponível para o grupo.</div>` : ''}`;
  }
  // ── Hora de saída (agora ou agendada) ──
  let rtPartidaEm = null;     // ms da saída agendada (null = agora)
  const paraInput = ms => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  function htmlAgendar() {
    if (!rtFicha) return '';
    return `<label class="rt-lbl">Saída</label>
      <div class="rt-chips rt-seg rt-agenda"><button class="${rtPartidaEm ? '' : 'on'}" onclick="RTRotas.agendar('')">Agora</button><button class="${rtPartidaEm ? 'on' : ''}" onclick="RTRotas.agendar('+1')">Escolher horário</button></div>
      ${rtPartidaEm ? `<input type="datetime-local" class="rt-agenda-in" value="${paraInput(rtPartidaEm)}" onchange="RTRotas.agendar(this.value)">
      <div class="rt-dica">O grupo fica parado na partida até a hora marcada e dá para cancelar antes de sair. O clima da rota é o do dia da saída.</div>` : ''}`;
  }
  function agendar(val) {
    if (val === '') rtPartidaEm = null;
    else if (val === '+1') rtPartidaEm = Math.ceil((agora() + H_MS) / 900000) * 900000;
    else { const t = new Date(val).getTime(); if (!isFinite(t)) return; if (t <= agora()) toast('Escolha um horário no futuro.'); rtPartidaEm = Math.max(t, agora() + 5 * 60000); }
    desenharPainel(); rtRender();
  }
  // ── Diário de viagem do personagem escolhido ──
  function htmlDiario() {
    if (!rtFicha) return '';
    const l = VJ.viagens.filter(v => doRegistro(v, rtFicha)).sort((a, b) => b.partida - a.partida); if (!l.length) return '';
    const ms = agora(), eu = nomeFicha(rtFicha);
    const li = v => {
      const e = estadoEm(v, ms), com = nomesDoRegistro(v).filter(n => n !== eu);
      const st = v.colocado ? (v.adm ? 'colocado pela administração' : 'posição definida') : e.fase === 'chegou' ? 'chegou ' + fmtData(e.chegada) : e.fase === 'interrompida' ? (v.modificada ? 'modificada em ' : 'interrompida em ') + e.onde : e.fase === 'agendada' ? 'agendada' : 'em andamento';
      const det = v.colocado ? [st] : [v.transp, 'duração ' + fmtH(linhaTempo(v).total), st, com.length ? 'com ' + com.join(', ') : '',
        v.consumo && v.consumo.length ? 'itens: ' + v.consumo.map(c => c.qtd + '× ' + c.nome).join(', ') : '', v.custo ? 'Flying Táxi ' + fmtC(v.custo) : ''];
      return `<li class="${e.fase}"><div><b>${esc(fmtData(v.partida))}</b> · ${esc(v.colocado ? v.destNome : v.origNome + ' → ' + v.destNome)}</div><small>${det.filter(Boolean).map(esc).join(' · ')}</small></li>`;
    };
    return `<details class="rt-diario"><summary>Diário de viagem <small>(${l.length})</small></summary><ol>${l.slice(0, 30).map(li).join('')}</ol></details>`;
  }
  // ── Custos da viagem ──
  // Passagem de balsa (item da Bag, por travessia e por pessoa) e Flying Táxi (dinheiro C$, por pessoa).
  // Comida e Repel ficam de fora: no RPG são narrativos. Na partida o servidor desconta de cada ficha
  // do grupo, no mesmo commit da viagem; se faltar, a viagem não sai (api/_mapa.js).
  const ITENS_PADRAO = { balsa: 'Ferry Ticket', trem: 'Train Ticket', taxi_base: 1000, taxi_km: 20 };
  const itensCfg = () => Object.assign({}, ITENS_PADRAO, RT.itens_viagem || {});
  const nkI = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  const qtdInv = (inv, nome) => (inv || []).reduce((s, x) => (x && nkI(x.nome) === nkI(nome) ? s + (String(x.qtd ?? '').trim() === '' ? 1 : (parseInt(String(x.qtd).replace(/\D/g, ''), 10) || 0)) : s), 0);
  const digDin = v => parseInt(String(v ?? '').replace(/\D/g, ''), 10) || 0;
  const fmtC = n => 'C$ ' + String(Math.max(0, Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  // preço do Flying Táxi por pessoa (base + por km voado com o táxi); 0 = não usa táxi
  function precoTaxi(o) {
    const km = (o.cont || []).filter(x => x.voo && x.tr === 'voo').reduce((s, x) => s + (x.km || 0), 0); if (!km) return 0;
    const I = itensCfg(); return Math.round((num(I.taxi_base) + km * num(I.taxi_km)) / 10) * 10;
  }
  function consumoDe(o) {
    if (!rtFicha || !o) return [];
    const I = itensCfg(), out = [];
    const nb = new Set(o.cont.filter(x => !x.voo && x.caminho === 'agua' && catPeca(x) === 'balsa').map(x => x.passo)).size;
    if (I.balsa && nb) out.push({ nome: I.balsa, cada: nb, txt: nb + ' travessia(s) de balsa, por pessoa' });
    const nt = new Set(o.cont.filter(x => !x.voo && x.caminho === 'trem').map(x => x.passo)).size;
    if (I.trem && nt) out.push({ nome: I.trem, cada: nt, txt: nt + ' viagem(ns) de trem, por pessoa' });
    return out;
  }
  function htmlConsumo(o) {
    if (!rtFicha || !o || o.bloq.length) return '';
    const itens = consumoDe(o), preco = precoTaxi(o);
    if (!itens.length && !preco) return '';
    const membros = [{ nome: nomeFicha(rtFicha), inv: rtFicha === FICHA_TESTE ? null : rtInv, din: rtFicha === FICHA_TESTE ? null : rtDin }]
      .concat(rtGrupo.map(g => ({ nome: g.nome, inv: g.slug === FICHA_TESTE ? null : g.inv, din: g.slug === FICHA_TESTE ? null : g.din })));
    let falta = false;
    const chip = (m, tem, precisa, txt) => { if (tem == null) return `<span class="ind">${esc(m.nome)}: ?</span>`; if (tem < precisa) falta = true; return `<span class="${tem >= precisa ? 'tem' : 'falta'}">${tem >= precisa ? '✓' : '✕'} ${esc(m.nome)} tem ${txt(tem)}</span>`; };
    const linhas = itens.map(it => `<li><b>${it.cada}× ${esc(it.nome)}</b> <small>${esc(it.txt)}</small><div class="rt-consumo-st">${membros.map(m => chip(m, m.inv ? qtdInv(m.inv, it.nome) : null, it.cada, t => t)).join('')}</div></li>`)
      .concat(preco ? [`<li><b>${fmtC(preco)}</b> <small>Flying Táxi, por pessoa${membros.length > 1 ? ' · ' + fmtC(preco * membros.length) + ' o grupo' : ''}</small><div class="rt-consumo-st">${membros.map(m => chip(m, m.din == null ? null : digDin(m.din), preco, fmtC)).join('')}</div></li>`] : []).join('');
    return `<div class="rt-consumo"><div class="rt-sub">Custos da viagem <small>(saem da ficha de cada um na partida)</small></div>
      <ul>${linhas}</ul>
      ${falta ? '<div class="rt-aviso">Falta passagem ou dinheiro. A viagem só sai com o valor e os itens, descontados da ficha de cada um no momento da partida.</div>' : ''}
      ${membros.some(m => m.din == null) ? '<div class="rt-dica">“?” = ainda lendo a ficha.</div>' : ''}</div>`;
  }
  function htmlPersonagem() {
    if (!rtFichas) { carregarFichas(); return '<label class="rt-lbl">Personagem</label><div class="rt-dica">Carregando fichas…</div>'; }
    const op = `<option value="">— sem personagem (transportes comuns) —</option>` + rtFichas.map(e => `<option value="${esc(e.slug)}"${e.slug === rtFicha ? ' selected' : ''}>${esc(e.nome)}${e.player ? ' · ' + esc(e.player) : ''}</option>`).join('');
    let h = `<label class="rt-lbl">Personagem <small>(Pokémon do Time Principal que levam o grupo)</small></label><select onchange="RTRotas.escolherFicha(this.value)">${op}</select>`;
    if (rtFichaErro) h += `<div class="rt-erro">${esc(rtFichaErro)}</div>`;
    if (!rtFichas.length && !rtFichaErro && rtFicha !== FICHA_TESTE) h += '<div class="rt-dica">Nenhuma ficha sua encontrada. Entre no Fichário com o seu player.</div>';
    if (rtFicha && !rtTime && !rtFichaErro) h += '<div class="rt-dica">Lendo a ficha…</div>';
    if (rtTime) {
      h += `<div class="rt-pk-time">${rtTime.map(x => { const c = capDe(x.nome), tags = c ? MODOS_PK.filter(m => num(c[m.id]) > 0).map(m => m.label + ' ' + num(c[m.id])) : []; return `<span class="${tags.length ? 'on' : ''}" title="${esc(tags.length ? tags.join(' · ') + ' km/h' : 'sem capacidade de transporte na tabela')}">${esc(x.apelido || x.nome)}${tags.length ? '<small>' + esc(tags.join(' · ')) + '</small>' : ''}</span>`; }).join('') || '<em>Time vazio</em>'}</div>`;
      h += '<div class="rt-pk-modos">' + MODOS_PK.map(m => {
        const c = capazes(m.id), sel = rtPk[m.id];
        if (!c.length) return `<div class="rt-pk-modo off"><b>${m.label}</b><span>Nenhum Pokémon do Time faz ${m.label}</span></div>`;
        return `<div class="rt-pk-modo"><b title="${esc(m.dica)}">${m.label}</b><select onchange="RTRotas.setPk('${m.id}',this.value)"><option value="">não usar</option>${c.map(p => `<option value="${p.i}"${sel && sel.i === p.i ? ' selected' : ''}>${esc(p.rotulo)} · ${p.vel} km/h</option>`).join('')}</select></div>`;
      }).join('') + '</div>';
    }
    return h;
  }

  // ── Ritmo de descanso (blocos contados desde a partida) ──────────────────────
  // Formato: "8h 100%, 3h 40%, 1h 0%" — repete até o fim. 0% = parado (descanso).
  function lerRitmo(txt) {
    const out = [];
    String(txt || '').split(/[,;\n]+/).forEach(p => {
      const m = p.match(/(\d+(?:[.,]\d+)?)\s*h?\s*(?:@|a|:|\s)\s*(\d+(?:[.,]\d+)?)\s*%?/i);
      if (m) { const h = num(m[1]), pct = num(m[2]); if (h > 0 && pct >= 0) out.push({ h, pct: Math.min(100, pct) }); }
    });
    return out.length && out.some(b => b.pct > 0) ? out : null;
  }
  // texto claro do ritmo: "anda 8 h normal → 3 h a 40% → para 13 h · repete a cada 24 h"
  function descreverRitmo(r) {
    if (!r) return 'sem pausas (anda o tempo todo na velocidade normal)';
    const fh = h => String(+h.toFixed(2)).replace('.', ',') + ' h';
    const ciclo = r.reduce((s, b) => s + b.h, 0);
    return r.map((b, i) => b.pct === 0 ? `para ${fh(b.h)}` : `${i ? '' : 'anda '}${fh(b.h)} ${b.pct === 100 ? 'na velocidade normal' : 'a ' + b.pct + '% da velocidade'}`).join(' → ') + ` · repete a cada ${fh(ciclo)}`;
  }
  // de onde veio o ritmo deste pedaço (para mostrar ao player)
  function origemRitmo(x) {
    const pk = x.voo ? rtPk.fly : x.caminho === 'agua' ? (x.modo === 'mergulho' ? rtPk.mergulho : x.modo === 'surf' ? rtPk.surf : null) : x.tr === 'ride' ? rtPk.ride : null;
    if (pk && pk.ritmo) return 'próprio de ' + pk.rotulo;
    return (x.voo || (x.caminho === 'agua' && x.modo !== 'balsa') || x.tr === 'ride' || x.tr === 'montaria') ? 'Pokémon (geral)' : 'a pé e bicicletas';
  }
  const fmtRitmo = r => r.map(b => `${String(b.h).replace('.', ',')} h ${b.pct === 0 ? 'parado' : b.pct + '%'}`).join(' → ');
  // ritmo de cada pedaço: transporte público (balsa, trem, Flying Táxi) não cansa
  function ritmoDaPeca(x) {
    const R = RT.ritmos || {};
    if (x.voo) return x.tr === 'fly' ? lerRitmo((rtPk.fly && rtPk.fly.ritmo) || R.pokemon) : null;
    if (x.caminho === 'trem') return null;
    if (x.caminho === 'agua') { const pk = x.modo === 'mergulho' ? rtPk.mergulho : x.modo === 'surf' ? rtPk.surf : null; return pk ? lerRitmo(pk.ritmo || R.pokemon) : null; }
    if (x.tr === 'ride') return lerRitmo((rtPk.ride && rtPk.ride.ritmo) || R.pokemon);
    if (x.tr === 'montaria') return lerRitmo(R.pokemon);
    return lerRitmo(R.pessoa);
  }
  // simula o relógio real: cada pedaço anda no % do bloco em que o relógio está
  function simularRitmo(pecas) {
    let t = 0, mov = 0, usou = false; const usados = new Set();
    for (const x of pecas) {
      let rem = x.horas || 0; mov += rem;
      const r = ritmoDaPeca(x);
      if (!r) { t += rem; continue; }
      usou = true; usados.add(fmtRitmo(r));
      const ciclo = r.reduce((s, b) => s + b.h, 0);
      let guard = 0;
      while (rem > 1e-9 && guard++ < 100000) {
        const pos = t % ciclo; let acc = 0, b = r[0], fimB = 0;
        for (const q of r) { if (pos < acc + q.h - 1e-9) { b = q; fimB = acc + q.h; break; } acc += q.h; }
        const resta = fimB - pos;
        if (b.pct === 0) { t += resta; continue; }
        const pode = resta * b.pct / 100;
        if (pode >= rem) { t += rem / (b.pct / 100); rem = 0; } else { rem -= pode; t += resta; }
      }
    }
    return usou ? { total: t, mov, resumo: 'Ritmo: ' + [...usados].join(' | ') + ' (repete; blocos contados desde a partida).' } : null;
  }
  function aplicarRitmo(o) {
    const sim = simularRitmo(o.cont || []);
    if (!sim || sim.total - sim.mov < 1 / 60) { o.real = null; return; }
    const f = sim.mov > 0 ? sim.total / sim.mov : 1;
    o.real = { min: o.hmin * f, max: o.hmax * f, resumo: sim.resumo };
  }
  // ══ VIAGEM EM TEMPO REAL (protótipo) ════════════════════════════════════════
  // Uma viagem é gravada UMA vez, na partida. A posição de qualquer personagem é calculada no
  // navegador a partir do relógio (hora de partida + pedaços da rota + ritmo de descanso):
  // nada é gravado durante a viagem nem na chegada. A posição atual de um personagem é sempre
  // o estado da última viagem dele (chegou → no destino; interrompida → onde parou).
  // Os registros ficam no servidor (data/mapa/viagens.json); aqui só uma cópia para abrir rápido.
  const VJ_LS = 'mapa_viagens_cache', VJ_PREF = 'mapa_rotas_ver_outros';
  let VJ = (() => { try { const d = JSON.parse(localStorage.getItem(VJ_LS)); if (d && Array.isArray(d.viagens)) { if (!(d.mapa >= MAPA_ATUAL)) { migrarVJ(d); try { localStorage.setItem(VJ_LS, JSON.stringify(d)); } catch (e) {} } return d; } } catch (e) {} return { viagens: [], mapa: MAPA_ATUAL }; })();
  baseVJ();
  let vjVerOutros = (() => { try { return localStorage.getItem(VJ_PREF) === '1'; } catch (e) { return false; } })();
  let vjSel = null;           // ficha com o cartão aberto no mapa
  const agora = () => Date.now();
  const H_MS = 3600000;
  const staffOk = () => { try { return !!(window.KPAdm && (KPAdm.isAdm() || KPAdm.pode())); } catch (e) { return false; } };
  function ehMeu(v) {
    if (v.simulada || v.tipo === 'npc' || v.tipo === 'pokemon') return false;
    const s = sessaoPlayer();
    if (!s || !v.dono) return false;
    const bate = d => mesmoPlayer(s, d);
    return bate(v.dono) || (v.grupo || []).some(g => bate(g.dono)); // viagem em grupo: é de todos os donos
  }
  const podeInterromper = v => ehMeu(v) || staffOk();
  const fmtData = ms => new Date(ms).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(/\.,/, ',');
  const fmtHora = ms => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const ondeDe = q => { const T = terrEm(q); return T ? nomeDe(T) : 'fora dos territórios'; };

  // Linha do tempo da viagem: intervalos em horas desde a partida, com a fração de cada pedaço
  // percorrida no começo/fim do intervalo (parado = mesma fração). Mesma regra do ritmo (blocos).
  function linhaTempo(v) {
    if (v._lt) return v._lt;
    const seg = []; let t = 0;
    (v.pecas || []).forEach((x, i) => {
      const H = x.horas || 0; if (H <= 0) return;
      const r = x.ritmo;
      if (!r || !r.length) { seg.push({ t0: t, t1: t + H, i, f0: 0, f1: 1, pct: 100 }); t += H; return; }
      const ciclo = r.reduce((s, b) => s + b.h, 0); let rem = H, g = 0;
      while (rem > 1e-9 && g++ < 100000) {
        const pos = t % ciclo; let acc = 0, b = r[r.length - 1], fimB = ciclo;
        for (const q of r) { if (pos < acc + q.h - 1e-9) { b = q; fimB = acc + q.h; break; } acc += q.h; }
        const resta = Math.max(1e-6, fimB - pos), f = (H - rem) / H;
        if (b.pct === 0) { seg.push({ t0: t, t1: t + resta, i, f0: f, f1: f, parado: true, pct: 0 }); t += resta; continue; }
        const pode = resta * b.pct / 100;
        if (pode >= rem) { const dt = rem / (b.pct / 100); seg.push({ t0: t, t1: t + dt, i, f0: f, f1: 1, pct: b.pct }); t += dt; rem = 0; }
        else { seg.push({ t0: t, t1: t + resta, i, f0: f, f1: (H - rem + pode) / H, pct: b.pct }); rem -= pode; t += resta; }
      }
    });
    Object.defineProperty(v, '_lt', { value: { seg, total: t }, enumerable: false, configurable: true });
    return v._lt;
  }
  // ponto (px) a uma fração do comprimento de uma linha (pts em %); k = índice do próximo vértice
  function pontoNaLinha(pts, f) {
    const P = pts.map(px), seg = []; let tot = 0;
    for (let k = 1; k < P.length; k++) { const d = Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]); seg.push(d); tot += d; }
    let alvo = tot * Math.max(0, Math.min(1, f));
    for (let k = 1; k < P.length; k++) {
      if (alvo <= seg[k - 1] || k === P.length - 1) { const g = seg[k - 1] ? Math.min(1, alvo / seg[k - 1]) : 0; return { q: [P[k - 1][0] + (P[k][0] - P[k - 1][0]) * g, P[k - 1][1] + (P[k][1] - P[k - 1][1]) * g], k }; }
      alvo -= seg[k - 1];
    }
    return { q: P[0], k: 1 };
  }
  // estado de uma viagem num instante: onde está e o que está fazendo
  function estadoEm(v, ms) {
    if (ms < v.partida && v.pecas && v.pecas.length) return { fase: 'agendada', q: px(v.pecas[0].pts[0]), onde: v.origNome, chegada: v.partida + linhaTempo(v).total * H_MS, prog: 0, sai: v.partida };
    const lt = linhaTempo(v), fimMs = v.fim != null ? Math.min(v.fim, ms) : ms;
    const h = (fimMs - v.partida) / H_MS, chegada = v.partida + lt.total * H_MS;
    if (h >= lt.total - 1e-9) return { fase: 'chegou', q: px(v.destPt), onde: !v.destId && /^Ponto/.test(v.destNome || '') ? pertoDe(v.destPt) : v.destNome, chegada, prog: 1 };
    const s = lt.seg.find(x => h < x.t1) || lt.seg[0];
    const f = h <= s.t0 ? s.f0 : s.f0 + (s.f1 - s.f0) * ((h - s.t0) / Math.max(1e-9, s.t1 - s.t0));
    const p = pontoNaLinha(v.pecas[s.i].pts, f);
    const parouAqui = v.fim != null && v.fim <= ms;
    return {
      fase: parouAqui ? 'interrompida' : s.parado ? 'descansando' : 'viajando', q: p.q, k: p.k, i: s.i, chegada, prog: Math.max(0, h / lt.total),
      ate: s.parado ? v.partida + s.t1 * H_MS : null, pct: s.pct, onde: ondeDe(p.q),
    };
  }
  const ativa = e => e.fase === 'viajando' || e.fase === 'descansando';
  const ocupada = e => ativa(e) || e.fase === 'agendada';   // agendada: parado na partida, mas já comprometido
  const doRegistro = (v, f) => v.ficha === f || (v.grupo || []).some(g => g.slug === f);
  // último registro do personagem (inclui viagens em grupo e partidas agendadas)
  function ultimaDe(ficha) { return VJ.viagens.filter(v => doRegistro(v, ficha)).sort((a, b) => b.partida - a.partida)[0] || null; }
  function emViagem(ficha) { const v = ficha && ultimaDe(ficha); return v && ocupada(estadoEm(v, agora())) ? v : null; }
  const nomeDoMembro = (v, f) => f === v.ficha ? v.nome : ((v.grupo || []).find(g => g.slug === f) || {}).nome || f;
  const nomesDoRegistro = v => [v.nome].concat((v.grupo || []).map(g => g.nome));
  // marcadores: um por registro (o grupo anda junto: "Líder +2"), com as fichas que estão nele agora
  function marcadores(ms) {
    const fichas = [...new Set(VJ.viagens.flatMap(v => [v.ficha].concat((v.grupo || []).map(g => g.slug))))], por = new Map();
    fichas.forEach(f => { const v = ultimaDe(f); if (!v) return; if (!por.has(v.id)) por.set(v.id, { v, fichas: [] }); por.get(v.id).fichas.push(f); });
    return [...por.values()].map(x => Object.assign(x, { e: estadoEm(x.v, ms), meu: ehMeu(x.v), ficha: x.fichas.includes(x.v.ficha) ? x.v.ficha : x.fichas[0] }));
  }
  const rotuloMarcador = x => nomeDoMembro(x.v, x.ficha) + (x.fichas.length > 1 ? ' +' + (x.fichas.length - 1) : '');
  // "Fulano está aqui": quem está parado no mesmo território (ou a ~3 km), respeitando o que o player escolheu ver
  function aquiJunto(ficha) {
    if (!vjVerOutros && !vjVerNpc) return [];
    const p = posAtual(ficha); if (!p || ativa(p.e)) return [];
    const T = terrEm(p.q), raio = 3 / (RT.km_por_px || 0.25);
    return marcadores(agora()).filter(x => x.v.id !== p.v.id && !ativa(x.e) && (ehMarco(x.v) ? vjVerNpc : (x.meu || vjVerOutros))
      && ((T && terrEm(x.e.q) === T) || Math.hypot(x.e.q[0] - p.q[0], x.e.q[1] - p.q[1]) <= raio))
      .flatMap(x => x.fichas.map(f => nomeDoMembro(x.v, f)));
  }
  const htmlAqui = ficha => { const l = aquiJunto(ficha); return l.length ? `<div class="rt-aqui">${ic('pe', 12)}<span><b>${esc(l.slice(0, 6).join(', '))}${l.length > 6 ? ' e mais ' + (l.length - 6) : ''}</b> ${l.length > 1 ? 'estão' : 'está'} aqui também.</span></div>` : ''; };
  function posAtual(ficha) { const v = ficha && ultimaDe(ficha); if (!v) return null; const e = estadoEm(v, agora()); return { q: e.q, onde: e.onde, e, v }; }
  const nomeFicha = slug => slug === FICHA_TESTE ? 'Personagem de teste' : ((rtFichas || []).find(e => e.slug === slug) || {}).nome || slug;

  // ── Modificar viagem em andamento: o painel monta a nova forma (transporte, Pokémon, destino)
  // a partir de onde o grupo está agora; ao aplicar, a viagem antiga termina ali ("modificada")
  // e a nova começa no mesmo instante, com os tempos recalculados.
  let rtModif = null;         // { vid, ficha }
  const daModif = v => !!(rtModif && v && v.id === rtModif.vid);
  const ocupadoFora = f => { const v = emViagem(f); return v && !daModif(v) ? v : null; };
  function fecharAntiga(vid) {
    const old = VJ.viagens.find(x => x.id === vid); if (!old) return;
    const eo = estadoEm(old, agora());
    if (eo.fase === 'agendada') VJ.viagens = VJ.viagens.filter(x => x !== old);
    else { old.fim = agora(); old.fimPt = pct(eo.q); old.modificada = true; delete old._lt; }
  }
  async function modificarViagem(ficha) {
    const v = emViagem(ficha); if (!v) return;
    if (!podeInterromper(v)) return toast('Só o próprio player ou a administração podem modificar esta viagem.');
    const e = estadoEm(v, agora());
    vjSel = null; atualizarViajantes();
    // NPC, Pokémon e jogadores simulados: barra rápida (transporte e, se quiser, outro destino)
    if (ehMarco(v) || v.simulada) {
      vjEnviar = { ficha, tid: v.tidEnvio || 'pe', nome: nomeDoMembro(v, ficha), modif: v.id, destPt: v.destPt, destId: v.destId || null };
      barra(); return;
    }
    rtModif = { vid: v.id, ficha: v.ficha };
    rtAba = 'viagem'; abrirPainel(true); trocarAba('viagem');
    await escolherFicha(v.ficha);
    if (!rtModif) return;
    rtPonto.o = pct(e.q); rtOrig = '__o'; rtOrigMini = null;
    if (v.destId && loc(v.destId)) rtDest = v.destId; else { rtPonto.d = v.destPt.slice(); rtDest = '__d'; }
    rtDestMini = null; rtMarcar = null;
    rtPartidaEm = e.fase === 'agendada' ? v.partida : null;
    if (v.tid && trDe(v.tid)) rtTransp = v.tid;
    for (const g of (v.grupo || [])) { await addGrupo(g.slug); const x = rtGrupo.find(y => y.slug === g.slug); if (x) x.convidado = false; } // já aceitaram a viagem original
    desenharPainel(); rtRender();
    toast('Ajuste a viagem no painel e clique em "Aplicar mudanças".');
  }
  function cancelarModif() { rtModif = null; rtOrig = ''; rtDest = ''; rtPonto.o = null; rtPonto.d = null; rtGrupo = []; rtPartidaEm = null; partidaNaPosicao(true); desenharPainel(); rtRender(); }

  // partida = posição atual do personagem (não dá para "teleportar")
  function partidaNaPosicao(silencioso) {
    const p = posAtual(rtFicha); if (!p || (ocupada(p.e) && !daModif(p.v))) return false;
    rtPonto.o = pct(p.q); rtOrigMini = null; rtOrig = '__o';
    if (!silencioso) { desenharPainel(); rtRender(); }
    return true;
  }
  const partidaOk = () => { if (rtModif && rtModif.ficha === rtFicha) return true; const p = posAtual(rtFicha); if (!p) return true; if (rtOrig !== '__o' || !rtPonto.o) return false; const a = px(rtPonto.o); return Math.hypot(a[0] - p.q[0], a[1] - p.q[1]) < 1.5; };

  function iniciarViagem() {
    const o = opcaoSelecionada();
    if (!rtFicha) return toast('Escolha o personagem que vai viajar.');
    if (!pkTranspOk(rtTransp)) { rtTransp = 'pe'; desenharPainel(); rtRender(); return toast('Para viajar com Pokémon, o Time do personagem precisa ter um Pokémon com Ride ou Fly.'); }
    if (!o || o.bloq.length) return toast('Escolha um caminho disponível.');
    if (ocupadoFora(rtFicha)) return toast('Este personagem já está em viagem (ou com partida agendada). Interrompa, cancele ou use "Modificar".');
    if (!partidaOk()) return toast('A partida precisa ser a posição atual do personagem.');
    const erroG = erroGrupo(); if (erroG) return toast(erroG);
    const ms0 = agora(), sai = rtPartidaEm && rtPartidaEm > ms0 + 60000 ? rtPartidaEm : ms0;
    const soma = o.cont.reduce((s, x) => s + (x.horas || 0), 0), fator = soma > 0 ? o.hmed / soma : 1;
    const pecas = o.cont.filter(x => x.horas > 0 && x.pts && x.pts.length > 1).map(x => ({ pts: x.pts.map(q => pct(q)), horas: x.horas * fator, ritmo: ritmoDaPeca(x), cam: x.voo ? 'voo' : x.caminho }));
    const dp = posLocal(o.dest);
    if (!pecas.length || !dp) return toast('Não foi possível montar o trajeto desta viagem.');
    const pk = [o.cont.some(x => x.modo === 'surf') && rtPk.surf ? 'Surf · ' + rtPk.surf.rotulo : '', o.cont.some(x => x.modo === 'mergulho') && rtPk.mergulho ? 'Dive · ' + rtPk.mergulho.rotulo : '', rtPk.escalada && rtTransp !== 'fly' && o.cont.some(x => x.caminho === 'montanha') ? 'Climb · ' + rtPk.escalada.rotulo : ''].filter(Boolean);
    const ant = ultimaDe(rtFicha);
    const v = { id: novoId('v'), ficha: rtFicha, nome: nomeFicha(rtFicha), dono: sessaoPlayer(), partida: sai, pecas, img: (ant && ant.img) || ((rtFichas || []).find(e => e.slug === rtFicha) || {}).foto || '',
      origNome: (posAtual(rtFicha) || {}).onde || nomeDe(o.orig), destNome: nomeDe(o.dest), destPt: dp.slice(), destId: loc(o.dest) ? o.dest : null, tid: o.aPe ? 'pe' : rtTransp, transp: trDe(o.aPe ? 'pe' : rtTransp).label + (pk.length ? ' · ' + pk.join(' · ') : '') };
    v.chegada = v.partida + linhaTempo(v).total * H_MS;
    const rs = [...new Set(o.cont.map(x => { const r = ritmoDaPeca(x); return r ? origemRitmo(x) + ': ' + descreverRitmo(r) : ''; }).filter(Boolean))];
    if (rs.length) v.ritmoTxt = rs.join(' | ');
    if (rtGrupo.length) { v.grupo = rtGrupo.map(g => ({ slug: g.slug, nome: g.nome, dono: g.dono || null, img: g.img || '' })); if (MODOS_PK.some(m => pkEf(m.id) && pkEf(m.id).limitado)) v.transp += ' · no ritmo do mais lento'; }
    if (o.climaAv && o.climaAv.length) v.climaTxt = o.climaAv.join(' | ');
    const cons = consumoDe(o); if (cons.length) v.consumo = cons.map(c => ({ nome: c.nome, qtd: c.cada * (1 + rtGrupo.length), txt: c.txt }));
    const pt = precoTaxi(o); if (pt) v.custo = pt * (1 + rtGrupo.length);
    const convidados = rtGrupo.filter(g => g.convidado).map(g => g.slug);
    if (convidados.length) {
      if (rtModif) return toast('"Modificar viagem" não aceita convidados de outros players. Tire-os do grupo ou faça uma viagem nova.');
      const lider = rtFicha;
      apiConvite({ op: 'criar', viagem: JSON.parse(jsonV(v)), convidados })
        .then(() => { toast('Convite enviado. A viagem sai quando todos aceitarem.'); rtOrig = ''; rtDest = ''; rtPonto.o = null; rtPonto.d = null; rtOpcoes = null; rtMarcar = null; rtGrupo = []; rtPartidaEm = null; vjSel = lider; barra(); desenharConvites(); desenharPainel(); rtRender(); })
        .catch(e => toast('Não foi possível enviar o convite: ' + e.message + '.'));
      return;
    }
    const modif = !!rtModif;
    if (rtModif) { v.modificaDe = rtModif.vid; fecharAntiga(rtModif.vid); rtModif = null; }
    VJ.viagens.push(v); salvarVJ();
    rtOrig = ''; rtDest = ''; rtPonto.o = null; rtPonto.d = null; rtOpcoes = null; rtMarcar = null; rtGrupo = []; rtPartidaEm = null; barra();
    vjSel = rtFicha;
    const quem = nomesDoRegistro(v).join(', ');
    if (modif) toast(`Viagem de ${quem} modificada. Nova chegada: ${fmtData(v.chegada)}`); else
    toast(sai > ms0 ? `${quem}: partida agendada para ${fmtData(sai)}. Chegada prevista: ${fmtData(v.chegada)}` : `${quem} partiu. Chegada prevista: ${fmtData(v.chegada)}`);
    desenharPainel(); rtRender();
  }
  async function interromper(ficha) {
    const v = emViagem(ficha); if (!v) return;
    if (!podeInterromper(v)) return toast('Só o próprio player ou a administração podem interromper esta viagem.');
    const e = estadoEm(v, agora());
    if (e.fase === 'agendada') {
      if (!await confirmar(`Cancelar a partida de ${nomesDoRegistro(v).join(', ')} marcada para ${fmtData(v.partida)}?`)) return;
      VJ.viagens = VJ.viagens.filter(x => x !== v); salvarVJ(); toast('Partida cancelada.');
      if (ficha === rtFicha) partidaNaPosicao(true);
      desenharPainel(); rtRender(); if ($('rtModal').classList.contains('vj')) jogadores(); return;
    }
    if (!await confirmar(`Interromper a viagem de ${nomesDoRegistro(v).join(', ')}? ${v.grupo ? 'O grupo inteiro fica' : 'O personagem fica'} onde está agora (${e.onde}).`)) return;
    v.fim = agora(); v.fimPt = pct(e.q); salvarVJ();
    toast(`${v.nome} parou em ${e.onde}.`);
    if (ficha === rtFicha) partidaNaPosicao(true);
    desenharPainel(); rtRender(); if ($('rtModal').classList.contains('vj')) jogadores();
  }
  // posiciona o personagem sem viagem (1ª posição, ou staff reposicionando)
  function colocar() {
    if (!rtFicha) return;
    const p = rtOrig && posLocal(rtOrig);
    if (!p) return toast('Marque a partida no mapa (ou escolha um local) para definir onde o personagem está.');
    if (posAtual(rtFicha) && !staffOk()) return toast('Só a administração pode reposicionar um personagem.');
    if (emViagem(rtFicha)) return toast('Interrompa a viagem antes de reposicionar.');
    VJ.viagens.push({ id: novoId('v'), ficha: rtFicha, nome: nomeFicha(rtFicha), dono: sessaoPlayer(), partida: agora(), pecas: [], destPt: p.slice(), destNome: nomeDe(rtOrig), origNome: nomeDe(rtOrig), destId: loc(rtOrig) ? rtOrig : null, colocado: true });
    salvarVJ(); partidaNaPosicao(true); toast('Posição definida: ' + nomeDe(rtOrig)); desenharPainel(); rtRender();
  }

  // ── No mapa: marcadores (o próprio personagem sempre; os outros, se o player quiser) ──
  // ── Popup do marcador ──
  // Ordem fixa: cabeçalho (foto, nome, quem é, situação) → Agora (onde está + clima) → Viagem (rota,
  // progresso, horários, duração, transporte, ritmo) → Destino (clima previsto na chegada) → Ações.
  // Clima visível para todos (decisão de 20/12): jogadores veem o clima de qualquer local e personagem.
  // ícone SVG da condição (mesmos ícones do Weather Cast, /weathercast/wc_icones.js); emoji só se o arquivo faltar
  const icoCond = (k, n) => (typeof svgIcon === 'function' ? `<span class="rt-wico">${svgIcon(k, n)}</span>` : (COND_ICO[k] || '🌡️'));
  const COND_ICO = { sol: '☀️', parcial: '⛅', nublado: '☁️', neblina: '🌫️', chuva: '🌧️', tempestade: '⛈️', neve: '❄️', vento: '💨', cinzas: '🌋', escuro: '🌑', lua: '🌙', garoa: '🌦️', granizo: '🧊', areia: '🏜️' };
  const podeVerClima = v => !v.simulada && true;
  // local cujo evento forçado vale no ponto: o do pin ou o dono do território
  function nomeLocalEm(pPct, ref) { const T = terrEm(px(pPct)); return ref && ref.tipo === 'local' ? nomeDe(ref.id) : T ? nomeDe(T) : undefined; }
  function climaResumo(pPct, data, ref) {
    if (!WC() || !pPct) return null;
    try {
      const nomeLocal = nomeLocalEm(pPct, ref);
      const c = climaPt({ x: pPct[0], y: pPct[1] }, data, Object.assign(optsClima(undefined, ref), { nomeLocal }));
      if (!c) return null;
      return { ev: (c._debug && c._debug.forcado) || null, temp: c.temp, sens: sensDe(c), cond: c.condicao, umid: c.umidade, vento: c.vento, sub: !!c.subterraneo, zona: c.mistura && c.mistura[0] ? (c.mistura[0].nome || c.mistura[0].zona) : c.zona };
    } catch (e) { return null; }
  }
  function blocoClima(c) {
    if (!c) return '<div class="rt-vjc-clima vazio">Sem zona climática desenhada aqui.</div>';
    return `<div class="rt-vjc-clima"><span class="rt-vjc-ico">${icoCond(c.cond.icon)}</span>
      <div><b>${fmtT(c.temp)}</b> <em>sensação ${fmtT(c.sens.valor)}</em><small>${esc(c.cond.nome)} · umidade ${c.umid}% · vento ${c.vento} km/h${c.sub ? ' · subterrâneo' : ''}</small></div></div>`
      + (c.ev ? `<div class="rt-vjc-ev">⚠️ Evento climático: <b>${esc(nomeEvento(c.ev))}</b>${c.ev.fecha_trechos ? ' · trechos fechados' : ''}</div>` : '');
  }
  const refDe = id => id && loc(id) ? { tipo: 'local', id } : undefined;
  function cartaoViajante(v, e, x) {
    x = x || { ficha: v.ficha, fichas: [v.ficha] };
    const fx = x.ficha, ag = e.fase === 'agendada';
    const pode = podeInterromper(v), staff = staffOk(), at = ativa(e), clima = podeVerClima(v), foto = fotoDe(v), marco = ehMarco(v);
    const quem = marco ? rotuloTipo(v) : [v.dono && v.dono.nome, v.simulada ? 'simulado' : ''].filter(Boolean).join(' · ');
    const st = ag ? ['Parte ' + fmtData(e.sai), 'agd'] : e.fase === 'viajando' ? ['Em viagem', 'vai'] : e.fase === 'descansando' ? ['Descansando até ' + fmtHora(e.ate), 'desc'] : e.fase === 'interrompida' ? ['Parado', 'par'] : [marco ? 'No local' : 'No local', 'ok'];
    const lt = linhaTempo(v), durTot = lt.total, falta = Math.max(0, (e.chegada - agora()) / H_MS);
    let h = `<div class="rt-vjc${v.destaque ? ' ' + v.destaque : ''}${marco ? ' ' + v.tipo : ''}" onclick="event.stopPropagation()">`;
    // com foto e parado: a imagem ocupa o topo do cartão e os dados vêm abaixo (NPC/Pokémon sempre assim)
    if (foto && (marco || !at)) {
      // nome e situação sobre a parte de baixo da foto, num degradê escuro
      h += `<div class="rt-vjc-banner${marco ? ' ' + v.tipo : ''}"><img src="${esc(foto)}" alt=""><button class="rt-vjc-x" onclick="RTRotas.verViajante(null)" title="Fechar">${ic('x', 13)}</button>
        <div class="rt-vjc-sobre"><div class="rt-vjc-id"><b>${esc(rotuloMarcador(x))}</b><small>${esc(quem)}</small></div><span class="rt-vjc-st ${st[1]}">${esc(st[0])}</span></div></div>`;
    } else h += `<div class="rt-vjc-h">${foto ? `<span class="rt-vjc-av" style="background-image:url('${esc(foto)}')"></span>` : ''}
      <div class="rt-vjc-id"><b>${esc(rotuloMarcador(x))}</b><small>${esc(quem)}</small><span class="rt-vjc-st ${st[1]}">${esc(st[0])}</span></div>
      <button class="rt-ib" onclick="RTRotas.verViajante(null)" title="Fechar">${ic('x', 13)}</button></div>`;
    // Agora
    h += `<div class="rt-vjc-sec"><div class="rt-vjc-lbl">${at ? 'Agora, passando por' : 'Onde está'}</div><div class="rt-vjc-onde">${ic('pin', 13)}${esc(e.onde)}</div>
      ${clima ? blocoClima(climaResumo(at ? pct(e.q) : ag ? pct(e.q) : v.destPt, new Date(agora()), at || ag ? undefined : refDe(v.destId))) : ''}
      ${x.fichas.length > 1 || (v.grupo || []).length ? `<div class="rt-vjc-grupo">Grupo: ${esc(x.fichas.map(f => nomeDoMembro(v, f)).join(', '))}</div>` : ''}
      ${!at && ehMeu(v) ? htmlAqui(fx) : ''}</div>`;
    // Viagem
    if (ag) h += `<div class="rt-vjc-sec"><div class="rt-vjc-lbl">Viagem agendada</div>
      <div class="rt-vjc-rota"><span>${esc(v.origNome)}</span><i>→</i><span>${esc(v.destNome)}</span></div>
      <div class="rt-vjc-grid"><div><small>Sai</small>${esc(fmtData(v.partida))}</div><div><small>Chega</small>${esc(fmtData(e.chegada))}</div>
        <div><small>Duração total</small>${fmtH(lt.total)}</div><div><small>Transporte</small>${esc(v.transp || '—')}</div></div></div>`;
    if (at) h += `<div class="rt-vjc-sec"><div class="rt-vjc-lbl">Viagem</div>
      <div class="rt-vjc-rota"><span>${esc(v.origNome)}</span><i>→</i><span>${esc(v.destNome)}</span></div>
      <div class="rt-vj-bar"><i style="width:${Math.round(e.prog * 100)}%"></i></div>
      <div class="rt-vjc-prog"><span>${Math.round(e.prog * 100)}% do caminho</span><span>faltam ${fmtH(falta)}</span></div>
      <div class="rt-vjc-grid"><div><small>Partiu</small>${esc(fmtData(v.partida))}</div><div><small>Chega</small>${esc(fmtData(e.chegada))}</div>
        <div><small>Duração total</small>${fmtH(durTot)}</div><div><small>Transporte</small>${esc(v.transp || '—')}</div></div>
      <div class="rt-vjc-ritmo">${v.ritmoTxt ? esc(v.ritmoTxt).split(' | ').map(t => '<div>Ritmo ' + t + '</div>').join('') : 'Sem ritmo de descanso: segue direto até chegar.'}</div>
      ${v.climaTxt && clima ? `<div class="rt-vjc-ritmo">${esc(v.climaTxt).split(' | ').map(t => '<div>⛅ ' + t + '</div>').join('')}</div>` : ''}</div>`;
    if (at && clima) h += `<div class="rt-vjc-sec"><div class="rt-vjc-lbl">No destino · previsão para a chegada</div>${blocoClima(climaResumo(v.destPt, new Date(e.chegada), refDe(v.destId)))}</div>`;
    // Ações
    const ac = [];
    if (at && pode) ac.push(`<button class="rt-btn rt-btn-sm rt-btn-del" onclick="RTRotas.interromper('${esc(fx)}')" title="Interromper viagem${v.grupo ? ' (grupo todo)' : ''}">Interromper</button>`);
    if (ag && pode) ac.push(`<button class="rt-btn rt-btn-sm rt-btn-del" onclick="RTRotas.interromper('${esc(fx)}')">Cancelar partida</button>`);
    if ((at || ag) && pode) ac.push(`<button class="rt-btn rt-btn-sm" onclick="RTRotas.modificarViagem('${esc(fx)}')" title="Trocar transporte, Pokémon ou destino sem interromper; os tempos são recalculados">${ic('lapis', 13)}Modificar</button>`);
    if (!at && !ag && staff) ac.push(`<button class="rt-btn rt-btn-sm" onclick="RTRotas.enviarAdm('${esc(fx)}')" title="Enviar em viagem">${ic('rota', 13)}Enviar</button>`, `<button class="rt-btn rt-btn-sm" onclick="RTRotas.moverAdm('${esc(fx)}')">${ic('pin', 13)}Mover</button>`);
    if (staff) ac.push(`<button class="rt-btn rt-btn-sm" onclick="RTRotas.removerAdm('${esc(fx)}')" title="Tira do mapa (só administração)">${ic('lixo', 13)}Remover</button>`);
    if (ac.length) h += `<div class="rt-vjc-acoes">${ac.join('')}${staff && !pode ? '' : ''}</div>`;
    if (at && !pode) h += '<div class="rt-vjc-nota">Só o próprio player ou a administração podem interromper.</div>';
    if (!at && !ag && staff) h += '<div class="rt-vjc-nota">Ações da administração.</div>';
    return h + '</div>';
  }

  // ── Administração: enviar qualquer marcador em viagem (NPC, Pokémon ou personagem) ──
  let vjEnviar = null;        // { ficha, tid } → próximo clique no mapa é o destino
  const VJ_ENVIO = { pe: 'A pé', montaria: 'Montaria', voo: 'Voo direto' };
  function pertoDe(p) {
    const q = px(p), T = terrEm(q); if (T) return nomeDe(T);
    const m = locais().filter(l => posLocal(l.id)).map(l => ({ l, d: Math.hypot(px(posLocal(l.id))[0] - q[0], px(posLocal(l.id))[1] - q[1]) })).sort((a, b) => a.d - b.d)[0];
    return m ? 'arredores de ' + m.l.nome : 'ponto no mapa';
  }
  function enviarAdm(ficha) {
    if (!staffOk()) return;
    const v = ultimaDe(ficha); if (!v) return;
    if (emViagem(ficha)) return toast('Já está em viagem.');
    vjEnviar = { ficha, tid: 'pe', nome: v.nome }; vjSel = null; atualizarViajantes(); barra();
  }
  function enviarPara(p, destId) {
    const env = vjEnviar, v0 = env && (env.modif ? VJ.viagens.find(x => x.id === env.modif) : ultimaDe(env.ficha)); if (!v0 || !p) return;
    const e0 = estadoEm(v0, agora()), tid = env.tid;
    const salvo = { o: rtPonto.o, d: rtPonto.d, om: rtOrigMini, dm: rtDestMini, pk: Object.assign({}, rtPk) };
    let o = null;
    try {
      Object.keys(rtPk).forEach(k => { rtPk[k] = null; });
      rtPonto.o = pct(e0.q); rtPonto.d = p; rtOrigMini = null; rtDestMini = null;
      const r = calcularOpcoes('__o', '__d', tid === 'voo' ? 'fly' : tid, new Set(RT_REQUISITOS));
      o = r && r.ok && r.ok[0];
      if (o) {
        const R = RT.ritmos || {}, rit = lerRitmo(tid === 'pe' ? R.pessoa : R.pokemon) || null;
        const soma = o.cont.reduce((s, x) => s + (x.horas || 0), 0), fator = soma > 0 ? o.hmed / soma : 1;
        o = { pecas: o.cont.filter(x => x.horas > 0 && x.pts && x.pts.length > 1).map(x => ({ pts: x.pts.map(q => pct(q)), horas: x.horas * fator, ritmo: rit, cam: x.voo ? 'voo' : x.caminho })), rit };
      }
    } finally { rtPonto.o = salvo.o; rtPonto.d = salvo.d; rtOrigMini = salvo.om; rtDestMini = salvo.dm; Object.assign(rtPk, salvo.pk); }
    if (!o || !o.pecas.length) return toast('Sem caminho pela rede até esse ponto com ' + VJ_ENVIO[tid] + '. Tente "Voo direto" ou desenhe trechos.');
    const v = { id: novoId('v'), ficha: v0.ficha, tipo: v0.tipo, nome: v0.nome, dono: v0.dono, adm: true, simulada: v0.simulada, destaque: v0.destaque || '', img: v0.img || '',
      partida: agora(), pecas: o.pecas, origNome: e0.onde, destNome: destId ? nomeDe(destId) : env.modif && env.destPt && Math.abs(env.destPt[0] - p[0]) + Math.abs(env.destPt[1] - p[1]) < 1e-6 ? v0.destNome : pertoDe(p), destPt: p, destId: destId || null, tidEnvio: tid, transp: VJ_ENVIO[tid] + ' (enviado pela administração)' };
    if (env.modif) { if (v0.grupo) v.grupo = v0.grupo; v.transp = VJ_ENVIO[tid] + ' (modificada pela administração)'; fecharAntiga(env.modif); }
    if (o.rit) v.ritmoTxt = descreverRitmo(o.rit);
    v.chegada = v.partida + linhaTempo(v).total * H_MS;
    VJ.viagens.push(v); salvarVJ(); vjEnviar = null; vjSel = env.ficha; barra(); atualizarViajantes();
    toast(env.modif ? `Viagem de ${v.nome} modificada. Nova chegada: ${fmtData(v.chegada)}` : `${v.nome} partiu para ${v.destNome}. Chegada: ${fmtData(v.chegada)}`);
  }
  function atualizarViajantes() {
    const g = $('rtVjG'), d = $('rtVjL'); if (!g || !d) return;
    const ms = agora(); let h = '', l = '';
    const lista = marcadores(ms).filter(x => x.meu || (ehMarco(x.v) ? vjVerNpc : vjVerOutros));
    lista.sort((a, b) => a.meu - b.meu); // o próprio por cima
    lista.forEach(xm => {
      const { v, e, meu } = xm, sel = xm.fichas.includes(vjSel);
      if ((ativa(e) || e.fase === 'agendada') && (meu || sel)) {
        const resto = e.fase === 'agendada' ? [] : [e.q].concat(v.pecas[e.i].pts.slice(e.k).map(px));
        v.pecas.slice(e.fase === 'agendada' ? 0 : e.i + 1).forEach(x => resto.push(...x.pts.map(px)));
        resto.push(px(v.destPt));
        h += `<polyline points="${ptsPx(resto)}" class="rt-vj-resto${meu ? ' meu' : ''}"/>`;
      }
      const g0 = xm.ficha !== v.ficha && (v.grupo || []).find(g => g.slug === xm.ficha), foto = g0 ? fotoFicha(g0.slug, g0.img) : fotoDe(v);
      const naPin = !ativa(e) && locais().some(l => { const p = posLocal(l.id); return p && Math.hypot(px(p)[0] - e.q[0], px(p)[1] - e.q[1]) < 14; });
      const cls = 'rt-vj' + (naPin ? ' napin' : '') + (meu ? ' meu' : '') + (ehMarco(v) ? ' ' + v.tipo : '') + (v.destaque ? ' ' + v.destaque : '') + (foto ? ' foto' : '') + (e.fase === 'descansando' ? ' desc' : '') + (ativa(e) ? ' anda' : '');
      l += `<div class="rt-lab ${cls}" style="--x:${e.q[0].toFixed(1)}px;--y:${e.q[1].toFixed(1)}px" onclick="RTRotas.verViajante('${esc(xm.ficha)}')" title="${esc(xm.fichas.map(f => nomeDoMembro(v, f)).join(', '))}"><span class="rt-vj-pt"${foto ? ` style="background-image:url('${esc(foto)}')"` : ''}></span><span class="rt-vj-nome">${v.destaque === 'lendario' ? '★ ' : v.destaque === 'mitico' ? '✦ ' : v.destaque === 'especial' ? '◆ ' : ''}${esc(rotuloMarcador(xm))}${e.fase === 'descansando' ? ' · zz' : e.fase === 'agendada' ? ' · ⏱' : ''}</span></div>`;
      if (sel) l += lab(e.q, cartaoViajante(v, e, xm), 'rt-lab-vj-card');
    });
    g.innerHTML = h; d.innerHTML = l;
    const cc = d.querySelector('.rt-lab-vj-card'), wr = $('mapaWrap');
    if (cc && wr) posicionarCartao(cc, wr);
  }
  // Card do marcador sempre inteiro na tela: acima do marcador; se não couber, abaixo; se não
  // couber em nenhum dos dois, ao lado, deslizando na vertical (e com rolagem se for maior que a tela).
  // Pin de local arrastado: quem ia até ele segue para a nova posição (último pedaço refeito e
  // tempos recalculados); quem está parado ou chegou nele acompanha o pin.
  function localMovido(id, ant) {
    const novo = posLocal(id); if (!novo || !ant) return;
    const A = px(ant), N = px(novo), perto = q => q && Math.hypot(px(q)[0] - A[0], px(q)[1] - A[1]) < 1;
    const ms = agora(); let n = 0, m = 0;
    VJ.viagens.forEach(v => {
      if (v.fim != null || !(v.destId === id || perto(v.destPt))) return;
      const atual = ultimaDe(v.ficha) === v, e = estadoEm(v, ms);
      if (v.colocado || e.fase === 'chegou') { if (atual) { v.destPt = novo.slice(); m++; } return; }
      if (!ocupada(e)) return;
      const P = v.pecas[v.pecas.length - 1], L = P && P.pts;
      if (L && L.length > 1 && perto(L[L.length - 1])) {
        const len = pts => pts.reduce((s, q, i) => i ? s + Math.hypot(px(q)[0] - px(pts[i - 1])[0], px(q)[1] - px(pts[i - 1])[1]) : 0, 0);
        const l0 = len(L); L[L.length - 1] = novo.slice(); const l1 = len(L);
        if (l0 > 0) P.horas = P.horas * l1 / l0;
      }
      v.destPt = novo.slice(); delete v._lt; v.chegada = v.partida + linhaTempo(v).total * H_MS; n++;
    });
    if (!n && !m) return;
    salvarVJ(); atualizarViajantes(); if (rtAba === 'viagem') desenharPainel();
    toast(`${nomeDe(id)} mudou de lugar: ${n ? n + ' viagem(ns) a caminho recalculada(s)' : ''}${n && m ? ' e ' : ''}${m ? m + ' marcador(es) parado(s) acompanharam o pin' : ''}.`);
  }
  function posicionarCartao(cc, wr) {
    const W = wr.getBoundingClientRect(), top = Math.max(W.top, 0) + 8, bot = Math.min(W.bottom, innerHeight) - 8, esq = Math.max(W.left, 0) + 8, dir = Math.min(W.right, innerWidth) - 8;
    const r = cc.getBoundingClientRect(), px0 = r.left + r.width / 2, py0 = r.bottom + 22; // ponto do marcador
    const disp = bot - top;
    if (r.height > disp) { cc.style.maxHeight = disp + 'px'; cc.style.overflowY = 'auto'; }
    const H = Math.min(r.height, disp), w = r.width, G = 22;
    let L = px0 - w / 2, T;
    if (py0 - G - H >= top) T = py0 - G - H;                 // acima
    else if (py0 + G + 4 + H <= bot) T = py0 + G + 4;        // abaixo
    else {                                                   // ao lado
      T = Math.min(Math.max(py0 - H / 2, top), bot - H);
      L = px0 + G + w <= dir ? px0 + G : px0 - G - w;
    }
    L = Math.min(Math.max(L, esq), dir - w);
    cc.style.setProperty('transform', `translate(${(L - px0).toFixed(1)}px, ${(T - py0).toFixed(1)}px)`, 'important');
  }
  // ── Aviso de chegada: no site (sempre) e notificação do navegador (se o player ativar) ──
  const AV_LS = 'mapa_rotas_avisos', AV_PREF = 'mapa_rotas_notif';
  const vjAvisos = (() => { try { return JSON.parse(localStorage.getItem(AV_LS)) || {}; } catch (e) { return {}; } })();
  let vjNotif = (() => { try { return localStorage.getItem(AV_PREF) === '1'; } catch (e) { return false; } })();
  function checarChegadas() {
    const ms = agora(); let mudou = false;
    VJ.viagens.forEach(v => {
      if (v.colocado || v.fim != null || vjAvisos[v.id] || !(v.pecas || []).length || !ehMeu(v)) return;
      const ch = v.partida + linhaTempo(v).total * H_MS; if (ch > ms) return;
      vjAvisos[v.id] = 1; mudou = true;
      if (ms - ch > 24 * H_MS) return; // chegada antiga: só marca
      const ns = nomesDoRegistro(v), txt = `${ns.join(', ')} ${ns.length > 1 ? 'chegaram' : 'chegou'} a ${v.destNome}.`;
      toast(txt);
      if (vjNotif && 'Notification' in window && Notification.permission === 'granted') { try { new Notification('Mapa de Nendo', { body: txt, tag: 'rt-' + v.id }); } catch (e) {} }
    });
    if (mudou) { try { localStorage.setItem(AV_LS, JSON.stringify(vjAvisos)); } catch (e) {} if (rtAba === 'viagem' && painelAberto()) desenharPainel(); }
  }
  function notif(on) {
    const salva = () => { try { localStorage.setItem(AV_PREF, vjNotif ? '1' : '0'); } catch (e) {} if ($('rtModal').classList.contains('vj')) jogadores(); };
    if (!on) { vjNotif = false; return salva(); }
    if (!('Notification' in window)) { toast('Este navegador não tem notificações. O aviso no site continua.'); vjNotif = false; return salva(); }
    if (Notification.permission === 'granted') { vjNotif = true; return salva(); }
    Notification.requestPermission().then(p => { vjNotif = p === 'granted'; if (!vjNotif) toast('O navegador bloqueou as notificações. O aviso no site continua.'); salva(); });
  }
  function verViajante(f) { const v = f && ultimaDe(f), mesmo = vjSel && v && doRegistro(v, vjSel) && ultimaDe(vjSel) === v; vjSel = vjSel === f || mesmo ? null : f; atualizarViajantes(); }

  // ── Na aba Viagem: situação do personagem escolhido ──
  function htmlStatusViagem() {
    if (!rtFicha || (rtFicha !== FICHA_TESTE && !rtTime && !rtFichaErro)) return '';
    const p = posAtual(rtFicha), staff = staffOk();
    if (p && rtModif && rtModif.ficha === rtFicha && daModif(p.v)) {
      const v = p.v;
      return `<div class="rt-vj-status on rt-modif"><div><b>Modificando a viagem</b>${v.grupo ? ' (grupo: ' + esc(nomesDoRegistro(v).join(', ')) + ')' : ''}: ${esc(v.origNome)} → ${esc(v.destNome)}.</div>
        <div>A nova forma sai de onde ${v.grupo ? 'o grupo está' : 'o personagem está'} agora (${esc(p.e.onde)}). Troque transporte, Pokémon ou até o destino, escolha a opção e clique em <b>Aplicar mudanças</b>. Os tempos são recalculados.</div>
        <div class="rt-row"><button class="rt-btn rt-btn-sm" onclick="RTRotas.cancelarModif()">Cancelar modificação</button></div></div>`;
    }
    if (p && p.e.fase === 'agendada') {
      const v = p.v;
      return `<div class="rt-vj-status on"><div><b>Partida agendada</b>${v.grupo ? ' (em grupo: ' + esc(nomesDoRegistro(v).join(', ')) + ')' : ''}: ${esc(v.origNome)} → ${esc(v.destNome)}.</div>
        <div>Sai ${esc(fmtData(v.partida))} · chegada prevista ${esc(fmtData(p.e.chegada))}. Até lá o personagem fica parado aqui.</div>
        <div class="rt-row">${podeInterromper(v) ? `<button class="rt-btn rt-btn-sm rt-btn-del" onclick="RTRotas.interromper('${esc(rtFicha)}')">Cancelar partida</button>` : ''}<button class="rt-btn rt-btn-sm" onclick="RTRotas.verViajante('${esc(rtFicha)}')">Ver no mapa</button></div></div>`;
    }
    if (p && ativa(p.e)) {
      const v = p.v, e = p.e;
      return `<div class="rt-vj-status on"><div><b>${esc(v.grupo ? nomesDoRegistro(v).join(', ') + ' estão' : v.nome + ' está')} em viagem</b>: ${esc(v.origNome)} → ${esc(v.destNome)}.</div>
        <div>${e.fase === 'descansando' ? `Descansando até ${fmtHora(e.ate)}. ` : ''}Agora em ${esc(e.onde)} · chegada prevista ${esc(fmtData(e.chegada))}.</div>
        <div class="rt-vj-bar"><i style="width:${Math.round(e.prog * 100)}%"></i></div>
        <div class="rt-row">${podeInterromper(v) ? `<button class="rt-btn rt-btn-sm rt-btn-del" onclick="RTRotas.interromper('${esc(rtFicha)}')">Interromper viagem</button>` : ''}<button class="rt-btn rt-btn-sm" onclick="RTRotas.verViajante('${esc(rtFicha)}')">Ver no mapa</button></div></div>`;
    }
    if (p) return `<div class="rt-vj-status"><div>Posição atual: <b>${esc(p.onde)}</b>. A viagem sempre parte daqui.</div>${htmlAqui(rtFicha)}
      <div class="rt-row">${partidaOk() ? '' : `<button class="rt-btn rt-btn-sm" onclick="RTRotas.partidaNaPosicao()">Partir da posição atual</button>`}${staff ? `<button class="rt-btn rt-btn-sm" onclick="RTRotas.colocar()" title="Move o personagem para a partida marcada, sem viagem">Reposicionar na partida (adm)</button>` : ''}</div></div>`;
    return `<div class="rt-vj-status"><div>Posição ainda desconhecida. A primeira viagem parte da partida marcada.</div>
      <div class="rt-row"><button class="rt-btn rt-btn-sm" onclick="RTRotas.colocar()">Definir posição na partida marcada</button></div></div>`;
  }
  function botaoIniciar(o) {
    if (!rtFicha) return '<div class="rt-dica">Escolha o personagem (acima) para iniciar esta viagem em tempo real.</div>';
    if (o.bloq.length || ocupadoFora(rtFicha)) return '';
    if (!partidaOk()) return `<div class="rt-aviso">A partida precisa ser a posição atual do personagem. <button class="rt-btn rt-btn-sm" onclick="RTRotas.partidaNaPosicao()">Partir da posição atual</button></div>`;
    const hh = o.real ? (o.real.min + o.real.max) / 2 : o.hmed, sai = dataPartida().getTime(), agd = sai > agora() + 60000;
    const eg = erroGrupo();
    return `${eg ? `<div class="rt-aviso">${esc(eg)}</div>` : ''}<button class="rt-btn rt-btn-pri rt-iniciar" onclick="RTRotas.iniciarViagem()">${ic('bussola', 15)}${rtModif ? 'Aplicar mudanças' : agd ? 'Agendar viagem' : 'Iniciar viagem agora'}${rtGrupo.length ? ' (grupo de ' + (rtGrupo.length + 1) + ')' : ''}<small>${agd ? 'sai ' + esc(fmtData(sai)) + ' · ' : ''}chegada ≈ ${esc(fmtData(sai + hh * H_MS))}</small></button>`;
  }

  // ── Modal "Jogadores no mapa" (escolha do player) ──
  function jogadores() {
    const m = $('rtModal'), ms = agora();
    const fichas = marcadores(ms);
    const linha = x => { const { v, e } = x; return `<li onclick="RTRotas.verViajante('${esc(x.ficha)}');RTRotas.fecharModal()"><b>${esc(x.fichas.map(f => nomeDoMembro(v, f)).join(', '))}</b><span>${e.fase === 'agendada' ? 'parte de ' + esc(e.onde) + ' ' + esc(fmtData(e.sai)) : e.fase === 'viajando' ? 'viajando para ' + esc(v.destNome) + ' · chega ' + esc(fmtData(e.chegada)) : e.fase === 'descansando' ? 'descansando até ' + fmtHora(e.ate) : e.fase === 'interrompida' ? 'parado em ' + esc(e.onde) : 'em ' + esc(e.onde)}</span></li>`; };
    const meus = fichas.filter(x => x.meu), outros = fichas.filter(x => !x.meu && !ehMarco(x.v)), marcos = fichas.filter(x => ehMarco(x.v));
    m.innerHTML = `<div class="rt-modal">
      <div class="rt-head"><div class="rt-tit">Jogadores no mapa</div><div class="rt-head-acoes"><button class="rt-x" onclick="RTRotas.fecharModal()">${ic('x', 16)}</button></div></div>
      <div class="rt-body">
        <label class="rt-vj-toggle"><input type="checkbox" ${vjVerOutros ? 'checked' : ''} onchange="RTRotas.verOutros(this.checked)"> <span><b>Mostrar outros jogadores</b><small>O seu personagem sempre aparece, na posição atual.</small></span></label>
        <div class="rt-sub">Seus personagens</div>
        ${meus.length ? `<ul class="rt-vj-lista">${meus.map(linha).join('')}</ul>` : '<div class="rt-dica">Nenhum personagem seu com posição conhecida. Em Viagem, escolha o personagem e inicie uma viagem.</div>'}
        ${vjVerOutros ? `<div class="rt-sub">Outros jogadores</div>${outros.length ? `<ul class="rt-vj-lista">${outros.map(linha).join('')}</ul>` : '<div class="rt-dica">Ninguém mais no mapa.</div>'}` : ''}
        <label class="rt-vj-toggle"><input type="checkbox" ${vjNotif ? 'checked' : ''} onchange="RTRotas.notif(this.checked)"> <span><b>Avisar quando meus personagens chegarem</b><small>O aviso no site aparece sempre. Marque para receber também a notificação do navegador (com a aba aberta, mesmo em segundo plano).</small></span></label>
        <label class="rt-vj-toggle"><input type="checkbox" ${vjVerNpc ? 'checked' : ''} onchange="RTRotas.verNpc(this.checked)"> <span><b>Mostrar NPCs e Pokémon</b><small>Personagens importantes e Pokémon colocados pela administração.</small></span></label>
        ${vjVerNpc && marcos.length ? `<ul class="rt-vj-lista">${marcos.map(x => linha(x).replace('<b>', `<b class="rt-vj-tag ${x.v.tipo} ${x.v.destaque || ''}">${esc(rotuloTipo(x.v))}</b><b>`)).join('')}</ul>` : ''}
        ${htmlAdmJogadores()}
      </div></div>`;
    abrirModal(); m.classList.add('vj');
  }
  function verOutros(v, silencioso) {
    vjVerOutros = !!v; try { localStorage.setItem(VJ_PREF, v ? '1' : '0'); } catch (e) {}
    atualizarViajantes(); if (!silencioso) jogadores();
  }

  // ── Administração: colocar personagens, NPCs e Pokémon no mapa (só staff) ──
  // Personagem de player: vira a posição atual daquela ficha (como se ele tivesse chegado lá).
  // NPC / Pokémon: marcadores fixos para os treinadores visitarem; mover = nova posição.
  const VJ_TIPOS = { personagem: 'Personagem de player', npc: 'NPC', pokemon: 'Pokémon' };
  let vjColocar = null;       // { tipo, nome, ficha, mover? } → próximo clique no mapa posiciona
  let vjVerNpc = (() => { try { return localStorage.getItem('mapa_rotas_ver_npc') !== '0'; } catch (e) { return true; } })();
  const ehMarco = v => v.tipo === 'npc' || v.tipo === 'pokemon';
  const VJ_DESTAQUES = { '': 'Comum', lendario: 'Lendário', mitico: 'Mítico', especial: 'Especial' };
  const rotuloTipo = v => v.tipo === 'pokemon' && v.destaque ? 'Pokémon ' + VJ_DESTAQUES[v.destaque].toLowerCase() : VJ_TIPOS[v.tipo];
  // foto do marcador: a imagem colocada pela administração, senão a foto ATUAL da ficha (índice do Fichário).
  // A viagem guarda a foto do dia da partida, mas o arquivo é apagado quando a foto da ficha muda: esse
  // endereço (img/fichas/...) só serve se a ficha não estiver no índice.
  const fotoFicha = (slug, img) => {
    if (img && !/\/img\/fichas\//.test(img)) return img;
    return (rtTodas.find(e => e.slug === slug) || {}).foto || (rtTodas.length && img) || '';
  };
  const fotoDe = v => ehMarco(v) ? v.img || '' : fotoFicha(v.ficha, v.img);
  let vjImg = '';             // imagem escolhida no formulário (data URL reduzida ou link)
  // reduz a imagem para no máx. 256 px (no site real iria para o kpfichas_db, como as fotos das fichas)
  function lerImagemAdm(inp) {
    const f = inp.files && inp.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => { const im = new Image(); im.onload = () => {
      const k = Math.min(1, 256 / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      vjImg = c.toDataURL('image/webp', 0.85); if (!vjImg.startsWith('data:image/webp')) vjImg = c.toDataURL('image/jpeg', 0.85);
      const pv = $('rtVjPrev'); if (pv) pv.innerHTML = `<img src="${vjImg}" alt="">`;
    }; im.src = r.result; };
    r.readAsDataURL(f);
  }
  function dadosAdm() {
    const tipo = ($('rtVjTipo') || {}).value || 'npc', nome = (($('rtVjNome') || {}).value || '').trim(), ficha = ($('rtVjFicha') || {}).value || '', local = ($('rtVjLocal') || {}).value || '';
    const destaque = tipo === 'pokemon' ? (($('rtVjDest') || {}).value || '') : '', url = (($('rtVjUrl') || {}).value || '').trim();
    const img = vjImg || (/^https?:\/\//.test(url) ? url : '');
    if (tipo === 'personagem' && !ficha) { toast('Escolha a ficha do personagem.'); return null; }
    if (tipo !== 'personagem' && !nome) { toast('Dê um nome ao ' + VJ_TIPOS[tipo] + '.'); return null; }
    return { tipo, nome, ficha, local, destaque, img };
  }
  function adicionarAdm(noMapa) {
    if (!staffOk()) return toast('Só a administração pode adicionar ao mapa.');
    const d = dadosAdm(); if (!d) return;
    if (noMapa) { vjColocar = d; fecharModal(); barra(); return; }
    const p = d.local && posLocal(d.local);
    if (!p) return toast('Escolha o local ou use "Escolher no mapa".');
    criarColocado(d, p.slice(), nomeDe(d.local));
  }
  function criarColocado(d, pPct, onde) {
    if (!staffOk()) return toast('Só a administração pode fazer isso.');
    const key = d.mover || (d.tipo === 'personagem' ? d.ficha : d.tipo + '-' + novoId(''));
    if (!ehMarco(d) && emViagem(key)) return toast('Este personagem está em viagem. Interrompa a viagem antes de reposicioná-lo.');
    let nome = d.nome, dono = { nome: 'Administração' };
    if (d.tipo === 'personagem') {
      const e = (rtFichas || []).find(x => x.slug === key);
      nome = e ? e.nome : nomeFicha(key); dono = e ? { nome: e.player || '', id: e.player_id ?? null } : sessaoPlayer();
    }
    const ant = ultimaDe(key);
    VJ.viagens.push({ id: novoId('v'), ficha: key, tipo: d.tipo, nome, dono, adm: true, colocado: true, partida: agora(), pecas: [], destPt: pPct, destNome: onde, origNome: onde, destId: d.local && loc(d.local) && (!d.mover || d.noPin) ? d.local : null,
      destaque: d.destaque || (ant && ant.destaque) || '', img: d.img || (ant && ant.img) || '' });
    salvarVJ(); vjColocar = null; vjImg = ''; barra();
    if (key === rtFicha) partidaNaPosicao(true);
    toast(`${nome} colocado em ${onde}.`);
    atualizarViajantes(); if (rtAba === 'viagem') desenharPainel();
  }
  function colocarNoClique(p) {
    if (!vjColocar || !p) return;
    criarColocado(vjColocar, p, pertoDe(p)); jogadores();
  }
  function moverAdm(ficha) {
    if (!staffOk()) return;
    const v = ultimaDe(ficha); if (!v) return;
    vjColocar = { mover: ficha, tipo: v.tipo || 'personagem', nome: v.nome, ficha, destaque: v.destaque, img: v.img }; vjSel = null; fecharModal(); barra();
  }
  async function removerAdm(ficha) {
    if (!staffOk()) return;
    const v = ultimaDe(ficha); if (!v) return;
    const nome = nomeDoMembro(v, ficha), marco = ehMarco(v), anda = emViagem(ficha);
    if (!await confirmar(`Remover ${nome} do mapa? ${marco ? 'O marcador some para todos.' : 'A posição e o diário de viagem saem do mapa; a ficha não muda. Ele volta quando for colocado de novo.'}${anda ? ' A viagem atual é cancelada.' : ''}`, 'Remover')) return;
    // personagem que estava num grupo: sai só ele; se era o líder, o próximo do grupo assume o registro
    VJ.viagens = VJ.viagens.filter(x => {
      if (x.ficha !== ficha) { if (x.grupo) x.grupo = x.grupo.filter(g => g.slug !== ficha); if (x.grupo && !x.grupo.length) delete x.grupo; return true; }
      if (!x.grupo || !x.grupo.length) return false;
      const n = x.grupo.shift(); Object.assign(x, { ficha: n.slug, nome: n.nome, dono: n.dono || x.dono, img: n.img || '' }); if (!x.grupo.length) delete x.grupo; return true;
    });
    salvarVJ(); vjSel = null; atualizarViajantes(); if (ficha === rtFicha && rtAba === 'viagem') desenharPainel();
    toast(nome + ' saiu do mapa.');
    if ($('rtModal').classList.contains('vj')) jogadores();
  }
  function verNpc(v) { vjVerNpc = !!v; try { localStorage.setItem('mapa_rotas_ver_npc', v ? '1' : '0'); } catch (e) {} atualizarViajantes(); jogadores(); }
  function htmlAdmJogadores() {
    if (!staffOk()) return '';
    if (!rtFichas) carregarFichas().then(() => { if ($('rtModal').classList.contains('vj')) jogadores(); });
    const fichas = rtFichas || [];
    return `<div class="rt-sub">Adicionar ao mapa <small>(só administração)</small></div>
      <div class="rt-vj-adm">
        <div class="rt-row"><select id="rtVjTipo" onchange="RTRotas.admTipo(this.value)">${Object.keys(VJ_TIPOS).map(k => `<option value="${k}"${k === 'npc' ? ' selected' : ''}>${VJ_TIPOS[k]}</option>`).join('')}</select></div>
        <div id="rtVjCampoFicha" style="display:none"><select id="rtVjFicha"><option value="">— ficha —</option>${fichas.map(e => `<option value="${esc(e.slug)}">${esc(e.nome)}${e.player ? ' · ' + esc(e.player) : ''}</option>`).join('')}</select></div>
        <div id="rtVjCampoNome"><input id="rtVjNome" maxlength="50" placeholder="Nome (ex.: Professor Willow, Lugia)"></div>
        <div id="rtVjCampoDest" style="display:none"><select id="rtVjDest">${Object.keys(VJ_DESTAQUES).map(k => `<option value="${k}">${k ? 'Destaque: ' + VJ_DESTAQUES[k] : 'Pokémon comum'}</option>`).join('')}</select></div>
        <div class="rt-vj-img"><div id="rtVjPrev">${vjImg ? `<img src="${vjImg}" alt="">` : ic('camera', 18)}</div><div><label class="rt-btn rt-btn-sm">Enviar imagem<input type="file" accept="image/*" hidden onchange="RTRotas.lerImagemAdm(this)"></label><input id="rtVjUrl" placeholder="ou cole o link da imagem"></div></div>
        <select id="rtVjLocal">${opcoesLocais('', null)}</select>
        <div class="rt-row rt-wrap"><button class="rt-btn rt-btn-sm rt-btn-pri" onclick="RTRotas.adicionarAdm(false)">Colocar no local</button><button class="rt-btn rt-btn-sm" onclick="RTRotas.adicionarAdm(true)">${ic('pin', 13)}Escolher no mapa</button></div>
        <div class="rt-dica">Personagem de player: vira a posição atual da ficha (a imagem é opcional e substitui a foto da ficha no mapa). NPC e Pokémon: ficam fixos para os treinadores visitarem.</div>
      </div>`;
  }

  const fmtFaixaReal = o => quase(o.real.max, o.real.min) ? fmtH(o.real.min) : fmtH(o.real.min) + ' a ' + fmtH(o.real.max);

  // ── Aba Viagem ────────────────────────────────────────────────────────────
  function recalcular() {
    if (rtFicha && !rtOrig) partidaNaPosicao(true); // sem partida escolhida: o personagem parte de onde está
    rtOpcoes = rtOrig && rtDest && rtOrig !== rtDest ? calcularOpcoes(rtOrig, rtDest, rtTransp, reqsEf()) : null;
    if (rtOpcoes) rtOpcoes.ok.concat(rtOpcoes.bloq).forEach(aplicarRitmo);
    if (rtOpcoes && !rtOpcoes.ok.concat(rtOpcoes.bloq).some(o => o.chave === rtSelChave)) { const t = rtOpcoes.ok.concat(rtOpcoes.bloq); rtSelChave = t[0] ? t[0].chave : null; }
  }
  // Partida: sempre um ponto no mapa (ou um mini-local); o sistema diz em que território ele fica
  function htmlPartida() {
    const p = rtPonto.o, ativo = rtMarcar === 'o';
    if (!p) return `<div class="rt-partida vazia${ativo ? ' on' : ''}" onclick="RTRotas.marcar('o')">
        <span class="rt-partida-ic">${ic('pin', 18)}</span>
        <div><b>${ativo ? 'Clique no mapa onde o grupo está' : 'Escolher partida no mapa'}</b><small>Ou num mini-local (aparecem com zoom alto)</small></div></div>`;
    const t = terrEm(px(p)), cam = terrenoEm(px(p)) || (t && RT.territorios[t].caminho);
    const m = rtOrigMini ? acharMini(rtOrigMini.id) : null;
    const titulo = m ? esc(m.q.nome) : t ? 'Em ' + esc(nomeDe(t)) : 'Ponto fora de territórios';
    const sub = m ? esc(tipoTxt(m.local, m.q)) + ' · ' + esc(nomeDe(m.local)) : (cam ? 'Terreno: ' + esc(camDe(cam).label) : 'Ligado ao caminho mais próximo');
    return `<div class="rt-partida${ativo ? ' on' : ''}">
        <span class="rt-partida-ic">${ic(m ? (m.q.tipo || 'ponto') : 'pin', 18)}</span>
        <div><b>${titulo}</b><small>${ativo ? 'Clique em outro ponto do mapa para trocar' : sub}</small></div>
        <button class="rt-btn rt-btn-sm" onclick="RTRotas.marcar(${ativo ? 'null' : "'o'"})">${ativo ? 'Cancelar' : 'Trocar'}</button></div>`;
  }
  function htmlPonto(lado) {
    if (lado !== 'd') return '';
    if (rtMarcar === 'd') return `<div class="rt-marcando">Clique no mapa, num local ou num mini-local para definir a chegada · <a href="#" onclick="event.preventDefault();RTRotas.marcar(null)">cancelar</a></div>`;
    const p = rtPonto.d;
    if (!p || rtDest !== '__d') return '';
    const m = rtDestMini ? acharMini(rtDestMini.id) : null;
    if (m) return `<div class="rt-ponto-info">${esc(tipoTxt(m.local, m.q))} em <b>${esc(nomeDe(m.local))}</b> · a viagem vai até o ponto exato</div>`;
    return `<div class="rt-ponto-info">Ponto fora de qualquer território</div>`;
  }
  function htmlViagem() {
    const semRede = !RT.trechos.length;
    return `
      ${semRede ? `<div class="rt-aviso">A rede ainda está vazia. Vá em <b>Rede</b> e desenhe alguns trechos, ou em <b>Ajustes → Gerar rascunho</b> para criar ligações a partir da rosa dos ventos das fichas.</div>` : ''}
      <label class="rt-lbl">Partida</label>
      ${htmlPartida()}
      <div class="rt-od"><label class="rt-lbl">Chegada</label><button class="rt-mini${rtMarcar === 'd' ? ' on' : ''}" onclick="RTRotas.marcar('d')" title="Escolher no mapa">${ic('pin', 13)}escolher no mapa</button></div>
      <select id="rtDest" onchange="RTRotas.setOD('d',this.value)">${opcoesLocais(rtDest, 'd')}</select>
      ${htmlPonto('d')}
      ${htmlPersonagem()}
      ${htmlStatusViagem()}
      ${emViagem(rtFicha) ? '' : htmlGrupo() + htmlAgendar()}
      ${htmlDiario()}
      <label class="rt-lbl">Transporte</label>
      <div class="rt-chips rt-seg">${RT_TRANSPORTES.map(t => { const on = t.id === 'montaria' ? ehPk(rtTransp) : rtTransp === t.id, semPk = t.id === 'montaria' && !temPkTransporte(); return `<button class="${on ? 'on' : ''}${semPk ? ' off' : ''}" ${semPk ? 'disabled' : `onclick="RTRotas.setTransp('${t.id === 'montaria' ? (pkEf('ride') ? 'ride' : 'fly') : t.id}')"`} title="${esc(semPk ? (rtFicha ? 'Nenhum Pokémon do Time tem Ride ou Fly' : 'Escolha o personagem: só Pokémon do Time com Ride ou Fly levam o grupo') : t.label)}">${ic(TR_ICO[t.id], 15)}<span>${esc(t.label.replace(' (montaria)', ''))}</span></button>`; }).join('')}</div>
      ${ehPk(rtTransp) ? htmlFuncaoPk() : ''}
      <label class="rt-lbl">O grupo possui</label>
      <div class="rt-chips rt-chips-sm">${RT_REQUISITOS.map(q => { const pk = reqPorPk(q); return pk ? `<button class="on rt-auto" title="Liberado por ${esc(pk.rotulo)} (Time)">${esc(reqRot(q))} · ${esc(pk.rotulo)}</button>` : `<button class="${rtReqs.has(q) ? 'on' : ''}" onclick="RTRotas.toggleReq('${esc(q)}')">${esc(reqRot(q))}</button>`; }).join('')}</div>
      <div id="rtRes">${htmlResultado()}</div>`;
  }
  const ehPk = id => id === 'montaria' || id === 'ride' || id === 'fly';
  // Pokémon como transporte só com um Pokémon de verdade no Time (Ride ou Fly); sem isso não há montaria genérica
  const temPkTransporte = () => !!(pkEf('ride') || pkEf('fly'));
  const pkTranspOk = id => !ehPk(id) || (id === 'ride' ? !!pkEf('ride') : id === 'fly' ? !!pkEf('fly') : false);
  // Pokémon como transporte: escolhe a FUNÇÃO (Ride em terra, Fly em linha reta). Surf e Climb entram sozinhos no terreno.
  function htmlFuncaoPk() {
    const b = (id, rot, sub, ok) => `<button class="${rtTransp === id ? 'on' : ''}${ok ? '' : ' off'}" ${ok ? `onclick="RTRotas.setTransp('${id}')"` : 'disabled'}>${rot}<small>${esc(sub)}</small></button>`;
    if (!rtTime) return `<div class="rt-dica">Escolha o personagem para usar os Pokémon do Time (Ride, Fly, Surf e Climb).</div>`;
    const sub = m => { const p = pkEf(m); return p ? p.rotulo + ' · ' + p.vel + ' km/h' + (p.limitado ? ' (grupo)' : '') : rtPk[m] ? faltaNoGrupo(m) + ' não tem' : 'ninguém do Time'; };
    return `<div class="rt-pk-func">${b('ride', 'Ride', sub('ride'), !!pkEf('ride'))}${b('fly', 'Fly', sub('fly'), !!pkEf('fly'))}</div>
      <div class="rt-dica">${rtTransp === 'fly' ? 'Fly vai em linha reta de onde o grupo está até o destino, sem depender de estrada nem de terreno.' : 'Ride segue os caminhos da rede; a velocidade muda com o terreno.'}${pkEf('surf') ? ' No mar, Surf com ' + esc(rtPk.surf.rotulo) + '.' : ''}${pkEf('escalada') ? ' Na montanha, Climb com ' + esc(rtPk.escalada.rotulo) + '.' : ''}</div>`;
  }
  function viaTxt(o) {
    const m = o.nos.slice(1, -1).map(nomeDe);
    if (!m.length) return 'direto';
    return 'via ' + (m.length <= 4 ? m.join(' › ') : m.slice(0, 2).join(' › ') + ' › … › ' + m[m.length - 1]);
  }
  function cartaoOpcao(o, extraCls, selos) {
    const on = o.chave === (opcaoSelecionada() || {}).chave;
    return `<button class="rt-op${on ? ' on' : ''}${extraCls}" onclick="RTRotas.escolherOpcao('${esc(o.chave)}')">
      <div class="rt-op-top"><span class="rt-op-tipo">${ic(o.tipo.i, 13)}${esc(o.tipo.label)}</span>${selos.map(s => `<span class="rt-selo">${s}</span>`).join('')}</div>
      <div class="rt-op-num"><b>${fmtFaixa(o)}</b> · ${fmtKmFaixa(o)}${o.aPe ? ' <small>(tempo a pé)</small>' : ''}</div>
      ${o.real ? `<div class="rt-op-real">≈ ${fmtFaixaReal(o)} no total, com descansos</div>` : ''}
      <div class="rt-op-via">${esc(viaTxt(o))}</div>
      ${o.reqUsados.length ? `<div class="rt-op-reqs">${o.reqUsados.map(q => `<span class="${reqsEf().has(q) ? 'tem' : 'falta'}">${reqsEf().has(q) ? '✓' : '✕'} ${esc(reqRot(q))}</span>`).join('')}</div>` : ''}
      ${o.climaAv && o.climaAv.length ? `<div class="rt-op-clima">⛅ ${o.climaAv.length > 1 ? 'O tempo deixa ' + o.climaAv.length + ' trechos mais lentos' : esc(o.climaAv[0])}</div>` : ''}
      ${o.bloq.length ? `<div class="rt-op-bloq">${o.bloq.map(esc).join(' · ')}</div>` : ''}
    </button>`;
  }
  function htmlResultado() {
    if (!rtOrig || !rtDest) return '<div class="rt-dica">Escolha partida e chegada (pela lista, por “marcar no mapa” ou pelos botões “Partir daqui / Ir até aqui” no popup de um local).</div>';
    if (rtOrig === rtDest) return '<div class="rt-dica">Partida e chegada são o mesmo local.</div>';
    const r = rtOpcoes || { ok: [], bloq: [] };
    if (r.jaLa) return `<div class="rt-ok">O ponto já está dentro do território de chegada: não é preciso viajar.</div>`;
    if (r.erro) return `<div class="rt-erro">${esc(r.erro)}</div>`;
    const reta = posLocal(rtOrig) && posLocal(rtDest) ? kmLinhaReta(rtOrig, rtDest) : 0;
    let h = '';
    if (r.ok.length) {
      const maisRapida = r.ok.reduce((a, b) => (b.hmed < a.hmed ? b : a));
      const maisCurta = r.ok.reduce((a, b) => (b.km < a.km ? b : a));
      h += `<div class="rt-sub">${r.ok.length > 1 ? r.ok.length + ' caminhos possíveis' : 'Caminho'} <small>· linha reta entre os pins ${fmtKm(reta)}</small></div>`;
      h += '<div class="rt-opcoes">' + r.ok.map(o => {
        const selos = [];
        if (r.ok.length > 1 && o === maisRapida) selos.push('Mais rápido');
        if (r.ok.length > 1 && o === maisCurta) selos.push('Mais curto');
        return cartaoOpcao(o, '', selos);
      }).join('') + '</div>';
    } else {
      h += `<div class="rt-erro">Sem caminho possível de ${esc(nomeDe(rtOrig))} até ${esc(nomeDe(rtDest))} com este transporte e o que o grupo possui.</div>
        <div class="rt-dica">${!['acrobike', 'machbike'].includes(rtTransp) && RT.trechos.some(t => t.caminho === 'ciclovia') ? 'Ciclovias são só para bicicletas: se o caminho passa por uma, tente Acro Bike ou Mach Bike. ' : ''}Se faltam ligações, desenhe os trechos na aba Rede.</div>`;
    }
    if (r.bloq.length) h += `<div class="rt-sub rt-sub-bloq">Indisponíveis para o grupo</div><div class="rt-opcoes">` + r.bloq.map(o => cartaoOpcao(o, ' rt-op-off', [])).join('') + '</div>';
    const sel = opcaoSelecionada();
    if (sel) h += htmlDetalhe(sel);
    return h;
  }
  function htmlDetalhe(o) {
    const dMin = Math.ceil(o.hmin / RT_HORAS_DIA), dMax = Math.ceil(o.hmax / RT_HORAS_DIA);
    const diasTxt = o.real ? `<div class="rt-dias">Em movimento: <b>${fmtFaixa(o)}</b> · no total, com o ritmo de descanso: <b>${fmtFaixaReal(o)}</b>${o.real.max >= 24 ? ` (≈ ${(o.real.max / 24).toFixed(1).replace('.', ',')} dia(s) reais)` : ''}.<br><small>${esc(o.real.resumo)}</small></div>`
      : o.hmax > RT_HORAS_DIA ? `<div class="rt-dias">Sem ritmo de descanso definido: ${fmtFaixa(o)} seguidas. Defina o ritmo em Ajustes (blocos contados desde a partida).</div>` : '';
    // itinerário: agrupa os pedaços contados por passo
    const grupos = new Map();
    o.cont.forEach(x => { if (!grupos.has(x.passo)) grupos.set(x.passo, []); grupos.get(x.passo).push(x); });
    let itens = '';
    grupos.forEach((xs, i) => {
      const p = o.passos[i];
      const km = xs.reduce((s, x) => s + x.km, 0), h = xs.reduce((s, x) => s + x.horas, 0);
      if (km < 0.05) return;
      const notaIni = i === o.cont[0].passo && o.ini > 0 && o.pecas[o.ini - 1].passo === i ? `a partir da saída de ${nomeDe(o.orig)}` : '';
      const notaFim = o.fim < o.pecas.length && o.pecas[o.fim].passo === i ? `até entrar em ${nomeDe(o.dest)}` : '';
      const partes = [];
      xs.forEach(x => {
        const u = partes[partes.length - 1];
        if (u && u.caminho === x.caminho && u.terr === x.terr) { u.km += x.km; u.horas += x.horas; }
        else partes.push({ caminho: x.caminho, modo: x.modo, terr: x.terr, km: x.km, horas: x.horas, vel: x.vel, voo: x.voo, mult: x.voo ? 1 : (camDe(x.caminho).fixo ? null : multDe(x.caminho, (trDe(x.tr).base || x.tr))) });
      });
      const xa = xs.find(x => x.caminho === 'agua' && x.modo), pka = xa && (xa.modo === 'surf' ? pkEf('surf') : xa.modo === 'mergulho' ? pkEf('mergulho') : null);
      const meioTr = p.voo ? trDe(p.tr || 'voo').label : trDe(p.tr).label + (xa ? ' · ' + MODO_AGUA_TXT[xa.modo] + (pka ? ' · ' + pka.rotulo : '') : '') + (xs.some(x => x.caminho === 'montanha') && rtPk.escalada ? ' · Climb · ' + rtPk.escalada.rotulo : '');
      itens += `<li>
        <div class="rt-p-tit">${esc(nomeDe(p.de))} → ${esc(nomeDe(p.ate))}${p.trecho && p.trecho.nome ? ` <small>· ${esc(p.trecho.nome)}</small>` : ''}</div>
        <div class="rt-p-det">${fmtKm(km)}${p.voo ? ' em linha reta' : ''} · ${esc(meioTr)} · <b>${fmtH(h)}</b>${notaIni || notaFim ? ` <i>(${esc([notaIni, notaFim].filter(Boolean).join(', '))})</i>` : ''}
          ${p.trecho && reqsT(p.trecho).length ? `<span class="rt-req${reqOk(p.trecho, reqsEf()) ? ' rt-req-ok' : ''}">requer ${esc(reqTxt(p.trecho))}</span>` : ''}
          ${p.trecho && p.trecho.status === 'fechada' ? '<span class="rt-req">fechado</span>' : ''}</div>
        ${partes.filter(x => x.km >= 0.05).map(x => {
          const cam = x.voo ? CAM_VOO : x.caminho === 'agua' && x.modo && x.modo !== 'balsa' ? Object.assign({}, camDe('agua'), { label: 'Marítimo (' + MODO_AGUA_TXT[x.modo] + ')' }) : camDe(x.caminho);
          return `<div class="rt-parte"><span class="rt-cam" style="background:${cam.cor}">${esc(cam.label)}</span> ${fmtKm(x.km)}${x.terr ? ' em ' + esc(nomeDe(x.terr)) : ''} · ${Math.round(x.vel || 0)} km/h${x.mult != null && x.mult !== 1 ? ` (×${String(x.mult).replace('.', ',')})` : ''} · ${fmtH(x.horas)}</div>`;
        }).join('')}
        ${p.trecho && p.trecho.nota ? `<div class="rt-p-nota">${esc(p.trecho.nota)}</div>` : ''}
      </li>`;
    });
    const extras = (o.extras || []).map(x => `<li class="rt-extra"><div class="rt-p-tit">Travessia de ${esc(nomeDe(x.id))}</div><div class="rt-p-det">+${fmtH(x.min)} a ${fmtH(x.max)}${x.nota ? ' · ' + esc(x.nota) : ''}</div></li>`).join('');
    const faixaOrig = o.origKm >= 0.5 ? `<div class="rt-aviso">A partida é o território de <b>${esc(nomeDe(o.orig))}</b>: saindo da borda são <b>${fmtKm(o.km)}</b>; de dentro dele, até <b>+${fmtKm(o.origKm)}</b> até a saída. Por isso a faixa de km e tempo. Para um valor exato, use “marcar no mapa”.</div>` : '';
    const fichas = typeof _mapaFichas !== 'undefined' ? _mapaFichas : {};
    const biomas = [];
    o.nos.slice(1, -1).forEach(id => {
      const f = fichas[id] || {}, bs = [f.bioma1, f.bioma2, f.bioma3].filter(Boolean);
      if (bs.length) biomas.push(`<b>${esc(nomeDe(id))}</b>: ${bs.map(esc).join(', ')}`);
    });
    return `
      <div class="rt-detalhe">
      <div class="rt-total">
        <div><b>${fmtKmFaixa(o)}</b><span>${esc(o.tipo.label)}</span></div>
        <div><b>${o.real ? fmtFaixaReal(o) : fmtFaixa(o)}</b><span>${o.aPe ? 'tempo a pé' : esc(trDe(rtTransp).label)}${o.real ? ' · com descansos' : ''}</span></div>
      </div>
      ${(o.climaAv || []).length ? sec('vj-clima', '⛅ O tempo na rota', o.climaAv.length + (o.climaAv.length > 1 ? ' trechos' : ' trecho'), o.climaAv.map(a => `<div class="rt-aviso rt-aviso-clima">${esc(a)}.</div>`).join('')) : ''}
      ${htmlConsumo(o)}
      ${botaoIniciar(o)}
      ${o.bloq.length ? `<div class="rt-erro">Este caminho não está disponível agora: ${o.bloq.map(esc).join(' · ')}.</div>` : ''}
      ${(o.avisoVoo || []).map(a => `<div class="rt-aviso">${esc(a)}.</div>`).join('')}
      ${faixaOrig}${diasTxt}
      ${sec('vj-nos', 'Passa por', o.nos.length, `<div class="rt-nos">${o.nos.map(id => `<span${semPouso(id) && !virtual(id) ? ' title="sem pouso de Flying Táxi"' : ''}>${esc(nomeDe(id))}</span>`).join('<i>›</i>')}</div>`)}
      ${sec('vj-itin', 'Itinerário <small>(trechos mais lentos e mais rápidos)</small>', grupos.size, `<ol class="rt-passos">${itens}${extras}</ol>`)}
      ${biomas.length ? sec('vj-enc', 'Encontros possíveis no caminho', biomas.length, `<div class="rt-biomas">${biomas.join('<br>')}</div>`) : ''}
      </div>`;
  }
  function atualizarResultado() {
    recalcular();
    const el = $('rtRes'); if (el) el.innerHTML = htmlResultado();
    rtRender();
  }

  // ── Aba Rede ──────────────────────────────────────────────────────────────
  // seção recolhível da aba Rede (lembra quais estão abertas)
  function sec(k, titulo, qtd, corpo) {
    return `<details class="rt-sec" ${rtSecAbertas.has(k) ? 'open' : ''} ontoggle="RTRotas.secToggle('${k}',this.open)">
      <summary><span>${titulo}</span>${qtd != null ? `<em>${qtd}</em>` : ''}${ic('seta', 15)}</summary>
      <div class="rt-sec-c">${corpo}</div></details>`;
  }
  const btnEd = (fn, tit) => `<button class="rt-ib" onclick="${fn}" title="${tit || 'Editar'}">${ic('lapis', 14)}</button>`;
  const btnDel = fn => `<button class="rt-ib rt-del" onclick="${fn}" title="Excluir">${ic('lixo', 14)}</button>`;
  function htmlRede() {
    const lista = RT.trechos.slice().sort((x, y) => nomeDe(x.a).localeCompare(nomeDe(y.a), 'pt-BR'));
    const regras = Object.keys(RT.locais).filter(id => loc(id));
    const ters = Object.keys(RT.territorios).filter(temTerr).sort((a, b) => nomeDe(a).localeCompare(nomeDe(b), 'pt-BR'));
    const kmq = id => { const t = geo().terr.find(x => x.id === id); return t ? t.area * RT.km_por_px * RT.km_por_px : 0; };
    const comPontos = Object.keys(RT.pontos || {}).filter(id => loc(id) && RT.pontos[id].length);
    const nPontos = comPontos.reduce((n, id) => n + RT.pontos[id].length, 0);
    const juncs = Object.keys(RT.juncoes || {}).sort((a, b) => nomeDe(a).localeCompare(nomeDe(b), 'pt-BR'));
    return `
      <div class="rt-mostrar"><span>Mostrar no mapa</span>
        <label class="rt-tog"><input type="checkbox" ${rtVer_.trechos ? 'checked' : ''} onchange="RTRotas.mostrar('trechos',this.checked)"><i></i>Trechos</label>
        <label class="rt-tog"><input type="checkbox" ${rtVer_.territorios ? 'checked' : ''} onchange="RTRotas.mostrar('territorios',this.checked)"><i></i>Territórios</label>
        <label class="rt-tog"><input type="checkbox" ${rtVer_.terrenos ? 'checked' : ''} onchange="RTRotas.mostrar('terrenos',this.checked)"><i></i>Terrenos</label>
      </div>
      ${sec('trechos', 'Trechos', lista.length, `
        <button class="rt-btn rt-btn-pri rt-w" onclick="RTRotas.iniciarDesenho()">${ic('mais', 15)}Desenhar trecho</button>
        <div class="rt-dica">Clique no local de partida, depois no mapa para marcar as curvas e por fim no local de chegada. <b>Esc</b> cancela, <b>Backspace</b> desfaz. Clique numa linha do mapa para editá-la.<br>Para <b>ramificar</b> (um caminho que se divide), comece ou termine o desenho clicando <b>em cima de uma linha</b>: ela é dividida ali num entroncamento.</div>
        ${lista.length ? `<ul class="rt-lista">${lista.map(t => {
          const cam = camDe(t.caminho);
          return `<li><span class="rt-dot" style="background:${t.status === 'fechada' ? '#e5484d' : cam.cor}"></span>
            <div class="rt-li-txt"><b>${t.nome ? esc(t.nome) : `${esc(nomeDe(t.a))} ${t.mao_unica ? '→' : '↔'} ${esc(nomeDe(t.b))}`}</b>
              <small>${t.nome ? `${esc(nomeDe(t.a))} ${t.mao_unica ? '→' : '↔'} ${esc(nomeDe(t.b))} · ` : ''}${fmtKm(kmTrecho(t))}${t.km_manual > 0 ? ' (manual)' : ''} · ${esc(cam.label)}${reqsT(t).length ? ' · ' + esc(reqTxt(t)) : ''}${t.status === 'fechada' ? ' · <span class="rt-vermelho">fechada</span>' : ''}${t.rascunho ? ' · <i>rascunho</i>' : ''}</small></div>
            ${btnEd(`RTRotas.editarTrecho('${esc(t.id)}')`)}${btnDel(`RTRotas.apagarTrecho('${esc(t.id)}')`)}</li>`;
        }).join('')}</ul>` : '<div class="rt-vazio">Nenhum trecho ainda.</div>'}`)}
      ${juncs.length ? sec('juncoes', 'Entroncamentos', juncs.length, `
        <div class="rt-dica">Pontos onde um caminho se divide. Clique num deles (no mapa ou aqui) para renomear, mover ou excluir. Ao excluir um ramo, se sobrarem só dois trechos iguais, eles voltam a ser um só.</div>
        <ul class="rt-lista">${juncs.map(jid => `<li><span class="rt-dot rt-dot-j"></span><div class="rt-li-txt"><b>${esc(nomeDe(jid))}</b><small>${trechosDe(jid).length} ramo(s): ${esc(trechosDe(jid).map(t => nomeDe(t.a === jid ? t.b : t.a)).join(', '))}</small></div>${btnEd(`RTRotas.editarJuncao('${esc(jid)}')`)}${btnDel(`RTRotas.apagarJuncao('${esc(jid)}')`)}</li>`).join('')}</ul>`) : ''}
      ${sec('territorios', 'Territórios', ters.length, `
        <div class="rt-dica">A área que pertence a um local. A viagem termina ao <b>entrar</b> no território do destino e começa na <b>saída</b> do de partida. O terreno padrão vale para tudo o que se anda dentro dele.</div>
        <select id="rtTerLocal" onchange="RTRotas.selTerritorio(this.value)">${opcoesLocais(rtTerSel)}</select>
        ${htmlTerForm()}
        ${ters.length ? `<ul class="rt-lista">${ters.map(id => { const t = RT.territorios[id]; return `<li${rtTerSel === id ? ' class="rt-li-on"' : ''}><span class="rt-dot" style="background:${corTipo((loc(id) || {}).tipo)}"></span><div class="rt-li-txt"><b>${esc(nomeDe(id))}</b><small>${t.caminho ? esc(camDe(t.caminho).label) : 'terreno do trecho'} · ≈ ${Math.round(kmq(id))} km²</small></div>${btnEd(`RTRotas.selTerritorio('${esc(id)}')`)}${btnDel(`RTRotas.apagarTerritorio('${esc(id)}')`)}</li>`; }).join('')}</ul>` : ''}`)}
      ${sec('terrenos', 'Terrenos pintados', (RT.terrenos || []).length, `
        <div class="rt-dica">Áreas de terreno por cima de qualquer território (ex.: a parte nevada da Rota 4). O pedaço do trecho que passa por cima usa este terreno; se duas áreas se sobrepõem, vale a pintada por último.</div>
        <div class="rt-dica">Bloqueio de voo: marque ✈︎ numa área (ex.: picos altos demais) para que ninguém sobrevoe nem pouse ali; o Fly e o Flying Táxi contornam pela borda. “Só bloqueio de voo” não muda o chão.</div>
        <div class="rt-row"><select id="rtPatCam" onchange="RTRotas.setPatCam(this.value)">${Object.keys(RT_CAMINHOS).filter(k => !RT_CAMINHOS[k].soTrecho).map(k => `<option value="${k}"${rtPatCam === k ? ' selected' : ''}>${esc(RT_CAMINHOS[k].label)}</option>`).join('')}<option value="_voo"${rtPatCam === '_voo' ? ' selected' : ''}>Só bloqueio de voo (não muda o chão)</option></select>
          <button class="rt-btn" style="white-space:nowrap" onclick="RTRotas.desenharPoli({tipo:'pat'})">${ic('mais', 15)}Pintar área</button></div>
        ${(RT.terrenos || []).length ? `<ul class="rt-lista">${RT.terrenos.map(p => { const sv = p.caminho === '_voo', c = sv ? { label: 'Bloqueio de voo', cor: '#dc2626' } : camDe(p.caminho), bv = sv || p.bloqueia_voo, ed = rtVert && rtVert.tipo === 'pat' && rtVert.id === p.id; return `<li${ed ? ' class="rt-li-on"' : ''}><span class="rt-dot rt-dot-h" style="--c:${c.cor}"></span><div class="rt-li-txt"><b>${esc(p.nome || c.label)}</b><small>${p.nome ? esc(c.label) + ' · ' : ''}${p.pts.length} vértices${bv ? ' · <span class="rt-vermelho">bloqueia voo</span>' : ''}${ed ? ' · ajustando' : ''}</small></div>
          <button class="rt-ib" onclick="RTRotas.editarTerreno('${esc(p.id)}')" title="Nome, tipo e ordem">${ic('ajustes', 14)}</button>
          ${sv ? '' : `<button class="rt-ib${p.bloqueia_voo ? ' on rt-ib-voo' : ''}" onclick="RTRotas.vooTerreno('${esc(p.id)}')" title="${p.bloqueia_voo ? 'Bloqueia voo: clique para liberar' : 'Bloquear voo nesta área'}">✈︎</button>`}
          <button class="rt-ib${ed ? ' on' : ''}" onclick="RTRotas.editarVertices(${ed ? 'null' : `{tipo:'pat',id:'${esc(p.id)}'}`})" title="${ed ? 'Concluir ajuste' : 'Ajustar vértices'}">${ic(ed ? 'alvo' : 'lapis', 14)}</button>
          ${btnDel(`RTRotas.apagarTerreno('${esc(p.id)}')`)}</li>`; }).join('')}</ul>` : ''}`)}
      ${sec('minilocais', 'Mini-locais', nPontos, `
        <div class="rt-dica">Pontos dentro de um local (ex.: o Laboratório Pokémon de Koen City). Só aparecem na <b>visão da área</b> e não entram no cálculo de viagem.</div>
        <div class="rt-row"><select id="rtAreaSel">${opcoesLocais('')}</select>
          <button class="rt-btn" style="white-space:nowrap" onclick="RTRotas.entrarArea(document.getElementById('rtAreaSel').value)">${ic('lupa', 15)}Ver área</button></div>
        ${comPontos.length ? `<ul class="rt-lista">${comPontos.map(id => `<li><span class="rt-dot" style="background:${corTipo((loc(id) || {}).tipo)}"></span><div class="rt-li-txt"><b>${esc(nomeDe(id))}</b><small>${RT.pontos[id].length} mini-local(is)</small></div><button class="rt-ib" onclick="RTRotas.entrarArea('${esc(id)}')" title="Ver área">${ic('lupa', 14)}</button></li>`).join('')}</ul>` : ''}`)}
      ${sec('regras', 'Regras de locais', regras.length, `
        <div class="rt-dica">Ex.: <i>Rush Cave — labirinto: +0,5 a 3 h, requer Flash, sem pouso de Flying Táxi</i>. Valem quando o caminho atravessa o local (pelo pin ou pelo território).</div>
        <select id="rtRegraLocal" onchange="RTRotas.carregarRegra(this.value)">${opcoesLocais('')}</select>
        <div id="rtRegraForm"></div>
        ${regras.length ? `<ul class="rt-lista">${regras.map(id => `<li><span class="rt-dot" style="background:#7c5cbf"></span><div class="rt-li-txt"><b>${esc(nomeDe(id))}</b><small>${resumoRegra(RT.locais[id])}</small></div>${btnEd(`RTRotas.abrirRegra('${esc(id)}')`)}${btnDel(`RTRotas.apagarRegraLista('${esc(id)}')`)}</li>`).join('')}</ul>` : ''}`)}`;
  }
  function htmlTerForm() {
    const id = rtTerSel;
    if (!id || !loc(id)) return '';
    const t = RT.territorios[id], tem = temTerr(id), ed = rtVert && rtVert.tipo === 'terr' && rtVert.id === id;
    return `<div class="rt-terform">
      ${tem ? `<label class="rt-lbl">Terreno padrão do território</label>
        <select onchange="RTRotas.setTerCam('${esc(id)}',this.value)"><option value="">— usar o tipo de cada trecho —</option>${Object.keys(RT_CAMINHOS).filter(k => !RT_CAMINHOS[k].soTrecho).map(k => `<option value="${k}"${t.caminho === k ? ' selected' : ''}>${esc(RT_CAMINHOS[k].label)}</option>`).join('')}</select>
        <div class="rt-row rt-wrap">
          <button class="rt-btn${ed ? ' rt-btn-on' : ''}" onclick="RTRotas.editarVertices(${ed ? 'null' : `{tipo:'terr',id:'${esc(id)}'}`})">${ic(ed ? 'alvo' : 'lapis', 14)}${ed ? 'Concluir ajuste' : 'Ajustar vértices'}</button>
          <button class="rt-btn" onclick="RTRotas.desenharPoli({tipo:'terr',id:'${esc(id)}'})">Redesenhar</button>
          <button class="rt-btn" onclick="RTRotas.entrarArea('${esc(id)}')">${ic('lupa', 14)}Ver área</button>
        </div>`
      : `<button class="rt-btn rt-btn-pri rt-w" onclick="RTRotas.desenharPoli({tipo:'terr',id:'${esc(id)}'})">${ic('mais', 15)}Desenhar território de ${esc(nomeDe(id))}</button>`}
    </div>`;
  }
  function editarTerreno(id) {
    const p = (RT.terrenos || []).find(x => x.id === id); if (!p) return;
    $('rtModal').innerHTML = `<div class="rt-modal">
      <div class="rt-head"><div class="rt-tit">${ic('lapis', 16)}Terreno pintado</div><div class="rt-head-acoes"><button class="rt-x" onclick="RTRotas.fecharModal()">${ic('x', 16)}</button></div></div>
      <div class="rt-body">
        <label class="rt-lbl">Nome <small>(aparece para a administração no desvio do voo)</small></label>
        <input id="rtTNome" value="${esc(p.nome || '')}" placeholder="Ex.: Pico de Kaia" maxlength="60">
        <label class="rt-lbl">Tipo</label>
        <select id="rtTCam">${Object.keys(RT_CAMINHOS).filter(k => !RT_CAMINHOS[k].soTrecho).map(k => `<option value="${k}"${p.caminho === k ? ' selected' : ''}>${esc(RT_CAMINHOS[k].label)}</option>`).join('')}<option value="_voo"${p.caminho === '_voo' ? ' selected' : ''}>Só bloqueio de voo (não muda o chão)</option></select>
        ${htmlOrdem('pat', p.id)}
        <div class="rt-row rt-wrap"><button class="rt-btn rt-btn-pri" onclick="RTRotas.salvarTerreno('${esc(p.id)}')">Salvar</button></div>
      </div></div>`;
    abrirModal();
  }
  function salvarTerreno(id) {
    const p = (RT.terrenos || []).find(x => x.id === id); if (!p) return;
    p.nome = $('rtTNome').value.trim(); if (!p.nome) delete p.nome;
    p.caminho = $('rtTCam').value; if (p.caminho === '_voo') delete p.bloqueia_voo;
    aplicarOrdem('pat', id); salvar(); fecharModal(); desenharPainel(); depoisDeMudarRede();
  }
  // ordem entre zonas (ou terrenos) que se sobrepõem: vale a última da lista
  const listaOrdem = tipo => (tipo === 'pat' ? RT.terrenos : RT.climas) || [];
  function htmlOrdem(tipo, id) {
    const l = listaOrdem(tipo), i = l.findIndex(x => x.id === id); if (l.length < 2) return '';
    return `<label class="rt-lbl">Onde se sobrepõe a outra <small>(hoje: ${i + 1}ª de ${l.length}; vale a última)</small></label>
      <select id="rtOrdem"><option value="">Manter a ordem</option>${i < l.length - 1 ? '<option value="fim">Passar por cima de todas</option>' : ''}${i > 0 ? '<option value="ini">Passar por baixo de todas</option>' : ''}</select>`;
  }
  function aplicarOrdem(tipo, id) {
    const v = $('rtOrdem') && $('rtOrdem').value, l = listaOrdem(tipo), i = l.findIndex(x => x.id === id); if (!v || i < 0) return;
    const [x] = l.splice(i, 1); if (v === 'fim') l.push(x); else l.unshift(x);
  }
  function resumoRegra(g) {
    const r = [];
    if (num(g.extra_min) || num(g.extra_max)) r.push('+' + fmtH(num(g.extra_min)) + ' a ' + fmtH(num(g.extra_max)));
    if (g.requisito) r.push('requer ' + esc(reqRot(g.requisito)));
    if (g.sem_pouso) r.push('sem pouso de voo');
    if (g.nota) r.push(esc(g.nota));
    return r.join(' · ') || '—';
  }
  function carregarRegra(id, selecionar) {
    if (selecionar && $('rtRegraLocal')) $('rtRegraLocal').value = id;
    const f = $('rtRegraForm'); if (!f) return;
    if (!id) { f.innerHTML = ''; return; }
    const g = RT.locais[id] || {};
    f.innerHTML = `
      <label class="rt-check"><input type="checkbox" id="rtRgPouso" ${g.sem_pouso ? 'checked' : ''}> Sem pouso de Flying Táxi</label>
      <div class="rt-grid2">
        <div><label class="rt-lbl">Tempo extra mín. (h)</label><input id="rtRgMin" type="number" step="0.25" min="0" value="${esc(g.extra_min || 0)}"></div>
        <div><label class="rt-lbl">Tempo extra máx. (h)</label><input id="rtRgMax" type="number" step="0.25" min="0" value="${esc(g.extra_max || 0)}"></div>
      </div>
      <label class="rt-lbl">Requisito para atravessar</label>
      <select id="rtRgReq"><option value="">Nenhum</option>${RT_REQUISITOS.map(q => `<option value="${esc(q)}"${g.requisito === q ? ' selected' : ''}>${esc(reqRot(q))}</option>`).join('')}</select>
      <label class="rt-lbl">Nota (aparece no itinerário)</label>
      <input id="rtRgNota" value="${esc(g.nota || '')}" placeholder="Ex.: labirinto, rolar 1d4 para a saída">
      <div class="rt-row"><button class="rt-btn rt-btn-pri" onclick="RTRotas.salvarRegra('${esc(id)}')">Salvar regra</button>
      ${RT.locais[id] ? `<button class="rt-btn rt-btn-del" onclick="RTRotas.apagarRegra('${esc(id)}')">Remover</button>` : ''}</div>`;
  }
  function salvarRegra(id) {
    let mn = Math.max(0, num($('rtRgMin').value)), mx = Math.max(0, num($('rtRgMax').value));
    if (mx < mn) { const x = mn; mn = mx; mx = x; }
    const g = { extra_min: mn, extra_max: mx, requisito: $('rtRgReq').value, nota: $('rtRgNota').value.trim(), sem_pouso: $('rtRgPouso').checked };
    if (!mn && !mx && !g.requisito && !g.nota && !g.sem_pouso) delete RT.locais[id]; else RT.locais[id] = g;
    salvar(); desenharPainel(); toast('Regra salva para ' + nomeDe(id));
  }
  function apagarRegra(id) { delete RT.locais[id]; salvar(); desenharPainel(); depoisDeMudarRede(); }
  function abrirRegra(id) { carregarRegra(id, true); const f = $('rtRegraForm'); if (f) f.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  async function apagarRegraLista(id) { if (await confirmar('Excluir a regra de ' + nomeDe(id) + '?')) apagarRegra(id); }


  // ── Aba Clima (zonas climáticas → Weather Cast) ───────────────────────────
  const WC = () => window.WeathercastCalc || null;
  // Só as zonas do Weather Cast (a variedade fica nos microclimas). Subterrânea não se
  // desenha: caverna é a camada subterrânea do próprio local.
  const ZONAS_FORA = ['Subterrânea'];
  const ZONAS = () => WC() ? Object.keys(WC().ZONA_PERFIL).filter(z => !ZONAS_FORA.includes(z)) : [];
  const perfilZ = z => WC() && (WC().ZONA_PERFIL[z] || (WC().ZONA_PERFIL_EXTRA || {})[z]); // extras: só para redes antigas
  const corZona = z => (perfilZ(z) ? perfilZ(z).bg[0] : '#888');
  const opcoesZona = sel => { const zs = ZONAS(); if (sel && !zs.includes(sel)) zs.push(sel);
    return zs.map(z => `<option value="${esc(z)}"${z === sel ? ' selected' : ''}>${esc(z)}${WC().ZONA_PERFIL[z] ? '' : ' (fora do Weather Cast)'}</option>`).join(''); };
  const nomeZona = z => z.nome ? z.nome + ' (' + z.zona + ')' : z.zona;
  const vazioN = v => v === '' || v == null;
  const temAjuste = z => !!(z.ajustes && Object.values(z.ajustes).some(a => a && ['tempMin', 'tempMax', 'umid'].some(k => !vazioN(a[k]))));
  const EST_LABEL = { primavera: 'Primavera', verao: 'Verão', outono: 'Outono', inverno: 'Inverno' };
  const estAtiva = () => WC() ? WC().estacaoEm(WC().brDe()) : 'primavera';   // estação de HOJE; previsões usam a da data consultada
  const MICRO_COR = { pantano: '#556b2f', floresta_fria: '#1b5e20', floresta: '#2e7d32', lago: '#1e88e5', cidade: '#7c7c7c', montanha: '#6d4c41',
    litoral: '#0891b2', manguezal: '#3f6212', oasis: '#10b981', geotermal: '#dc2626', vale: '#6366f1', canion: '#c2410c', geleira: '#7dd3fc', campo: '#a3a635', recife: '#06b6d4', neblina_costa: '#94a3b8' };
  // lista enxuta de microclimas que o mapa oferece (a ordem é a do menu)
  const MICROS_MAPA = ['pantano', 'floresta', 'floresta_fria', 'tundra', 'lago', 'litoral', 'cidade', 'montanha', 'geotermal', 'campo'];
  const MICROS = () => WC() && WC().MICROCLIMAS ? MICROS_MAPA.filter(k => WC().MICROCLIMAS[k]) : [];
  const MICRO_NOMES = { floresta_fria: 'Taiga (floresta fria)' }; // nomes do mapa (o Weather Cast não muda)
  const microLabel = t => MICRO_NOMES[t] || (WC() && WC().MICROCLIMAS && WC().MICROCLIMAS[t] ? WC().MICROCLIMAS[t].label : t);
  const fmtAlt = a => (Number(a) || 0).toLocaleString('pt-BR') + ' m';
  // terrenos pintados que também contam como microclima (opção da aba Clima)
  const TERRENO_MICRO = { pantano: 'pantano', floresta: 'floresta', montanha: 'montanha' };
  function microLista() {
    const l = (RT.microclimas || []).slice();
    if (RT.micro_terrenos) (RT.terrenos || []).forEach(t => { if (TERRENO_MICRO[t.caminho]) l.push({ id: t.id, tipo: TERRENO_MICRO[t.caminho], nome: 'Terreno: ' + camDe(t.caminho).label, pts: t.pts }); });
    return l;
  }
  // camada/altitude de um local ou mini-local (local: cadastro único + rede, pela mesma regra do Weather Cast)
  const cadastroDe = id => window.KPLocais && KPLocais.porId ? KPLocais.porId(id) : null;
  const lugaresProprios = () => CM() ? CM().lugaresClima(RT, locais().map(l => cadastroDe(l.id)).filter(Boolean)) : RT.lugares_clima || {};
  function lugarClima(ref) {
    if (!ref) return {};
    if (ref.tipo === 'local') return CM() ? CM().lugarDe((RT.lugares_clima || {})[ref.id], cadastroDe(ref.id)) : (RT.lugares_clima || {})[ref.id] || {};
    const m = acharMini(ref.id); return m ? { camada: m.q.camada, altitude: m.q.altitude, perfil_sub: m.q.perfil_sub, ajuste_temp: m.q.ajuste_temp } : {};
  }
  function optsClima(est, ref) {
    const { W, H } = imgTam(), g = lugarClima(ref);
    return {
      zonas: RT.climas || [], escala: { W, H, kmPorPx: RT.km_por_px }, faixaKm: RT.clima_faixa_km || 30, estacao: est,
      micro: microLista(), microEntradaKm: RT.micro_entrada_km || 8,
      trava: RT.clima_trava || 'fora',
      camada: g.camada || 'superficie', altitude: g.altitude != null && g.altitude !== '' ? Number(g.altitude) : null,
      perfilSub: g.perfil_sub || null, ajusteTemp: g.ajuste_temp,
    };
  }
  // Mesmos dados que o Weather Cast lê (só leitura): estação e eventos forçados. Gradiente de latitude e pins norte/sul
  // foram retirados (dez/2026): as zonas desenhadas já definem o clima de cada região.
  async function carregarClimaCfg() {
    if (!WC() || typeof dbGet !== 'function') { aplicarEventos(); return; }
    try {
      const [est, ovr] = await Promise.all([
        dbGet('config', 'select=chave,valor&chave=in.(estacao_ativa,estacao_manual)'), dbGet('weathercast_overrides', 'select=*&ativo=is.true'),
      ]);
      rtOvrReais = ovr || [];
      WC().configurar({ pinsClimaticos: { norte: null, sul: null }, limiteLatitude: { ativo: false }, estacaoManual: WC().lerConfigEstacao(est).manual });
    } catch (e) { console.warn('[rotas] clima: usando padrões', e); }
    aplicarEventos();
    if (typeof renderMapaPins === 'function') try { renderMapaPins(); } catch (e) {}   // prévia do clima nos pins
    rtCalorCache = null;
    if (rtAba === 'clima') { desenharPainel(); rtRender(); }
  }
  // Camada de temperatura: grade colorida pela média da faixa (mín–máx) de cada ponto.
  function camadaCalor() {
    if (!WC() || !(RT.climas || []).length) return null;
    const est = rtCalorEst === 'ativa' ? estAtiva() : rtCalorEst, o = optsClima(est);
    const chave = [rtVer, est, o.faixaKm, RT.km_por_px, o.microEntradaKm, RT.micro_terrenos].join('|');
    if (rtCalorCache && rtCalorCache.chave === chave) return rtCalorCache.url;
    const { W, H } = imgTam(), C = 150, R = Math.max(2, Math.round(C * H / W));
    const cv = document.createElement('canvas'); cv.width = C; cv.height = R;
    const ctx = cv.getContext('2d'), img = ctx.createImageData(C, R);
    for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) {
      const pt = { x: (i + 0.5) / C * 100, y: (j + 0.5) / R * 100 };
      const f = WC().faixaNoPonto(pt, est, o);
      if (!f) continue;
      const t = (f.tempMin + f.tempMax) / 2;
      const [r, g, b] = corTemp(t), k = (j * C + i) * 4;
      img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b; img.data[k + 3] = 165;
    }
    ctx.putImageData(img, 0, 0);
    rtCalorCache = { chave, url: cv.toDataURL() };
    return rtCalorCache.url;
  }
  // -20 °C azul-escuro → 0 azul-claro → 15 verde → 28 amarelo/laranja → 40+ vermelho
  function corTemp(t) {
    const esc_ = [[-20, [49, 54, 149]], [0, [116, 173, 209]], [15, [102, 189, 99]], [24, [254, 224, 139]], [32, [244, 109, 67]], [42, [165, 0, 38]]];
    if (t <= esc_[0][0]) return esc_[0][1];
    for (let i = 1; i < esc_.length; i++) if (t <= esc_[i][0]) {
      const [t0, a] = esc_[i - 1], [t1, b] = esc_[i], u = (t - t0) / (t1 - t0);
      return a.map((v, k) => Math.round(v + (b[k] - v) * u));
    }
    return esc_[esc_.length - 1][1];
  }
  const fmtT = v => Math.round(v) + '°C';
  const sensDe = c => (WC() && WC().sensacaoTermica ? WC().sensacaoTermica(c.temp, c.umidade, c.vento) : { valor: c.temp, motivo: '' }) || { valor: c.temp, motivo: '' };
  function cartaoClima(cp) {
    const x = `<button class="rt-x rt-cl-x" onclick="event.stopPropagation();RTRotas.fecharClimaPt()" title="Fechar">${ic('x', 14)}</button>`;
    if (!WC()) return `<div class="rt-cl">${x}<b>Weather Cast não carregou</b></div>`;
    const p = cp.p, pt = { x: p[0], y: p[1] }, o = Object.assign(optsClima(undefined, cp.ref), { nomeLocal: nomeLocalEm(p, cp.ref) }), hoje = climaPt(pt, new Date(), o);
    const terr = terrEm(px(p));
    const mini = cp.ref && cp.ref.tipo === 'mini' ? acharMini(cp.ref.id) : null;
    const titulo = mini ? mini.q.nome + ' · ' + nomeDe(mini.local) : cp.ref && cp.ref.tipo === 'local' ? nomeDe(cp.ref.id) : terr ? nomeDe(terr) : 'Ponto do mapa';
    const lugar = cp.ref ? `<div class="rt-cl-lugar">${o.camada === 'subterraneo' ? '⬇ Subterrâneo' : 'Superfície'}${o.altitude != null ? ' · altitude ' + fmtAlt(o.altitude) : ''} <a href="#" onclick="event.preventDefault();event.stopPropagation();RTRotas.editarLugar(${esc(JSON.stringify(cp.ref)).replace(/"/g, '&quot;')})">editar</a></div>` : '';
    if (!hoje) return `<div class="rt-cl">${x}<div class="rt-cl-tit">${esc(titulo)}</div>${lugar}<small>Nenhuma zona climática aqui nem na faixa de transição. O Weather Cast atual usaria o bioma do local.</small></div>`;
    const f = hoje.faixa, dbg = hoje._debug, mi = f._micro;
    const chances = Object.entries(f.condPesos).filter(e => e[1] >= 0.5).sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([k, v]) => `<span>${esc((WC().CONDICOES[k] || {}).nome || k)} <b>${Math.round(v / Object.values(f.condPesos).reduce((s, n) => s + n, 0) * 100)}%</b></span>`).join('');
    const estacoes = ['primavera', 'verao', 'outono', 'inverno'].map(est => {
      const fx = climaPt(pt, new Date(), Object.assign({}, o, { estacao: est })).faixa;
      return `<td${est === hoje.estacao ? ' class="on"' : ''}><small>${EST_LABEL[est]}</small>${fmtT(fx.tempMin)} a ${fmtT(fx.tempMax)}</td>`;
    }).join('');
    const microTxt = mi && (mi.micros.length || mi.altitude) ? `<div class="rt-cl-mix">${mi.micros.map(m => `<span style="--c:${MICRO_COR[m.tipo] || '#555'}" class="rt-cl-m"><i></i>${esc(m.nome || microLabel(m.tipo))}${m.peso < 0.99 ? ' ' + Math.round(m.peso * 100) + '%' : ''}</span>`).join('')}</div>
      ${mi.altitude ? `<div class="rt-cl-dica">Altitude ≈ ${fmtAlt(Math.round(mi.altitude))}: ${fmtT(mi.dAlt).replace('°C', '')} °C em relação ao nível do chão em volta.</div>` : ''}` : '';
    return `<div class="rt-cl" onclick="event.stopPropagation()">${x}
      <div class="rt-cl-tit">${esc(titulo)}</div>${lugar}
      ${hoje.subterraneo ? '<div class="rt-cl-dica">Ponto subterrâneo: clima de caverna, qualquer que seja a zona na superfície.</div>' : `<div class="rt-cl-mix">${hoje.mistura.map(m => `<span style="--c:${corZona(m.zona)}" title="${esc(m.zona)}"><i></i>${esc(m.nome || m.zona)} ${Math.round(m.peso * 100)}%</span>`).join('')}</div>`}
      ${microTxt}
      ${hoje.mistura.sobrepostas && hoje.mistura.sobrepostas.length ? `<div class="rt-cl-aviso">Este ponto também está dentro de ${esc(hoje.mistura.sobrepostas.join(', '))}; vale a zona desenhada por último.</div>` : ''}
      <div class="rt-cl-hoje"><b>${fmtT(hoje.temp)}</b><span>${esc(hoje.condicao.nome)}<small>Sensação ${fmtT(sensDe(hoje).valor)} · Hoje · ${esc(EST_LABEL[hoje.estacao] || hoje.estacao)} · umidade ${hoje.umidade}% · vento ${hoje.vento} km/h</small></span></div>
      ${dbg.travouLimite ? `<div class="rt-cl-aviso">A trava de latitude limitou a temperatura (${fmtT(dbg.limite.floor)} a ${fmtT(dbg.limite.ceiling)} nesta altura do mapa).</div>` : ''}
      ${f._semTrava ? `<div class="rt-cl-dica">Faixa de temperatura definida na zona ${esc(hoje.mistura[0].nome || hoje.mistura[0].zona)} (a trava de latitude não se aplica).</div>` : ''}
      ${hoje.forcado ? `<div class="rt-cl-aviso">Evento climático forçado ativo.</div>` : ''}
      <div class="rt-cl-sub">Chances de condição</div><div class="rt-cl-ch">${chances}</div>
      <button class="rt-btn rt-w" style="margin-top:8px" onclick="event.stopPropagation();RTRotas.explicar(null)">Por que este clima?</button>
      <div class="rt-cl-sub">Faixa por estação</div><table class="rt-cl-est"><tr>${estacoes}</tr></table>
    </div>`;
  }
  // ── Por que este clima? ── explicação de um local ou ponto, com as áreas responsáveis (WeathercastCalc.explicarPonto)
  let rtExpl = null;   // { p, ref, dia:'AAAA-MM-DD', hora }
  function explicar(alvo) {
    const b = WC().brDe(new Date(agora())), hoje = hojeStr();
    const novo = alvo || rtClimaPt; rtExpl = { p: novo ? novo.p : [50, 50], ref: novo && novo.ref, dia: hoje, hora: b.getHours() };
    desenharExpl(); abrirModal();
  }
  function explLocal(id) { const q = posLocal(id); if (!q) return; rtExpl.p = q; rtExpl.ref = { tipo: 'local', id }; desenharExpl(); }
  function explMuda(k, v) {
    if (k === 'xy') { const n = v.replace(/,(?=\d)/g, '.').split(/[;\s]+/).map(Number); if (n.length !== 2 || !n.every(x => x >= 0 && x <= 100)) return toast('Use o formato 57,2; 21,6 (de 0 a 100)'); rtExpl.p = n; rtExpl.ref = null; }
    else if (k === 'dia') { if (!/^\d{4}-\d\d-\d\d$/.test(v)) return; rtExpl.dia = v; } else rtExpl.hora = Number(v);
    desenharExpl();
  }
  const alcanceZona = id => ((RT.climas || []).find(z => z.id === id) || {}).transicao_km;
  function calcExpl(e) {
    const [a, m, d] = e.dia.split('-').map(Number), data = new Date(a, m - 1, d, 12);
    const o = Object.assign(optsClima(undefined, e.ref), { eventosArea: eventosAreaEm(e.p), nomeLocal: nomeLocalEm(e.p, e.ref) });
    return WC().explicarPonto({ x: e.p[0], y: e.p[1] }, data, o, e.hora);
  }
  function desenharExpl() {
    const e = rtExpl, x = calcExpl(e), n1 = v => (Math.round(v * 10) / 10).toLocaleString('pt-BR'), sg = v => (v > 0 ? '+' : '') + n1(v), fx = f => `${n1(f.tempMin)} a ${n1(f.tempMax)} °C`;
    const ver = (tipo, id) => `<button class="rt-btn" onclick='RTRotas.verNoMapa(${JSON.stringify({ tipo, id })})'>Ver área</button>`;
    const mini = e.ref && e.ref.tipo === 'mini' ? acharMini(e.ref.id) : null, terr = terrEm(px(e.p));
    const tit = mini ? mini.q.nome + ' · ' + nomeDe(mini.local) : e.ref ? nomeDe(e.ref.id) : 'Ponto do mapa' + (terr ? ' em ' + nomeDe(terr) : '');
    const li = (cor, nome, val, det, bt) => `<li><span class="rt-dot" style="background:${cor}"></span><div class="rt-li-txt"><b>${esc(nome)}${val ? ' <em>' + esc(val) + '</em>' : ''}</b><small>${esc(det)}</small></div>${bt || ''}</li>`;
    const bloco = (t, h) => `<div class="rt-cl-sub">${t}</div>${h}`;
    let h = '';
    if (!x) h = '<div class="rt-cl-aviso">Nenhuma zona climática aqui nem na faixa de transição: este ponto não tem clima do mapa.</div>';
    else {
      h += `<div class="rt-cl-hoje"><b>${fmtT(x.hora.temp)}</b><span>${esc(x.dia.condicao.nome)} às ${e.hora}h<small>Média do dia ${fmtT(x.dia.temp)} · ${esc(EST_LABEL[x.estacao] || x.estacao)} · umidade ${x.dia.umidade}% · vento ${x.dia.vento} km/h</small></span></div>`;
      h += bloco(x.subterraneo ? 'Clima de caverna' : 'Zonas que entram na conta', `<ul class="rt-lista">${x.zonas.map(z => li(corZona(z.zona), z.nome ? z.nome + ' (' + z.zona + ')' : z.zona, Math.round(z.peso * 100) + '%', `${fx(z)} nesta estação${z.proprio ? ' (faixa própria da zona)' : ''}${x.subterraneo ? '' : z.dentro ? ' · o ponto está dentro' : ` · borda a ${n1(z.dist)} km`}${x.subterraneo || z.dentro ? '' : ', influencia até ' + origemKm(alcanceZona(z.id), RT.clima_faixa_km || 30)}`, z.id ? ver('clima', z.id) : '')).join('')}</ul>`
        + (x.cobertas.length ? `<div class="rt-cl-aviso">Também está dentro de ${esc(x.cobertas.join(', '))}, mas vale a zona desenhada por último.</div>` : '')
        + (!x.subterraneo && !x.zonas.some(z => z.dentro) ? '<div class="rt-cl-aviso">O ponto não está dentro de nenhuma zona: o clima vem só das vizinhas.</div>' : '') + `<div class="rt-dica">Mistura das zonas: <b>${fx(x.base)}</b></div>`);
      if (x.micros.length) h += bloco('Microclimas', `<ul class="rt-lista">${x.micros.map(m => li(MICRO_COR[m.tipo] || '#555', m.nome || microLabel(m.tipo), Math.round(m.peso * 100) + '%', [m.dTemp ? sg(m.dTemp) + ' °C' : '', m.dUmid ? sg(m.dUmid) + '% de umidade' : '', m.alt ? 'altitude ' + fmtAlt(Math.round(m.alt)) : ''].filter(Boolean).join(' · ') || 'só muda as chances de condição', (RT.microclimas || []).some(q => q.id === m.id) ? ver('micro', m.id) : ver('pat', m.id))).join('')}</ul>`);
      const aj = []; if (x.altitude) aj.push(`Altitude ${fmtAlt(Math.round(x.altitude))} (${x.altitudeDoLocal ? 'definida no local' : 'vem da montanha'}): ${sg(x.dAlt)} °C`); if (x.ajusteTemp) aj.push(`Ajuste do local: ${sg(x.ajusteTemp)} °C`); if (x.altitudeDoLocal && !x.altitude) aj.push('Altitude 0 definida no local: a montanha em volta não esfria este ponto');
      h += bloco('Altitude e ajustes', aj.length ? aj.map(t => `<div class="rt-dica">${esc(t)}</div>`).join('') : '<div class="rt-dica">Nenhum.</div>') + `<div class="rt-dica">Faixa final da estação: <b>${fx(x.faixa)}</b></div>`;
      const ev = x.evento;
      h += bloco('Eventos climáticos', ev ? `<div class="rt-cl-aviso">${esc(ev.nota || (WC().CONDICOES[ev.condicao] || {}).nome || 'Evento')}: ${esc([ev.dT ? sg(Number(ev.dT)) + ' °C' : '', ev.temp_min != null || ev.temp_max != null ? 'temperatura definida pela administração' : '', (WC().CONDICOES[ev.condicao] || {}).nome ? 'condição ' + WC().CONDICOES[ev.condicao].nome : ''].filter(Boolean).join(' · '))} · de ${esc(ev.data_inicio)} a ${esc(ev.data_fim)} · alcance: ${esc({ area: 'área desenhada', zona: 'zona ' + ev.escopo_valor, local: 'só este local', global: 'Nendo inteira', regional: 'evento regional em Nendo inteira' }[ev.escopo] || ev.escopo)}</div>${ev.escopo === 'area' ? ver(ev.area_tipo === 'micro' ? 'micro' : 'clima', ev.escopo_valor) : ''}` : '<div class="rt-dica">Nenhum evento neste dia e lugar.</div>');
      h += bloco('Sorteio do dia', `<div class="rt-dica">Temperatura sorteada ${n1(x.sorteada)} °C, ${esc(x.dia.condicao.nome.toLowerCase())} ${sg(x.dia.condicao.tempMod)} °C${x.trava ? `, trava de latitude ${x.trava.floor} a ${x.trava.ceiling} °C` : ''} = <b>${fmtT(x.dia.temp)}</b>. Às ${e.hora}h: <b>${fmtT(x.hora.temp)}</b>.</div>
        <div class="rt-cl-ch">${x.chances.map(c => `<span>${esc((WC().CONDICOES[c.k] || {}).nome || c.k)} <b>${n1(c.pct)}%</b></span>`).join('')}</div><div class="rt-dica">Chances da estação neste ponto. O sorteio segue o dia anterior e a região, então o tempo costuma durar mais de um dia.</div>`);
    }
    $('rtModal').innerHTML = `<div class="rt-modal"><div class="rt-head"><div class="rt-tit">${ic('termo', 16)}Por que este clima?<small class="rt-min-so">${esc(tit)}</small></div><div class="rt-head-acoes">${btnMinModal()}<button class="rt-x" onclick="RTRotas.fecharModal()">${ic('x', 16)}</button></div></div>
      <div class="rt-body"><div class="rt-modal-od"><b>${esc(tit)}</b></div>
        <div class="rt-grid2"><div><label class="rt-lbl">Local</label><select onchange="RTRotas.explLocal(this.value)">${opcoesLocais(e.ref && e.ref.tipo === 'local' ? e.ref.id : '')}</select></div>
          <div><label class="rt-lbl">Ou coordenada <small>(x; y em % do mapa)</small></label><input value="${n3(e.p[0])}; ${n3(e.p[1])}" onchange="RTRotas.explMuda('xy',this.value)"></div>
          <div><label class="rt-lbl">Dia</label><input type="date" value="${esc(e.dia)}" onchange="RTRotas.explMuda('dia',this.value)"></div>
          <div><label class="rt-lbl">Hora</label><select onchange="RTRotas.explMuda('hora',this.value)">${Array.from({ length: 24 }, (_, i) => `<option${i === e.hora ? ' selected' : ''} value="${i}">${i}h</option>`).join('')}</select></div></div>
        ${h}</div></div>`;
  }
  const n3 = v => String(Math.round(v * 1000) / 1000).replace('.', ',');
  function consultarClima(v) { rtClimaOn = !!v; if (!v) rtClimaPt = null; barra(); desenharPainel(); rtRender(); }
  function htmlClima() {
    if (!WC()) return '<div class="rt-vazio">O motor do Weather Cast (weathercast_calc.js) não carregou.</div>';
    const legenda = [-20, -5, 5, 15, 24, 32, 42].map(t => `<span style="background:rgb(${corTemp(t).join(',')})">${t}°</span>`).join('');
    return `
      ${htmlZonas()}
      ${htmlMicro()}
      ${htmlLugares()}
      <div class="rt-row rt-wrap" style="margin-top:10px">
        <button class="rt-btn${rtClimaOn ? ' rt-btn-pri' : ''}" onclick="RTRotas.consultarClima(${!rtClimaOn})">${ic('alvo', 15)}${rtClimaOn ? 'Consultando… (clique no mapa)' : 'Consultar clima no mapa'}</button>
        <button class="rt-btn" onclick="RTRotas.explicar(null)">Por que este clima?</button>
      </div>
      <div class="rt-mostrar" style="margin-top:10px"><span>Mapa de temperatura</span>
        <label class="rt-tog"><input type="checkbox" ${rtCalor ? 'checked' : ''} onchange="RTRotas.setCalor(this.checked)"><i></i>Mostrar</label>
        <select style="width:auto" onchange="RTRotas.setCalorEst(this.value)"><option value="ativa"${rtCalorEst === 'ativa' ? ' selected' : ''}>Estação ativa (${esc(EST_LABEL[estAtiva()] || estAtiva())})</option>${Object.keys(EST_LABEL).map(k => `<option value="${k}"${rtCalorEst === k ? ' selected' : ''}>${EST_LABEL[k]}</option>`).join('')}</select>
      </div>
      ${rtCalor ? `<div class="rt-cl-leg">${legenda}</div><div class="rt-dica">Cor = média entre a mínima e a máxima da estação, já com os pins norte/sul. A trava de latitude só vale para a temperatura do dia.</div>` : ''}
      <label class="rt-lbl">Trava de latitude</label>
      <select onchange="RTRotas.setTrava(this.value)">
        <option value="fora"${(RT.clima_trava || 'fora') === 'fora' ? ' selected' : ''}>Só fora das zonas (dentro de uma zona, vale o desenho)</option>
        <option value="zona"${RT.clima_trava === 'zona' ? ' selected' : ''}>Sempre, exceto zonas com faixa própria</option>
      </select>
      <div class="rt-dica">A trava foi feita para o sistema antigo (clima pela posição norte/sul) e corta, por exemplo, o calor do deserto no meio do mapa. Os pins norte/sul continuam valendo.</div>
      ${htmlClimaRota()}
      ${htmlEventos()}`;
  }
  function htmlZonas() {
    const zs = RT.climas || [];
    const opZ = opcoesZona;
    const ed = z => rtVert && rtVert.tipo === 'clima' && rtVert.id === z.id;
    return sec('cl-zona', 'Zonas climáticas', zs.length, `
      <div class="rt-dica">Desenhe o contorno de cada zona (ex.: o deserto do centro). O clima de <b>qualquer ponto</b> sai da zona em que ele está; perto da borda de outra zona os dois climas se misturam pela distância. Os vértices grudam nas bordas vizinhas. O Weather Cast e o rolador usam estas zonas.</div>
      <div class="rt-row"><select onchange="RTRotas.setZonaSel(this.value)">${opZ(rtZonaSel)}</select>
        <button class="rt-btn rt-btn-pri" style="white-space:nowrap" onclick="RTRotas.desenharPoli({tipo:'clima'})">${ic('mais', 15)}Desenhar zona</button></div>
      <label class="rt-lbl">Faixa de transição global <small>(km; na borda é meio a meio, no fim da faixa a vizinha não influencia mais. Cada zona pode ter a sua, no botão de ajustes)</small></label>
      <input type="number" min="1" step="1" value="${RT.clima_faixa_km || 30}" onchange="RTRotas.setFaixaClima(this.value)">
      <label class="rt-lbl">Zonas desenhadas <small>· onde duas se sobrepõem, vale a de baixo na lista (desenhada por último)</small></label>
      ${zs.length ? `<ul class="rt-lista">${zs.map(z => `<li${ed(z) ? ' class="rt-li-on"' : ''}><span class="rt-dot" style="background:${corZona(z.zona)}"></span>
        <div class="rt-li-txt"><b>${esc(z.nome || z.zona)}</b><small>${z.nome ? esc(z.zona) + ' · ' : ''}${z.pts.length} vértices${temAjuste(z) ? ' · temperatura própria' : ''}${' · transição ' + origemKm(z.transicao_km, RT.clima_faixa_km || 30)}${ed(z) ? ' · ajustando' : ''}</small></div>
        <button class="rt-ib" onclick="RTRotas.editarZona('${esc(z.id)}')" title="Nome, tipo e faixa de temperatura">${ic('ajustes', 14)}</button>
        <button class="rt-ib${ed(z) ? ' on' : ''}" onclick="RTRotas.editarVertices(${ed(z) ? 'null' : `{tipo:'clima',id:'${esc(z.id)}'}`})" title="${ed(z) ? 'Concluir ajuste' : 'Ajustar vértices'}">${ic(ed(z) ? 'alvo' : 'lapis', 14)}</button>
        ${btnDel(`RTRotas.apagarZona('${esc(z.id)}')`)}</li>`).join('')}</ul>` : '<div class="rt-vazio">Nenhuma zona ainda.</div>'}`);
  }
  // ── Clima na rota + eventos climáticos (forçados) ──
  // Eventos reais vêm do Weather Cast (weathercast_overrides, só leitura). Os forçados aqui pela
  // administração ficam na rede (RT.eventos_teste, nome antigo mantido) e podem FECHAR os trechos onde valem.
  let rtOvrReais = [], rtEvVer = 0;
  const hojeStr = () => CM().hojeStr(agora());   // dia em Brasília
  // ── Eventos naturais (automáticos) ──
  // Sorteados por TIPO de zona e estação, uma chance por semana; o mesmo sorteio para todo mundo (semente fixa).
  // A administração cancela um evento ou força um modelo. efeito = velocidade que sobra (como CLIMA_VIAGEM).
  // modelos e sorteio compartilhados com o Weather Cast (weathercast/clima_mapa.js)
  const CM = () => window.ClimaMapa;
  const EV_NATURAIS = window.ClimaMapa ? ClimaMapa.EV_NATURAIS : [];
  const evModelo = t => EV_NATURAIS.find(m => m.tipo === t);
  // ── Eventos naturais por ÁREA: cada zona e cada microclima escolhe, no editor dele, quais
  // eventos podem surgir ali e com que chance por semana ({ tipo: chance 0–1 } em area.eventos).
  const evDaArea = a => (a && a.eventos) || {};
  const nomeArea = (a, tipo) => tipo === 'micro' ? (a.nome || microLabel(a.tipo)) : (a.nome || a.zona);
  function areasComEv() {
    // migra a escolha antiga (um liga/desliga para o mapa todo, por tipo de zona)
    if (RT.eventos_ativos) {
      const at = RT.eventos_ativos;
      (RT.climas || []).forEach(z => EV_NATURAIS.forEach(m => { if (at[m.tipo] && m.zonas.includes(z.zona)) (z.eventos = z.eventos || {})[m.tipo] = m.chance; }));
      delete RT.eventos_ativos;
    }
    return (RT.climas || []).map(a => ({ a, tipo: 'zona' })).concat((RT.microclimas || []).map(a => ({ a, tipo: 'micro' })));
  }
  // eventos naturais de -7 a +21 dias do relógio atual
  function eventosNaturais() {
    if (!WC() || !CM()) return [];
    areasComEv(); // migra a escolha antiga, se houver
    return CM().eventosNaturais(WC(), RT, WC().estacaoEm, hojeStr(), microLabel);
  }
  // eventos que valem num ponto por estar dentro de uma área (microclima antes da zona; teste antes do natural)
  let rtAreaEv = { v: -1, l: [] };
  function eventosAreaEm(p) {
    if (!CM()) return null;
    if (rtAreaEv.v !== rtEvVer + '|' + rtVer) rtAreaEv = { v: rtEvVer + '|' + rtVer, l: CM().eventosDeArea(RT, eventosNaturais()) };
    return CM().eventosAreaEm(rtAreaEv.l, p);
  }
  // data = instante real; o clima é o do dia em Brasília
  const climaPt = (pt, data, o) => WC().climaNoPonto(pt, WC().brDe(data), Object.assign({}, o, { eventosArea: eventosAreaEm([pt.x, pt.y]) }));
  function aplicarEventos() {
    if (!WC()) return;
    // ordem = prioridade no mesmo escopo: forçados no mapa › forçados do Weather Cast › naturais
    WC().configurar({ overrides: CM() ? CM().overrides(RT, rtOvrReais, eventosNaturais()) : rtOvrReais });
    rtEvVer++; rtClimaCache.clear(); pintarMar();
  }
  // evento regional que muda a cor do mar (Mar Dourado): imagem por cima do mapa, mais transparente conforme perde força
  function pintarMar() {
    const cv = $('mapaCanvas'), base = $('mapaImg'); if (!cv || !base || !WC().eventosRegionais) return;
    const hj = hojeStr(), R = WC().eventosRegionais(hj).find(r => r.def.mar), f = R ? WC().forcaRegional(R, hj, R.def.grupos[R.def.mar.grupo].ritmo) : 0;
    let m = $('mapaMar');
    if (!(f > 0)) { if (m) m.remove(); return; }
    if (!m) { m = document.createElement('img'); m.id = 'mapaMar'; m.alt = ''; m.draggable = false; m.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;max-width:none;pointer-events:none'; base.after(m); }
    if (m.getAttribute('src') !== R.def.mar.img) m.src = R.def.mar.img;
    m.style.opacity = f.toFixed(2);
  }
  function cancelarNatural(id, voltar) {
    const l = new Set(RT.eventos_cancelados || []); if (voltar) l.delete(id); else l.add(id);
    RT.eventos_cancelados = [...l]; salvar(); aplicarEventos(); desenharPainel(); rtRender(); atualizarViajantes();
  }
  function htmlClimaRota() {
    const on = RT.clima_rota !== false;
    return `<div class="rt-sub">Clima na rota</div>
      <label class="rt-check"><input type="checkbox" ${on ? 'checked' : ''} onchange="RTRotas.setClimaRota(this.checked)"> O clima do dia da partida muda a viagem</label>
      <div class="rt-dica">Em cada pedaço do caminho vale a condição sorteada para o dia. Velocidade que sobra (✕ = não dá):</div>
      <table class="rt-tab rt-tab-clima"><tr><th></th>${Object.keys(CAT_LABEL).map(k => `<th>${esc(CAT_LABEL[k].replace(/^a |^por /, ''))}</th>`).join('')}</tr>
      ${Object.keys(CLIMA_VIAGEM).map(c => `<tr><td>${COND_ICO[c] || ''} ${esc(((WC() && WC().CONDICOES[c]) || {}).nome || c)}</td>${Object.keys(CAT_LABEL).map(k => { const f = CLIMA_VIAGEM[c][k]; return `<td>${f == null ? '<span style="color:#d63031">✕</span>' : Math.round(f * 100) + '%'}</td>`; }).join('')}</tr>`).join('')}</table>
      <div class="rt-dica">O player vê só “o tempo deixa este trecho mais lento”; a condição exata aparece só para a administração.</div>`;
  }
  function htmlEventos() {
    const W = WC(); if (!W) return '';
    const conds = Object.keys(W.CONDICOES), ev = RT.eventos_teste || [], hj = hojeStr(), reais = rtOvrReais.filter(o => !W.lerRegional(o));
    const escTxt = e => e.escopo === 'global' ? 'mapa inteiro' + (e.escopo_valor === 'cavernas' ? ', com as cavernas' : '') : e.escopo === 'area' ? (e.area_tipo === 'micro' ? 'microclima ' : 'zona ') + (e.area_nome || '') : e.escopo === 'zona' ? 'todas as zonas ' + e.escopo_valor : 'local ' + e.escopo_valor;
    const li = (e, teste) => `<li><span class="rt-dot" style="background:${teste ? '#f59e0b' : '#64748b'}"></span><div class="rt-li-txt"><b>${COND_ICO[e.condicao] || ''} ${esc(nomeEvento(e))}</b>
      <small>${esc(escTxt(e))} · ${esc(e.data_inicio)} a ${esc(e.data_fim)}${e.fecha_trechos ? ' · fecha trechos' : ''}${teste ? '' : ' · do Weather Cast'}</small></div>${teste ? btnDel(`RTRotas.apagarEvento('${esc(e.id)}')`) : ''}</li>`;
    return `<div class="rt-sub">Eventos climáticos</div>
      <div class="rt-dica">Os eventos forçados do Weather Cast já valem aqui (zona, local ou mapa inteiro) e aparecem no popup do personagem. Para testar sem mexer no Weather Cast, crie um evento só deste protótipo; ele pode fechar os trechos onde vale.</div>
      ${W.eventosRegionais(hj).map(R => `<div class="rt-cl-aviso">Evento regional ${esc(R.def.nome)}: ${R.fase === 'ativo' ? 'ligado até ' + esc(R.fim.split('-').reverse().join('/')) : 'acabou, o clima está voltando ao normal'}. Para ligar ou desligar, abra o Weather Cast.</div>`).join('')}
      ${reais.length || ev.length ? `<ul class="rt-lista">${ev.map(e => li(e, true)).join('')}${reais.map(e => li(e, false)).join('')}</ul>` : ''}
      ${htmlNaturais()}
      <details class="rt-ev-form"><summary>+ Forçar um evento no mapa</summary>
        <label class="rt-lbl">Modelo</label><select id="rtEvMod"><option value="">Livre (escolho a condição)</option>${EV_NATURAIS.map(m => `<option value="${m.tipo}">${m.ico} ${esc(m.nome)}</option>`).join('')}</select>
        <label class="rt-lbl">Nome</label><input id="rtEvNome" placeholder="Ex.: Furacão Kaia">
        <div class="rt-grid2"><div><label class="rt-lbl">Condição</label><select id="rtEvCond">${conds.map(c => `<option value="${c}"${c === 'tempestade' ? ' selected' : ''}>${COND_ICO[c] || ''} ${esc(W.CONDICOES[c].nome)}</option>`).join('')}</select></div>
          <div><label class="rt-lbl">Onde</label><select id="rtEvEsc" onchange="document.getElementById('rtEvA').style.display=this.value==='area'?'':'none';document.getElementById('rtEvZ').style.display=this.value==='zona'?'':'none';document.getElementById('rtEvL').style.display=this.value==='local'?'':'none'"><option value="area">Uma zona ou microclima desenhado</option><option value="zona">Todas as zonas de um tipo</option><option value="local">Um local</option><option value="global">Mapa inteiro (menos cavernas)</option><option value="global_cavernas">Mapa inteiro, com as cavernas</option></select></div></div>
        <select id="rtEvA">${areasComEv().map(({ a, tipo }) => `<option value="${tipo}:${esc(a.id)}">${tipo === 'micro' ? 'Microclima' : 'Zona'} · ${esc(nomeArea(a, tipo))}</option>`).join('')}</select>
        <select id="rtEvZ" style="display:none">${opcoesZona('')}</select>
        <select id="rtEvL" style="display:none">${locais().filter(l => !virtual(l.id) && !ehJunc(l.id)).map(l => `<option value="${esc(l.nome)}">${esc(l.nome)}</option>`).join('')}</select>
        <div class="rt-grid2"><div><label class="rt-lbl">De</label><input id="rtEvIni" type="date" value="${hj}"></div><div><label class="rt-lbl">Até</label><input id="rtEvFim" type="date" value="${hj}"></div></div>
        <div class="rt-grid2"><div><label class="rt-lbl">Temp. mín. (opcional)</label><input id="rtEvTmin" type="number"></div><div><label class="rt-lbl">Temp. máx. (opcional)</label><input id="rtEvTmax" type="number"></div></div>
        <label class="rt-check"><input type="checkbox" id="rtEvFecha"> Fecha os trechos onde vale (ninguém passa)</label>
        <button class="rt-btn rt-btn-pri" onclick="RTRotas.addEvento()">Criar evento</button>
      </details>`;
  }
  function htmlNaturais() {
    const hj = hojeStr(), areas = areasComEv().filter(x => Object.keys(evDaArea(x.a)).length);
    const l = eventosNaturais().filter(e => e.data_fim >= hj).sort((a, b) => a.data_inicio.localeCompare(b.data_inicio));
    return `<label class="rt-lbl">Eventos naturais <small>(escolhidos no editor de cada zona e microclima)</small></label>
      ${areas.length ? `<ul class="rt-lista rt-ev-areas">${areas.map(({ a, tipo }) => `<li><div class="rt-li-txt"><b>${esc(nomeArea(a, tipo))}</b><small>${tipo === 'micro' ? 'microclima' : 'zona ' + esc(a.zona)} · ${EV_NATURAIS.filter(m => evDaArea(a)[m.tipo] != null).map(m => m.ico + ' ' + esc(m.nome) + ' ' + Math.round(evDaArea(a)[m.tipo] * 100) + '%').join(' · ')}</small></div>${btnEd(`RTRotas.${tipo === 'micro' ? 'editarMicro' : 'editarZona'}('${esc(a.id)}')`)}</li>`).join('')}</ul>`
        : '<div class="rt-dica">Nenhuma área com eventos naturais. Abra uma zona ou um microclima (botão de ajustes na lista) e marque os eventos que podem surgir ali.</div>'}
      <div class="rt-dica">Estação considerada: ${esc(EST_LABEL[estAtiva()] || estAtiva())}. Sorteio igual para todos, no máximo um evento por área por semana.</div>
      ${areas.length ? htmlListaNaturais(l) || '<div class="rt-dica">Nenhum evento natural nas próximas 3 semanas.</div>' : ''}`;
  }
  function htmlListaNaturais(l) {
    const hj = hojeStr(), fmtD = d => d.slice(8, 10) + '/' + d.slice(5, 7);
    return l.length ? `<ul class="rt-lista">${l.map(e => { const m = evModelo(e.tipo), agoraEv = e.data_inicio <= hj; return `<li${e.cancelado ? ' style="opacity:.5"' : ''}><span class="rt-dot" style="background:${agoraEv ? '#dc2626' : '#0ea5e9'}"></span><div class="rt-li-txt"><b>${m.ico} ${esc(m.nome)}${e.cancelado ? ' (cancelado)' : agoraEv ? ' · agora' : ''}</b>
        <small>${esc(e.area_nome || e.escopo_valor)} · ${fmtD(e.data_inicio)} a ${fmtD(e.data_fim)}${e.fecha_trechos ? ' · fecha trechos' : ''}${e.temp_min != null ? ' · ' + e.temp_min + '° a ' + e.temp_max + '°' : e.dT ? ' · ' + (e.dT > 0 ? '+' : '−') + Math.abs(e.dT) + '° em cada local' : ''}</small></div>
        <button class="rt-btn rt-btn-sm" onclick="RTRotas.cancelarNatural('${esc(e.id)}',${e.cancelado})">${e.cancelado ? 'Restaurar' : 'Cancelar'}</button></li>`; }).join('')}</ul>` : '';
  }
  // bloco do editor da zona / do microclima
  function htmlEvArea(a, tipo) {
    const ev = evDaArea(a), hj = hojeStr();
    const prox = eventosNaturais().filter(e => e.escopo_valor === a.id && e.data_fim >= hj).sort((x, y) => x.data_inicio.localeCompare(y.data_inicio));
    return `<label class="rt-lbl">Eventos naturais aqui <small>(os marcados podem surgir sozinhos; chance por semana)</small></label>
      <div class="rt-ev-area" id="rtEvArea">${EV_NATURAIS.map(m => { const on = ev[m.tipo] != null, tip = tipo === 'zona' ? m.zonas.includes(a.zona) : false;
        return `<div class="rt-ev-ar${on ? ' on' : ''}"><label><input type="checkbox" data-t="${m.tipo}" ${on ? 'checked' : ''} onchange="this.closest('.rt-ev-ar').classList.toggle('on',this.checked)"><span>${m.ico} ${esc(m.nome)}${tip ? ' <em>combina com o tipo</em>' : ''}<small>${esc(m.est.map(e => EST_LABEL[e]).join(', '))} · ${m.dur[0]}–${m.dur[1]} dias</small></span></label>
          <span class="rt-ev-ch"><input type="number" min="0" max="100" step="1" data-c="${m.tipo}" value="${Math.round((on ? ev[m.tipo] : m.chance) * 100)}">%</span></div>`; }).join('')}</div>
      ${prox.length ? `<div class="rt-dica">Próximos aqui:</div>${htmlListaNaturais(prox)}` : ''}`;
  }
  function lerEvArea() {
    const o = {};
    document.querySelectorAll('#rtEvArea input[type=checkbox]:checked').forEach(c => { const n = document.querySelector(`#rtEvArea input[data-c="${c.dataset.t}"]`); o[c.dataset.t] = Math.max(0, Math.min(1, num(n && n.value) / 100)); });
    return o;
  }
  function addEvento() {
    if (!staffOk()) return toast('Só a administração pode fazer isso.');
    const g = id => $(id) && $(id).value, onde = g('rtEvEsc'), esc_ = onde === 'global_cavernas' ? 'global' : onde;
    const mod = evModelo(g('rtEvMod') || '');
    const ar = esc_ === 'area' && (g('rtEvA') || '').split(':'), arObj = ar && ar[1] && ((ar[0] === 'micro' ? RT.microclimas : RT.climas) || []).find(x => x.id === ar[1]);
    const e = { id: novoId('ev'), nota: (g('rtEvNome') || '').trim() || (mod ? mod.nome : ''), condicao: mod ? mod.condicao : g('rtEvCond'), escopo: esc_, escopo_valor: esc_ === 'area' ? (arObj ? arObj.id : null) : esc_ === 'zona' ? g('rtEvZ') : esc_ === 'local' ? g('rtEvL') : onde === 'global_cavernas' ? 'cavernas' : null,
      data_inicio: g('rtEvIni') || hojeStr(), data_fim: g('rtEvFim') || g('rtEvIni') || hojeStr(), temp_min: g('rtEvTmin') === '' ? null : Number(g('rtEvTmin')), temp_max: g('rtEvTmax') === '' ? null : Number(g('rtEvTmax')), fecha_trechos: !!($('rtEvFecha') && $('rtEvFecha').checked) };
    if (e.data_fim < e.data_inicio) { const t = e.data_fim; e.data_fim = e.data_inicio; e.data_inicio = t; }
    if (mod) { e.tipo = mod.tipo; e.efeito = mod.efeito; e.fecha_trechos = e.fecha_trechos || !!mod.fecha; if (mod.dT && e.temp_min == null && e.temp_max == null) e.dT = CM().dTDe(mod, arObj ? arObj.zona : esc_ === 'zona' ? e.escopo_valor : null); }
    if (arObj) { e.area_tipo = ar[0]; e.area_nome = nomeArea(arObj, ar[0]); e._teste = true; }
    if (esc_ !== 'global' && !e.escopo_valor) return toast('Escolha a área, a zona ou o local.');
    RT.eventos_teste = (RT.eventos_teste || []).concat(e); salvar(); aplicarEventos(); desenharPainel(); rtRender(); atualizarViajantes();
    toast('Evento criado: ' + nomeEvento(e));
  }
  function apagarEvento(id) { RT.eventos_teste = (RT.eventos_teste || []).filter(e => e.id !== id); salvar(); aplicarEventos(); desenharPainel(); rtRender(); atualizarViajantes(); }

  // Modal da zona: nome, tipo e faixa por estação (vazio = sugestão do tipo + pins norte/sul)
  function sugestaoZona(z, est) {
    const c = centroide(z.pts), f = WC().faixaPorMistura({ x: c[0], y: c[1] }, [{ zona: z.zona, peso: 1 }], est);
    return { tempMin: Math.round(f.tempMin), tempMax: Math.round(f.tempMax), umid: Math.round(f.umid) };
  }
  function linhasZona(z) {
    return Object.keys(EST_LABEL).map(est => {
      const sg = sugestaoZona(z, est), a = (z.ajustes && z.ajustes[est]) || {};
      const inp = (k, suf) => `<input type="number" step="1" data-est="${est}" data-k="${k}" value="${vazioN(a[k]) ? '' : esc(a[k])}" placeholder="${sg[k]}" title="Sugestão: ${sg[k]}${suf}">`;
      return `<tr><th>${EST_LABEL[est]}</th><td>${inp('tempMin', '°C')}</td><td>${inp('tempMax', '°C')}</td><td>${inp('umid', '%')}</td></tr>`;
    }).join('');
  }
  function editarZona(id) {
    const z = (RT.climas || []).find(x => x.id === id); if (!z || !WC()) return;
    const m = $('rtModal');
    m.innerHTML = `<div class="rt-modal">
      <div class="rt-head"><div class="rt-tit">${ic('termo', 16)}Zona climática<small class="rt-min-so">${esc(nomeZona(z))}</small></div><div class="rt-head-acoes">${btnMinModal()}<button class="rt-x" onclick="RTRotas.fecharModal()">${ic('x', 16)}</button></div></div>
      <div class="rt-body">
        <label class="rt-lbl">Nome</label>
        <input id="rtZNome" value="${esc(z.nome || '')}" placeholder="Ex.: Região de Flowrest City" maxlength="60">
        <label class="rt-lbl">Tipo <small>(define as chances de sol, chuva, neve… e a sugestão abaixo)</small></label>
        <select id="rtZTipo" onchange="RTRotas.trocarTipoZona('${esc(z.id)}',this.value)">${opcoesZona(z.zona)}</select>
        <label class="rt-lbl">Faixa por estação <small>(vazio = sugestão em cinza, já com os pins norte/sul)</small></label>
        <table class="rt-zt"><tr><th></th><th>Mín °C</th><th>Máx °C</th><th>Umidade %</th></tr><tbody id="rtZLinhas">${linhasZona(z)}</tbody></table>
        <div class="rt-dica">Com mínima ou máxima preenchida, a trava de latitude não corta a temperatura desta zona naquela estação. Perto das bordas, a faixa continua se misturando com as zonas vizinhas.</div>
        <label class="rt-lbl">Transição desta zona <small>(km para fora da borda: até onde o clima dela influencia as vizinhas. Vazio = faixa global)</small></label>
        <input id="rtZTrans" type="number" min="0.5" max="300" step="0.5" oninput="document.getElementById('rtZTransEf').innerHTML=RTRotas.efetivo(this.value,${RT.clima_faixa_km || 30})" value="${vazioN(z.transicao_km) ? '' : esc(z.transicao_km)}" placeholder="${RT.clima_faixa_km || 30} (global)">
        <div class="rt-dica" id="rtZTransEf">${efetivo(z.transicao_km, RT.clima_faixa_km || 30)}</div>
        <div class="rt-dica">Vale só para o que esta zona espalha. Para deixar uma divisa mais brusca ou mais suave dos dois lados, ajuste as duas zonas. Na borda continua meio a meio.</div>
        ${htmlEvArea(z, 'zona')}
        ${htmlOrdem('clima', z.id)}
        <div class="rt-row rt-wrap">
          <button class="rt-btn rt-btn-pri" onclick="RTRotas.salvarZona('${esc(z.id)}')">Salvar</button>
          <button class="rt-btn" onclick="RTRotas.preencherSugestao()" title="Copia a sugestão para os campos vazios, para ajustar a partir dela">Preencher com a sugestão</button>
          <button class="rt-btn" onclick="RTRotas.limparAjustesZona()">Limpar faixa</button>
        </div>
      </div></div>`;
    abrirModal();
  }
  // valor efetivamente usado e de onde ele vem
  const temKm = v => !vazioN(v) && num(v) > 0, limKm = v => Math.max(0.5, Math.min(300, num(v)));
  const origemKm = (v, g) => temKm(v) ? fmtKmN(num(v)) + ' (individual)' : fmtKmN(g) + ' (global)';
  const efetivo = (v, g) => temKm(v) ? `Em uso: <b>${fmtKmN(limKm(v))}</b>, definido individualmente (a global é ${fmtKmN(g)}).` : `Em uso: <b>${fmtKmN(g)}</b>, herdado da configuração global.`;
  const fmtKmN = v => Number(v).toLocaleString('pt-BR') + ' km';
  function lerTransicao(z, campo) { const v = $(campo).value.trim(), n = num(v); if (v !== '' && n > 0) z.transicao_km = limKm(v); else delete z.transicao_km; }
  function salvarZona(id) {
    const z = (RT.climas || []).find(x => x.id === id); if (!z) return;
    z.nome = $('rtZNome').value.trim(); if (!z.nome) delete z.nome;
    lerTransicao(z, 'rtZTrans');
    z.zona = $('rtZTipo').value; aplicarOrdem('clima', id);
    const aj = {};
    document.querySelectorAll('#rtZLinhas input').forEach(i => {
      const v = i.value.trim(); if (v === '' || !Number.isFinite(Number(v))) return;
      (aj[i.dataset.est] = aj[i.dataset.est] || {})[i.dataset.k] = Number(v);
    });
    if (Object.keys(aj).length) z.ajustes = aj; else delete z.ajustes;
    const ev = lerEvArea(); if (Object.keys(ev).length) z.eventos = ev; else delete z.eventos;
    salvar(); aplicarEventos(); fecharModal(); desenharPainel(); rtRender(); atualizarViajantes();
  }
  function lerAjustesModal() {
    const aj = {};
    document.querySelectorAll('#rtZLinhas input').forEach(i => { if (i.value.trim() !== '') (aj[i.dataset.est] = aj[i.dataset.est] || {})[i.dataset.k] = i.value.trim(); });
    return aj;
  }

  function htmlMicro() {
    const ms = RT.microclimas || [];
    const ed = z => rtVert && rtVert.tipo === 'micro' && rtVert.id === z.id;
    return sec('cl-micro', 'Microclimas', ms.length, `
      <div class="rt-dica">Ajustam o clima da zona por baixo: o mesmo Pântano serve na Tropical ou na Temperada.</div>
      <div class="rt-row"><select onchange="RTRotas.setMicroSel(this.value)">${MICROS().map(k => `<option value="${k}"${k === rtMicroSel ? ' selected' : ''}>${esc(microLabel(k))}</option>`).join('')}</select>
        <button class="rt-btn" style="white-space:nowrap" onclick="RTRotas.desenharPoli({tipo:'micro'})">${ic('mais', 15)}Pintar</button></div>
      <div class="rt-grid2">
        <div><label class="rt-lbl">Entrada suave global <small>(km)</small></label><input type="number" min="0.5" step="0.5" value="${RT.micro_entrada_km || 8}" onchange="RTRotas.setMicroEntrada(this.value)" title="Da borda até esta distância para dentro o efeito vai de 0 a 100% (na Montanha, é a encosta)"></div>
        <div><label class="rt-check" style="margin-top:22px"><input type="checkbox" ${RT.micro_terrenos ? 'checked' : ''} onchange="RTRotas.setMicroTerrenos(this.checked)"> Usar terrenos pintados</label></div>
      </div>
      ${RT.micro_terrenos ? '<div class="rt-dica">Os terrenos pintados da aba Rede de Pântano, Floresta densa e Montanha (1.500 m) também contam como microclima.</div>' : ''}
      ${ms.length ? `<ul class="rt-lista">${ms.map(z => `<li${ed(z) ? ' class="rt-li-on"' : ''}><span class="rt-dot rt-dot-h" style="--c:${MICRO_COR[z.tipo] || '#555'}"></span>
        <div class="rt-li-txt"><b>${esc(z.nome || microLabel(z.tipo))}</b><small>${z.nome ? esc(microLabel(z.tipo)) + ' · ' : ''}${z.tipo === 'montanha' ? 'altitude ' + fmtAlt(z.alt) + ' · ' : ''}${z.pts.length} vértices${' · entrada ' + origemKm(z.transicao_km, RT.micro_entrada_km || 8)}</small></div>
        <button class="rt-ib" onclick="RTRotas.editarMicro('${esc(z.id)}')" title="Nome, tipo e altitude">${ic('ajustes', 14)}</button>
        <button class="rt-ib${ed(z) ? ' on' : ''}" onclick="RTRotas.editarVertices(${ed(z) ? 'null' : `{tipo:'micro',id:'${esc(z.id)}'}`})" title="${ed(z) ? 'Concluir ajuste' : 'Ajustar vértices'}">${ic(ed(z) ? 'alvo' : 'lapis', 14)}</button>
        ${btnDel(`RTRotas.apagarMicro('${esc(z.id)}')`)}</li>`).join('')}</ul>` : '<div class="rt-vazio">Nenhum microclima ainda.</div>'}`);
  }
  function htmlLugares() {
    const prop = lugaresProprios(), ls = Object.keys(prop).filter(id => loc(id));
    const minis = []; Object.keys(RT.pontos || {}).forEach(l => (RT.pontos[l] || []).forEach(q => { if (q.camada === 'subterraneo' || (q.altitude != null && q.altitude !== '') || q.ajuste_temp) minis.push({ l, q }); }));
    const desc = g => [g.camada === 'subterraneo' ? 'Subterrâneo' + (g.perfil_sub ? ' (' + perfilSubTxt(g.perfil_sub) + ')' : '') : 'Superfície', g.ajuste_temp ? (g.ajuste_temp > 0 ? '+' : '') + g.ajuste_temp + ' °C' : '', g.altitude != null && g.altitude !== '' ? 'altitude ' + fmtAlt(g.altitude) : ''].filter(Boolean).join(' · ');
    return sec('cl-alt', 'Clima próprio dos locais (camada, caverna, altitude)', ls.length + minis.length, `
      <div class="rt-dica">Caverna sob o pico: cada um com o seu clima.</div>
      <div class="rt-row"><select id="rtLugSel">${opcoesLocais('')}</select>
        <button class="rt-btn" style="white-space:nowrap" onclick="RTRotas.editarLugar({tipo:'local',id:document.getElementById('rtLugSel').value})">${ic('lapis', 15)}Definir</button></div>
      <div class="rt-dica">Mini-locais: na visão da área, abra o mini-local e defina ali. Com <b>Consultar clima</b> ligado, clique num pin ou mini-local para ver o clima dele.</div>
      ${ls.length || minis.length ? `<ul class="rt-lista">${ls.map(id => `<li><span class="rt-dot" style="background:${corTipo((loc(id) || {}).tipo)}"></span><div class="rt-li-txt"><b>${esc(nomeDe(id))}</b><small>${desc(prop[id])}</small></div>${btnEd(`RTRotas.editarLugar({tipo:'local',id:'${esc(id)}'})`)}</li>`).join('')}
        ${minis.map(({ l, q }) => `<li><span class="rt-dot" style="background:${corTipo((loc(l) || {}).tipo)}"></span><div class="rt-li-txt"><b>${esc(q.nome)}</b><small>${esc(nomeDe(l))} · ${desc(q)}</small></div>${btnEd(`RTRotas.editarLugar({tipo:'mini',id:'${esc(q.id)}'})`)}</li>`).join('')}</ul>` : ''}`);
  }
  function editarMicro(id) {
    const z = (RT.microclimas || []).find(x => x.id === id); if (!z || !WC()) return;
    const m = $('rtModal');
    m.innerHTML = `<div class="rt-modal">
      <div class="rt-head"><div class="rt-tit">${ic('termo', 16)}Microclima<small class="rt-min-so">${esc(z.nome || microLabel(z.tipo))}</small></div><div class="rt-head-acoes">${btnMinModal()}<button class="rt-x" onclick="RTRotas.fecharModal()">${ic('x', 16)}</button></div></div>
      <div class="rt-body">
        <label class="rt-lbl">Nome</label>
        <input id="rtUNome" value="${esc(z.nome || '')}" placeholder="Ex.: Monte Olimpo" maxlength="60">
        <label class="rt-lbl">Tipo</label>
        <select id="rtUTipo" onchange="document.getElementById('rtUAltBox').style.display=this.value==='montanha'?'':'none'">${MICROS().concat(MICROS().includes(z.tipo) ? [] : [z.tipo]).map(k => `<option value="${k}"${k === z.tipo ? ' selected' : ''}>${esc(microLabel(k))}</option>`).join('')}</select>
        <div id="rtUAltBox" style="${z.tipo === 'montanha' ? '' : 'display:none'}">
          <label class="rt-lbl">Altitude do cume <small>(metros; −6,5 °C a cada 1.000 m, diminuindo até a borda)</small></label>
          <input id="rtUAlt" type="number" min="0" step="50" value="${esc(z.alt != null ? z.alt : 1500)}">
        </div>
        <label class="rt-lbl">Entrada suave deste microclima <small>(km da borda para dentro até o efeito chegar a 100%; na Montanha, é a encosta. Vazio = global)</small></label>
        <input id="rtUTrans" type="number" min="0.5" max="300" step="0.5" oninput="document.getElementById('rtUTransEf').innerHTML=RTRotas.efetivo(this.value,${RT.micro_entrada_km || 8})" value="${vazioN(z.transicao_km) ? '' : esc(z.transicao_km)}" placeholder="${RT.micro_entrada_km || 8} (global)">
        <div class="rt-dica" id="rtUTransEf">${efetivo(z.transicao_km, RT.micro_entrada_km || 8)}</div>
        <div class="rt-dica">${esc(descMicro(z.tipo))}</div>
        ${htmlEvArea(z, 'micro')}
        <div class="rt-row rt-wrap"><button class="rt-btn rt-btn-pri" onclick="RTRotas.salvarMicro('${esc(z.id)}')">Salvar</button></div>
      </div></div>`;
    abrirModal();
  }
  function descMicro(t) {
    const d = WC().MICROCLIMAS[t]; if (!d) return '';
    const sinal = v => (v > 0 ? '+' : '') + String(v).replace('.', ',');
    const parts = [];
    if (d.dTemp) parts.push(sinal(d.dTemp) + ' °C'); if (d.dUmid) parts.push(sinal(d.dUmid) + '% de umidade');
    if (d.amp < 1) parts.push('menos variação entre mínima e máxima');
    const c = Object.keys(d.cond).filter(k => d.cond[k] > 0).map(k => (WC().CONDICOES[k] || {}).nome || k);
    if (c.length) parts.push('mais chance de ' + c.join(', ').toLowerCase());
    if (t === 'montanha') parts.push('frio pela altitude, mais vento; chuva vira neve quando a máxima fica perto de 0 °C');
    return 'Efeito: ' + parts.join(' · ') + '.';
  }
  function salvarMicro(id) {
    const z = (RT.microclimas || []).find(x => x.id === id); if (!z) return;
    z.nome = $('rtUNome').value.trim(); if (!z.nome) delete z.nome;
    z.tipo = $('rtUTipo').value; lerTransicao(z, 'rtUTrans');
    if (z.tipo === 'montanha') z.alt = Math.max(0, num($('rtUAlt').value)); else delete z.alt;
    const ev = lerEvArea(); if (Object.keys(ev).length) z.eventos = ev; else delete z.eventos;
    salvar(); aplicarEventos(); fecharModal(); desenharPainel(); rtRender(); atualizarViajantes();
  }
  async function apagarMicro(id) {
    if (!await confirmar('Excluir este microclima?')) return;
    RT.microclimas = (RT.microclimas || []).filter(z => z.id !== id); if (rtVert && rtVert.id === id) rtVert = null;
    salvar(); desenharPainel();
  }
  function editarLugar(ref) {
    if (!ref || !ref.id) return toast('Escolha um local');
    const g = lugarClima(ref), mini = ref.tipo === 'mini' ? acharMini(ref.id) : null;
    const nome = mini ? mini.q.nome + ' · ' + nomeDe(mini.local) : nomeDe(ref.id);
    const m = $('rtModal');
    m.innerHTML = `<div class="rt-modal">
      <div class="rt-head"><div class="rt-tit">${ic('termo', 16)}Clima do local<small class="rt-min-so">${esc(nome)}</small></div><div class="rt-head-acoes">${btnMinModal()}<button class="rt-x" onclick="RTRotas.fecharModal()">${ic('x', 16)}</button></div></div>
      <div class="rt-body">
        <div class="rt-modal-od"><b>${esc(nome)}</b></div>
        ${camposLugar(g)}
        <div class="rt-row rt-wrap"><button class="rt-btn rt-btn-pri" onclick='RTRotas.salvarLugar(${JSON.stringify(ref)})'>Salvar</button></div>
      </div></div>`;
    abrirModal();
  }
  const camposLugar = g => `
        <div class="rt-grid2">
          <div><label class="rt-lbl">Camada</label><select id="rtLCam"><option value="superficie"${g.camada !== 'subterraneo' ? ' selected' : ''}>Superfície</option><option value="subterraneo"${g.camada === 'subterraneo' ? ' selected' : ''}>Subterrâneo</option></select></div>
          <div><label class="rt-lbl">Altitude <small>(m, opcional)</small></label><input id="rtLAlt" type="number" onwheel="this.blur()" step="50" value="${g.altitude != null && g.altitude !== '' ? esc(g.altitude) : ''}" placeholder="do terreno"></div>
        </div>
        <div class="rt-grid2">
          <div><label class="rt-lbl">Tipo de caverna <small>(só subterrâneo)</small></label><select id="rtLPerf"><option value="">Comum (13–17 °C)</option>${Object.keys(perfisCaverna()).map(k => `<option value="${esc(k)}"${g.perfil_sub === k ? ' selected' : ''}>${esc(perfilSubTxt(k))}</option>`).join('')}</select></div>
          <div><label class="rt-lbl">Ajuste de temperatura <small>(°C, opcional)</small></label><input id="rtLAj" type="number" step="1" value="${g.ajuste_temp ? esc(g.ajuste_temp) : ''}" placeholder="0"></div>
        </div>
        <div class="rt-dica">Subterrâneo usa clima de caverna (sem chuva nem eventos da superfície); o tipo muda a faixa: Gelada fica abaixo de zero, Quente passa de 30 °C. A altitude, se preenchida, substitui a da montanha pintada naquele ponto (−6,5 °C a cada 1.000 m). O ajuste soma ou subtrai graus fixos do clima deste local.</div>`;
  const perfisCaverna = () => (WC() && WC().CAVERNA_PERFIL) || {};
  const perfilSubTxt = k => (perfisCaverna()[k] || {}).rotulo || String(k).replace(/^Caverna /, '');
  function lerLugar() {
    const a = $('rtLAlt').value.trim(), aj = ($('rtLAj') ? $('rtLAj').value.trim() : ''), cam = $('rtLCam').value;
    return { camada: cam, altitude: a === '' ? null : num(a), perfil_sub: cam === 'subterraneo' && $('rtLPerf') ? ($('rtLPerf').value || null) : null, ajuste_temp: aj === '' || !num(aj) ? null : num(aj) };
  }
  async function salvarLugar(ref) {
    const v = lerLugar();
    if (ref.tipo === 'local') {
      // camada e altitude moram no cadastro de locais (o Weather Cast e o rolador leem de lá): grava nele primeiro
      const cad = cadastroDe(ref.id), c = (cad && cad.clima) || {};
      if (rtTeste && cad && ((c.camada || 'superficie') !== v.camada || (!vazioN(c.altitude) && Number(c.altitude) !== v.altitude))) return toast('Superfície/subterrâneo (e a altitude já salva no cadastro) só mudam fora do modo de teste.');
      if (!rtTeste && cad && ((c.camada || 'superficie') !== v.camada || (c.altitude == null || c.altitude === '' ? null : Number(c.altitude)) !== v.altitude)) {
        try { await KPLocais.salvar(Object.assign({}, cad, { clima: Object.assign({}, c, { camada: v.camada, altitude: v.altitude }) })); }
        catch (e) { return toast('Não salvou: ' + e.message); }
      }
      RT.lugares_clima = RT.lugares_clima || {};
      if (v.camada === 'superficie' && v.altitude == null && v.ajuste_temp == null) delete RT.lugares_clima[ref.id];
      else RT.lugares_clima[ref.id] = { camada: v.camada, altitude: v.altitude, perfil_sub: v.perfil_sub, ajuste_temp: v.ajuste_temp };
    } else {
      const m = acharMini(ref.id); if (!m) return;
      if (v.camada === 'subterraneo') m.q.camada = v.camada; else delete m.q.camada;
      if (v.altitude != null) m.q.altitude = v.altitude; else delete m.q.altitude;
      if (v.perfil_sub) m.q.perfil_sub = v.perfil_sub; else delete m.q.perfil_sub;
      if (v.ajuste_temp != null) m.q.ajuste_temp = v.ajuste_temp; else delete m.q.ajuste_temp;
    }
    salvar(); fecharModal(); desenharPainel(); rtRender();
  }
  async function apagarZona(id) {
    if (!await confirmar('Excluir esta zona climática?')) return;
    RT.climas = (RT.climas || []).filter(z => z.id !== id); if (rtVert && rtVert.id === id) rtVert = null;
    salvar(); desenharPainel();
  }

  // ── Aba Ajustes ───────────────────────────────────────────────────────────
  function htmlAjustes() {
    return `
      <div class="rt-sub">Escala do mapa</div>
      <div class="rt-dica">Quantos km vale um trecho de 100 px da imagem do mapa (${KPMapaCoord.W}×${KPMapaCoord.H}). Padrão: 25 km (equivale ao cálculo antigo, agora sem a distorção vertical).</div>
      <div class="rt-row"><input id="rtEscala" type="number" step="0.5" min="0.1" value="${+(RT.km_por_px * 100).toFixed(2)}" style="max-width:110px"> <span>km por 100 px</span>
        <button class="rt-btn" onclick="RTRotas.salvarEscala()">Aplicar</button></div>
      <div class="rt-dica">Ou calibre por um trecho conhecido (ex.: “a Rota 1 tem 12 km”):</div>
      <select id="rtCalT">${RT.trechos.map(t => `<option value="${esc(t.id)}">${esc(nomeTrecho(t))} (${fmtKm(kmMedido(t))})</option>`).join('') || '<option value="">— desenhe um trecho primeiro —</option>'}</select>
      <div class="rt-row"><span>mede</span><input id="rtCalKm" type="number" step="0.5" min="0" style="max-width:90px"><span>km</span><button class="rt-btn" onclick="RTRotas.calibrar()">Calibrar</button></div>

      <div class="rt-sub">Terrenos × transporte</div>
      <table class="rt-tab"><tr><th></th>${RT_TRANSPORTES.filter(t => !t.linhaReta).map(t => `<th title="${esc(t.label)}">${ic(TR_ICO[t.id], 15)}</th>`).join('')}</tr>
      ${Object.keys(RT_CAMINHOS).map(k => { const c = RT_CAMINHOS[k]; return `<tr><td><span class="rt-dot" style="background:${c.cor}"></span>${esc(c.label)}</td>${RT_TRANSPORTES.filter(t => !t.linhaReta).map(t => {
        if (c.fixo) return `<td>${k === 'trem' ? velTrem() : c.fixo.vel}</td>`;
        const m = multDe(k, t.id), mudou = RT.mult && RT.mult[k] && RT.mult[k][t.id] !== undefined;
        return `<td><input class="rt-vel${mudou ? ' mud' : ''}" type="number" min="0" step="1" value="${m == null ? 0 : Math.round(t.vel * m)}" title="km/h (0 = proibido)${mudou ? ' · ajustado' : ''}" onchange="RTRotas.setVel('${k}','${t.id}',this.value)"></td>`;
      }).join('')}</tr>`; }).join('')}
      </table>
      <div class="rt-dica">Velocidade efetiva em km/h (0 = proibido; edite para ajustar, apague para voltar ao padrão). Balsa e trem valem para qualquer transporte. Flying Táxi: ${trDe('voo').vel} km/h em linha reta, só entre locais com pouso.</div>

      <div class="rt-dica">A velocidade e o ritmo de cada Pokémon vêm do campo <b>Locomoção</b> da National Dex (adm). Espécie sem Locomoção preenchida não leva o jogador.</div>

      <div class="rt-sub">Custos da viagem</div>
      <div class="rt-dica">Descontados da ficha de cada um do grupo no momento da partida; sem o valor ou a passagem, a viagem não sai. Comida e Repel não entram (no RPG são narrativos).</div>
      <div class="rt-grid2">
        <div><label class="rt-lbl">Passagem de balsa <small>(item da Bag)</small></label><input value="${esc(itensCfg().balsa)}" onchange="RTRotas.setItemViagem('balsa',this.value)"></div>
        <div><label class="rt-lbl">&nbsp;</label><div class="rt-dica" style="margin:6px 0 0">1 por travessia, por pessoa. Vazio = não cobra.</div></div>
        <div><label class="rt-lbl">Passagem de trem <small>(item da Bag)</small></label><input value="${esc(itensCfg().trem)}" onchange="RTRotas.setItemViagem('trem',this.value)"></div>
        <div><label class="rt-lbl">Velocidade do trem (km/h)</label><input type="number" min="1" step="5" value="${esc(velTrem())}" onchange="RTRotas.setTremVel(this.value)"></div>
        <div><label class="rt-lbl">Flying Táxi: tarifa base (C$)</label><input type="number" min="0" step="50" value="${esc(itensCfg().taxi_base)}" onchange="RTRotas.setItemViagem('taxi_base',this.value)"></div>
        <div><label class="rt-lbl">+ por km voado (C$)</label><input type="number" min="0" step="1" value="${esc(itensCfg().taxi_km)}" onchange="RTRotas.setItemViagem('taxi_km',this.value)"></div>
      </div>
      <div class="rt-dica">Por pessoa, debitado do dinheiro da ficha de cada um. Ex.: 100 km de táxi = ${fmtC(num(itensCfg().taxi_base) + 100 * num(itensCfg().taxi_km))}.</div>

      <div class="rt-sub">Ritmo de descanso</div>
      <div class="rt-dica">Diz quanto tempo o grupo anda antes de cansar e descansar. Cada bloco é <b>horas + % da velocidade</b>, separados por vírgula, contados a partir da partida e repetidos até chegar. <b>100%</b> = velocidade normal, <b>40%</b> = mais devagar, <b>0%</b> = parado.<br>
        Ex.: <b>8h 100%, 3h 40%, 13h 0%</b> = anda 8 h normal, mais 3 h devagar, dorme 13 h, e recomeça (um dia de 24 h).<br>
        Vazio = sem pausas. Viagem mais curta que o 1º bloco não é afetada. Balsa e Flying Táxi não cansam.</div>
      <label class="rt-lbl">A pé e bicicletas</label>
      <input value="${esc((RT.ritmos || {}).pessoa || '')}" placeholder="vazio = sem pausas · ex.: 8h 100%, 3h 40%, 13h 0%" onchange="RTRotas.setRitmo('pessoa',this.value)">
      <div class="rt-ritmo-txt">${esc(descreverRitmo(lerRitmo((RT.ritmos || {}).pessoa)))}</div>
      <label class="rt-lbl">Pokémon · ritmo geral <small>(vale para todo Pokémon que não tem ritmo próprio na Locomoção da National Dex)</small></label>
      <input value="${esc((RT.ritmos || {}).pokemon || '')}" placeholder="vazio = sem pausas · ex.: 6h 100%, 2h 0%" onchange="RTRotas.setRitmo('pokemon',this.value)">
      <div class="rt-ritmo-txt">${esc(descreverRitmo(lerRitmo((RT.ritmos || {}).pokemon)))}</div>

      <div class="rt-sub">Rascunho automático</div>
      <div class="rt-dica">Cria trechos retos entre cada local e os vizinhos da sua <b>rosa dos ventos</b> (fichas atuais) e usa os km do campo <b>rotas</b> quando existir.</div>
      <button class="rt-btn" onclick="RTRotas.gerarRascunho()">Gerar rascunho pela rosa dos ventos</button>

      ${htmlConferir()}

      <div class="rt-sub">Dados da rede</div>
      <div class="rt-row rt-wrap">
        <button class="rt-btn" onclick="RTRotas.exportar()">Exportar JSON</button>
        <button class="rt-btn" onclick="RTRotas.copiar()">Copiar JSON</button>
        <label class="rt-btn">Importar em teste<input type="file" accept="application/json,.json" style="display:none" onchange="RTRotas.importar(this.files[0]);this.value=''"></label>
        <button class="rt-btn" onclick="RTRotas.versoes()">Versões salvas</button>
      </div>
      <div class="rt-dica">A rede (trechos, territórios, terrenos, clima e regras) fica salva no site e vale para todos. Exporte o JSON para guardar uma cópia. <b>Importar abre o arquivo em modo de teste</b>: só você vê, e nada é salvo até clicar em <b>Salvar no site</b>. Aceita o mapa inteiro ou um arquivo só com as alterações. Em <b>Versões salvas</b> dá para voltar a uma gravação anterior.</div>`;
  }
  // depois de mudar a tabela de capacidades: reavalia os Pokémon escolhidos
  function refrescarPk() { if (rtFicha === FICHA_TESTE) rtTime = timeTeste(); if (!rtTime) return; MODOS_PK.forEach(m => { const c = capazes(m.id), a = rtPk[m.id]; rtPk[m.id] = a ? c.find(p => p.i === a.i) || c[0] || null : c[0] || null; }); }
  function salvarEscala() { const v = num($('rtEscala').value); if (v > 0) { RT.km_por_px = v / 100; salvar(); desenharPainel(); toast('Escala atualizada'); } }
  function calibrar() {
    const t = RT.trechos.find(x => x.id === $('rtCalT').value), km = num($('rtCalKm').value);
    if (!t || !(km > 0)) return toast('Escolha um trecho e informe os km');
    const l = linhaDo(t), p = l ? compPx(l) : 0;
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
  // o JSON exportado leva junto uma foto dos locais (id, nome, tipo, posição no mapa atual e biomas
  // da ficha), só para referência: a importação ignora esse bloco.
  function comLocais() {
    const F = typeof _mapaFichas !== 'undefined' ? _mapaFichas : {};
    return Object.assign({}, RT, { _locais: locais().filter(l => !l._excluido).map(l => { const f = F[l.id] || {}; return { id: l.id, nome: l.nome, tipo: l.tipo, x: l.x, y: l.y, biomas: [f.bioma1, f.bioma2, f.bioma3].filter(Boolean), resumo: f.resumo || '' }; }) });
  }
  function exportar() {
    const blob = new Blob([JSON.stringify(comLocais(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'rede_rotas_nendo.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function copiar() { navigator.clipboard.writeText(JSON.stringify(comLocais(), null, 2)).then(() => toast('JSON copiado'), () => toast('Não foi possível copiar')); }
  const contaRede = d => [['trechos', (d.trechos || []).length], ['territórios', Object.keys(d.territorios || {}).length], ['terrenos', (d.terrenos || []).length], ['zonas climáticas', (d.climas || []).length], ['microclimas', (d.microclimas || []).length], ['locais com clima próprio', Object.keys(d.lugares_clima || {}).length]];
  function trocarRede(d, msg) { RT = Object.assign(vazio(), d); rtOpcoes = null; rtVert = null; rtClimaCache.clear(); salvar(); aplicarEventos(); desenharPainel(); toast(msg); }
  // Importar SEMPRE abre o arquivo em modo de teste. Aceita a rede inteira ou uma lista só com as alterações
  // (KPGeo.aplicarLista), que é encaixada na rede que está no site agora. Estrutura errada não entra.
  async function redeDoSite() {
    const r = await fetch(API + '?mapa=1&agora=' + Date.now()); if (!r.ok) throw new Error('Erro ' + r.status);
    const j = await r.json(); if (!j.rede || !Array.isArray(j.rede.trechos)) throw new Error('sem dados'); return Object.assign(vazio(), migrarRT(j.rede));
  }
  async function importar(arq) {
    if (!arq) return;
    if (!staffOk()) return toast('Só a administração pode fazer isso.');
    if (!window.KPGeo) return toast('A conferência não carregou. Recarregue a página.');
    if (redePend || redeEnviando) return toast('Uma mudança do mapa ainda está sendo salva. Espere aparecer “Salvo” e importe de novo.');
    let d; try { d = JSON.parse(await arq.text()); } catch (e) { return toast('O arquivo não é um JSON válido. Nada foi mudado.'); }
    let site; try { site = await redeDoSite(); } catch (e) { return toast('Não consegui ler o mapa do site agora (' + e.message + '). Tente de novo.'); }
    const lista = KPGeo.ehLista(d); let motivos = {}, er;
    if (lista) { const r = KPGeo.aplicarLista(site, d, { locais: locais().filter(l => !l._excluido) }); er = r.erros; d = r.rede; motivos = r.motivos; }
    else er = KPGeo.conferirRede(d);
    if (er.length) return avisar('O arquivo não pode ser aberto', 'Nada foi mudado no mapa. Problemas encontrados:', er);
    delete d._locais;
    d = Object.assign(vazio(), migrarRT(d));
    if (rtTeste && !await confirmar('Trocar o teste atual por este arquivo? O teste aberto, com os ajustes que você fez nele, será descartado.', 'Trocar')) return;
    // pode ter começado uma gravação enquanto o arquivo era lido
    if (redePend || redeEnviando) return toast('Uma mudança do mapa ainda está sendo salva. Espere aparecer “Salvo” e importe de novo.');
    rtTeste = { nome: arq.name || 'arquivo', base: JSON.stringify(site), motivos };
    trocarRede(d, 'Arquivo aberto em modo de teste. Nada foi salvo no site.');
    rtConf = conferir_(); desenharPainel(); verMudancas();
  }
  function barraTeste() {
    let b = $('rtTesteBar'); document.body.classList.toggle('rt-testando', !!rtTeste);
    if (!rtTeste) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('div'); b.id = 'rtTesteBar'; ($('mapaWrap') ? $('mapaWrap').parentNode : document.body).appendChild(b); }
    const n = mudancas().length;
    b.innerHTML = `<span><b>Modo de teste</b> Só você vê este mapa. Nada foi salvo.</span><button onclick="RTRotas.verMudancas()">O que mudou (${n})</button><button class="sim" onclick="RTRotas.salvarTeste()">Salvar no site</button><button onclick="RTRotas.descartarTeste()">Não salvar</button>`;
  }
  const mudancas = () => rtTeste ? KPGeo.diferencas(JSON.parse(rtTeste.base), RT, { nome: nomeDe, microLabel, camLabel: k => k === '_voo' ? 'Bloqueio de voo' : camDe(k).label }) : [];
  function verMudancas() {
    if (!rtTeste) return;
    const l = mudancas(), erros = conferir_(), n = k => erros.filter(x => x.nivel === k).length, ja = new Set(KPGeo.auditar(JSON.parse(rtTeste.base), { locais: locais().filter(x => !x._excluido), nome: nomeDe, microLabel, camLabel: k => camDe(k).label }).map(x => x.msg)), novos = erros.filter(x => x.nivel !== 'ok' && x.grupo !== 'Trecho' && !ja.has(x.msg));
    $('rtModal').innerHTML = `<div class="rt-modal"><div class="rt-head"><div class="rt-tit">O que muda no mapa</div><div class="rt-head-acoes">${btnMinModal()}<button class="rt-x" onclick="RTRotas.fecharModal()">${ic('x', 16)}</button></div></div>
      <div class="rt-body"><div class="rt-dica">Arquivo: <b>${esc(rtTeste.nome)}</b>. Comparado com o mapa que está no site. Você pode navegar, consultar o clima, calcular rotas e ajustar: nada é salvo até clicar em <b>Salvar no site</b>.</div>
      ${l.length ? `<ul class="rt-achados">${l.map(x => `<li class="${{ criado: 'novo', removido: 'erro', alterado: 'aviso' }[x.acao]}"><span><small>${esc({ criado: 'Novo', removido: 'Removido', alterado: 'Alterado' }[x.acao])} · ${esc(x.grupo)}</small>${esc(x.nome)}${x.campos ? ': ' + esc(x.campos) : ''}${rtTeste.motivos[x.alvo.tipo + '|' + x.alvo.id] ? '<br><i>' + esc(rtTeste.motivos[x.alvo.tipo + '|' + x.alvo.id]) + '</i>' : ''}</span>${x.acao !== 'removido' && x.ver ? `<button class="rt-btn" onclick='RTRotas.verNoMapa(${esc(JSON.stringify(x.alvo)).replace(/'/g, '&#39;')})'>Ver</button>` : ''}</li>`).join('')}</ul>` : '<div class="rt-dica"><b>Nada muda:</b> o arquivo é igual ao mapa do site.</div>'}
      <div class="rt-cl-sub">Conferência</div>${novos.length ? `<ul class="rt-achados">${novos.slice(0, 40).map(x => `<li class="${x.nivel}"><span><small>${x.nivel === 'erro' ? 'Erro novo' : 'Aviso novo'} · ${esc(x.grupo)}</small>${esc(x.msg)}</span></li>`).join('')}</ul>` : '<div class="rt-dica">Nenhum problema novo em relação ao mapa do site.</div>'}
      <div class="rt-dica">No total: ${n('erro')} erro(s) e ${n('aviso')} aviso(s). A lista completa fica em Ajustes, em Conferir o mapa.</div></div></div>`;
    abrirModal();
  }
  function sairTeste(msg) { rtTeste = null; barraTeste(); rtConf = null; statusRede(''); rtOpcoes = null; rtVert = null; rtDraw = null; document.body.classList.remove('rt-desenhando'); rtClimaCache.clear(); rtVer++; aplicarEventos(); barra(); if (painelAberto()) desenharPainel(); rtRender(); atualizarViajantes(); toast(msg); }
  async function descartarTeste() {
    if (!rtTeste || !await confirmar('Sair do teste sem salvar? O mapa volta a ser o do site. O arquivo importado e os ajustes feitos no teste são descartados.', 'Não salvar')) return;
    RT = JSON.parse(rtTeste.base); fecharModal(); sairTeste('Teste descartado. O mapa do site não foi alterado.'); sincronizar();
  }
  async function salvarTeste() {
    if (!rtTeste || rtTeste.indo) return;
    if (!staffOk()) return toast('Volte para a visão de ADM para salvar.');
    const t = rtTeste; t.indo = true;
    try {
      const l = mudancas(), er = KPGeo.conferirRede(RT), q = a => l.filter(x => x.acao === a).length;
      if (er.length) return avisar('O mapa não pode ser salvo', 'Nada foi gravado. Problemas encontrados:', er);
      let site; try { site = await redeDoSite(); } catch (e) { return toast('Não consegui conferir o mapa do site (' + e.message + '). Nada foi salvo; tente de novo.'); }
      const outro = KPGeo.diferencas(JSON.parse(t.base), site, { nome: nomeDe });
      if (!await confirmar(`Salvar este mapa no site? Passa a valer para todos: ${q('criado')} novo(s), ${q('alterado')} alterado(s), ${q('removido')} removido(s).${outro.length ? ` ATENÇÃO: alguém mudou o mapa do site durante o teste (${outro.length} item(ns), como ${outro[0].nome}) e salvar agora apaga essa mudança. Para mantê-la, volte e importe o arquivo de novo.` : ''} Dá para voltar atrás em Versões salvas.`, 'Salvar no site')) return;
      const canc = site.eventos_cancelados; if (canc) RT.eventos_cancelados = [...new Set((RT.eventos_cancelados || []).concat(canc))];   // eventos cancelados pelo Weather Cast não se perdem
      rtTeste = null; const ok = await enviarRede();
      if (!ok) { rtTeste = t; clearTimeout(redeT); redePend = false; statusRede('Teste: não salvo'); barraTeste(); toast('O mapa NÃO foi salvo no site. O teste continua aberto.'); return; }
      try { localStorage.setItem(RT_LS, JSON.stringify(RT)); } catch (e) {}
      fecharModal(); sairTeste('Mapa salvo no site.');
    } finally { t.indo = false; }
  }
  function avisar(tit, txt, itens) {
    $('rtModal').innerHTML = `<div class="rt-modal"><div class="rt-head"><div class="rt-tit">${esc(tit)}</div><div class="rt-head-acoes"><button class="rt-x" onclick="RTRotas.fecharModal()">${ic('x', 16)}</button></div></div>
      <div class="rt-body"><div class="rt-dica">${esc(txt)}</div><ul class="rt-achados">${itens.slice(0, 40).map(m => `<li class="erro"><span>${esc(m)}</span></li>`).join('')}${itens.length > 40 ? `<li>e mais ${itens.length - 40}</li>` : ''}</ul></div></div>`;
    abrirModal();
  }
  // ── Versões salvas: cada gravação do mapa fica guardada no repositório de dados; aqui dá para voltar a uma delas ──
  async function pedirVersoes(extra) {
    const c = await KPAdm.cred('Confirme a senha do seu player para ver as versões salvas.'); if (!c) return null;
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ action: 'mapa_versoes', adm_nome: c.n, adm_senha: c.s }, extra)) });
    const j = await r.json().catch(() => ({})); if (!r.ok) { if (r.status === 401 || r.status === 403) KPAdm.credLimpar(); throw new Error(j.error || 'Erro ' + r.status); } return j;
  }
  async function versoes() {
    if (!staffOk()) return;
    try {
      const j = await pedirVersoes(); if (!j) return;
      $('rtModal').innerHTML = `<div class="rt-modal"><div class="rt-head"><div class="rt-tit">Versões salvas do mapa</div><div class="rt-head-acoes"><button class="rt-x" onclick="RTRotas.fecharModal()">${ic('x', 16)}</button></div></div>
        <div class="rt-body"><div class="rt-dica">As últimas gravações do mapa (trechos, territórios, terrenos e clima). Voltar a uma versão troca o mapa do site inteiro e entra como gravação nova, então também dá para desfazer.</div>
        <ul class="rt-lista">${(j.versoes || []).map((v, i) => `<li><div class="rt-li-txt"><b>${esc(new Date(v.data).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }))}</b><small>${esc(v.msg)}</small></div>${i ? `<button class="rt-btn" onclick="RTRotas.voltarVersao('${esc(v.sha)}')">Voltar a esta</button>` : '<small>atual</small>'}</li>`).join('') || '<li>Nenhuma versão encontrada.</li>'}</ul></div></div>`;
      abrirModal();
    } catch (e) { toast('Não foi possível ler as versões: ' + e.message); }
  }
  async function voltarVersao(sha) {
    if (rtTeste) return toast('Saia do modo de teste antes de voltar o mapa a uma versão.');
    try {
      const j = await pedirVersoes({ sha }); if (!j) return;
      const er = window.KPGeo ? KPGeo.conferirRede(j.rede) : []; if (er.length) return toast('Essa versão está com problema e não pode voltar: ' + er[0]);
      const a = contaRede(RT), dif = contaRede(j.rede).map((x, i) => `${x[0]}: ${a[i][1]} → ${x[1]}`).join(' · ');
      if (!await confirmar(`Voltar o mapa do site a esta versão? ${dif}.`, 'Voltar')) return;
      fecharModal(); trocarRede(j.rede, 'O mapa voltou à versão escolhida.');
    } catch (e) { toast('Não foi possível voltar: ' + e.message); }
  }
  // ── Conferência do mapa (lib/mapa_geometria.js) ──
  let rtConf = null;   // último resultado
  function conferir_() {
    const l = KPGeo.auditar(RT, { locais: locais().filter(x => !x._excluido), nome: nomeDe, microLabel, camLabel: k => camDe(k).label });
    // trecho de terra que só raspa na água: exige Surf ou passagem de balsa por alguns metros
    RT.trechos.forEach(t => pecasTrecho(t).forEach(x => { if (x.aguaAuto && x.km > 0.01 && x.km < 0.5) l.splice(l.findIndex(y => y.nivel === 'ok'), 0, { nivel: 'aviso', grupo: 'Trecho', alvo: { tipo: 'trecho', id: t.id }, msg: `Trecho ${nomeTrecho(t)}: passa por só ${Math.round(x.km * 1000)} m de água${x.terr ? ' (' + nomeDe(x.terr) + ')' : ''} e por isso pede Surf ou balsa. Se ali é terra, marque “Manter este tipo do começo ao fim”.` }); }));
    Object.entries(RT.lugares_clima || {}).forEach(([id, g]) => { const c = (cadastroDe(id) || {}).clima; if (!c) return;
      if (g.camada && (c.camada || 'superficie') !== g.camada) l.unshift({ nivel: 'aviso', grupo: 'Local', alvo: null, msg: `${nomeDe(id)}: a camada do arquivo (${g.camada}) não vale, porque o cadastro do local diz ${c.camada || 'superficie'}. Mude no PokéNav, fora do teste.` });
      if (!vazioN(c.altitude) && !vazioN(g.altitude) && Number(c.altitude) !== Number(g.altitude)) l.unshift({ nivel: 'aviso', grupo: 'Local', alvo: null, msg: `${nomeDe(id)}: a altitude do arquivo não vale, porque o cadastro do local tem outra (${fmtAlt(c.altitude)}).` }); });
    return l;
  }
  function conferirMapa() {
    if (!window.KPGeo) return toast('A conferência não carregou. Recarregue a página.');
    rtConf = conferir_(); desenharPainel();
  }
  function corrigirContornos(i) {
    let n = 0; const l = i == null ? rtConf : [rtConf[i]];
    l.forEach(x => { if (!x || !x.corrigivel) return; const p = polAlvo(x.alvo), c = p && KPGeo.corrigir(p, escKm()); if (c) { p.splice(0, p.length, ...c.pts); n++; } });
    if (n) { salvar(); aplicarEventos(); depoisDeMudarRede(); } rtConf = conferir_(); desenharPainel(); toast(n ? n + ' contorno(s) corrigido(s)' : 'Nada para corrigir');
  }
  function verAchado(i) {
    const x = rtConf && rtConf[i]; if (!x) return;
    verNoMapa(x.alvo, x.em);
  }
  // abre a aba certa, destaca a área e leva o mapa até o ponto
  function verNoMapa(alvo, em) {
    const tipo = alvo && alvo.tipo, pol = alvo && polAlvo(alvo);
    fecharModal(); if (!painelAberto()) abrirPainel(true);
    trocarAba(tipo === 'clima' || tipo === 'micro' || (!alvo && em) || tipo === 'local' ? 'clima' : 'rede');
    if (pol && tipo !== 'local' && tipo !== 'trecho') editarVertices(alvo);
    if (tipo === 'trecho') return editarTrecho(alvo.id);
    const pts = em ? [[em[0] - 3, em[1] - 6], [em[0] + 3, em[1] + 6]] : pol; if (pts) enquadrar(null, pts);
  }
  function htmlConferir() {
    const l = rtConf, n = k => l.filter(x => x.nivel === k).length, fix = l ? l.filter(x => x.corrigivel).length : 0;
    const grupo = (k, tit, ab) => { const q = l.map((x, i) => [x, i]).filter(([x]) => x.nivel === k); return q.length ? `<details class="rt-conf-g" ${ab ? 'open' : ''}><summary>${tit} (${q.length})</summary><ul class="rt-achados">${q.map(([x, i]) => `<li class="${k}"><span><small>${esc(x.grupo)}</small>${esc(x.msg)}</span>${x.em || x.alvo ? `<button class="rt-btn" onclick="RTRotas.verAchado(${i})">Ver</button>` : ''}${x.corrigivel ? `<button class="rt-btn" onclick="RTRotas.corrigirContornos(${i})">Corrigir</button>` : ''}</li>`).join('')}</ul></details>` : ''; };
    return `<div class="rt-sub">Conferir o mapa</div>
      <div class="rt-dica">Procura contornos com defeito, áreas sobrepostas, locais fora de zona climática e ligações quebradas. Não muda nada sozinho.</div>
      <div class="rt-row rt-wrap"><button class="rt-btn" onclick="RTRotas.conferirMapa()">${l ? 'Conferir de novo' : 'Conferir o mapa'}</button>${fix ? `<button class="rt-btn rt-btn-pri" onclick="RTRotas.corrigirContornos()">Corrigir ${fix} contorno(s)</button>` : ''}</div>
      ${l ? `<div class="rt-dica"><b>${n('erro')}</b> erro(s), <b>${n('aviso')}</b> aviso(s), <b>${n('ok')}</b> situação(ões) normal(is).${fix ? ' A correção mantém o traçado: tira cantos repetidos e afasta 20 m as bordas que encostam nelas mesmas.' : ''}</div>${grupo('erro', 'Erros', true)}${grupo('aviso', 'Avisos', true)}${grupo('ok', 'Situações normais', false)}` : ''}`;
  }
  async function limpar() { if (!await confirmar('Apagar a rede inteira do site? Isso vale para todos os jogadores.')) return; RT = vazio(); rtOpcoes = null; rtVert = null; salvar(); desenharPainel(); }

  // ── Territórios e terrenos (polígonos) ───────────────────────────────────
  function desenharPoli(alvo) {
    if (!staffOk()) return toast('Só a administração pode fazer isso.');
    if (alvo.tipo === 'pat' && !alvo.id) alvo.caminho = rtPatCam;
    if (alvo.tipo === 'clima' && !alvo.zona) alvo.zona = rtZonaSel;
    if (alvo.tipo === 'micro' && !alvo.micro) alvo.micro = rtMicroSel;
    if (rtClimaOn) { rtClimaOn = false; rtClimaPt = null; }
    rtVert = null;
    rtDraw = { modo: 'poli', alvo, pts: [], mouse: null };
    barra(); rtRender();
    if (painelAberto() && !rtMin) minimizar(true, true); // libera o mapa enquanto desenha
  }
  function concluirPoli() {
    const d = rtDraw;
    if (!d || d.modo !== 'poli') return;
    if (d.pts.length < 3) return toast('Marque pelo menos 3 cantos');
    const pts = contornoOk(d.pts); if (!pts) return; d.pts = pts;
    cancelarDesenho();
    if (d.alvo.tipo === 'terr') {
      const ant = RT.territorios[d.alvo.id] || {};
      RT.territorios[d.alvo.id] = { pts: d.pts, caminho: ant.caminho || '' };
      rtTerSel = d.alvo.id;
      toast('Território de ' + nomeDe(d.alvo.id) + ' salvo');
    } else if (d.alvo.tipo === 'micro') {
      RT.microclimas = RT.microclimas || [];
      const z = { id: novoId('u'), tipo: d.alvo.micro, pts: d.pts };
      if (d.alvo.micro === 'montanha') z.alt = 1500;
      RT.microclimas.push(z);
      toast('Microclima ' + microLabel(d.alvo.micro) + ' pintado');
      if (d.alvo.micro === 'montanha') setTimeout(() => editarMicro(z.id), 50);
    } else if (d.alvo.tipo === 'clima') {
      RT.climas = RT.climas || [];
      RT.climas.push({ id: novoId('c'), zona: d.alvo.zona, pts: d.pts });
      toast('Zona ' + d.alvo.zona + ' desenhada');
    } else {
      RT.terrenos = RT.terrenos || [];
      RT.terrenos.push({ id: novoId('p'), caminho: d.alvo.caminho, pts: d.pts });
      toast('Área de ' + camDe(d.alvo.caminho).label + ' pintada');
    }
    salvar();
    if (!painelAberto()) abrirPainel(true);
    const aba = d.alvo.tipo === 'clima' || d.alvo.tipo === 'micro' ? 'clima' : 'rede';
    if (rtAba !== aba) trocarAba(aba); else desenharPainel();
    depoisDeMudarRede();
  }
  // Contorno novo: o que dá para arrumar sozinho (canto repetido, borda que encosta nela mesma) é arrumado;
  // se a linha cruza ela mesma, o desenho continua aberto para a pessoa corrigir.
  const escKm = () => ({ kmPorPx: RT.km_por_px });
  function contornoOk(pts) {
    if (!window.KPGeo) return pts;
    const pr = KPGeo.problemas(pts, escKm()); if (!pr.length) return pts;
    const c = KPGeo.corrigir(pts, escKm()); if (c) return c.pts;
    toast(pr[0].tipo === 'cruza' ? 'O contorno cruza ele mesmo. Desfaça os últimos cantos e refaça sem cruzar a linha.' : 'O contorno ' + pr[0].msg + '. Ajuste os cantos antes de concluir.');
    return null;
  }
  function editarVertices(alvo) { rtVert = alvo && polAlvo(alvo) ? alvo : null; barra(); desenharPainel(); rtRender(); }
  async function apagarTerritorio(id) {
    if (!await confirmar('Excluir o território de ' + nomeDe(id) + '?')) return;
    delete RT.territorios[id]; if (rtVert && rtVert.id === id) rtVert = null;
    salvar(); desenharPainel(); depoisDeMudarRede();
  }
  async function apagarTerreno(id) {
    if (!await confirmar('Excluir esta área de terreno?')) return;
    RT.terrenos = (RT.terrenos || []).filter(p => p.id !== id); if (rtVert && rtVert.id === id) rtVert = null;
    salvar(); desenharPainel(); depoisDeMudarRede();
  }

  // ── Desenho de trechos ────────────────────────────────────────────────────
  function iniciarDesenho(editId) {
    if (!staffOk()) return toast('Só a administração pode fazer isso.');
    const t = editId ? RT.trechos.find(x => x.id === editId) : null;
    rtVert = null;
    rtDraw = { modo: 'trecho', a: t ? t.a : null, pts: [], editId: editId || null, bFixo: t ? t.b : null, mouse: null };
    document.body.classList.add('rt-desenhando');
    barra(); rtRender();
    if (painelAberto() && !rtMin) minimizar(true, true); // libera o mapa enquanto desenha
  }
  function barra() {
    const b = $('rtDrawBar'); if (!b) return;
    let txt = '', bts = '';
    if (rtDraw && rtDraw.modo === 'trecho') {
      txt = (!rtDraw.a ? '1/2 · Clique no <b>local de partida</b> ou numa linha existente'
        : `2/2 · Saindo de <b>${esc(nomeDe(rtDraw.a))}</b>: clique no mapa para marcar as curvas e depois no <b>local de chegada</b>${rtDraw.bFixo ? ` (<b>${esc(nomeDe(rtDraw.bFixo))}</b>)` : ''} · ${rtDraw.pts.length} ponto(s)`);
      if (!rtDraw.bFixo) txt += ' · clique <b>numa linha</b> para ramificar dela (<b>Alt</b>+clique marca só uma curva)';
      bts = (rtDraw.pts.length ? '<button onclick="RTRotas.desfazer()">Desfazer</button>' : '') + '<button onclick="RTRotas.cancelarDesenho()">Cancelar</button>';
    } else if (rtClimaOn) {
      txt = 'Clique em qualquer ponto do mapa para ver o <b>clima</b> calculado pelas zonas';
      bts = '<button onclick="RTRotas.consultarClima(false)">Sair</button>';
    } else if (rtMoverJ) {
      txt = `Clique no mapa para a nova posição de <b>${esc(nomeDe(rtMoverJ))}</b> (os trechos ligados acompanham)`;
      bts = '<button onclick="RTRotas.moverJuncao(null)">Cancelar</button>';
    } else if (rtDraw && rtDraw.modo === 'poli') {
      const oq = rtDraw.alvo.tipo === 'terr' ? 'território de <b>' + esc(nomeDe(rtDraw.alvo.id)) + '</b>'
        : rtDraw.alvo.tipo === 'clima' ? 'zona climática <b>' + esc(rtDraw.alvo.zona) + '</b>'
        : rtDraw.alvo.tipo === 'micro' ? 'microclima <b>' + esc(microLabel(rtDraw.alvo.micro)) + '</b>'
        : 'área de <b>' + esc(camDe(rtDraw.alvo.caminho).label) + '</b>';
      txt = `Desenhando ${oq}: clique nos cantos (gruda nas bordas vizinhas)${rtDraw.pts.length >= 3 ? '; clique no 1º ponto ou em Concluir para fechar' : ''} · ${rtDraw.pts.length} ponto(s)`;
      bts = (rtDraw.pts.length ? '<button onclick="RTRotas.desfazer()">Desfazer</button>' : '') + (rtDraw.pts.length >= 3 ? '<button class="rt-bar-ok" onclick="RTRotas.concluirPoli()">Concluir</button>' : '') + '<button onclick="RTRotas.cancelarDesenho()">Cancelar</button>';
    } else if (rtVert) {
      txt = 'Ajustando vértices: arraste os pontos, puxe os pontos menores para criar novos, duplo clique remove';
      bts = '<button class="rt-bar-ok" onclick="RTRotas.editarVertices(null)">Concluir</button>';
    } else if (vjEnviar) {
      const m = vjEnviar.modif, vEnv = ultimaDe(vjEnviar.ficha), pers = vEnv && !ehMarco(vEnv) && !vEnv.simulada;
      txt = m ? `Modificar a viagem de <b>${esc(vjEnviar.nome)}</b>: troque o transporte e aplique, ou clique num novo destino · indo de` : `Clique no destino (mapa ou pin) de <b>${esc(vjEnviar.nome)}</b> · indo de`;
      bts = Object.keys(VJ_ENVIO).map(k => `<button class="${vjEnviar.tid === k ? 'rt-bar-ok' : ''}" onclick="RTRotas.enviarTid('${k}')">${VJ_ENVIO[k]}</button>`).join('')
        + (m ? '<button class="rt-bar-ok" onclick="RTRotas.enviarAplicar()">Aplicar</button>' : '')
        + (!m && pers ? '<button onclick="RTRotas.enviarPainel()" title="Abre o painel de Viagem com este personagem: rotas, Pokémon, grupo, horário">Mais opções</button>' : '')
        + '<button onclick="RTRotas.enviarCancelar()">Cancelar</button>';
    } else if (vjColocar) {
      txt = `Clique no mapa para colocar <b>${esc(vjColocar.nome || nomeFicha(vjColocar.ficha))}</b>`;
      bts = '<button onclick="RTRotas.cancelarColocar()">Cancelar</button>';
    } else if (rtAddPonto) {
      const q = rtAddPonto.mover ? pontosDe(rtArea).find(x => x.id === rtAddPonto.mover) : null;
      txt = `Clique no mapa para posicionar <b>${esc(q ? q.nome : (rtAddPonto.pre && rtAddPonto.pre.nome) || 'o novo mini-local')}</b>`;
      bts = '<button class="rt-bar-ok" onclick="RTRotas.novoPontoXY()">Digitar X e Y</button><button onclick="RTRotas.cancelarPonto()">Cancelar</button>';
    } else if (rtMarcar) {
      txt = rtMarcar === 'o' ? 'Clique no mapa onde o grupo está para definir a <b>partida</b> · aproxime o zoom para ver os mini-locais'
        : 'Clique no mapa, num local ou num mini-local para definir a <b>chegada</b>';
      bts = '<button onclick="RTRotas.marcar(null)">Cancelar</button>';
    }
    if (!txt) { b.style.display = 'none'; return; }
    b.style.display = 'flex';
    b.innerHTML = `<span>${txt}</span>${bts}`;
  }
  function cancelarDesenho() {
    // desistiu de um trecho que começou dividindo uma linha: desfaz a divisão
    const jn = rtDraw && rtDraw.juncNova;
    rtDraw = null; document.body.classList.remove('rt-desenhando');
    if (jn) { limparJuncao(jn); salvar(); }
    if (rtAutoMin) minimizar(false);
    barra(); rtRender();
  }
  function desfazer() { if (rtDraw && rtDraw.pts.length) { rtDraw.pts.pop(); barra(); rtRender(); } }
  async function cliquePin(id) {
    if (!rtDraw.a) { rtDraw.a = id; barra(); rtRender(); return; }
    if (id === rtDraw.a) return;
    if (rtDraw.bFixo && id !== rtDraw.bFixo) { toast('Termine em ' + nomeDe(rtDraw.bFixo) + ' (redesenhando este trecho)'); return; }
    const d = rtDraw;
    d.juncNova = null; // o trecho foi concluído: o entroncamento fica
    cancelarDesenho();
    if (d.editId) {
      const t = RT.trechos.find(x => x.id === d.editId);
      if (t) { t.pts = d.pts; t.rascunho = false; salvar(); editarTrecho(t.id); }
      return;
    }
    const dup = RT.trechos.find(t => (t.a === d.a && t.b === id) || (t.a === id && t.b === d.a));
    if (dup && !await confirmar('Já existe um trecho entre esses dois locais. Criar outro (caminho alternativo)?')) return;
    const t = { id: novoId(), a: d.a, b: id, pts: d.pts, caminho: 'estrada', mao_unica: false, status: 'aberta', requisito: '', km_manual: 0, nota: '' };
    RT.trechos.push(t); salvar();
    editarTrecho(t.id, true);
  }
  function pontoDoClique(clientX, clientY) {
    const img = $('mapaImg'); if (!img) return null;
    const r = img.getBoundingClientRect();
    const cl = v => Math.min(100, Math.max(0, v));
    return [+cl((clientX - r.left) / r.width * 100).toFixed(3), +cl((clientY - r.top) / r.height * 100).toFixed(3)];
  }


  // ── Entroncamentos ────────────────────────────────────────────────────────
  // Linha (e ponto dela) sob o clique, com tolerância em px de TELA. Perto de uma ponta
  // que já é entroncamento, devolve o próprio entroncamento ({ no }).
  function trechoNoClique(clientX, clientY, ignorarId) {
    const img = $('mapaImg'); if (!img) return null;
    const r = img.getBoundingClientRect(), { W } = imgTam(), k = W / r.width; // px de imagem por px de tela
    const P = [(clientX - r.left) * k, (clientY - r.top) * k], tol = 9 * k;
    let best = null;
    for (const t of RT.trechos) {
      if (t.id === ignorarId) continue;
      const L = linhaDo(t); if (!L) continue;
      const Lp = L.map(px);
      for (let i = 1; i < Lp.length; i++) {
        const a = Lp[i - 1], b = Lp[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
        const u = l2 ? Math.max(0, Math.min(1, ((P[0] - a[0]) * dx + (P[1] - a[1]) * dy) / l2)) : 0;
        const Q = [a[0] + dx * u, a[1] + dy * u], d = Math.hypot(P[0] - Q[0], P[1] - Q[1]);
        if (d <= tol && (!best || d < best.d)) best = { t, i, Q, d };
      }
    }
    if (!best) return null;
    const L = linhaDo(best.t).map(px), A = L[0], B = L[L.length - 1];
    if (Math.hypot(best.Q[0] - A[0], best.Q[1] - A[1]) <= tol * 1.5) return { no: best.t.a };
    if (Math.hypot(best.Q[0] - B[0], best.Q[1] - B[1]) <= tol * 1.5) return { no: best.t.b };
    return best;
  }
  // Divide o trecho no ponto Q (px de imagem, no segmento i) e devolve o id do entroncamento.
  function dividirTrecho(hit) {
    const t = hit.t, L = linhaDo(t);
    RT.juncoes = RT.juncoes || {};
    const usados = new Set(Object.values(RT.juncoes).map(j => j.nome));
    let n = Object.keys(RT.juncoes).length + 1; while (usados.has('Entroncamento ' + n)) n++;
    const jid = novoId('j'), Qp = pct(hit.Q);
    RT.juncoes[jid] = { x: Qp[0], y: Qp[1], nome: 'Entroncamento ' + n };
    const ptsA = L.slice(1, hit.i), ptsB = L.slice(hit.i, L.length - 1);
    let kmA = 0, kmB = 0;
    if (t.km_manual > 0) { // km manual: reparte na proporção do traçado
      const a = compPx([L[0]].concat(ptsA, [Qp])), b = compPx([Qp].concat(ptsB, [L[L.length - 1]]));
      kmA = +(t.km_manual * a / Math.max(1e-9, a + b)).toFixed(1); kmB = +(t.km_manual - kmA).toFixed(1);
    }
    const t2 = Object.assign({}, t, { id: novoId(), a: jid, pts: ptsB, km_manual: kmB });
    Object.assign(t, { b: jid, pts: ptsA, km_manual: kmA });
    RT.trechos.splice(RT.trechos.indexOf(t) + 1, 0, t2);
    return jid;
  }
  const trechosDe = jid => RT.trechos.filter(t => t.a === jid || t.b === jid);
  // Entroncamento que sobrou sem função: sem trechos → some; com exatamente 2 trechos
  // iguais (mesmo tipo, situação, requisito e mão única) → os dois viram um trecho só.
  function limparJuncao(jid) {
    if (!ehJunc(jid)) return;
    const ts = trechosDe(jid);
    if (!ts.length) { delete RT.juncoes[jid]; return; }
    if (ts.length !== 2) return;
    const [x, y] = ts;
    const iguais = ['caminho', 'status', 'mao_unica'].every(k => (x[k] || '') === (y[k] || '')) && reqTxt(x) === reqTxt(y);
    if (!iguais || x.a === x.b || y.a === y.b) return;
    const inv = t => Object.assign({}, t, { a: t.b, b: t.a, pts: (t.pts || []).slice().reverse() });
    // A termina no entroncamento e B começa nele (mão única só junta se o sentido continuar)
    let A, B;
    if (x.b === jid && y.a === jid) { A = x; B = y; }
    else if (y.b === jid && x.a === jid) { A = y; B = x; }
    else if (x.mao_unica) return;
    else if (x.b === jid) { A = x; B = inv(y); }
    else { A = inv(x); B = y; }
    const j = RT.juncoes[jid];
    const novo = Object.assign({}, x, {
      a: A.a, b: B.b, pts: (A.pts || []).concat([[j.x, j.y]], B.pts || []),
      km_manual: A.km_manual > 0 && B.km_manual > 0 ? +(A.km_manual + B.km_manual).toFixed(1) : 0,
      nota: [...new Set([x.nota, y.nota].filter(Boolean))].join(' · '),
    });
    RT.trechos = RT.trechos.filter(t => t !== y).map(t => t === x ? novo : t);
    delete RT.juncoes[jid];
  }
  function cliqueJunc(jid) {
    if (rtDraw && rtDraw.modo === 'trecho') { cliquePin(jid); return; }
    if (rtDraw || rtVert || rtMoverJ) return;
    editarJuncao(jid);
  }
  function editarJuncao(jid) {
    const j = RT.juncoes[jid]; if (!j) return;
    const ts = trechosDe(jid), m = $('rtModal');
    m.innerHTML = `<div class="rt-modal">
      <div class="rt-head"><div class="rt-tit">${ic('juncao', 16)}Entroncamento<small class="rt-min-so">${esc(j.nome || '')}</small></div><div class="rt-head-acoes">${btnMinModal()}<button class="rt-x" onclick="RTRotas.fecharModal()">${ic('x', 16)}</button></div></div>
      <div class="rt-body">
        <div class="rt-dica">Ponto onde um caminho se divide. Cada ramo é um trecho próprio. Dê um nome do mundo (ex.: <i>Estreito de Koen</i>): ele aparece no itinerário da viagem.</div>
        <label class="rt-lbl">Nome</label>
        <input id="rtJNome" value="${esc(j.nome || '')}" placeholder="Ex.: Estreito de Koen">
        <label class="rt-lbl">Ramos (${ts.length})</label>
        <ul class="rt-lista">${ts.map(t => { const o = t.a === jid ? t.b : t.a, cam = camDe(t.caminho); return `<li><span class="rt-dot" style="background:${cam.cor}"></span><div class="rt-li-txt"><b>${esc(nomeDe(o))}</b><small>${t.nome ? esc(t.nome) + ' · ' : ''}${fmtKm(kmTrecho(t))} · ${esc(cam.label)}${t.mao_unica ? (t.a === jid ? ' · só ida' : ' · só volta') : ''}</small></div><button class="rt-ib" onclick="RTRotas.editarTrecho('${esc(t.id)}')" title="Editar trecho">${ic('lapis', 14)}</button></li>`; }).join('')}</ul>
        <div class="rt-row rt-wrap">
          <button class="rt-btn rt-btn-pri" onclick="RTRotas.salvarJuncao('${esc(jid)}')">Salvar</button>
          <button class="rt-btn" onclick="RTRotas.moverJuncao('${esc(jid)}')">Mover</button>
          <button class="rt-btn rt-btn-del" onclick="RTRotas.apagarJuncao('${esc(jid)}')">Excluir</button>
        </div>
      </div></div>`;
    abrirModal();
  }
  function salvarJuncao(jid) {
    const j = RT.juncoes[jid]; if (!j) return;
    j.nome = $('rtJNome').value.trim() || j.nome;
    salvar(); fecharModal(); if (rtAba === 'rede') desenharPainel(); depoisDeMudarRede();
  }
  function moverJuncao(jid) { fecharModal(); rtMoverJ = jid && ehJunc(jid) ? jid : null; barra(); rtRender(); }
  async function apagarJuncao(jid) {
    const ts = trechosDe(jid);
    if (!await confirmar(ts.length ? `Excluir ${nomeDe(jid)} e os ${ts.length} trecho(s) ligados a ele?` : `Excluir ${nomeDe(jid)}?`)) return;
    RT.trechos = RT.trechos.filter(t => !ts.includes(t));
    delete RT.juncoes[jid];
    ts.forEach(t => [t.a, t.b].forEach(limparJuncao));
    salvar(); fecharModal(); if (rtAba === 'rede') desenharPainel(); depoisDeMudarRede();
  }
  function juncoesHtml() {
    const rede = painelAberto() && !rtArea && rtAba === 'rede' && rtVer_.trechos;
    const des = rtDraw && rtDraw.modo === 'trecho';
    if (!rede && !des && !rtMoverJ) return '';
    return Object.keys(RT.juncoes || {}).map(jid => {
      const j = RT.juncoes[jid], on = (des && rtDraw.a === jid) || rtMoverJ === jid;
      return lab(px([j.x, j.y]), `<button class="rt-junc${on ? ' on' : ''}" onclick="event.stopPropagation();RTRotas.cliqueJunc('${esc(jid)}')" title="${esc(j.nome || 'Entroncamento')}"></button>`, 'rt-lab-junc');
    }).join('');
  }

  // ── Marcar partida/chegada no mapa ───────────────────────────────────────
  function marcar(lado) { rtMarcar = lado; barra(); desenharPainel(); }
  function definirPonto(lado, p) {
    if (lado === 'o') { rtPonto.o = p; rtOrigMini = null; rtOrig = '__o'; }
    else {
      // chegada: um clique dentro de um território vale como "ir até esse local"
      const T = terrEm(px(p));
      if (T) { rtDest = T; toast('Chegada: ' + nomeDe(T)); }
      else { rtPonto.d = p; rtDestMini = null; rtDest = '__d'; }
    }
    rtMarcar = null; barra(); desenharPainel(); rtRender();
  }


  // ── Card ao passar o mouse num pin de local: fotos da ficha (passando sozinhas), nome e clima ──
  // Clima só para a administração ou quando um personagem do próprio player está no lugar
  // (a visão do clima de qualquer lugar continua exclusiva do Weather Cast).
  function fotosLocal(id) {
    const F = typeof _mapaFichas !== 'undefined' ? (_mapaFichas[id] || {}) : {};
    const l = [F.imagem].concat((F.galeria || '').split(/[\n,]/)).map(s => (s || '').trim()).filter(Boolean);
    return [...new Set(l)];
  }
  function meuAqui(id) {
    const L = loc(id); if (!L) return false;
    const P = px([L.x, L.y]);
    return VJ.viagens.some(v => {
      if (!ehMeu(v) || ultimaDe(v.ficha) !== v) return false;
      const e = estadoEm(v, agora()); if (!e || !e.q) return false;
      return terrEm(e.q) === id || Math.hypot(e.q[0] - P[0], e.q[1] - P[1]) < 25;
    });
  }
  let cardPin = null;
  function fecharCardPin() { if (!cardPin) return; clearInterval(cardPin.timer); cardPin.el.remove(); cardPin = null; }
  function abrirCardPin(pin) {
    const id = pin.dataset.id, L = loc(id); if (!L) return;
    if (cardPin && cardPin.id === id) return;
    fecharCardPin();
    const fotos = fotosLocal(id), F = typeof _mapaFichas !== 'undefined' ? (_mapaFichas[id] || {}) : {};
    const verClima = true;
    const c = verClima ? climaResumo([L.x, L.y], new Date(agora()), refDe(id)) : null;
    const T = temTerr(id) ? RT.territorios[id] : null;
    const el = document.createElement('div');
    el.className = 'rt-pincard';
    el.innerHTML = (fotos.length ? `<div class="rt-pincard-fotos">${fotos.map((f, i) => `<img src="${esc(f)}" alt=""${i ? '' : ' class="on"'} onerror="this.remove()">`).join('')}${fotos.length > 1 ? `<div class="rt-pincard-dots">${fotos.map((f, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</div>` : ''}</div>` : '')
      + `<div class="rt-pincard-txt"><b>${esc(L.nome || nomeDe(id))}</b>${F.resumo ? `<small>${esc(String(F.resumo).slice(0, 90))}${String(F.resumo).length > 90 ? '…' : ''}</small>` : ''}`
      + (T && T.caminho ? `<span class="rt-pincard-ter"><span class="rt-dot" style="background:${camDe(T.caminho).cor}"></span>${esc(camDe(T.caminho).label)}</span>` : '')
      + (c ? `<div class="rt-pincard-clima"><span>${icoCond(c.cond.icon)}</span><b>${fmtT(c.temp)}</b><small>${esc(c.cond.nome)}${c.ev ? ' · ⚠️ ' + esc(nomeEvento(c.ev)) : ''}</small></div>`
        : verClima ? '' : '<div class="rt-pincard-clima nada"><small>Clima no Weather Cast</small></div>')
      + '<em>Clique para abrir</em></div>';
    document.body.appendChild(el);
    const r = pin.getBoundingClientRect(), w = el.offsetWidth, hh = el.offsetHeight;
    let x = r.left + r.width / 2 - w / 2, y = r.top - hh - 10;
    if (y < 8) y = r.bottom + 10;
    x = Math.max(8, Math.min(innerWidth - w - 8, x));
    el.style.left = x + 'px'; el.style.top = y + 'px';
    cardPin = { id, el, i: 0, timer: null };
    if (fotos.length > 1) cardPin.timer = setInterval(() => {
      const imgs = el.querySelectorAll('.rt-pincard-fotos img'), ds = el.querySelectorAll('.rt-pincard-dots i'); if (!imgs.length) return;
      cardPin.i = (cardPin.i + 1) % imgs.length;
      imgs.forEach((im, k) => im.classList.toggle('on', k === cardPin.i)); ds.forEach((d, k) => d.classList.toggle('on', k === cardPin.i));
    }, 1400);
  }
  function iniciarCardPins() {
    if (!window.matchMedia || !matchMedia('(hover: hover)').matches) return; // celular: só o clique
    document.addEventListener('mouseover', e => {
      const pin = e.target.closest && e.target.closest('.mapa-pin');
      if (!pin || pin.classList.contains('draggable') || rtDraw || rtArea) return;
      abrirCardPin(pin);
    });
    document.addEventListener('mouseout', e => {
      const pin = e.target.closest && e.target.closest('.mapa-pin');
      if (pin && !(e.relatedTarget && pin.contains(e.relatedTarget))) fecharCardPin();
    });
    document.addEventListener('click', e => { if (e.target.closest && e.target.closest('.mapa-pin')) fecharCardPin(); }, true);
    document.addEventListener('wheel', fecharCardPin, { passive: true });
  }
  // ── Modal do trecho ───────────────────────────────────────────────────────
  function editarTrecho(id, novo) {
    const t = RT.trechos.find(x => x.id === id); if (!t) return;
    const m = $('rtModal');
    const ps = pecasTrecho(t).filter(x => x.km >= 0.05);
    const composicao = ps.length > 1 || (ps[0] && (ps[0].terr || ps[0].caminho !== t.caminho))
      ? `<div class="rt-dica rt-comp"><b>Composição pelo mapa</b><ul>${ps.map(x => `<li><span class="rt-dot" style="background:${camDe(x.caminho).cor}"></span><span>${esc(camDe(x.caminho).label)}${x.aguaAuto ? ' <small>(Surf, Dive ou balsa)</small>' : ''}${x.terr ? ' <small>em ' + esc(nomeDe(x.terr)) + '</small>' : ''}</span><b>${fmtKm(x.km)}</b></li>`).join('')}</ul></div>` : '';
    m.innerHTML = `<div class="rt-modal">
      <div class="rt-head"><div class="rt-tit">${novo ? 'Novo trecho' : 'Trecho'}<small class="rt-min-so">${esc(nomeTrecho(t))}</small></div><div class="rt-head-acoes">${btnMinModal()}<button class="rt-x" onclick="RTRotas.fecharModal()">${ic('x', 16)}</button></div></div>
      <div class="rt-body">
        <div class="rt-modal-od"><b>${esc(nomeDe(t.a))}</b> <span id="rtMdSeta">${t.mao_unica ? '→' : '↔'}</span> <b>${esc(nomeDe(t.b))}</b></div>
        <label class="rt-lbl">Nome do trecho <small>(opcional; vazio = “${esc(nomeDe(t.a))} – ${esc(nomeDe(t.b))}”)</small></label>
        <input id="rtMdNome" value="${esc(t.nome || '')}" placeholder="Ex.: Canal de Koen" maxlength="60">
        <div class="rt-dica">Traçado medido: <b>${fmtKm(kmMedido(t))}</b> (${(t.pts || []).length} ponto(s) intermediários) · direção: ${direcao(t.a, t.b)}</div>
        ${composicao}
        <label class="rt-lbl">Tipo de caminho <small>(vale onde não há território com terreno nem área pintada)</small></label>
        <select id="rtMdCam" onchange="RTRotas.camMudou(this.value)">${Object.keys(RT_CAMINHOS).map(k => `<option value="${k}"${t.caminho === k ? ' selected' : ''}>${esc(RT_CAMINHOS[k].label)}</option>`).join('')}</select>
        <label class="rt-check" id="rtMdFixoL" style="${t.caminho === 'agua' ? 'display:none' : ''}"><input type="checkbox" id="rtMdFixo" ${tipoFixo(t) ? 'checked' : ''}> Manter este tipo do começo ao fim <small>(não vira o chão do território nem da área pintada; numa ciclovia sobre água, é ponte)</small></label>
        <div class="rt-grid2">
          <div><label class="rt-lbl">Situação</label>
            <select id="rtMdStatus"><option value="aberta"${t.status !== 'fechada' ? ' selected' : ''}>Aberta</option><option value="fechada"${t.status === 'fechada' ? ' selected' : ''}>Fechada (evento)</option></select></div>
        </div>
        <label class="rt-lbl">Requisitos <small>(basta o grupo ter um; nenhum marcado = livre)</small></label>
        <div class="rt-reqs-ed" id="rtMdReq">${RT_REQ_TRECHO.map(q => `<label class="rt-ev-at${reqsT(t).includes(q) ? ' on' : ''}"><input type="checkbox" value="${esc(q)}" ${reqsT(t).includes(q) ? 'checked' : ''} onchange="this.parentNode.classList.toggle('on',this.checked)"><span>${esc(REQ_PASSAGEM[q] || reqRot(q))}</span></label>`).join('')}</div>
        <div class="rt-dica">Trecho do tipo Água: com nenhum marcado, vale Surf, Dive ou balsa (o mais rápido que o grupo tiver); marcando, só valem os marcados. Em trechos de terra, a parte que passa por água pintada no mapa (mar, lago) vira travessia automaticamente, com Surf, Dive ou balsa. Marcando Trem, o trecho inteiro é feito de trem (com a passagem), seja qual for o terreno.
        <label class="rt-check"><input type="checkbox" id="rtMdMao" ${t.mao_unica ? 'checked' : ''} onchange="document.getElementById('rtMdSeta').textContent=this.checked?'→':'↔'"> Mão única (só de ${esc(nomeDe(t.a))} para ${esc(nomeDe(t.b))})</label>
        <label class="rt-lbl">Km manual <small>(vazio ou 0 = usar o traçado)</small></label>
        <input id="rtMdKm" type="number" step="0.1" min="0" value="${t.km_manual > 0 ? t.km_manual : ''}" placeholder="${fmtKm(kmMedido(t))}">
        <label class="rt-lbl">Nota / descrição do trecho</label>
        <textarea id="rtMdNota" rows="2" placeholder="Ex.: ciclovia entre campos de flores">${esc(t.nota || '')}</textarea>
        <div class="rt-row rt-wrap">
          <button class="rt-btn rt-btn-pri" onclick="RTRotas.salvarTrecho('${esc(t.id)}')">Salvar</button>
          <button class="rt-btn" onclick="RTRotas.redesenhar('${esc(t.id)}')">Redesenhar traçado</button>
          <button class="rt-btn" onclick="RTRotas.inverterTrecho('${esc(t.id)}')" title="Troca partida e chegada (útil na mão única)">Inverter</button>
          <button class="rt-btn rt-btn-del" onclick="RTRotas.apagarTrecho('${esc(t.id)}')">Excluir</button>
        </div>
      </div></div>`;
    abrirModal();
  }
  function fecharModal() { $('rtModal').classList.remove('open', 'min', 'vj'); }
  // Confirmação no estilo do mapa (no lugar do confirm() do navegador). Devolve uma Promise<boolean>.
  function confirmar(msg, ok) {
    const verbo = ok || ((/^(Excluir|Apagar|Remover|Interromper|Cancelar a partida|Criar outro)/.exec(msg) || [])[1] || 'Confirmar').replace('Cancelar a partida', 'Cancelar partida');
    const perigo = /^(Excluir|Apagar|Remover|Interromper|Cancelar)/.test(verbo);
    const tit = /\?/.test(msg) ? msg.slice(0, msg.indexOf('?') + 1) : msg, resto = /\?/.test(msg) ? msg.slice(msg.indexOf('?') + 1).trim() : '';
    return new Promise(res => {
      const ant = document.getElementById('rtConf'); if (ant) ant.remove();
      const d = document.createElement('div'); d.id = 'rtConf'; d.className = 'rt-conf';
      d.innerHTML = `<div class="rt-conf-box" role="alertdialog" aria-modal="true"><div class="rt-conf-tit">${esc(tit)}</div>${resto ? `<div class="rt-conf-txt">${esc(resto)}</div>` : ''}
        <div class="rt-conf-acoes"><button class="rt-btn" data-v="0">Voltar</button><button class="rt-btn ${perigo ? 'rt-btn-del rt-conf-perigo' : 'rt-btn-pri'}" data-v="1">${esc(verbo)}</button></div></div>`;
      const fim = v => { document.removeEventListener('keydown', tecla, true); d.remove(); res(v); };
      const tecla = e => { if (e.key === 'Escape') { e.stopPropagation(); fim(false); } else if (e.key === 'Enter') { e.preventDefault(); fim(true); } };
      d.addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) fim(b.dataset.v === '1'); else if (e.target === d) fim(false); });
      document.addEventListener('keydown', tecla, true);
      document.body.appendChild(d); d.querySelector('button[data-v="1"]').focus();
    });
  }
  function pedirTexto(tit, val, ph) {
    return new Promise(res => {
      const ant = document.getElementById('rtConf'); if (ant) ant.remove();
      const d = document.createElement('div'); d.id = 'rtConf'; d.className = 'rt-conf';
      d.innerHTML = `<div class="rt-conf-box" role="dialog" aria-modal="true"><div class="rt-conf-tit">${esc(tit)}</div><input class="rt-conf-in" value="${esc(val || '')}" placeholder="${esc(ph || '')}">
        <div class="rt-conf-acoes"><button class="rt-btn" data-v="0">Voltar</button><button class="rt-btn rt-btn-pri" data-v="1">Salvar</button></div></div>`;
      const inp = d.querySelector('input'), fim = v => { d.remove(); res(v ? inp.value : null); };
      d.addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) fim(b.dataset.v === '1'); else if (e.target === d) fim(false); });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') fim(true); else if (e.key === 'Escape') { e.stopPropagation(); fim(false); } });
      document.body.appendChild(d); inp.focus(); inp.select();
    });
  }
  function abrirModal() { const m = $('rtModal'); m.classList.remove('min', 'vj'); m.classList.add('open'); }
  // Modal minimizado: some a camada escura e ele vira uma barrinha no rodapé; o formulário
  // continua preenchido (nada é salvo nem descartado) e o mapa pode ser usado.
  function minModal(v) { const m = $('rtModal'); if (m) m.classList.toggle('min', !!v); }
  const btnMinModal = () => `<button class="rt-x rt-menos" onclick="RTRotas.minModal(true)" title="Minimizar (continua preenchido)">${ic('menos', 16)}</button><button class="rt-x rt-mais" onclick="RTRotas.minModal(false)" title="Restaurar">${ic('restaurar', 15)}</button>`;
  function depoisDeMudarRede() { if (rtAba === 'viagem') atualizarResultado(); rtRender(); }
  function salvarTrecho(id) {
    const t = RT.trechos.find(x => x.id === id); if (!t) return;
    t.nome = $('rtMdNome').value.trim(); if (!t.nome) delete t.nome;
    t.caminho = $('rtMdCam').value; t.status = $('rtMdStatus').value; t.requisito = [...document.querySelectorAll('#rtMdReq input:checked')].map(i => i.value);
    t.mao_unica = $('rtMdMao').checked; t.km_manual = Math.max(0, num($('rtMdKm').value)); t.nota = $('rtMdNota').value.trim();
    const fx = $('rtMdFixo').checked; if (t.caminho === 'agua' || fx === CAM_PROPRIO.includes(t.caminho)) delete t.tipo_fixo; else t.tipo_fixo = fx;
    t.rascunho = false;
    salvar(); fecharModal(); if (rtAba === 'rede') desenharPainel(); depoisDeMudarRede();
  }
  async function apagarTrecho(id) {
    const tx = RT.trechos.find(t => t.id === id);
    if (!await confirmar('Excluir o trecho ' + (tx ? nomeTrecho(tx) : '') + '?')) return;
    RT.trechos = RT.trechos.filter(t => t.id !== id);
    if (tx) [tx.a, tx.b].forEach(limparJuncao);
    salvar(); fecharModal(); if (rtAba === 'rede') desenharPainel(); depoisDeMudarRede();
  }
  function redesenhar(id) { fecharModal(); iniciarDesenho(id); }
  function inverterTrecho(id) {
    const t = RT.trechos.find(x => x.id === id); if (!t) return;
    const a = t.a; t.a = t.b; t.b = a; t.pts = (t.pts || []).slice().reverse(); salvar(); editarTrecho(id);
  }

  // ══ VISÃO DA ÁREA + MINI-LOCAIS ═══════════════════════════════════════════
  const pontosDe = id => (RT.pontos && RT.pontos[id]) || [];
  // pontos da ficha do local (com ficha própria ou linha "Nome | descrição") ainda sem posição no mapa
  function turisticosSoltos(id) {
    if (window.KPFicha) return KPFicha.semPosicao(id).map(p => ({ id: p.antigo ? '' : p.id, nome: p.nome, desc: p.antigo ? p.desc : '', tipo: p.antigo ? 'marco' : p.tipo, altitude: p.altitude, resumo: p.resumo || p.desc }));
    return [];
  }
  // enquadra o território (ou os arredores do pin) com uma animação de zoom
  function enquadrar(id, area) {
    const wrap = $('mapaWrap'), canvas = $('mapaCanvas');
    if (!wrap || !canvas || typeof _mapaScale === 'undefined') return;
    const { W, H } = imgTam();
    let P;
    if (area) P = area.map(px);
    else if (temTerr(id)) P = RT.territorios[id].pts.map(px);
    else { const c = px(posLocal(id)); P = [[c[0] - 70, c[1] - 50], [c[0] + 70, c[1] + 50]]; }
    if (!area) pontosDe(id).forEach(q => P.push(px([q.x, q.y])));
    const xs = P.map(p => p[0]), ys = P.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const mob = window.matchMedia('(max-width:768px)').matches;
    const ladoCard = mob ? 0 : Math.min(340, wrap.clientWidth * 0.35);
    const aW = wrap.clientWidth - ladoCard, aH = mob ? wrap.clientHeight * 0.55 : wrap.clientHeight;
    const minS = typeof mapaMinScale === 'function' ? mapaMinScale(wrap.clientWidth, wrap.clientHeight, W, H) : 0.2;
    const sc = Math.max(minS, Math.min(4, Math.min(aW / Math.max(1, (x1 - x0) * 1.35), aH / Math.max(1, (y1 - y0) * 1.35))));
    let panX = ladoCard + aW / 2 - (x0 + x1) / 2 * sc, panY = aH / 2 - (y0 + y1) / 2 * sc;
    const iW = W * sc, iH = H * sc;
    panX = iW <= wrap.clientWidth ? (wrap.clientWidth - iW) / 2 : Math.min(0, Math.max(wrap.clientWidth - iW, panX));
    panY = iH <= wrap.clientHeight ? (wrap.clientHeight - iH) / 2 : Math.min(0, Math.max(wrap.clientHeight - iH, panY));
    _mapaScale = sc; _mapaPanX = panX; _mapaPanY = panY;
    esconderEtiquetas(600);
    canvas.style.transition = 'transform .55s cubic-bezier(.2,.8,.2,1)';
    canvas.style.transform = `translate(${panX}px,${panY}px) scale(${sc})`;
    setTimeout(() => { canvas.style.transition = ''; }, 600);
  }
  function areaMascara() {
    const { W, H } = imgTam();
    let furo, borda = '';
    if (temTerr(rtArea)) {
      const P = RT.territorios[rtArea].pts.map(px);
      furo = 'M' + P.map(q => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' L') + ' Z';
      borda = `<polygon points="${ptsPx(P)}" class="rt-area-borda" style="stroke:${corTipo((loc(rtArea) || {}).tipo)}"/>`;
    } else {
      const c = px(posLocal(rtArea) || [50, 50]), r = 70;
      furo = `M${(c[0] - r).toFixed(1)} ${c[1].toFixed(1)} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0 Z`;
    }
    return `<path d="M0 0H${W}V${H}H0Z ${furo}" fill-rule="evenodd" class="rt-area-mask"/>${borda}`;
  }
  function acharMini(id) {
    for (const local of Object.keys(RT.pontos || {})) { const q = (RT.pontos[local] || []).find(x => x.id === id); if (q) return { local, q }; }
    return null;
  }
  // Mini-locais na tela: os do local aberto na visão da área, ou todos quando o zoom está alto.
  // Clicar num deles mostra os detalhes e o botão "Partir daqui" (são os únicos pontos fixos
  // que podem ser partida); com a partida em modo "escolher no mapa", o clique já define a partida.
  const minisVisiveis = () => (rtArea ? [rtArea] : rtZoomMini ? Object.keys(RT.pontos || {}).filter(id => loc(id)) : [])
    .flatMap(local => pontosDe(local).map(q => ({ local, q })));
  // Junta num pin só os mini-locais que ficariam um em cima do outro no zoom atual (pin ou nome).
  // Só muda o desenho: a posição salva de cada um continua a mesma.
  function agruparMinis() {
    const sc = (typeof _mapaScale !== 'undefined' && _mapaScale) || 1;
    const medir = g => {
      g.x = g.itens.reduce((a, i) => a + i.p[0], 0) / g.itens.length; g.y = g.itens.reduce((a, i) => a + i.p[1], 0) / g.itens.length;
      g.nome = g.itens.length > 1 ? [...new Set(g.itens.map(i => nomeDe(i.local)))].join(' · ') : g.itens[0].q.nome;
      g.w = String(g.nome).length * 6.2 + 16;   // largura aproximada da etiqueta na tela
      return g;
    };
    const batem = (a, b) => {
      const dx = Math.abs(a.x - b.x) * sc, dy = Math.abs(a.y - b.y) * sc;
      if (Math.hypot(dx, dy) < 32) return true;                      // pin sobre pin
      if (a.itens[0].local !== b.itens[0].local) return false;       // locais diferentes: só junta se os pins se tocam
      const [cima, baixo] = a.y <= b.y ? [a, b] : [b, a];
      return (dy < 19 && dx < (a.w + b.w) / 2)                        // nome sobre nome
        || (dy < 50 && dx < cima.w / 2 + 15 && baixo.y !== cima.y && dy > 2);   // nome de cima sobre o pin de baixo
    };
    const gs = minisVisiveis().map(m => medir({ itens: [{ ...m, p: px([m.q.x, m.q.y]) }] }));
    for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) if (batem(gs[i], gs[j])) {
      gs[i].itens.push(...gs[j].itens); medir(gs[i]); gs.splice(j, 1); i = -1; break;   // o grupo mudou de lugar: confere tudo de novo
    }
    return gs;
  }
  const sigGrupos = gs => gs.map(g => g.itens.map(i => i.q.id).join(',')).join('|');
  function minisHtml() {
    const origem = rtOrig === '__o' && rtOrigMini ? rtOrigMini.id : null, chegada = rtDest === '__d' && rtDestMini ? rtDestMini.id : null;
    const gs = agruparMinis();
    rtGrupoSig = sigGrupos(gs);
    return gs.map(g => g.itens.length > 1 ? grupoHtml(g, origem, chegada) : miniHtml(g.itens[0], origem, chegada)).join('');
  }
  // texto e atalho da ficha do ponto (pokenav_ficha.js): o mesmo registro que aparece na ficha da localidade
  const fichaMini = (local, q) => (window.KPFicha && KPFicha.marcador(local, q.id)) || { texto: q.desc || '', ficha: false, imagem: '' };
  const btnFicha = q => `<button class="rt-mp-partir rt-mp-ficha" onclick="event.stopPropagation();RTRotas.abrirFichaMini('${esc(q.id)}')">Ver ficha</button>`;
  function miniHtml({ local, q }, origem, chegada) {
    const cor = corTipo((loc(local) || {}).tipo), on = rtPontoSel === q.id, part = origem === q.id, cheg = chegada === q.id, fm = fichaMini(local, q);
    return lab(px([q.x, q.y]), `<button class="rt-mp${on ? ' on' : ''}${part ? ' partida' : ''}${cheg ? ' chegada' : ''}" style="--c:${cor}" onclick="event.stopPropagation();RTRotas.cliqueMini('${esc(q.id)}')" title="${esc(q.nome)}">${ic(q.tipo || 'ponto', 15)}</button>
          <span class="rt-mp-nome">${esc(q.nome)}</span>${on ? `<span class="rt-mp-desc"><small>${esc(tipoTxt(local, q))} · ${esc(nomeDe(local))}</small>${esc(fm.texto)}
            <span class="rt-mp-acoes"><button class="rt-mp-partir" onclick="event.stopPropagation();RTRotas.origemMini('${esc(q.id)}')">${ic('pin', 13)}${part ? 'Partida atual' : 'Partir daqui'}</button>
            <button class="rt-mp-partir rt-mp-chegar" onclick="event.stopPropagation();RTRotas.destinoMini('${esc(q.id)}')">${ic('alvo', 13)}${cheg ? 'Chegada atual' : 'Ir até aqui'}</button>${fm.ficha ? btnFicha(q) : ''}</span></span>` : ''}`, 'rt-lab-mp' + (on ? ' on' : ''));
  }
  // Grupo: um pin com o número; passar o mouse (ou tocar) abre o card com todos os mini-locais dele.
  function grupoHtml(g, origem, chegada) {
    const tem = id => !!id && g.itens.some(i => i.q.id === id), on = tem(rtGrupoOn) || tem(rtPontoSel);
    const varios = new Set(g.itens.map(i => i.local)).size > 1;
    return lab([g.x, g.y], `<button class="rt-mp rt-mg-num${tem(origem) ? ' partida' : ''}${tem(chegada) ? ' chegada' : ''}" style="--c:${corTipo((loc(g.itens[0].local) || {}).tipo)}" onclick="event.stopPropagation();RTRotas.cliqueGrupo('${esc(g.itens[0].q.id)}')" aria-label="${esc(g.nome)}: ${g.itens.length} mini-locais">${g.itens.length}</button>
      <span class="rt-mp-nome">${esc(g.nome)}</span>
      <div class="rt-mg-card"><div class="rt-mg-in"><div class="rt-mg-tit">${esc(g.nome)}<em>${g.itens.length} mini-locais</em></div>
        ${g.itens.map(({ local, q }) => { const fm = fichaMini(local, q); return `<div class="rt-mg-item${rtPontoSel === q.id ? ' on' : ''}" onclick="event.stopPropagation();RTRotas.cliqueItemGrupo('${esc(q.id)}')">
          <span class="rt-mp-ic" style="--c:${corTipo((loc(local) || {}).tipo)}">${ic(q.tipo || 'ponto', 14)}</span>
          <div class="rt-mg-txt"><b>${esc(q.nome)}</b><small>${esc(tipoTxt(local, q))}${varios ? ' · ' + esc(nomeDe(local)) : ''}</small>${fm.texto ? `<p>${esc(fm.texto)}</p>` : ''}
            <span class="rt-mp-acoes"><button class="rt-mp-partir" onclick="event.stopPropagation();RTRotas.origemMini('${esc(q.id)}')">${ic('pin', 12)}${origem === q.id ? 'Partida atual' : 'Partir daqui'}</button>
            <button class="rt-mp-partir rt-mp-chegar" onclick="event.stopPropagation();RTRotas.destinoMini('${esc(q.id)}')">${ic('alvo', 12)}${chegada === q.id ? 'Chegada atual' : 'Ir até aqui'}</button>${fm.ficha ? btnFicha(q) : ''}</span></div></div>`; }).join('')}
      </div></div>`, 'rt-lab-mp rt-mg' + (on ? ' on' : ''));
  }
  // Card do grupo ao lado do pin, sempre dentro da tela (sem espaço dos lados, como no celular: embaixo ou em cima)
  function posicionarGrupo(el) {
    const wrap = $('mapaWrap'), card = el && el.querySelector('.rt-mg-card'); if (!wrap || !card) return;
    const W = wrap.clientWidth, H = wrap.clientHeight, w0 = wrap.getBoundingClientRect(), b = el.querySelector('.rt-mp').getBoundingClientRect(), e0 = el.getBoundingClientRect();
    const cx = b.left + b.width / 2 - w0.left, cy = b.top + b.height / 2 - w0.top, w = card.offsetWidth, inn = card.firstElementChild;
    const lim = (v, a, z) => Math.max(a, Math.min(z, v));
    inn.style.maxHeight = (H - 16) + 'px';
    let x, y;
    const dir = cx + 15 + w <= W - 8, esq = cx - 15 - w >= 8;
    if (dir || esq) { x = dir ? cx + 15 : cx - 15 - w; y = lim(cy - card.offsetHeight / 2, 8, Math.max(8, H - 8 - card.offsetHeight)); }
    else {
      const baixo = H - cy >= cy, livre = (baixo ? H - cy - 40 : cy - 17) - 8;
      inn.style.maxHeight = Math.max(120, livre) + 'px';
      x = lim(cx - w / 2, 8, Math.max(8, W - 8 - w)); y = baixo ? cy + 40 : cy - 17 - card.offsetHeight;
    }
    card.style.left = (x + w0.left - e0.left) + 'px'; card.style.top = (y + w0.top - e0.top) + 'px';
  }
  function cliqueGrupo(id) {
    const g = agruparMinis().find(x => x.itens.some(i => i.q.id === id)); if (!g) return;
    const aberto = g.itens.some(i => i.q.id === rtGrupoOn || i.q.id === rtPontoSel);
    rtGrupoOn = aberto ? null : id; if (aberto) rtPontoSel = null;
    desenharArea(); rtRender();
  }
  // dentro do card, clicar no mini-local só faz algo ao escolher partida/chegada ou ao consultar o clima
  function cliqueItemGrupo(pid) { if (rtClimaOn || rtMarcar) { rtGrupoOn = null; cliqueMini(pid); } }
  function htmlArea() {
    const id = rtArea, l = loc(id) || {}, cor = corTipo(l.tipo), pts = pontosDe(id), soltos = turisticosSoltos(id);
    const f = (typeof _mapaFichas !== 'undefined' && _mapaFichas[id]) || {};
    const adm = staffOk();   // criar/editar/excluir mini-locais é só da administração
    return `
      <div class="rt-area-top">
        <button class="rt-ib" onclick="RTRotas.sairArea()" title="Voltar ao mapa (Esc)">${ic('voltar', 16)}</button>
        <div class="rt-area-tt"><small style="color:${cor}">${esc(tipoLabel(l.tipo))} · visão da área</small><b>${esc(l.nome || id)}</b></div>
      </div>
      ${f.resumo ? `<div class="rt-area-resumo">${esc(f.resumo)}</div>` : ''}
      <div class="rt-area-sub">Mini-locais <em>${pts.length}</em></div>
      ${pts.length ? `<ul class="rt-area-lista">${pts.map(q => { const on = rtPontoSel === q.id, fm = fichaMini(id, q); return `<li class="${on ? 'on' : ''}" onclick="RTRotas.selPonto('${esc(q.id)}')">
          <span class="rt-mp-ic" style="--c:${cor}">${ic(q.tipo || 'ponto', 14)}</span>
          <div class="rt-li-txt"><b>${esc(q.nome)}</b><small>${esc(tipoTxt(id, q))}</small>${on && fm.texto ? `<p>${esc(fm.texto)}</p>` : ''}${on && fm.ficha ? `<button class="rt-btn rt-btn-sm" style="margin-top:6px" onclick="event.stopPropagation();RTRotas.abrirFichaMini('${esc(q.id)}')">Ver ficha</button>` : ''}</div>
          <button class="rt-ib" onclick="event.stopPropagation();RTRotas.origemMini('${esc(q.id)}')" title="Partir daqui">${ic('pin', 14)}</button>
          <button class="rt-ib" onclick="event.stopPropagation();RTRotas.destinoMini('${esc(q.id)}')" title="Ir até aqui">${ic('alvo', 14)}</button>
          ${adm ? `<button class="rt-ib" onclick="event.stopPropagation();RTRotas.editarPonto('${esc(q.id)}')" title="Editar">${ic('lapis', 14)}</button>
          <button class="rt-ib rt-del" onclick="event.stopPropagation();RTRotas.apagarPonto('${esc(q.id)}')" title="Excluir">${ic('lixo', 14)}</button>` : ''}</li>`; }).join('')}</ul>`
        : '<div class="rt-vazio">Nenhum mini-local ainda.</div>'}
      ${adm ? `<button class="rt-btn rt-btn-pri rt-w" onclick="RTRotas.novoPonto()">${ic('mais', 15)}Adicionar mini-local</button>
        <button class="rt-btn rt-w" style="margin-top:6px" onclick="RTRotas.novoPontoXY()">${ic('alvo', 15)}Adicionar por X e Y</button>` : ''}
      ${adm && soltos.length ? `<div class="rt-area-sub">Pontos turísticos da ficha <em>${soltos.length}</em></div>
        <div class="rt-dica">Já cadastrados na ficha do local, ainda sem lugar no mapa. Clique em posicionar e depois no mapa.</div>
        <ul class="rt-area-lista">${soltos.map((x, i) => `<li><span class="rt-mp-ic rt-mp-ic-off">${ic('marco', 14)}</span><div class="rt-li-txt"><b>${esc(x.nome)}</b>${x.resumo ? `<small>${esc(x.resumo)}</small>` : ''}</div>
          <button class="rt-btn rt-btn-sm" onclick="RTRotas.posicionarTuristico(${i})">${ic('pin', 13)}Posicionar</button></li>`).join('')}</ul>` : ''}`;
  }
  function desenharArea() {
    const c = $('rtAreaCard'); if (!c) return;
    c.classList.toggle('open', !!rtArea);
    if (rtArea) { const top = c.scrollTop; c.innerHTML = htmlArea(); c.scrollTop = top; }
  }
  function entrarArea(id) {
    if (!id || !loc(id)) return toast('Escolha um local');
    if (typeof fecharMapaPopup === 'function') { const ov = $('mapaPopupOverlay'); if (ov && ov.classList.contains('open')) fecharMapaPopup(); }
    if (rtDraw) cancelarDesenho();
    rtVert = null; rtMarcar = null;
    if (painelAberto()) abrirPainel(false);
    rtArea = id; rtPontoSel = null; rtGrupoOn = null; rtAddPonto = null;
    barra(); desenharArea(); rtRender(); enquadrar(id);
  }
  function sairArea() {
    rtArea = null; rtPontoSel = null; rtGrupoOn = null; rtAddPonto = null;
    barra(); desenharArea(); rtRender();
    const canvas = $('mapaCanvas');
    if (canvas && typeof mapaReset === 'function') { esconderEtiquetas(550); canvas.style.transition = 'transform .5s cubic-bezier(.2,.8,.2,1)'; mapaReset(); setTimeout(() => { canvas.style.transition = ''; }, 550); }
  }
  function selPonto(pid) { rtPontoSel = rtPontoSel === pid ? null : pid; desenharArea(); rtRender(); }
  function cliqueMini(pid) {
    if (rtClimaOn) { const m = acharMini(pid); if (m) { rtClimaPt = { p: [m.q.x, m.q.y], ref: { tipo: 'mini', id: pid } }; rtRender(); } return; }
    if (rtMarcar === 'o') origemMini(pid); else if (rtMarcar === 'd') destinoMini(pid); else selPonto(pid); }
  function destinoMini(pid) {
    const m = acharMini(pid); if (!m) return;
    rtPonto.d = [m.q.x, m.q.y]; rtDestMini = { id: pid }; rtDest = '__d'; rtMarcar = null; rtPontoSel = null;
    if (rtArea) { rtArea = null; rtAddPonto = null; desenharArea(); }
    rtAba = 'viagem'; abrirPainel(true); trocarAba('viagem');
    toast('Chegada: ' + m.q.nome + ' (' + nomeDe(m.local) + ')');
  }
  function origemMini(pid) {
    const m = acharMini(pid); if (!m) return;
    rtPonto.o = [m.q.x, m.q.y]; rtOrigMini = { id: pid }; rtOrig = '__o'; rtMarcar = null; rtPontoSel = null;
    if (rtArea) { rtArea = null; rtAddPonto = null; desenharArea(); }
    rtAba = 'viagem'; abrirPainel(true); trocarAba('viagem');
    toast('Partida: ' + m.q.nome + ' (' + nomeDe(m.local) + ')');
  }
  function soAdm() { if (staffOk()) return true; toast('Só a administração pode mexer nos mini-locais.'); return false; }
  function novoPonto(pre) { if (!soAdm()) return; rtAddPonto = { pre: pre || null }; barra(); rtRender(); }
  // Mini-local pela posição digitada (X e Y em % da imagem do mapa, como no cadastro de locais): só é criado ao salvar.
  // Vindo da barra "Clique no mapa…", aproveita o que já estava sendo posicionado.
  // Ponto que já tem ficha: o mini-local nasce com o MESMO id, e a ficha passa a ser dele.
  let rtMpRasc = null;
  const altPre = p => (p && !vazioN(p.altitude) ? { altitude: Number(p.altitude) } : {});
  function novoPontoXY() {
    if (!soAdm() || !rtArea) return;
    const a = rtAddPonto || {}, pre = a.pre || {};
    rtAddPonto = null; barra(); rtRender();
    if (a.mover) return editarPonto(a.mover);
    rtMpRasc = { local: rtArea, id: pre.id, q: Object.assign({ id: '', nome: pre.nome || '', tipo: pre.tipo || 'ponto', desc: pre.desc || '', x: null, y: null }, altPre(pre)) };
    editarPonto('', true);
  }
  function lerXY() {
    const v = ['rtMpX', 'rtMpY'].map(i => { const t = $(i).value.trim(); return t === '' ? NaN : Number(t.replace(',', '.')); });
    return v.every(n => n >= 0 && n <= 100) ? v : null;
  }
  function posicionarTuristico(i) { if (!soAdm()) return; const x = turisticosSoltos(rtArea)[i]; if (x) novoPonto(x); }
  function colocarPonto(p) {
    const a = rtAddPonto; rtAddPonto = null;
    if (!staffOk()) { barra(); return; }
    RT.pontos = RT.pontos || {};
    const lista = RT.pontos[rtArea] = RT.pontos[rtArea] || [];
    if (a.mover) { const q = lista.find(x => x.id === a.mover); if (q) { q.x = p[0]; q.y = p[1]; } salvar(); barra(); desenharArea(); return; }
    const q = Object.assign({ id: (a.pre && a.pre.id) || novoId('m'), nome: (a.pre && a.pre.nome) || 'Novo mini-local', tipo: (a.pre && a.pre.tipo) || 'ponto', desc: (a.pre && a.pre.desc) || '', x: p[0], y: p[1] }, altPre(a.pre));
    lista.push(q); rtPontoSel = q.id;
    salvar(); barra(); desenharArea();
    if (!a.pre) editarPonto(q.id, true);
  }
  function editarPonto(pid, novo) {
    if (!soAdm()) return;
    const q = pid ? pontosDe(rtArea).find(x => x.id === pid) : rtMpRasc && rtMpRasc.q; if (!q) return;
    const m = $('rtModal'), xy = v => v == null ? '' : esc(String(v).replace('.', ','));
    m.innerHTML = `<div class="rt-modal">
      <div class="rt-head"><div class="rt-tit">${novo ? 'Novo mini-local' : 'Mini-local'} <small>${esc(nomeDe(rtArea))}</small></div><div class="rt-head-acoes">${btnMinModal()}<button class="rt-x" onclick="RTRotas.fecharModal()">${ic('x', 16)}</button></div></div>
      <div class="rt-body">
        <label class="rt-lbl">Nome</label>
        <input id="rtMpNome" value="${esc(q.nome)}" placeholder="Ex.: Laboratório Pokémon">
        <label class="rt-lbl">Ícone <small>· o texto do tipo (Praia, Templo…) fica na ficha do ponto</small></label>
        <div class="rt-tipos">${RT_TIPOS_PONTO.map(t => `<button class="${(q.tipo || 'ponto') === t.id ? 'on' : ''}" data-t="${t.id}" onclick="this.parentNode.querySelectorAll('button').forEach(b=>b.classList.remove('on'));this.classList.add('on')" title="${esc(t.label)}">${ic(t.id, 16)}<span>${esc(t.label)}</span></button>`).join('')}</div>
        <label class="rt-lbl">Descrição</label>
        <textarea id="rtMpDesc" rows="3" placeholder="O que há neste lugar?">${esc(q.desc || '')}</textarea>
        <label class="rt-lbl">Posição no mapa <small>· em % da imagem, de 0 a 100</small></label>
        <div class="rt-row" style="margin-top:0">
          <label for="rtMpX">X</label><input id="rtMpX" inputmode="decimal" style="flex:1;min-width:0" value="${xy(q.x)}" placeholder="Ex.: 44,56" title="% da largura, da esquerda para a direita">
          <label for="rtMpY">Y</label><input id="rtMpY" inputmode="decimal" style="flex:1;min-width:0" value="${xy(q.y)}" placeholder="Ex.: 61,2" title="% da altura, de cima para baixo">
        </div>
        ${camposLugar({ camada: q.camada, altitude: q.altitude, perfil_sub: q.perfil_sub, ajuste_temp: q.ajuste_temp })}
        <div class="rt-row rt-wrap">
          <button class="rt-btn rt-btn-pri" onclick="RTRotas.salvarPonto('${esc(q.id)}')">Salvar</button>
          ${!pid ? '<button class="rt-btn" onclick="RTRotas.fecharModal()">Cancelar</button>' : `<button class="rt-btn" onclick="RTRotas.moverPonto('${esc(q.id)}')">${ic('pin', 14)}Reposicionar</button>
          <button class="rt-btn rt-btn-del" onclick="RTRotas.apagarPonto('${esc(q.id)}')">${ic('lixo', 14)}Excluir</button>`}
        </div>
      </div></div>`;
    abrirModal();
    setTimeout(() => { const i = $('rtMpNome'); if (i && novo) i.select(); }, 30);
  }
  function salvarPonto(pid) {
    if (!soAdm()) return;
    const local = pid ? rtArea : rtMpRasc && rtMpRasc.local;
    const q = pid ? pontosDe(local).find(x => x.id === pid) : rtMpRasc && rtMpRasc.q; if (!q) return;
    const nome = $('rtMpNome').value.trim(), p = lerXY();
    if (!pid && !nome) return toast('Dê um nome ao mini-local.');
    if (!p) return toast('X e Y precisam ser de 0 a 100, como 44,56.');
    const mudou = p[0] !== q.x || p[1] !== q.y;
    q.nome = nome || q.nome; q.x = p[0]; q.y = p[1];
    const t = document.querySelector('#rtModal .rt-tipos button.on'); q.tipo = t ? t.dataset.t : 'ponto';
    q.desc = $('rtMpDesc').value.trim();
    const lg = lerLugar();
    if (lg.camada === 'subterraneo') q.camada = lg.camada; else delete q.camada;
    if (lg.altitude != null) q.altitude = lg.altitude; else delete q.altitude;
    if (lg.perfil_sub) q.perfil_sub = lg.perfil_sub; else delete q.perfil_sub;
    if (lg.ajuste_temp != null) q.ajuste_temp = lg.ajuste_temp; else delete q.ajuste_temp;
    if (!pid) {
      q.id = rtMpRasc.id || novoId('m'); RT.pontos = RT.pontos || {};
      (RT.pontos[local] = RT.pontos[local] || []).push(q); rtMpRasc = null; rtPontoSel = q.id;
    }
    salvar(); fecharModal(); desenharArea();
    if (!mudou) return;
    if (rtArea === local) enquadrar(local);   // mostra onde o ponto ficou
    if (temTerr(local) && !dentro(px(p), RT.territorios[local].pts.map(px))) toast('Salvo, mas ' + q.nome + ' ficou fora do território de ' + nomeDe(local) + '. Confira o X e o Y.');
  }
  function moverPonto(pid) { if (!soAdm()) return; fecharModal(); rtAddPonto = { mover: pid }; barra(); rtRender(); }
  async function apagarPonto(pid) {
    if (!soAdm()) return;
    const q = pontosDe(rtArea).find(x => x.id === pid); if (!q) return;
    if (!await confirmar('Excluir o mini-local ' + q.nome + '?' + (window.KPFicha && KPFicha.temConteudo(rtArea, pid) ? ' A ficha dele (textos e imagens) continua na localidade, sem posição no mapa.' : ''))) return;
    RT.pontos[rtArea] = pontosDe(rtArea).filter(x => x.id !== pid);
    if (rtPontoSel === pid) rtPontoSel = null;
    salvar(); fecharModal(); desenharArea();
  }

  // ── Popup do local: conexões + território + regras ───────────────────────
  function enriquecerPopup(id) {
    const old = $('rtPopupBox'); if (old) old.remove();
    const ancora = $('mapaPopupRosaWrap');   // aba Exploração
    if (!ancora) return;
    const viz = [];
    // segue pelos entroncamentos até chegar a um local (Koen → Estreito → Yukon / Hartford)
    const andar = (de, km, via, cams, vistos) => RT.trechos.forEach(t => {
      let outro = null, sentido = '';
      if (t.a === de) { outro = t.b; sentido = t.mao_unica ? ' · só ida' : ''; }
      else if (t.b === de) { outro = t.a; sentido = t.mao_unica ? ' · só volta' : ''; }
      if (!outro || vistos.has(outro)) return;
      const k = km + kmTrecho(t), cs = cams.includes(t.caminho) ? cams : cams.concat(t.caminho);
      if (ehJunc(outro)) { if (vistos.size < 8) andar(outro, k, via.concat(nomeDe(outro)), cs, new Set([...vistos, outro])); return; }
      viz.push({ outro, k, html: `<li><span class="rt-dir">${direcao(id, outro)}</span><a href="#" onclick="event.preventDefault();abrirMapaPopup('${esc(outro)}')">${esc(nomeDe(outro))}</a><small>${fmtKm(k)} · ${esc(cs.map(c => camDe(c).label).join(' + '))}${via.length && staffOk() ? ' · via ' + esc(via.join(', ')) : ''}${reqsT(t).length ? ' · ' + esc(reqTxt(t)) : ''}${t.status === 'fechada' ? ' · fechada' : ''}${sentido}` });
    });
    andar(id, 0, [], [], new Set([id]));
    // um destino aparece uma vez só (o caminho mais curto); os outros viram "mais N caminho(s)"
    const porDest = new Map();
    viz.sort((x, y) => x.k - y.k).forEach(v => { if (porDest.has(v.outro)) porDest.get(v.outro).n++; else porDest.set(v.outro, { v, n: 0 }); });
    viz.length = 0; porDest.forEach(({ v, n }) => viz.push(v.html + (n ? ` · mais ${n} caminho${n > 1 ? 's' : ''}` : '') + '</small></li>'));
    const g = RT.locais[id], ter = temTerr(id) ? RT.territorios[id] : null, n = pontosDe(id).length;
    const box = document.createElement('div');
    box.id = 'rtPopupBox';
    box.className = 'mapa-ficha-section';
    box.innerHTML = `<button class="rt-area-btn" onclick="RTRotas.entrarArea('${esc(id)}')">${ic('lupa', 16)}<span><b>Ver área</b><small>${n ? n + ' mini-local(is)' : 'mini-locais e detalhes do lugar'}</small></span>${ic('seta', 16)}</button>
      ${(ter && ter.caminho) || g ? `<div class="rt-pop-info">${ter && ter.caminho ? `<div><span class="rt-dot" style="background:${camDe(ter.caminho).cor}"></span><small>Terreno</small><b>${esc(camDe(ter.caminho).label)}</b></div>` : ''}${g ? `<div><span class="rt-dot" style="background:#7c3aed"></span><small>Acesso</small><b>${resumoRegra(g)}</b></div>` : ''}</div>` : ''}
      ${viz.length ? `<div class="rt-pop-tit">Conexões</div><ul class="rt-pop-lista">${viz.join('')}</ul>` : ''}`;
    ancora.parentElement.insertBefore(box, ancora);
    const bc = $('mapaBtnConexoes'); if (bc) { bc.style.display = viz.length ? '' : 'none'; bc.textContent = viz.length === 1 ? '1 conexão' : viz.length + ' conexões'; }
  }

  // ── Toast / avisos ────────────────────────────────────────────────────────
  let toastT = null;
  function toast(msg) {
    const t = $('rtToast'); if (!t) return;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
  }

  // ══ LIGAÇÃO COM O MAPA EXISTENTE ═══════════════════════════════════════════
  function iniciar() {
    if (rtIniciado) return;
    rtIniciado = true;
    montarPainel();
    carregarClimaCfg();
    sincronizar();
    setInterval(() => { if (!document.hidden && Date.now() - syncEm > 110000) sincronizar(); }, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - syncEm > 30000) sincronizar(); });
    if (VJ.viagens.length) carregarFichas(); // fotos das fichas nos marcadores
    checarChegadas();
    setInterval(() => { if (VJ.viagens.length) checarChegadas(); if (VJ.viagens.length && !document.hidden) { atualizarViajantes(); if (rtAba === 'viagem' && painelAberto() && rtFicha && emViagem(rtFicha)) { const st = document.querySelector('#rtBody .rt-vj-status'); if (st) st.outerHTML = htmlStatusViagem(); } } }, 5000);
    const wrap = $('mapaWrap'), canvas = $('mapaCanvas');
    // etiquetas e espessuras com tamanho constante na tela, qualquer que seja o zoom
    const inv = () => {
      const sc = (typeof _mapaScale !== 'undefined' && _mapaScale) || 1;
      const s2 = svg(); if (s2) s2.style.setProperty('--rt-inv', (1 / sc).toFixed(4));
      document.documentElement.style.setProperty('--pin-inv', ((window.matchMedia('(max-width:600px)').matches ? 0.82 : 1) / sc).toFixed(4)); // pins de local com tamanho fixo na tela
      const d = labels();
      if ((sc >= RT_ZOOM_MINI) !== rtZoomMini) { rtZoomMini = sc >= RT_ZOOM_MINI; if (rtIniciado) setTimeout(rtRender, 0); }
      if (d) { d.style.setProperty('--sc', sc); d.style.setProperty('--px', (typeof _mapaPanX !== 'undefined' ? _mapaPanX : 0) + 'px'); d.style.setProperty('--py', (typeof _mapaPanY !== 'undefined' ? _mapaPanY : 0) + 'px'); }
    };
    // zoom mudou: redesenha só se algum mini-local entrou ou saiu de um grupo
    let scGrupo = 0;
    const regrupar = () => {
      const sc = (typeof _mapaScale !== 'undefined' && _mapaScale) || 1;
      if (sc === scGrupo) return; scGrupo = sc;
      if (rtIniciado && (rtArea || rtZoomMini) && sigGrupos(agruparMinis()) !== rtGrupoSig) setTimeout(rtRender, 0);
    };
    const Lg = labels();
    if (Lg) {
      Lg.addEventListener('mouseover', e => { const g = e.target.closest('.rt-mg'); if (g && !g.contains(e.relatedTarget)) posicionarGrupo(g); });
      // rolar dentro do card não pode mexer no mapa
      ['wheel', 'touchstart', 'touchmove', 'mousedown'].forEach(t => Lg.addEventListener(t, e => { if (e.target.closest('.rt-mg-card')) e.stopPropagation(); }, { passive: true }));
    }
    if (canvas) new MutationObserver(regrupar).observe(canvas, { attributes: true, attributeFilter: ['style'] });
    if (canvas) new MutationObserver(inv).observe(canvas, { attributes: true, attributeFilter: ['style'] });
    inv();
    let down = null;
    wrap.addEventListener('mousedown', e => { down = [e.clientX, e.clientY]; }, true);
    wrap.addEventListener('touchstart', e => { if (e.touches[0]) down = [e.touches[0].clientX, e.touches[0].clientY]; }, { capture: true, passive: true });
    wrap.addEventListener('click', e => {
      // Botão que se redesenha no próprio clique (ex.: "Desfazer") já saiu da página quando
      // o clique chega aqui; sem esta checagem ele virava um ponto novo no mapa.
      if (!e.target.isConnected) return;
      const moveu = down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6;
      const naImagem = e.target.closest('#mapaCanvas') && !e.target.closest('.mapa-pin,.rt-lab-mp');
      // qualquer clique no mapa (fora do marcador e do próprio card) fecha o card do personagem/NPC/Pokémon
      if (vjSel && !vjEnviar && !vjColocar && !moveu && e.target.closest('#mapaCanvas') && !e.target.closest('.rt-lab,.rt-vjc')) { vjSel = null; atualizarViajantes(); }
      // clique fora do grupo de mini-locais aberto fecha o card dele
      if (rtGrupoOn && !moveu && !e.target.closest('.rt-mg')) { rtGrupoOn = null; rtRender(); }
      if (vjEnviar) { if (naImagem && !moveu) enviarPara(pontoDoClique(e.clientX, e.clientY)); return; }
      if (vjColocar) { if (naImagem && !moveu) colocarNoClique(pontoDoClique(e.clientX, e.clientY)); return; }
      if (rtAddPonto) { if (naImagem && !moveu) colocarPonto(pontoDoClique(e.clientX, e.clientY)); return; }
      if (rtMoverJ) {
        if (naImagem && !moveu) { const p = pontoDoClique(e.clientX, e.clientY), j = RT.juncoes[rtMoverJ]; if (p && j) { j.x = p[0]; j.y = p[1]; } rtMoverJ = null; salvar(); barra(); depoisDeMudarRede(); }
        return;
      }
      if (rtDraw) {
        if (moveu || !naImagem) return;
        if (rtDraw.modo === 'trecho') {
          // clique em cima de uma linha existente: ramifica dela (cria/usa um entroncamento)
          const hit = !e.altKey && !rtDraw.bFixo ? trechoNoClique(e.clientX, e.clientY, rtDraw.editId) : null;
          if (hit && hit.no !== rtDraw.a) {
            const nova = !hit.no, jid = hit.no || dividirTrecho(hit);
            if (nova) salvar();
            if (!rtDraw.a && nova) rtDraw.juncNova = jid;
            if (nova) toast(nomeDe(jid) + ' criado');
            cliquePin(jid);
            return;
          }
          if (!rtDraw.a) return;
          const p = pontoDoClique(e.clientX, e.clientY);
          if (p) { rtDraw.pts.push(p); barra(); rtRender(); }
        } else {
          const p0 = rtDraw.pts[0];
          if (p0 && rtDraw.pts.length >= 3) {
            const img = $('mapaImg').getBoundingClientRect();
            if (Math.hypot(img.left + p0[0] / 100 * img.width - e.clientX, img.top + p0[1] / 100 * img.height - e.clientY) < RT_IMA_PX + 2) { concluirPoli(); return; }
          }
          const p = ima(e.clientX, e.clientY) || pontoDoClique(e.clientX, e.clientY);
          if (p) { rtDraw.pts.push(p); barra(); rtRender(); }
        }
        return;
      }
      if (rtMarcar && naImagem && !moveu) { definirPonto(rtMarcar, pontoDoClique(e.clientX, e.clientY)); return; }
      if (rtClimaOn) { if (naImagem && !moveu) { rtClimaPt = { p: pontoDoClique(e.clientX, e.clientY) }; rtRender(); } return; }
      const g = e.target.closest && e.target.closest('.rt-trecho.rt-clicavel');
      if (g && !moveu) editarTrecho(g.dataset.id);
    });
    iniciarCardPins();
    wrap.addEventListener('mousemove', e => {
      if (!rtDraw || (rtDraw.modo === 'trecho' && !rtDraw.a)) return;
      const noMapa = e.target.closest && e.target.closest('#mapaCanvas');
      rtDraw.mouse = !noMapa ? null : rtDraw.modo === 'poli' ? (ima(e.clientX, e.clientY) || pontoDoClique(e.clientX, e.clientY)) : pontoDoClique(e.clientX, e.clientY);
      rtRender();
    });
    document.addEventListener('keydown', e => {
      if (!rtDraw) {
        if (e.key !== 'Escape' || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
        const modal = $('rtModal');
        if (modal && modal.classList.contains('open')) return fecharModal();
        if (rtAddPonto) { rtAddPonto = null; barra(); rtRender(); return; }
        if (rtMoverJ) return moverJuncao(null);
        if (rtClimaOn) return consultarClima(false);
        if (rtMarcar) return marcar(null);
        if (rtVert) return editarVertices(null);
        if (rtArea) return sairArea();
        return;
      }
      if (e.key === 'Escape') cancelarDesenho();
      else if (e.key === 'Enter' && rtDraw.modo === 'poli') concluirPoli();
      else if (e.key === 'Backspace' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); desfazer(); }
    });
    rtRender();
  }

  const renderOrig = window.renderMapaPins;
  window.renderMapaPins = function () { renderOrig.apply(this, arguments); iniciar(); rtRender(); };

  // abrirMapaPopup: durante o desenho de trecho escolhe a ponta; ao marcar, usa o local
  const popupOrig = window.abrirMapaPopup;
  window.abrirMapaPopup = function (id) {
    if (rtDraw && rtDraw.modo === 'trecho') { cliquePin(id); return; }
    // enviando ou movendo um marcador: o pin do local vale como destino / nova posição
    if (vjEnviar) { const q = posLocal(id); if (q) enviarPara(q.slice(), id); return; }
    if (vjColocar) { const q = posLocal(id); if (q) { criarColocado(Object.assign({}, vjColocar, { local: id, noPin: true }), q.slice(), nomeDe(id)); jogadores(); } return; }
    if (rtDraw || rtArea) return;
    if (rtClimaOn) { const q = posLocal(id); if (q) { rtClimaPt = { p: q, ref: { tipo: 'local', id } }; rtRender(); } return; }
    if (rtMarcar === 'o') return; // pins principais não são partida (só pontos no território ou mini-locais)
    if (rtMarcar) {
      rtDest = id; rtDestMini = null;
      rtMarcar = null; barra(); desenharPainel(); rtRender(); return;
    }
    popupOrig.apply(this, arguments);
    enriquecerPopup(id);
  };

  window.mapaRotaDefinir = function (tipo) {
    const l = typeof _mapaLocalAtual !== 'undefined' ? _mapaLocalAtual : null;
    if (!l) return;
    if (tipo === 'origem') return; // a partida é escolhida direto no mapa
    rtDest = l.id; rtDestMini = null;
    if (typeof fecharMapaPopup === 'function') fecharMapaPopup();
    rtAba = 'viagem';
    abrirPainel(true); trocarAba('viagem');
  };

  // Local do mapa ligado a um Local do rolador (nome em locais_encontro / encontros_local da Dex).
  // Sem escolha manual, liga sozinho pelo nome (ex.: "Rota 5" ↔ "Rota 5"). '-' = sem ligação.
  function roladorManual(id) { return (RT.rolador || {})[id] || ''; }
  function setRolador(id, nome) {
    if (!staffOk() || !id) return;
    nome = String(nome || '').trim();
    RT.rolador = RT.rolador || {};
    if (nome) RT.rolador[id] = nome; else delete RT.rolador[id];
    salvar();
  }
  window.RTRotas = {
    abrirPainel, trocarAba, iniciarDesenho, cancelarDesenho, desfazer, editarTrecho, fecharModal, salvarTrecho,
    apagarTrecho, redesenhar, inverterTrecho, carregarRegra, salvarRegra, apagarRegra, salvarEscala, calibrar,
    gerarRascunho, exportar, copiar, importar, limpar, apagarRegraLista, desenharPoli, concluirPoli, editarVertices,
    apagarTerritorio, apagarTerreno, marcar, abrirRegra, minimizar, minModal,
    cliqueJunc, editarJuncao, salvarJuncao, moverJuncao, apagarJuncao,
    climaPin(id) {   // prévia do clima no pin e no modal do local (mapa.html)
      const L = loc(id); if (!L) return null;
      const d = new Date(agora()), c = climaResumo([L.x, L.y], d, refDe(id)); if (!c) return null;
      const h = WC().brDe(d).getHours(), n = WC().ehNoite(h), k = c.cond.icon === 'sol' && n ? 'lua' : c.cond.icon;
      return { temp: Math.round(c.temp), nome: c.cond.nome, icon: k, ico: icoCond(k, n), evento: c.ev && c.ev.regional ? c.ev.nota : '' };
    },
    efetivo, verMudancas, salvarTeste, descartarTeste,
    explicar, explLocal, explMuda, verNoMapa, conferirMapa, corrigirContornos, verAchado, versoes, voltarVersao,
    consultarClima, apagarZona, editarZona, salvarZona, editarMicro, salvarMicro, apagarMicro, editarLugar, salvarLugar,
    setMicroSel(v) { rtMicroSel = v; },
    setTrava(v) { RT.clima_trava = v; salvar(); desenharPainel(); },
    setMicroEntrada(v) { const n = num(v); if (n > 0) { RT.micro_entrada_km = n; salvar(); desenharPainel(); } },
    vooTerreno(id) { const t = (RT.terrenos || []).find(x => x.id === id); if (!t) return; t.bloqueia_voo = !t.bloqueia_voo; salvar(); desenharPainel(); rtRender(); },
    editarTerreno, salvarTerreno,
    camMudou(v) { const c = $('rtMdFixo'), l = $('rtMdFixoL'); if (!c || !l) return; l.style.display = v === 'agua' ? 'none' : ''; c.checked = CAM_PROPRIO.includes(v); },
    async nomeTerreno(id) { const t = (RT.terrenos || []).find(x => x.id === id); if (!t) return; const n = await pedirTexto('Nome da área', t.nome || '', 'Ex.: Pico de Kaia'); if (n == null) return; t.nome = n.trim(); salvar(); desenharPainel(); rtRender(); },
    setMicroTerrenos(v) { RT.micro_terrenos = !!v; salvar(); desenharPainel(); },
    trocarTipoZona(id, v) { const z = (RT.climas || []).find(x => x.id === id); const t = $('rtZLinhas'); if (z && t) t.innerHTML = linhasZona(Object.assign({}, z, { zona: v, ajustes: lerAjustesModal() })); },
    preencherSugestao() { document.querySelectorAll('#rtZLinhas input').forEach(i => { if (i.value === '') i.value = i.placeholder; }); },
    limparAjustesZona() { document.querySelectorAll('#rtZLinhas input').forEach(i => { i.value = ''; }); },
    fecharClimaPt() { rtClimaPt = null; rtRender(); },
    setZonaSel(v) { rtZonaSel = v; },
    setZona(id, v) { const z = (RT.climas || []).find(x => x.id === id); if (z) { z.zona = v; salvar(); desenharPainel(); } },
    setFaixaClima(v) { const n = num(v); if (n > 0) { RT.clima_faixa_km = n; salvar(); desenharPainel(); } },
    setCalor(v) { rtCalor = !!v; desenharPainel(); rtRender(); },
    setCalorEst(v) { rtCalorEst = v; desenharPainel(); rtRender(); },
    // ── ligação com as fichas (pokenav_ficha.js) ──
    estacaoAtiva: () => estAtiva(),
    altitudeDe(id) { const a = lugarClima({ tipo: 'local', id }).altitude; return vazioN(a) ? null : Number(a); },
    minis: id => pontosDe(id).slice(),
    tiposPonto: () => RT_TIPOS_PONTO,
    icPonto: (t, s) => ic(tipoPonto(t).id, s),
    redesenharMinis() { desenharArea(); rtRender(); },
    verMini(pid) { const m = acharMini(pid); if (!m) return; entrarArea(m.local); if (rtArea === m.local) selPonto(pid); },
    editarMini(pid) { const m = acharMini(pid); if (!m || !soAdm()) return; entrarArea(m.local); if (rtArea === m.local) editarPonto(pid); },
    abrirFichaMini(pid) {
      const m = acharMini(pid); if (!m || !window.KPFicha) return;
      if (rtArea) { rtArea = null; rtAddPonto = null; barra(); }   // mantém o zoom onde está
      rtPontoSel = null; rtGrupoOn = null; desenharArea(); rtRender();
      KPFicha.abrirPonto(m.local, pid);
    },
    entrarArea, sairArea, selPonto, cliqueMini, cliqueGrupo, cliqueItemGrupo, origemMini, destinoMini, novoPonto, novoPontoXY, posicionarTuristico, editarPonto, salvarPonto, moverPonto, apagarPonto,
    cancelarPonto() { rtAddPonto = null; barra(); rtRender(); },
    secToggle(k, aberto) { if (aberto) rtSecAbertas.add(k); else rtSecAbertas.delete(k); },
    mostrar(k, v) { rtVer_[k] = !!v; rtRender(); },
    selTerritorio(id) { rtTerSel = id; if (rtVert && rtVert.tipo === 'terr' && rtVert.id !== id) rtVert = null; barra(); desenharPainel(); rtRender(); },
    setTerCam(id, v) { if (RT.territorios[id]) { RT.territorios[id].caminho = v; salvar(); desenharPainel(); depoisDeMudarRede(); } },
    setPatCam(v) { rtPatCam = v; },
    setOD(q, v) { if (q === 'o') rtOrig = v; else { rtDest = v; if (v !== '__d') rtDestMini = null; } desenharPainel(); rtRender(); },
    trocarOD() {
      const x = rtOrig; rtOrig = rtDest; rtDest = x;
      const p = rtPonto.o; rtPonto.o = rtPonto.d; rtPonto.d = p;
      if (rtOrig === '__d') rtOrig = '__o';
      if (rtDest === '__o') rtDest = '__d';
      desenharPainel(); rtRender();
    },
    setTransp(id) { if (!pkTranspOk(id)) { toast('Para viajar com Pokémon, o Time do personagem precisa ter um Pokémon com Ride ou Fly.'); id = 'pe'; } rtTransp = id; desenharPainel(); rtRender(); },
    dex: () => carregarDexCap().then(() => DEX_RAW), roladorManual, setRolador,
    agendar, notif, addEvento, apagarEvento, addGrupo, tirarGrupo, responderConvite, cancelarConvite, fecharAvisoConvite, cancelarNatural,
    setEvAtivo(t, v) { RT.eventos_ativos = Object.assign({}, RT.eventos_ativos || {}, { [t]: !!v }); salvar(); aplicarEventos(); desenharPainel(); rtRender(); atualizarViajantes(); },
    setClimaRota(v) { RT.clima_rota = !!v; salvar(); rtClimaCache.clear(); desenharPainel(); rtRender(); },
    setTremVel(v) { const n = num(v); if (n > 0) RT.trem_vel = n; else delete RT.trem_vel; salvar(); desenharPainel(); rtRender(); },
    setVel(c, t, v) { const tr = RT_TRANSPORTES.find(x => x.id === t); v = String(v).trim(); this.setMult(c, t, v === '' ? '' : String(Math.max(0, num(v)) / tr.vel)); },
    setMult(c, t, v) { RT.mult = RT.mult || {}; const o = RT.mult[c] = Object.assign({}, RT.mult[c]); v = String(v).trim().replace(',', '.'); const d = (RT_CAMINHOS[c].mult || {})[t]; if (v === '' || Number(v) === (d == null ? 0 : d)) delete o[t]; else o[t] = Math.max(0, Number(v) || 0); if (!Object.keys(o).length) delete RT.mult[c]; salvar(); rtOpcoes = null; desenharPainel(); rtRender(); },
    setItemViagem(k, v) { RT.itens_viagem = Object.assign({}, RT.itens_viagem || {}, { [k]: /^taxi_/.test(k) ? Math.max(0, num(v)) : String(v).trim() }); salvar(); desenharPainel(); },
    escolherFicha,
    adicionarAdm, moverAdm, removerAdm, verNpc, enviarAdm,
    enviarTid(t) { if (vjEnviar) { vjEnviar.tid = t; barra(); } },
    enviarAplicar() { if (!vjEnviar || !vjEnviar.modif) return; const q = vjEnviar.destId && posLocal(vjEnviar.destId); enviarPara((q || vjEnviar.destPt).slice(), q ? vjEnviar.destId : null); },
    async enviarPainel() { const f = vjEnviar && vjEnviar.ficha; vjEnviar = null; barra(); if (!f) return; rtAba = 'viagem'; abrirPainel(true); trocarAba('viagem'); await escolherFicha(f); partidaNaPosicao(true); desenharPainel(); rtRender(); toast('Escolha o destino e a forma de viagem no painel.'); },
    modificarViagem, cancelarModif, localMovido,
    // switch ADM ⇄ Player: redesenha tudo com as permissões do modo atual
    modoMudou() { if (!rtIniciado) return; if (rtAba !== 'viagem' && !staffOk()) { rtAba = 'viagem'; rtDraw = null; rtVert = null; } if (!staffOk()) rtAddPonto = null; rtFichas = null; desenharArea(); barra(); if (painelAberto()) { trocarAba(rtAba); desenharPainel(); } atualizarViajantes(); rtRender(); if (VJC.length) carregarFichas().then(desenharConvites); if ($('rtModal') && $('rtModal').classList.contains('vj')) jogadores(); },
    enviarCancelar() { vjEnviar = null; barra(); },
    admTipo(t) { const f = $('rtVjCampoFicha'), n = $('rtVjCampoNome'), d = $('rtVjCampoDest'); if (f) f.style.display = t === 'personagem' ? '' : 'none'; if (n) n.style.display = t === 'personagem' ? 'none' : ''; if (d) d.style.display = t === 'pokemon' ? '' : 'none'; },
    lerImagemAdm,
    cancelarColocar() { vjColocar = null; barra(); jogadores(); },
    iniciarViagem, interromper, colocar, verViajante, jogadores, verOutros,
    partidaNaPosicao() { if (!partidaNaPosicao()) toast('Posição atual desconhecida.'); },
    _viagens: () => VJ, _estadoViagem: f => posAtual(f),
    setPk(modo, i) { const c = capazes(modo); rtPk[modo] = i === '' ? null : c.find(p => String(p.i) === String(i)) || null; if (!rtPk.ride && rtTransp === 'ride') rtTransp = 'pe'; if (!rtPk.fly && rtTransp === 'fly') rtTransp = 'pe'; desenharPainel(); rtRender(); },
    setRitmo(k, v) { RT.ritmos = RT.ritmos || {}; v = String(v).trim(); if (v && !lerRitmo(v)) { toast('Não entendi o ritmo. Use, por exemplo: 8h 100%, 3h 40%'); return; } if (v) RT.ritmos[k] = v; else delete RT.ritmos[k]; salvar(); desenharPainel(); },
    toggleReq(q) { if (rtReqs.has(q)) rtReqs.delete(q); else rtReqs.add(q); desenharPainel(); rtRender(); },
    escolherOpcao(ch) {
      rtSelChave = ch;
      const el = $('rtRes'); if (el) { const top = $('rtBody').scrollTop; el.innerHTML = htmlResultado(); $('rtBody').scrollTop = top; }
      rtRender();
    },
    _estado: () => RT, _naturais: () => eventosNaturais(), _climaEm: (p, d) => climaResumo(p, d || new Date(agora())), _opcoes: calcularOpcoes, _ponto: (lado, p) => definirPonto(lado, p),
  };
})();
