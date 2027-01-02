/* locais.js — Cadastro ÚNICO de locais de Nendo (data/locais.json no repositório de dados).
   Mapa, Weather Cast, rolador, National Dex e NPCs leem a MESMA lista; qualquer página cria/edita o mesmo registro.
   Uso:  <script src="/admin-player.js"></script>  (para gravar)   <script src="/lib/mapa_coord.js"></script> <script src="/locais.js"></script>
     await KPLocais.carregar()          -> lista de locais (cache na página; {fresh:true} relê do servidor)
     KPLocais.achar('Krakatoa Vulkan')  -> local pelo nome, apelido ou id (ignora acento, espaço e maiúscula)
     KPLocais.semPin()                  -> locais sem pin no mapa (mostrar o aviso "Pin não colocado no mapa")
     KPLocais.editor(local|null, { onSalvo, onColocar })  -> painel de criar/editar (staff)
     KPLocais.painel({ filtro:'sempin', onColocar })      -> painel com todos os locais, busca e avisos (staff)
     KPLocais.salvar(local|[locais]), KPLocais.apagar(id) -> gravam pelo servidor com o nome+senha do player
   Campos de cada local: id, nome, sigla, apelidos[], tipo (id de map_tipos), pai (id), x/y (% do mapa atual; null = sem pin),
     clima{weathercast,camada,altitude,zona}, rolador{ativo,grupo}, npc{emoji,cor}, origem.
   A ficha rica do pin (fotos, descrição) continua em map_local_fichas, e o conteúdo do Atlas (núcleo, estações, pontos) em
   data/mapa/atlas.json (api/_atlas.js, pokenav_ficha.js), ligados pelo mesmo id. */
(function () {
  if (window.KPLocais) return;
  var DB_RAW = 'https://raw.githubusercontent.com/alphx-r/kpfichas_db/main/';
  var API = '/api/ficha-salvar';
  var SU = 'https://ucbkodkjlbatttiuqjtv.supabase.co';
  var SK = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVjYmtvZGtqbGJhdHR0aXVxanR2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc3NjExODcsImV4cCI6MjA5MzMzNzE4N30.a65MSk7m4DvgTw2pHXhaqMOOEpjTB_wPsXJUfvOGiG4';
  var DX = 'https://vnccljhhexlsthjaaorr.supabase.co';
  var DK = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZuY2NsamhoZXhsc3RoamFhb3JyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODUyOTI5NjEsImV4cCI6MjEwMDg2ODk2MX0.XtKUKNMq7MG_NAQo74nbIsvJCKFE-qhH4_AxULF7M1k';
  var TIPOS_PADRAO = [{ id: 'cidade', label: 'Cidade' }, { id: 'rota', label: 'Rota' }, { id: 'natureza', label: 'Natureza' }, { id: 'caverna', label: 'Caverna' }, { id: 'construcao', label: 'Construção' }];
  var GRUPOS = ['Cidades e vilas', 'Cavernas e minas', 'Natureza', 'Ilhas', 'Rotas', 'Outros'];
  var ZONAS = ['', 'Tropical', 'Temperada', 'Fria', 'Polar', 'Desértica', 'Oceânica', 'Vulcânica'];

  var nrm = function (s) { return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var temPin = function (l) { return !!l && typeof l.x === 'number' && typeof l.y === 'number' && isFinite(l.x) && isFinite(l.y); };

  var DOC = null, carregando = null, ouvintes = [], TIPOS = null;
  function emitir() { ouvintes.forEach(function (f) { try { f(lista()); } catch (e) { console.warn(e); } }); }
  function lista() { return (DOC && DOC.locais) || []; }
  function aplicar(doc) {
    if (!doc || !Array.isArray(doc.locais)) return;
    KPMapaCoord.locais(doc);   // arquivo ainda na imagem antiga do mapa (reserva pelo raw)
    doc.locais.forEach(function (l) { l.x = l.x == null ? null : +l.x; l.y = l.y == null ? null : +l.y; l.clima = l.clima || {}; l.rolador = l.rolador || {}; l.npc = l.npc || {}; l.apelidos = l.apelidos || []; });
    DOC = doc; emitir();
  }
  function carregar(o) {
    o = o || {};
    if (DOC && !o.fresh) return Promise.resolve(lista());
    if (carregando && !o.fresh) return carregando;
    // a API lê direto do GitHub (sempre a versão mais nova); o raw fica de reserva
    carregando = fetch(API + '?locais=1', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .catch(function () { return fetch(DB_RAW + 'data/locais.json?v=' + Math.floor(Date.now() / 60000)).then(function (r) { return r.ok ? r.json() : null; }); })
      .then(function (d) { aplicar(d || { versao: 1, locais: [] }); return lista(); })
      .catch(function (e) { console.warn('[locais] não carregou:', e); DOC = DOC || { versao: 1, locais: [] }; return lista(); });
    return carregando;
  }
  function porId(id) { return lista().find(function (l) { return l.id === id; }) || null; }
  function achar(nome) {
    var n = nrm(nome); if (!n) return null;
    var L = lista();
    return L.find(function (l) { return l.id === nome; }) || L.find(function (l) { return nrm(l.nome) === n; }) ||
      L.find(function (l) { return (l.apelidos || []).some(function (a) { return nrm(a) === n; }); }) || L.find(function (l) { return nrm(l.id) === n; }) || null;
  }
  function semPin() { return lista().filter(function (l) { return !temPin(l); }); }
  function novoId(nome) {
    var b = nrm(nome).slice(0, 50) || 'local', id = b, i = 2;
    while (porId(id)) id = b + i++;
    return id;
  }
  function siglaDe(nome) {
    var p = String(nome || '').trim().split(/\s+/).filter(Boolean);
    if (/^rota$/i.test(p[0]) && p[1]) return 'R' + p[1];
    if (p.length === 2) return (p[0].slice(0, 2) + p[1][0]).toUpperCase();
    return (p.length === 1 ? p[0].slice(0, 3) : p.map(function (w) { return w[0]; }).join('').slice(0, 4)).toUpperCase();
  }
  function grupoDe(l) {
    if (l.rolador && l.rolador.grupo) return l.rolador.grupo;
    if (/^Rota \d+$/i.test(l.nome)) return 'Rotas';
    return 'Outros';
  }

  // ── gravar (servidor confere nome+senha do player e o papel no site) ──
  function post(body, msg) {
    if (!window.KPAdm || !KPAdm.cred) return Promise.reject(new Error('Faça login como administração para editar locais.'));
    return KPAdm.cred(msg || 'Confirme a senha do seu player para salvar os locais.').then(function (c) {
      if (!c) throw new Error('Cancelado.');
      body.adm_nome = c.n; body.adm_senha = c.s; body.mapa = KPMapaCoord.ATUAL;
      return fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) { if (r.status === 401 || r.status === 403) KPAdm.credLimpar(); throw new Error(j.error || 'Erro ' + r.status); }
          aplicar(j); return j;
        });
      });
    });
  }
  function salvar(l) { return post(Array.isArray(l) ? { action: 'locais_salvar', locais: l } : { action: 'locais_salvar', local: l }); }
  function apagar(id) { return post({ action: 'locais_apagar', id: id }); }
  // posição de pins (mapa): manda só x/y, mantendo o resto do registro
  function salvarPosicoes(arr) {
    var L = arr.map(function (p) { var l = porId(p.id); return l ? Object.assign({}, l, { x: p.x, y: p.y }) : null; }).filter(Boolean);
    return L.length ? salvar(L) : Promise.resolve(null);
  }

  // ── tipos de local (map_tipos do mapa; sem rede, os 5 padrão) ──
  function tipos() {
    if (TIPOS) return Promise.resolve(TIPOS);
    return fetch(SU + '/rest/v1/map_tipos?select=*&order=ordem.asc', { headers: { apikey: SK, Authorization: 'Bearer ' + SK } })
      .then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; })
      .then(function (rows) { TIPOS = (rows || []).length ? rows.map(function (t) { return { id: t.id, label: t.label || t.id, emoji: t.emoji || '' }; }) : TIPOS_PADRAO; return TIPOS; });
  }
  function tipoLabel(id) { var t = (TIPOS || TIPOS_PADRAO).find(function (x) { return x.id === id; }); return t ? t.label : (id || 'Sem tipo'); }

  // ── interface (painéis próprios; usam as cores do site quando existem) ──
  var CSS = '.kpl-ov{position:fixed;inset:0;background:rgba(10,20,35,.55);z-index:5000;display:flex;align-items:center;justify-content:center;padding:16px;font-family:var(--font-body,Nunito,system-ui,sans-serif)}' +
    '.kpl-box{background:var(--surface,#fff);color:var(--text,#1a1f2e);border-radius:16px;width:min(640px,100%);max-height:92vh;overflow:auto;box-shadow:0 20px 60px rgba(0,0,0,.35)}' +
    '.kpl-hd{display:flex;align-items:center;gap:10px;padding:16px 20px;border-bottom:1px solid var(--border,#dde3ee);position:sticky;top:0;background:inherit;z-index:1}' +
    '.kpl-hd h3{margin:0;font-family:var(--font-title,Cinzel,serif);color:var(--brand,#1a3a5c);font-size:17px;flex:1}' +
    '.kpl-x{border:none;background:none;font-size:22px;cursor:pointer;color:var(--muted,#6b7a99)}' +
    '.kpl-bd{padding:16px 20px}.kpl-g{display:grid;grid-template-columns:1fr 1fr;gap:10px 12px}.kpl-g .s2{grid-column:1/-1}' +
    '.kpl-f label{display:block;font-size:11px;font-weight:800;color:var(--muted,#6b7a99);margin-bottom:3px;text-transform:uppercase;letter-spacing:.3px}' +
    '.kpl-f input,.kpl-f select{width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid var(--border,#dde3ee);border-radius:8px;font:inherit;font-size:14px;background:var(--surface,#fff);color:inherit}' +
    '.kpl-f label.kpl-ck{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;text-transform:none;letter-spacing:0;color:inherit;margin:0}.kpl-ck input{width:auto}.kpl-f input[type=color]{height:38px;padding:3px}' +
    '.kpl-sec{margin:16px 0 6px;font-family:var(--font-title,Cinzel,serif);font-size:12px;color:var(--brand,#1a3a5c);letter-spacing:.6px}' +
    '.kpl-warn{display:flex;align-items:center;gap:10px;background:#fff6e6;border:1px solid #f3d9a6;color:#8a5a00;border-radius:10px;padding:9px 12px;font-size:13px;font-weight:700;margin-bottom:12px}' +
    '.kpl-warn button{margin-left:auto}' +
    '.kpl-ft{display:flex;gap:8px;justify-content:flex-end;padding:12px 20px;border-top:1px solid var(--border,#dde3ee);position:sticky;bottom:0;background:inherit}' +
    '.kpl-btn{padding:8px 14px;border-radius:9px;border:1.5px solid var(--border,#dde3ee);background:var(--surface,#fff);color:var(--brand,#1a3a5c);font:inherit;font-weight:800;font-size:13px;cursor:pointer}' +
    '.kpl-btn.pri{background:var(--accent,#e8a020);border-color:var(--accent,#e8a020);color:#fff}.kpl-btn.del{color:#c0392b}.kpl-btn:disabled{opacity:.6;cursor:default}' +
    '.kpl-msg{font-size:13px;font-weight:700;margin-right:auto;align-self:center}' +
    '.kpl-row{display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;padding:9px 4px;border-top:1px solid #f0f3f8;cursor:pointer}.kpl-row:hover{background:#f7f9fc}' +
    '.kpl-row b{font-size:14px}.kpl-row small{display:block;color:var(--muted,#6b7a99);font-size:12px}' +
    '.kpl-tag{font-size:10px;font-weight:800;padding:2px 7px;border-radius:6px;margin-left:6px;background:#eef2f8;color:#4a5a78}.kpl-tag.w{background:#fff1d6;color:#8a5a00}' +
    '.kpl-tabs{display:flex;gap:6px;margin:0 0 10px}.kpl-tabs button{padding:6px 11px;border-radius:8px;border:1px solid var(--border,#dde3ee);background:none;font:inherit;font-size:12px;font-weight:800;color:var(--muted,#6b7a99);cursor:pointer}.kpl-tabs button.on{background:var(--brand,#1a3a5c);color:#fff;border-color:var(--brand,#1a3a5c)}' +
    '@media(max-width:560px){.kpl-g{grid-template-columns:1fr}}';
  function css() { if (document.getElementById('kpl-css')) return; var s = document.createElement('style'); s.id = 'kpl-css'; s.textContent = CSS; document.head.appendChild(s); }
  function modal(html) {
    css();
    var ov = document.createElement('div'); ov.className = 'kpl-ov'; ov.innerHTML = '<div class="kpl-box">' + html + '</div>';
    ov.addEventListener('mousedown', function (e) { if (e.target === ov) ov.remove(); });
    ov.querySelectorAll('[data-x]').forEach(function (b) { b.onclick = function () { ov.remove(); }; });
    document.body.appendChild(ov);
    return ov;
  }
  function opt(v, txt, sel) { return '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + '>' + esc(txt) + '</option>'; }

  function editor(local, o) {
    o = o || {};
    var novo = !local || !local.id || !porId(local.id);
    var l = JSON.parse(JSON.stringify(local || {}));
    l.clima = l.clima || {}; l.rolador = l.rolador || {}; l.npc = l.npc || {};
    return Promise.all([carregar(), tipos()]).then(function () {
      var pais = lista().filter(function (x) { return x.id !== l.id; });
      var aviso = !novo && !temPin(l)
        ? '<div class="kpl-warn">📍 Pin não colocado no mapa' + (o.onColocar || o.linkMapa !== false ? '<button class="kpl-btn" data-colocar>Colocar no mapa</button>' : '') + '</div>' : '';
      var ov = modal(
        '<div class="kpl-hd"><h3>' + (novo ? 'Novo local' : 'Editar local') + '</h3><button class="kpl-x" data-x>×</button></div>' +
        '<div class="kpl-bd kpl-f">' + aviso +
        '<div class="kpl-g">' +
        '<div class="s2"><label>Nome</label><input data-k="nome" value="' + esc(l.nome || '') + '" placeholder="Ex.: Ambrosia Academy"></div>' +
        '<div><label>Sigla (Weather Cast)</label><input data-k="sigla" maxlength="5" value="' + esc(l.sigla || '') + '" placeholder="automática"></div>' +
        '<div><label>Tipo</label><select data-k="tipo">' + opt('', '— sem tipo —') + (l.tipo && !(TIPOS || TIPOS_PADRAO).some(function (t) { return t.id === l.tipo; }) ? opt(l.tipo, l.tipo, true) : '') + (TIPOS || TIPOS_PADRAO).map(function (t) { return opt(t.id, (t.emoji ? t.emoji + ' ' : '') + t.label, t.id === l.tipo); }).join('') + '</select></div>' +
        '<div><label>Fica dentro de</label><select data-k="pai">' + opt('', '— nenhum —') + pais.map(function (p) { return opt(p.id, p.nome, p.id === l.pai); }).join('') + '</select></div>' +
        '<div><label>Outros nomes (separe por vírgula)</label><input data-k="apelidos" value="' + esc((l.apelidos || []).join(', ')) + '"></div>' +
        '</div>' +
        // pin já colocado: posição exata em % da imagem do mapa (o mesmo que arrastar o pin)
        (temPin(l) ? '<div class="kpl-sec">POSIÇÃO DO PIN NO MAPA</div><div class="kpl-g">' +
        '<div><label>X (% da largura)</label><input data-k="x" inputmode="decimal" value="' + esc(String(l.x).replace('.', ',')) + '"></div>' +
        '<div><label>Y (% da altura)</label><input data-k="y" inputmode="decimal" value="' + esc(String(l.y).replace('.', ',')) + '"></div></div>' : '') +
        '<div class="kpl-sec">CLIMA</div><div class="kpl-g">' +
        '<label class="kpl-ck s2"><input type="checkbox" data-k="wc"' + (l.clima.weathercast !== false ? ' checked' : '') + '> Aparece no Weather Cast</label>' +
        '<div><label>Camada</label><select data-k="camada">' + opt('superficie', 'Superfície', l.clima.camada !== 'subterraneo') + opt('subterraneo', 'Subterrânea (caverna)', l.clima.camada === 'subterraneo') + '</select></div>' +
        '<div><label>Altitude (m)</label><input data-k="altitude" type="number" onwheel="this.blur()" value="' + esc(l.clima.altitude == null ? '' : l.clima.altitude) + '" placeholder="vem do mapa"></div>' +
        '<div class="s2"><label>Zona fixa (só vale fora das zonas desenhadas no mapa)</label><select data-k="zona">' + ZONAS.map(function (z) { return opt(z, z || '— usar o mapa —', z === (l.clima.zona || '')); }).join('') + '</select></div>' +
        '</div>' +
        '<div class="kpl-sec">ROLADOR E NPCS</div><div class="kpl-g">' +
        '<label class="kpl-ck"><input type="checkbox" data-k="rol"' + (l.rolador.ativo !== false ? ' checked' : '') + '> Aparece no rolador</label>' +
        '<div><label>Grupo no rolador</label><select data-k="grupo">' + opt('', 'Automático') + GRUPOS.map(function (g) { return opt(g, g, g === l.rolador.grupo); }).join('') + '</select></div>' +
        '<div><label>Emoji (NPCs)</label><input data-k="emoji" maxlength="8" value="' + esc(l.npc.emoji || '') + '"></div>' +
        '<div><label>Cor (NPCs)</label><input data-k="cor" type="color" value="' + esc(l.npc.cor || '#4caf50') + '"></div>' +
        '</div></div>' +
        '<div class="kpl-ft"><span class="kpl-msg"></span>' + (!novo ? '<button class="kpl-btn del" data-apagar>Apagar</button>' : '') +
        '<button class="kpl-btn" data-x>Cancelar</button><button class="kpl-btn pri" data-salvar>Salvar</button></div>');
      var q = function (k) { return ov.querySelector('[data-k="' + k + '"]'); }, msg = ov.querySelector('.kpl-msg');
      var colocar = ov.querySelector('[data-colocar]');
      if (colocar) colocar.onclick = function () { ov.remove(); if (o.onColocar) o.onColocar(porId(l.id) || l); else location.href = '/mapa?colocar=' + encodeURIComponent(l.id); };
      ov.querySelector('[data-salvar]').onclick = function () {
        var nome = q('nome').value.trim(); if (!nome) { msg.textContent = 'Dê um nome ao local.'; msg.style.color = '#c0392b'; return; }
        var outro = achar(nome); if (outro && outro.id !== l.id) { msg.textContent = 'Já existe: ' + outro.nome + '.'; msg.style.color = '#c0392b'; return; }
        var alt = q('altitude').value, px = temPin(l) ? [q('x'), q('y')].map(function (c) { return c.value.trim() === '' ? NaN : Number(c.value.trim().replace(',', '.')); }) : [null, null];
        if (temPin(l) && !px.every(function (v) { return v >= 0 && v <= 100; })) { msg.textContent = 'A posição do pin precisa ser de 0 a 100, como 44,56.'; msg.style.color = '#c0392b'; return; }
        var reg = Object.assign({}, l, {
          id: l.id || novoId(nome), nome: nome, sigla: (q('sigla').value.trim() || siglaDe(nome)).toUpperCase(), tipo: q('tipo').value, pai: q('pai').value,
          apelidos: q('apelidos').value.split(',').map(function (s) { return s.trim(); }).filter(Boolean),
          x: px[0], y: px[1],
          clima: { weathercast: q('wc').checked, camada: q('camada').value, altitude: alt === '' ? null : +alt, zona: q('zona').value },
          rolador: { ativo: q('rol').checked, grupo: q('grupo').value },
          npc: { emoji: q('emoji').value.trim(), cor: q('emoji').value.trim() || l.npc.cor ? q('cor').value : '' },
          origem: l.origem || o.origem || ''
        });
        var b = this; b.disabled = true; msg.textContent = 'Salvando…'; msg.style.color = '';
        salvar(reg).then(function () {
          ov.remove(); var s = porId(reg.id) || reg;
          if (o.onSalvo) o.onSalvo(s, novo);
          if (novo && !temPin(s)) aviso_(s, o);
        }).catch(function (e) { b.disabled = false; msg.textContent = e.message; msg.style.color = '#c0392b'; });
      };
      var del = ov.querySelector('[data-apagar]');
      if (del) del.onclick = function () {
        if (del.dataset.ok !== '1') { del.dataset.ok = '1'; del.textContent = 'Confirmar: apagar ' + l.nome; return; }
        del.disabled = true; msg.textContent = 'Apagando…';
        apagar(l.id).then(function () { ov.remove(); if (o.onApagado) o.onApagado(l); }).catch(function (e) { del.disabled = false; msg.textContent = e.message; msg.style.color = '#c0392b'; });
      };
      setTimeout(function () { q('nome').focus(); }, 30);
      return ov;
    });
  }
  // depois de criar fora do mapa: lembra que o pin ainda falta
  function aviso_(l, o) {
    css();
    var t = document.createElement('div');
    t.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:5100;max-width:92vw';
    t.innerHTML = '<div class="kpl-warn" style="box-shadow:0 8px 24px rgba(0,0,0,.2);margin:0">📍 "' + esc(l.nome) + '" foi criado, mas o pin ainda não foi colocado no mapa.<button class="kpl-btn">Colocar agora</button><button class="kpl-x" style="font-size:18px">×</button></div>';
    t.querySelector('.kpl-btn').onclick = function () { t.remove(); if (o.onColocar) o.onColocar(l); else location.href = '/mapa?colocar=' + encodeURIComponent(l.id); };
    t.querySelector('.kpl-x').onclick = function () { t.remove(); };
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 12000);
  }

  function painel(o) {
    o = o || {};
    return Promise.all([carregar(), tipos()]).then(function () {
      var filtro = o.filtro || 'todos', busca = '';
      var ehAdm = !!(window.KPAdm && KPAdm.papel && ['chefe', 'admin'].indexOf(KPAdm.papel()) >= 0);
      var ov = modal('<div class="kpl-hd"><h3>Locais de Nendo</h3><button class="kpl-btn pri" data-novo>+ Novo local</button><button class="kpl-x" data-x>×</button></div>' +
        '<div class="kpl-bd kpl-f"><input data-busca placeholder="Buscar local…" style="margin-bottom:10px"><div class="kpl-tabs"></div><div data-lista></div></div>' +
        (ehAdm ? '<div class="kpl-ft"><span class="kpl-msg" style="font-weight:600;color:var(--muted,#6b7a99)">Primeira vez? Junte os cadastros antigos aqui.</span><button class="kpl-btn" data-importar>Importar cadastros antigos</button></div>' : ''));
      function desenhar() {
        var L = lista(), sp = semPin();
        ov.querySelector('.kpl-tabs').innerHTML = [['todos', 'Todos (' + L.length + ')'], ['sempin', '📍 Sem pin (' + sp.length + ')']]
          .map(function (t) { return '<button data-f="' + t[0] + '" class="' + (t[0] === filtro ? 'on' : '') + '">' + t[1] + '</button>'; }).join('');
        ov.querySelectorAll('[data-f]').forEach(function (b) { b.onclick = function () { filtro = b.dataset.f; desenhar(); }; });
        var n = nrm(busca);
        var R = (filtro === 'sempin' ? sp : L).filter(function (l) { return !n || nrm(l.nome).indexOf(n) >= 0 || (l.apelidos || []).some(function (a) { return nrm(a).indexOf(n) >= 0; }); });
        ov.querySelector('[data-lista]').innerHTML = R.length ? R.map(function (l) {
          var pai = l.pai && porId(l.pai);
          return '<div class="kpl-row" data-id="' + esc(l.id) + '"><div><b>' + esc(l.nome) + '</b>' + (l.sigla ? '<span class="kpl-tag">' + esc(l.sigla) + '</span>' : '') +
            (!temPin(l) ? '<span class="kpl-tag w">Pin não colocado no mapa</span>' : '') +
            '<small>' + esc(tipoLabel(l.tipo)) + (pai ? ' · dentro de ' + esc(pai.nome) : '') + (l.clima.weathercast === false ? ' · fora do Weather Cast' : '') + (l.rolador.ativo === false ? ' · fora do rolador' : '') + '</small></div>' +
            (!temPin(l) && o.onColocar ? '<button class="kpl-btn" data-colocar="' + esc(l.id) + '">Colocar no mapa</button>' : '<span style="color:var(--muted,#6b7a99)">›</span>') + '</div>';
        }).join('') : '<p style="color:var(--muted,#6b7a99);padding:12px 4px">' + (L.length ? 'Nada encontrado.' : 'O cadastro ainda está vazio.' + (ehAdm ? ' Use "Importar cadastros antigos" para começar.' : '')) + '</p>';
        ov.querySelectorAll('.kpl-row').forEach(function (r) {
          r.onclick = function (e) {
            var c = e.target.closest('[data-colocar]');
            if (c) { ov.remove(); o.onColocar(porId(c.dataset.colocar)); return; }
            editor(porId(r.dataset.id), Object.assign({}, o, { onSalvo: function (s, nv) { desenhar(); if (o.onSalvo) o.onSalvo(s, nv); }, onApagado: function (x) { desenhar(); if (o.onApagado) o.onApagado(x); } }));
          };
        });
      }
      ov.querySelector('[data-busca]').oninput = function () { busca = this.value; desenhar(); };
      ov.querySelector('[data-novo]').onclick = function () { editor(null, Object.assign({}, o, { onSalvo: function (s, nv) { desenhar(); if (o.onSalvo) o.onSalvo(s, nv); } })); };
      var imp = ov.querySelector('[data-importar]');
      if (imp) imp.onclick = function () { ov.remove(); importar(o); };
      desenhar();
      return ov;
    });
  }

  // ── importação única: junta os cadastros antigos pelo nome e mostra o resultado antes de gravar ──
  // Decisões do Lucas (19/12/2026): Ambrosia Academy fica (ganha pin depois), Alantis City deixa de existir, o nome certo é "Krakatoa Vulcan".
  var IMP_RENOMEAR = { krakatoavulkan: 'Krakatoa Vulcan' };
  var IMP_FORA = { alantiscity: true };
  var IMP_GRUPOS = {
    'Cidades e vilas': ['Koen City', 'Koen City Docks', 'Ambrosia Academy', 'Wiltshire Town', 'Neo Techland', 'Kraka Town', 'Coven Town', 'Yukon City', 'Laceon Town', 'Flowrest City', 'Luxor Village', 'Briarcliff Mansion'],
    'Cavernas e minas': ['Duststone Mines', 'Rush Cave', 'Magmatic Cave'],
    'Natureza': ['Temperature Forest', 'Brutal Jungle', 'Soul Forest', 'Eternal Swamp', 'Shallow Valley', 'Twinlake', 'Bittersweet River', 'Krakatoa Vulcan', 'Aurora Beach'],
    'Ilhas': ['Trulyce Isle', 'Hartford Island']
  };
  function getJ(url, h) { return fetch(url, { headers: h }).then(function (r) { if (!r.ok) throw new Error(url.split('/rest/v1/')[1] || url); return r.json(); }); }
  function importar(o) {
    o = o || {};
    var ov = modal('<div class="kpl-hd"><h3>Importar cadastros antigos</h3><button class="kpl-x" data-x>×</button></div><div class="kpl-bd" data-c>Lendo mapa, Weather Cast, rolador e NPCs…</div>' +
      '<div class="kpl-ft"><span class="kpl-msg"></span><button class="kpl-btn" data-x>Cancelar</button><button class="kpl-btn pri" data-gravar disabled>Gravar cadastro</button></div>');
    var H = { apikey: SK, Authorization: 'Bearer ' + SK }, HD = { apikey: DK, Authorization: 'Bearer ' + DK };
    var tol = function (p, nome, avisos) { return p.catch(function (e) { avisos.push('Não consegui ler ' + nome + ' (' + e.message + ').'); return null; }); };
    var avisos = [];
    Promise.all([
      tol(getJ(SU + '/rest/v1/map_locais?select=*', H), 'os locais do mapa', avisos),
      tol(getJ(SU + '/rest/v1/map_locais_custom?select=*', H), 'os ajustes do mapa', avisos),
      tol(getJ(DX + '/rest/v1/locais?select=*', HD), 'os locais do Weather Cast', avisos),
      tol(getJ(SU + '/rest/v1/locais_encontro?select=*&order=ordem.asc', H), 'os locais do rolador', avisos),
      tol(getJ(SU + '/rest/v1/npc_cidades?select=*', H), 'as cidades dos NPCs', avisos),
      tol(fetch(DB_RAW + 'pokemon.json?v=' + Math.floor(Date.now() / 60000)).then(function (r) { return r.ok ? r.json() : null; }), 'o pokemon.json', avisos),
      tol(fetch(API + '?mapa=1', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }), 'a rede do mapa', avisos)
    ]).then(function (R) {
      var mapa = R[0] || [], custom = R[1] || [], wc = R[2] || [], enc = R[3] || [], npc = R[4] || [], pk = R[5], rede = (R[6] && R[6].rede) || {};
      var M = {}, ordem = [];
      var chave = function (nome) { return nrm(IMP_RENOMEAR[nrm(nome)] || nome); };
      var pega = function (nome) {
        var k = chave(nome); if (!k || IMP_FORA[k]) return null;
        if (!M[k]) { M[k] = { nome: IMP_RENOMEAR[nrm(nome)] || String(nome).trim(), apelidos: [], fontes: {}, clima: {}, rolador: { ativo: false }, npc: {} }; ordem.push(k); }
        if (IMP_RENOMEAR[nrm(nome)] && M[k].apelidos.indexOf(String(nome).trim()) < 0 && String(nome).trim() !== M[k].nome) M[k].apelidos.push(String(nome).trim());
        return M[k];
      };
      // o mapa lê só map_locais (map_locais_custom não é usado lá): todo local ativo do mapa entra
      mapa.forEach(function (m) {
        if (m.excluido) return;
        var l = pega(m.nome); if (!l) return;
        l.id = m.local_id; l.tipo = m.tipo || ''; l.fontes.mapa = 1;
        var x = m.x, y = m.y;
        if (Number.isFinite(parseFloat(x)) && Number.isFinite(parseFloat(y))) { l.x = KPMapaCoord.x(parseFloat(x), 1); l.y = KPMapaCoord.y(parseFloat(y), 1); }
        var lc = (rede.lugares_clima || {})[m.local_id]; if (lc) { if (lc.camada) l.clima.camada = lc.camada; if (lc.altitude != null) l.clima.altitude = lc.altitude; }
      });
      wc.forEach(function (w) {
        var l = pega(w.nome); if (!l) return;
        l.fontes.wc = 1; if (w.sigla) l.sigla = w.sigla; if (w.zona_climatica) l.clima.zona = w.zona_climatica;
      });
      enc.forEach(function (e) { var l = pega(e.nome); if (l) { l.fontes.rolador = 1; l.rolador.ativo = true; } });
      var pkList = Array.isArray(pk) ? pk : (pk ? Object.values(pk) : []);
      pkList.forEach(function (p) {
        var add = function (arr) { (arr || []).forEach(function (e) { var l = e && e.local && pega(e.local); if (l) { l.fontes.rolador = 1; l.rolador.ativo = true; } }); };
        add(p && p.encontros_local); ((p && p.formas_alt) || []).forEach(function (f) { add(f && f.encontros_local); });
      });
      npc.forEach(function (c) { var l = pega(c.nome); if (l) { l.fontes.npc = 1; l.npc = { emoji: c.emoji || '', cor: c.cor || '' }; } });
      // monta os registros finais
      var usados = {};
      var out = ordem.map(function (k) {
        var l = M[k], id = l.id || nrm(l.nome).slice(0, 50) || 'local';
        while (usados[id]) id += '2'; usados[id] = 1;
        var grupo = ''; Object.keys(IMP_GRUPOS).forEach(function (g) { if (IMP_GRUPOS[g].some(function (n) { return nrm(n) === k; })) grupo = g; });
        if (!grupo && /^Rota \d+$/i.test(l.nome)) grupo = 'Rotas';
        var tipo = l.tipo || (/^Rota \d+$/i.test(l.nome) ? 'rota' : '');
        return {
          id: id, nome: l.nome, sigla: l.sigla || siglaDe(l.nome), apelidos: l.apelidos, tipo: tipo, pai: '',
          x: l.x == null ? null : l.x, y: l.y == null ? null : l.y,
          clima: { weathercast: !!(l.fontes.wc || l.fontes.mapa), camada: l.clima.camada || 'superficie', altitude: l.clima.altitude == null ? null : l.clima.altitude, zona: l.clima.zona || '' },
          rolador: { ativo: !!l.rolador.ativo, grupo: grupo }, npc: l.npc,
          origem: Object.keys(l.fontes).join('+'), _fontes: l.fontes
        };
      }).sort(function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); });
      var NOMES = { mapa: 'Mapa', wc: 'Weather Cast', rolador: 'Rolador', npc: 'NPCs' };
      var sp = out.filter(function (l) { return l.x == null; }).length;
      ov.querySelector('[data-c]').innerHTML =
        (avisos.length ? '<div class="kpl-warn" style="display:block">' + avisos.map(esc).join('<br>') + '</div>' : '') +
        '<p style="margin:0 0 10px;font-size:14px"><b>' + out.length + ' locais</b> depois de juntar pelo nome. ' + sp + ' ficam com o aviso "Pin não colocado no mapa". ' +
        'Alantis City ficou de fora e "Krakatoa Vulkan" virou "Krakatoa Vulcan". Confira antes de gravar; depois dá para editar cada um.</p>' +
        out.map(function (l) {
          return '<div class="kpl-row" style="cursor:default"><div><b>' + esc(l.nome) + '</b><span class="kpl-tag">' + esc(l.sigla) + '</span>' + (l.x == null ? '<span class="kpl-tag w">sem pin</span>' : '') +
            '<small>' + Object.keys(l._fontes).map(function (f) { return NOMES[f]; }).join(' · ') + (l.apelidos.length ? ' · também: ' + esc(l.apelidos.join(', ')) : '') + '</small></div><span></span></div>';
        }).join('');
      var g = ov.querySelector('[data-gravar]'), msg = ov.querySelector('.kpl-msg');
      if (lista().length) { msg.textContent = 'Atenção: já existem ' + lista().length + ' locais no cadastro; gravar substitui a lista.'; msg.style.color = '#8a5a00'; }
      g.disabled = !out.length;
      g.onclick = function () {
        g.disabled = true; msg.textContent = 'Gravando…'; msg.style.color = '';
        post({ action: 'locais_importar', locais: out.map(function (l) { var c = Object.assign({}, l); delete c._fontes; return c; }) }, 'Confirme a senha do seu player para gravar o cadastro de locais.')
          .then(function () { ov.remove(); if (o.onImportado) o.onImportado(lista()); painel(o); })
          .catch(function (e) { g.disabled = false; msg.textContent = e.message; msg.style.color = '#c0392b'; });
      };
    });
  }

  window.KPLocais = {
    carregar: carregar, lista: lista, porId: porId, achar: achar, semPin: semPin, temPin: temPin, nrm: nrm, siglaDe: siglaDe, grupoDe: grupoDe,
    novoId: novoId, tipos: tipos, tipoLabel: tipoLabel, salvar: salvar, salvarPosicoes: salvarPosicoes, apagar: apagar,
    editor: editor, painel: painel, importar: importar,
    onChange: function (f) { ouvintes.push(f); }
  };
})();
