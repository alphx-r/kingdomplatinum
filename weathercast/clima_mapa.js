/* ══════════════════════════════════════════════════════════════
   CLIMA DO MAPA — ponte entre a rede do mapa (data/mapa/rede.json) e o
   motor do Weather Cast (weathercast_calc.js). Usado pelo /mapa e pelo
   Weather Cast (público e ADM), para os dois mostrarem o MESMO clima:

   - zonas desenhadas, microclimas, altitude e camada subterrânea de cada local;
   - eventos naturais automáticos (sorteados por área e estação, semente fixa:
     todo mundo vê o mesmo sorteio) e eventos forçados na aba Clima do mapa.

   Uso no Weather Cast:
     ClimaMapa.ligar(WeathercastCalc, rede, locaisDoMapa, { overridesReais });
   Depois disso WeathercastCalc.climaDoLocal(local) usa o ponto do local no mapa
   (achado pelo nome) quando ele está dentro de alguma zona desenhada.
   ══════════════════════════════════════════════════════════════ */
(function (g) {
  const W = 1400, H = 819;   // imagem do mapa atual (mapa_nendo.png); a rede guarda tudo em % dela

  // Modelos de eventos naturais. efeito = velocidade que sobra nas viagens (null = fechado).
  const EV_NATURAIS = [
    { tipo: 'furacao', nome: 'Furacão', ico: '🌀', condicao: 'tempestade', chance: 0.08, dur: [2, 4], est: ['verao', 'outono'],
      zonas: ['Oceânica', 'Tropical'], efeito: { terra: null, fly: null, taxi: null, surf: null, balsa: null } },
    { tipo: 'areia', nome: 'Tempestade de areia', ico: '🏜️', condicao: 'areia', chance: 0.12, dur: [1, 2], est: ['primavera', 'verao', 'outono'],
      zonas: ['Desértica'], efeito: { terra: 0.5, fly: null, taxi: null, surf: 0.8, balsa: 0.8 } },
    { tipo: 'calor', nome: 'Onda de calor', ico: '🔥', condicao: 'sol', dT: 7, chance: 0.10, dur: [3, 5], est: ['verao'],
      zonas: ['Tropical', 'Temperada', 'Desértica'], efeito: { terra: 0.8, fly: 0.9, taxi: 1, surf: 1, balsa: 1 } },
    { tipo: 'frio', nome: 'Onda de frio', ico: '🥶', condicao: 'nublado', dT: -9, chance: 0.10, dur: [3, 5], est: ['inverno'],
      zonas: ['Temperada', 'Fria'], efeito: { terra: 0.85, fly: 0.85, taxi: 1, surf: 0.9, balsa: 1 } },
    { tipo: 'nevasca', nome: 'Nevasca', ico: '🌨️', condicao: 'neve', chance: 0.12, dur: [1, 3], est: ['inverno', 'outono'],
      zonas: ['Polar', 'Fria'], efeito: { terra: 0.35, fly: null, taxi: null, surf: 0.5, balsa: 0.6 } },
    // Seca: dias seguidos sem chuva (céu limpo, mais quente). Não atrapalha viagens; no rolador liga o evento "Seca" dos locais da área.
    { tipo: 'seca', nome: 'Seca', ico: '🌵', condicao: 'sol', dT: 4, chance: 0.06, dur: [5, 9], est: ['verao', 'outono'],
      zonas: ['Tropical', 'Temperada', 'Desértica'], efeito: { terra: 1, fly: 1, taxi: 1, surf: 1, balsa: 1 } },
    { tipo: 'erupcao', nome: 'Erupção', ico: '🌋', condicao: 'cinzas', chance: 0.05, dur: [1, 3], est: ['primavera', 'verao', 'outono', 'inverno'],
      zonas: ['Vulcânica'], efeito: { terra: 0.6, fly: null, taxi: null, surf: 0.8, balsa: 0.8 } },
  ];
  const evModelo = t => EV_NATURAIS.find(m => m.tipo === t);
  // terrenos pintados que contam como microclima (opção "terrenos viram microclima" da aba Clima)
  const TERRENO_MICRO = { pantano: 'pantano', floresta: 'floresta', montanha: 'montanha' };
  const TERRENO_NOME = { pantano: 'Pântano', floresta: 'Floresta', montanha: 'Montanha' };

  const hashS = str => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const diaNum = str => { const [y, m, d] = str.split('-').map(Number); return Math.floor(Date.UTC(y, m - 1, d) / 864e5); };
  const diaStr = n => new Date(n * 864e5).toISOString().slice(0, 10);
  const hojeStr = ms => { const d = new Date(ms == null ? Date.now() : ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const nrm = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  function dentro(pt, poly) {
    let d = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) d = !d;
    }
    return d;
  }
  function centroide(poly) { let x = 0, y = 0; poly.forEach(p => { x += p[0]; y += p[1]; }); return [x / poly.length, y / poly.length]; }

  function microLista(rede) {
    const l = (rede.microclimas || []).slice();
    if (rede.micro_terrenos) (rede.terrenos || []).forEach(t => { if (TERRENO_MICRO[t.caminho]) l.push({ id: t.id, tipo: TERRENO_MICRO[t.caminho], nome: 'Terreno: ' + TERRENO_NOME[t.caminho], pts: t.pts }); });
    return l;
  }
  // opções de climaNoPonto/faixaNoPonto para a rede (lugar = { camada, altitude } do local, se houver)
  function opts(rede, est, lugar) {
    lugar = lugar || {};
    return {
      zonas: rede.climas || [], escala: { W, H, kmPorPx: rede.km_por_px || 0.25 }, faixaKm: rede.clima_faixa_km || 30, estacao: est,
      micro: microLista(rede), microEntradaKm: rede.micro_entrada_km || 8,
      trava: rede.clima_trava || 'fora',
      camada: lugar.camada || 'superficie', altitude: lugar.altitude != null && lugar.altitude !== '' ? Number(lugar.altitude) : null,
    };
  }

  // ── eventos naturais por ÁREA (cada zona/microclima escolhe no editor quais podem surgir e a chance por semana) ──
  const evDaArea = a => (a && a.eventos) || {};
  function areasComEv(rede) {
    // escolha antiga (liga/desliga por tipo de zona para o mapa todo) — lida sem alterar a rede
    const at = rede.eventos_ativos || null;
    const zonas = (rede.climas || []).map(z => {
      if (!at) return z;
      const ev = Object.assign({}, z.eventos || {});
      EV_NATURAIS.forEach(m => { if (at[m.tipo] && m.zonas.includes(z.zona) && ev[m.tipo] == null) ev[m.tipo] = m.chance; });
      return Object.assign({}, z, { eventos: ev });
    });
    return zonas.map(a => ({ a, tipo: 'zona' })).concat((rede.microclimas || []).map(a => ({ a, tipo: 'micro' })));
  }
  function nomeArea(a, tipo, microLabel) { return tipo === 'micro' ? (a.nome || (microLabel ? microLabel(a.tipo) : a.tipo)) : (a.nome || a.zona); }
  function eventoDeArea(WC, rede, m, a, tipo, ini, fim, id, est, microLabel) {
    let t = null;
    if (m.dT && WC && (a.pts || []).length >= 3) {
      try { const c = centroide(a.pts), f = WC.faixaNoPonto({ x: c[0], y: c[1] }, est, opts(rede, est)); if (f) t = [Math.round(f.tempMin + m.dT), Math.round(f.tempMax + m.dT)]; } catch (e) {}
    }
    return { id, tipo: m.tipo, nota: m.nome, condicao: m.condicao, escopo: 'area', escopo_valor: a.id, area_tipo: tipo, area_nome: nomeArea(a, tipo, microLabel), data_inicio: ini, data_fim: fim,
      temp_min: t ? t[0] : null, temp_max: t ? t[1] : null, fecha_trechos: !!m.fecha, efeito: m.efeito };
  }
  // eventos naturais de −7 a +21 dias (mesmo sorteio para todo mundo); cancelado = a administração cancelou
  function eventosNaturais(WC, rede, est, hoje, microLabel) {
    const areas = areasComEv(rede).filter(x => Object.keys(evDaArea(x.a)).length);
    if (!areas.length) return [];
    const h0 = diaNum(hoje || hojeStr()), out = [];
    for (let w = Math.floor((h0 - 7) / 7); w <= Math.floor((h0 + 21) / 7); w++) {
      areas.forEach(({ a, tipo }) => {
        const ev = evDaArea(a);
        for (const m of EV_NATURAIS.filter(m => ev[m.tipo] != null && m.est.includes(est))) {
          const h = hashS(m.tipo + '|' + a.id + '|' + w);
          if ((h % 1000) / 1000 >= Number(ev[m.tipo])) continue;
          const ini = w * 7 + (hashS('d' + h) % 7), dur = m.dur[0] + (hashS('n' + h) % (m.dur[1] - m.dur[0] + 1));
          out.push(eventoDeArea(WC, rede, m, a, tipo, diaStr(ini), diaStr(ini + dur - 1), 'nat-' + m.tipo + '-' + a.id + '-' + w, est, microLabel));
          break; // no máximo um por área por semana
        }
      });
    }
    const canc = new Set(rede.eventos_cancelados || []);
    return out.map(e => Object.assign(e, { natural: true, cancelado: canc.has(e.id) }));
  }
  // eventos que valem por ÁREA (forçados no mapa + naturais), com o polígono em %; microclima antes da zona; forçado antes do natural
  function eventosDeArea(rede, nat) {
    const poli = e => { const l = e.area_tipo === 'micro' ? rede.microclimas : rede.climas, a = (l || []).find(x => x.id === e.escopo_valor); return a && (a.pts || []).length >= 3 ? a.pts : null; };
    const teste = (rede.eventos_teste || []).filter(e => e.escopo === 'area').map(e => Object.assign({}, e, { ativo: true, _teste: true }));
    const natA = (nat || []).filter(e => !e.cancelado && e.escopo === 'area').map(e => Object.assign({}, e, { ativo: true }));
    return teste.concat(natA).map(e => ({ e, poli: poli(e) })).filter(x => x.poli)
      .sort((x, y) => (x.e._teste ? 0 : 1) - (y.e._teste ? 0 : 1) || (x.e.area_tipo === 'micro' ? 0 : 1) - (y.e.area_tipo === 'micro' ? 0 : 1));
  }
  function eventosAreaEm(lista, ptPct) {
    if (!lista || !lista.length || !ptPct) return null;
    const l = lista.filter(x => dentro(ptPct, x.poli)).map(x => x.e);
    return l.length ? l : null;
  }
  // eventos com escopo zona/local/global: forçados no mapa › forçados do Weather Cast (reais) › naturais
  function overrides(rede, reais, nat) {
    const teste = (rede.eventos_teste || []).filter(e => e.escopo !== 'area').map(e => Object.assign({}, e, { ativo: true, _teste: true }));
    const natZ = (nat || []).filter(e => !e.cancelado && e.escopo !== 'area').map(e => Object.assign({}, e, { ativo: true }));
    return teste.concat(reais || [], natZ);
  }

  // ── Liga o Weather Cast ao mapa ──
  // locaisMapa: [{ id, nome, x, y }] com y JÁ no mapa atual (map_locais guarda o mapa antigo: use yNovo).
  // o.pins: pins norte/sul no mapa atual ({ norte:{x,y,ajuste}, sul }); o.overridesReais: eventos do Weather Cast.
  // Um local do Weather Cast é achado no mapa pelo nome (ou pelo id do mapa = nome sem espaços).
  function ligar(WC, rede, locaisMapa, o) {
    o = o || {};
    if (!WC || !rede || !Array.isArray(rede.climas) || !rede.climas.length) return null;
    const est = o.estacao || (WC.estacaoPorMesFallback ? WC.estacaoPorMesFallback() : 'primavera');
    const nat = eventosNaturais(WC, rede, est, o.hoje);
    const areaEv = eventosDeArea(rede, nat);
    const porNome = new Map();
    (locaisMapa || []).forEach(l => { if (l && l.nome != null && Number.isFinite(+l.x) && Number.isFinite(+l.y)) { porNome.set(nrm(l.nome), l); porNome.set(nrm(l.id), l); } });
    const pontoDe = local => {
      const l = porNome.get(nrm(local && local.nome));
      if (!l) return null;
      const lugar = (rede.lugares_clima || {})[l.id] || {};
      return { x: +l.x, y: +l.y, id: l.id, camada: lugar.camada || 'superficie', altitude: lugar.altitude, perfil_sub: lugar.perfil_sub || null, ajuste_temp: lugar.ajuste_temp, eventosArea: eventosAreaEm(areaEv, [+l.x, +l.y]) };
    };
    WC.configurar({ overrides: overrides(rede, o.overridesReais || [], nat), mapa: { pontoDe, opts: e => opts(rede, e), pins: o.pins || null } });
    return { nat, areaEv, pontoDe };
  }

  // map_locais e map_climate_pontos guardam y no mapa antigo (1400×674); o mapa atual é o mesmo, 110 px mais alto
  const yNovo = y => (Number(y) * 674 / 100 + 110) / 819 * 100;
  g.ClimaMapa = { W, H, yNovo, EV_NATURAIS, evModelo, TERRENO_MICRO, hashS, diaNum, diaStr, hojeStr, dentro, centroide,
    microLista, opts, evDaArea, areasComEv, nomeArea, eventoDeArea, eventosNaturais, eventosDeArea, eventosAreaEm, overrides, ligar };
})(typeof window !== 'undefined' ? window : globalThis);
