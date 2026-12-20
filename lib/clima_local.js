/* clima_local.js — Clima de um local do CADASTRO ÚNICO pelo Weather Cast novo.
   Faz o mesmo que a página /weathercast (objCalc + ligarMapa): cadastro de locais + rede do mapa
   (zonas, microclimas, altitude, camada) + eventos forçados pela staff. Usado pelo rolador (index.html)
   e pela National Dex adm (prévia de clima por estação).
   Se o cálculo do Weather Cast mudar (weathercast.html → objCalc/ligarMapa), mude aqui também.

   Requer: /weathercast/weathercast_calc.js, /weathercast/clima_mapa.js (opcional) e /locais.js
     await ClimaLocal.carregar({ estacao, overrides })   -> true quando pronto (uma vez por página)
     ClimaLocal.hoje('Koen City')                        -> { chave, nome, temp, icon } | null
     ClimaLocal.frequencias('Koen City', { dias:91 })    -> { primavera:{ sol:0.31, chuva:0.12, … }, verao:{…}, … } | null
     ClimaLocal.local('Koen City')                       -> registro do cadastro usado no cálculo (ou null)
   Chaves = as do Weather Cast; "lua" (céu estrelado) conta como "sol". */
(function (g) {
  if (g.ClimaLocal) return;
  var EST = ['primavera', 'verao', 'outono', 'inverno'];
  var S = { pronto: false, carregando: null, locais: [], est: null };
  var temPin = function (l) { return !!(g.KPLocais && KPLocais.temPin(l)); };
  function obj(l) {   // forma que o weathercast_calc entende (igual ao objCalc do Weather Cast)
    var p = temPin(l);
    return { id: l.id, nome: l.nome, sigla: l.sigla, pos_x: p ? l.x : null, pos_y: p ? l.y : null, zona_climatica: (l.clima && l.clima.zona) || null, bioma_primario: null };
  }
  function carregar(o) {
    o = o || {};
    if (S.pronto) return Promise.resolve(true);
    if (S.carregando) return S.carregando;
    var W = g.WeathercastCalc;
    if (!W || !g.KPLocais) return Promise.resolve(false);
    S.carregando = Promise.all([
      KPLocais.carregar(),
      fetch('/api/ficha-salvar?mapa=1').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      Promise.resolve(typeof o.overrides === 'function' ? o.overrides() : o.overrides).catch(function () { return []; })
    ]).then(function (res) {
      var cad = res[0] || [], rj = res[1], ov = (Array.isArray(res[2]) ? res[2] : []).filter(function (x) { return x && x.ativo !== false; });
      S.est = o.estacao || (W.estacaoPorMesFallback ? W.estacaoPorMesFallback() : 'primavera');
      S.locais = cad.filter(function (l) { return !l.clima || l.clima.weathercast !== false; });
      W.configurar({ locais: S.locais.map(obj), pinsClimaticos: { norte: null, sul: null }, overrides: ov, limiteLatitude: { ativo: false }, estacaoAtiva: S.est });
      var rede = rj && rj.rede;
      if (rede && g.ClimaMapa) {
        // camada e altitude do cadastro valem por cima das do mapa (igual ao Weather Cast)
        var lugares = Object.assign({}, rede.lugares_clima || {});
        S.locais.forEach(function (l) { var c = l.clima || {}; if (c.camada === 'subterraneo' || c.altitude != null) lugares[l.id] = Object.assign({}, lugares[l.id], { camada: c.camada || 'superficie', altitude: c.altitude }); });
        var pins = S.locais.filter(temPin).map(function (l) { return { id: l.id, nome: l.nome, x: l.x, y: l.y }; });
        try { ClimaMapa.ligar(W, Object.assign({}, rede, { lugares_clima: lugares }), pins, { overridesReais: ov, estacao: S.est }); }
        catch (e) { console.warn('[clima_local] mapa do clima:', e); }
      }
      S.pronto = true;
      return true;
    }).catch(function (e) { console.warn('[clima_local]', e); S.carregando = null; return false; });
    return S.carregando;
  }
  function local(nome) {
    if (!nome) return null;
    var c = g.KPLocais ? KPLocais.achar(nome) : null;
    var n = String(nome).trim().toLowerCase();
    return c ? (S.locais.find(function (x) { return x.id === c.id; }) || null)
      : (S.locais.find(function (x) { return String(x.nome || '').trim().toLowerCase() === n; }) || null);
  }
  var chave = function (ic) { return ic === 'lua' ? 'sol' : ic; };
  function hoje(nome, data) {
    if (!S.pronto) return null;
    var l = local(nome); if (!l) return null;
    try {
      var d = g.WeathercastCalc.climaDoLocal(obj(l), data || new Date());
      return { chave: chave(d.condicao.icon), icon: d.condicao.icon, nome: d.condicao.nome, temp: d.temp };
    } catch (e) { console.warn('[clima_local] clima do local:', e); return null; }
  }
  var cacheFreq = {};
  // Quantas vezes cada condição sai em cada estação (amostra de `dias` dias; eventos forçados de hoje quase não pesam)
  function frequencias(nome, o) {
    if (!S.pronto) return null;
    var l = local(nome); if (!l) return null;
    var dias = (o && o.dias) || 91, k = l.id + '|' + dias;
    if (cacheFreq[k]) return cacheFreq[k];
    var out = {}, base = Date.UTC(2031, 0, 1), ob = obj(l);
    EST.forEach(function (e) {
      var cont = {};
      for (var i = 0; i < dias; i++) {
        try { var c = chave(g.WeathercastCalc.climaDoLocal(ob, new Date(base + i * 86400000), e).condicao.icon); cont[c] = (cont[c] || 0) + 1; } catch (er) {}
      }
      Object.keys(cont).forEach(function (c) { cont[c] = cont[c] / dias; });
      out[e] = cont;
    });
    return (cacheFreq[k] = out);
  }
  g.ClimaLocal = { carregar: carregar, hoje: hoje, frequencias: frequencias, local: local, obj: obj, ESTACOES: EST, get pronto() { return S.pronto; }, get estacao() { return S.est; } };
})(typeof window !== 'undefined' ? window : globalThis);
