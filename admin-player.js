/* admin-player.js — acesso por PLAYER (Chefe / ADM / MOD por site) + switch ao lado do nome do player.
   Uso (em TODO html, no <head>):  <script src="/admin-player.js"></script>
   Opcional: data-site="eventos" para forçar o nome do site (senão sai do caminho da URL).
   A lista vem de config.kp_staff (projeto do index):
     { "chefe":"ricky", "admins":["jef","lucas"], "mods":{ "eventos":[], "stores":[] } }
   IMPORTANTE: isto só controla a INTERFACE. Quem protege os dados é o servidor (token do player). */
(function () {
  if (window.KPAdm) return;
  var SU = 'https://ucbkodkjlbatttiuqjtv.supabase.co', SKEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVjYmtvZGtqbGJhdHR0aXVxanR2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc3NjExODcsImV4cCI6MjA5MzMzNzE4N30.a65MSk7m4DvgTw2pHXhaqMOOEpjTB_wPsXJUfvOGiG4';
  var KS = 'kp_ficha_sessao', KP = 'kp_preview', KC = 'kp_staff_cache', KT = 'kp_staff_ts', KJ = 'player_session', TTL = 600000;
  /* lê/grava nos DOIS storages: sessionStorage (esta aba) e localStorage (vale para as outras abas e visitas).
     rd(k, true) = a aba tem prioridade; rd(k) = o localStorage tem prioridade. A senha (kp_adm_cred) fica só na aba, de propósito. */
  function rd(k, sf) { var f = [function () { return sessionStorage.getItem(k); }, function () { return localStorage.getItem(k); }]; if (!sf) f.reverse(); for (var i = 0; i < f.length; i++) { try { var v = f[i](); if (v != null) return v; } catch (e) {} } return null; }
  function wr(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} try { localStorage.setItem(k, v); } catch (e) {} }
  function js(k, sf) { try { return JSON.parse(rd(k, sf)); } catch (e) { return null; } }
  var PADRAO = { chefe: 'ricky', admins: ['jef', 'lucas'], mods: {} };
  var nrm = function (s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '').toLowerCase(); };

  var cs = document.currentScript;
  var SITE = (cs && cs.getAttribute('data-site')) || (function () {
    var p = location.pathname.replace(/\/+$/, '').replace(/\.html$/, '').split('/').pop() || 'index';
    return { pokemart: 'stores' }[p] || p;
  })();

  function lista(a) { return Array.isArray(a) ? a.map(function (x) { return nrm(x && typeof x === 'object' ? x.nome : x); }).filter(Boolean) : []; }
  function norm(v) {
    if (!v || typeof v !== 'object') return null;
    var mods = {}; Object.keys(v.mods || {}).forEach(function (k) { mods[String(k).toLowerCase()] = lista(v.mods[k]); }); if (mods.torneios) { if (!mods.eventos) mods.eventos = mods.torneios; delete mods.torneios; }
    return { chefe: nrm(v.chefe) || PADRAO.chefe, admins: lista(v.admins), mods: mods };
  }
  var staff = norm(js(KC)) || PADRAO;

  function ses() { var s = js(KS); return s && s.token ? s : null; }
  /* o nome vem do Fichário (kp_ficha_sessao) ou, na falta dele, do login do index (player_session) */
  function nome() { var s = js(KS); if (s && s.nome) return s.nome; var j = js(KJ); return j && j.nome ? j.nome : ''; }
  function papel() {
    var n = nrm(nome()); if (!n) return null;
    if (n === staff.chefe) return 'chefe';
    if (staff.admins.indexOf(n) >= 0) return 'admin';
    var m = staff.mods[SITE]; if (m && m.indexOf(n) >= 0) return 'mod';
    return null;
  }
  function modoOn() { return rd(KP, true) !== '1'; }

  var ouvintes = [];
  function emit() { ouvintes.forEach(function (f) { try { f(); } catch (e) {} }); }

  /* ── switch ao lado do nome do player (liga/desliga o modo ADM/MOD); o clique no nome continua com a página ── */
  var busy = false;
  var SEL = '#nav-player-name,#nav-who';
  function pintar() {
    if (busy) return;
    var p = papel(), on = modoOn();
    Array.prototype.forEach.call(document.querySelectorAll(SEL), function (el) {
      var raw = el.textContent, txt = raw.replace(/^(ADM|MOD)\s+/, '').trim();
      /* páginas sem código próprio para o nome (npcdex...): preenche com o player logado */
      if ((!txt || txt === '—') && nome() && el.hasAttribute('data-kp-fill')) txt = nome();
      if (txt && raw !== txt) { busy = true; el.textContent = txt; busy = false; }
      var nx = el.nextElementSibling, sw = nx && nx.classList && nx.classList.contains('kp-sw') ? nx : null;
      var pv = el.previousElementSibling, rl = pv && pv.classList && pv.classList.contains('kp-role') ? pv : null;
      var bd = el.closest ? el.closest('#nav-player-badge') : null;
      if (!p || !txt || txt === '—' || txt === 'Entrar') { if (sw) sw.remove(); if (rl) rl.remove(); if (bd) bd.classList.remove('kp-staff', 'kp-on'); return; }
      if (bd) { bd.classList.add('kp-staff'); bd.classList.toggle('kp-on', on); }
      if (!rl) { rl = document.createElement('span'); rl.className = 'kp-role'; el.parentNode.insertBefore(rl, el); }
      rl.textContent = p === 'mod' ? 'MOD' : 'ADM'; rl.classList.toggle('off', !on);
      if (!sw) {
        sw = document.createElement('button'); sw.type = 'button'; sw.className = 'kp-sw';
        sw.setAttribute('role', 'switch'); sw.innerHTML = '<i></i>';
        sw.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); toggle(); });
        el.parentNode.insertBefore(sw, el.nextSibling);
      }
      var tipo = p === 'mod' ? 'MOD' : 'ADM';
      sw.classList.toggle('on', on); sw.setAttribute('aria-checked', on ? 'true' : 'false');
      sw.setAttribute('aria-label', 'Modo ' + tipo); sw.removeAttribute('title');
    });
    try { popSync(); } catch (e) {}
  }
  function toggle() {
    if (!papel()) return;
    /* eventos/stores já têm togPreview(): ela grava kp_preview e repinta a página */
    if (typeof window.togPreview === 'function') { window.togPreview(); setTimeout(function () { try { var sv = sessionStorage.getItem(KP); if (sv != null) localStorage.setItem(KP, sv); } catch (e) {} pintar(); emit(); }, 260); return; }
    wr(KP, modoOn() ? '1' : '');
    pintar(); emit();
  }


  /* ── senha do player (para ações que gravam no servidor); fica só nesta aba ── */
  var KK = 'kp_adm_cred';
  function el(tag, css, html) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (html != null) e.innerHTML = html; return e; }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var DLG = 'padding:20px;border:1px solid rgba(255,255,255,.18);border-radius:14px;background:var(--bg,#1b1b20);color:var(--text,#fff);max-width:min(92vw,460px);width:100%;font:14px/1.4 system-ui,sans-serif';
  var INP = 'width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.06);color:inherit;font:inherit;margin:6px 0';
  var BTN = 'padding:9px 16px;border-radius:8px;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.08);color:inherit;font:inherit;font-weight:700;cursor:pointer';
  function credLimpar() { try { sessionStorage.removeItem(KK); } catch (e) {} }
  function cred(msg) {
    return new Promise(function (ok) {
      var c = null; try { c = JSON.parse(sessionStorage.getItem(KK)); } catch (e) {}
      if (c && c.n && c.s) return ok(c);
      var d = el('dialog', DLG);
      d.innerHTML = '<h3 style="margin:0 0 6px">Confirme sua senha</h3><p style="margin:0 0 8px;opacity:.75">' + esc(msg || 'Para salvar, confirme a senha do seu player.') + '</p>' +
        '<input id="kpc-n" style="' + INP + '" placeholder="Nome do player" value="' + esc(nome()) + '"><input id="kpc-s" type="password" style="' + INP + '" placeholder="Senha">' +
        '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button id="kpc-x" style="' + BTN + '">Cancelar</button><button id="kpc-o" style="' + BTN + ';background:#3bb54a;border-color:#3bb54a">Confirmar</button></div>';
      var v = null; document.body.appendChild(d);
      var go = function () { var n = d.querySelector('#kpc-n').value.trim(), s = d.querySelector('#kpc-s').value; if (!n || !s) return; v = { n: n, s: s }; try { sessionStorage.setItem(KK, JSON.stringify(v)); } catch (e) {} d.close(); };
      d.querySelector('#kpc-o').onclick = go; d.querySelector('#kpc-x').onclick = function () { d.close(); };
      d.querySelector('#kpc-s').onkeydown = function (e) { if (e.key === 'Enter') go(); };
      d.addEventListener('close', function () { d.remove(); ok(v); }, { once: true }); d.showModal();
    });
  }

  /* ── editor da lista de acesso (Chefe e ADMs) — com host (elemento) desenha dentro da página; sem host abre um diálogo ── */
  var SITES = ['eventos', 'stores', 'banco', 'mapa', 'npcdex', 'fichas', 'missoes', 'weathercast', 'datadex'];
  var INP_I = 'width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1.5px solid var(--border,#dde3ee);background:var(--surface,#fff);color:var(--text,#1a1f2e);font:inherit;margin:6px 0';
  var BTN_I = 'padding:9px 16px;border-radius:8px;border:1.5px solid var(--border,#dde3ee);background:var(--surface,#fff);color:var(--text,#1a1f2e);font:inherit;font-weight:700;cursor:pointer';
  function editor(host) {
    var p = papel(); if (p !== 'chefe' && p !== 'admin') return;
    var inl = !!(host && host.nodeType === 1);
    var cInp = inl ? INP_I : INP, cBtn = inl ? BTN_I : BTN;
    var cChip = inl ? 'background:var(--surface2,#eef1f7);border:1px solid var(--border,#dde3ee)' : 'background:rgba(255,255,255,.1)';
    var nv = JSON.parse(JSON.stringify(staff)); nv.mods = nv.mods || {};
    SITES.forEach(function (k) { if (!nv.mods[k]) nv.mods[k] = []; });
    var d = inl ? el('div') : el('dialog', DLG + ';max-height:88vh;overflow:auto'), dl = el('datalist'); dl.id = 'kpe-pl'; d.appendChild(dl);
    fetch(SU + '/rest/v1/players?select=nome&order=nome.asc', { headers: { apikey: SKEY, Authorization: 'Bearer ' + SKEY } }).then(function (r) { return r.ok ? r.json() : []; })
      .then(function (L) { dl.innerHTML = (L || []).map(function (x) { return '<option value="' + esc(x.nome) + '">'; }).join(''); }).catch(function () {});
    var corpo = el('div'); d.appendChild(corpo);
    function sec(titulo, arr) {
      var h = '<div style="margin:12px 0 4px;font-weight:800">' + esc(titulo) + '</div><div style="display:flex;flex-wrap:wrap;gap:6px">' +
        (arr.map(function (n, i) { return '<span style="padding:4px 10px;border-radius:99px;' + cChip + '">' + esc(n) + ' <a href="#" data-del="' + i + '" style="color:inherit;text-decoration:none;opacity:.7">✕</a></span>'; }).join('') || '<span style="opacity:.6">ninguém</span>') + '</div>' +
        '<div style="display:flex;gap:6px"><input list="kpe-pl" placeholder="Adicionar player…" style="' + cInp + '"><button data-add style="' + cBtn + ';margin:6px 0">+</button></div>';
      var box = el('div', '', h);
      box.addEventListener('click', function (e) {
        var a = e.target.closest('[data-del]'), b = e.target.closest('[data-add]');
        if (a) { e.preventDefault(); arr.splice(+a.getAttribute('data-del'), 1); desenha(); }
        if (b) { var n = nrm(box.querySelector('input').value); if (n && arr.indexOf(n) < 0 && n !== nv.chefe) { arr.push(n); desenha(); } }
      });
      return box;
    }
    function desenha() {
      corpo.innerHTML = (inl ? '' : '<h3 style="margin:0 0 4px">Equipe de acesso</h3>') + '<p style="margin:0;opacity:.75">Chefe: <b>' + esc(nv.chefe) + '</b>. O chefe só é trocado direto no banco.</p>';
      corpo.appendChild(sec('ADMs (todos os sites)', nv.admins));
      Object.keys(nv.mods).sort().forEach(function (k) { corpo.appendChild(sec('MODs · ' + k, nv.mods[k])); });
      var rod = el('div', 'display:flex;gap:8px;justify-content:flex-end;margin-top:16px', '<span id="kpe-err" style="flex:1;color:' + (inl ? 'var(--red,#c0392b)' : '#ff8a8a') + ';align-self:center"></span><button id="kpe-x" style="' + cBtn + '">' + (inl ? 'Desfazer' : 'Fechar') + '</button><button id="kpe-s" style="' + cBtn + ';background:#3bb54a;border-color:#3bb54a;color:#fff">Salvar</button>');
      corpo.appendChild(rod);
      rod.querySelector('#kpe-x').onclick = function () { if (inl) editor(host); else d.close(); };
      rod.querySelector('#kpe-s').onclick = async function () {
        var err = rod.querySelector('#kpe-err'); err.textContent = '';
        var c = await cred('Confirme a senha do seu player para salvar a equipe.'); if (!c) return;
        try {
          var r = await fetch('/api/ficha-salvar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'staff_salvar', nome: c.n, senha: c.s, staff: nv }) });
          var j = await r.json().catch(function () { return {}; });
          if (!r.ok) { if (r.status === 401 || r.status === 403) credLimpar(); throw new Error(j.error || 'Erro ' + r.status); }
          staff = norm(j.staff) || staff; wr(KC, JSON.stringify(staff)); wr(KT, String(Date.now()));
          pintar(); emit();
          if (inl) { err.style.color = '#2e8b3a'; err.textContent = 'Equipe salva ✓'; } else d.close();
        } catch (e) { err.textContent = e.message; }
      };
    }
    desenha();
    if (inl) { host.innerHTML = ''; host.appendChild(d); return; }
    document.body.appendChild(d); d.addEventListener('close', function () { d.remove(); }, { once: true }); d.showModal();
  }

  var st = document.createElement('style');
  st.textContent = '.kp-role{flex:none;margin:0 6px 0 0;padding:3px 6px;border-radius:6px;background:rgba(255,255,255,.22);color:inherit;font-size:10px;font-weight:800;letter-spacing:.6px;line-height:1;transition:opacity .18s}.kp-role.off{opacity:.45}.kp-sw{box-sizing:border-box;flex:none;position:relative;width:30px;height:17px;padding:0;margin:0 0 0 6px;border-radius:99px;border:1.5px solid rgba(255,255,255,.55);background:rgba(255,255,255,.18);cursor:pointer;transition:background .18s,border-color .18s;-webkit-tap-highlight-color:transparent}.kp-sw i{position:absolute;top:1.5px;left:1.5px;width:11px;height:11px;border-radius:50%;background:#fff;transition:transform .18s}.kp-sw.on{background:#3bb54a;border-color:#3bb54a}.kp-sw.on i{transform:translateX(13px)}';
  document.head.appendChild(st);

  /* ── CELULAR (até 768px): a pílula vira um botão redondo (ícone do player; anel verde = modo ADM/MOD ligado).
        Tocar abre um mini-menu com o nome, o switch do modo, o painel (staff) e o Sair. No desktop nada muda. ── */
  var MQ = window.matchMedia ? window.matchMedia('(max-width:768px)') : { matches: false };
  var pop = null;
  var ICO_USER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';
  var st2 = document.createElement('style');
  st2.textContent = '#kp-pop{display:none}' +
    '@media(max-width:768px){' +
    'html #main-nav #nav-player-badge{box-sizing:border-box;width:32px!important;height:32px!important;min-width:32px!important;max-width:32px!important;padding:0!important;gap:0!important;border-radius:50%!important;justify-content:center!important;align-items:center!important;overflow:visible!important;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:box-shadow .18s}' +
    'html #main-nav #nav-player-badge #nav-player-name,html #main-nav #nav-player-badge .kp-role,html #main-nav #nav-player-badge .kp-sw,html #main-nav #nav-player-badge .player-logout-btn{display:none!important}' +
    'html #main-nav #nav-player-badge .nav-player-ico{display:flex!important;width:18px!important;height:18px!important;align-items:center;justify-content:center}' +
    'html #main-nav #nav-player-badge .nav-player-ico svg{width:18px!important;height:18px!important}' +
    'html #main-nav #nav-player-badge.kp-on{box-shadow:0 0 0 2px #3bb54a}' +
    '#kp-pop.open{display:block;position:fixed;top:58px;right:10px;z-index:9600;min-width:210px;max-width:calc(100vw - 20px);box-sizing:border-box;padding:12px;border-radius:14px;background:var(--nav-bg,var(--brand,#1a3a5c));border:1px solid rgba(255,255,255,.18);box-shadow:0 10px 30px rgba(0,0,0,.45);color:#fff;font:600 13px var(--font-body,"Nunito",system-ui,sans-serif)}' +
    '#kp-pop .pn{font-weight:800;font-size:15px;overflow-wrap:anywhere}' +
    '#kp-pop .pr{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:10px;padding-top:10px;border-top:1px solid rgba(255,255,255,.12)}' +
    '#kp-pop .pb{display:block;box-sizing:border-box;width:100%;margin-top:8px;padding:9px 12px;border-radius:9px;border:1.5px solid rgba(255,255,255,.25);background:rgba(255,255,255,.08);color:#fff;font:inherit;font-weight:700;cursor:pointer;text-align:center;text-decoration:none;-webkit-tap-highlight-color:transparent}' +
    '#kp-pop .pb.out{border-color:rgba(255,120,120,.55)}' +
    '}';
  var RONDO = !window.__kpRound; window.__kpRound = 1;   /* o nav.js também instala o botão redondo; quem chegar primeiro vale */
  if (RONDO) document.head.appendChild(st2);

  function popNome() {
    var e = document.getElementById('nav-player-name');
    return ((e && e.textContent) || nome() || '').replace(/^(ADM|MOD)\s+/, '').trim();
  }
  function popIcone() {   /* páginas que ainda não pintaram o ícone do player ganham um padrão */
    var bd = document.getElementById('nav-player-badge'); if (!bd) return;
    var ic = document.getElementById('nav-player-ico');
    if (!ic) { ic = document.createElement('span'); ic.id = 'nav-player-ico'; ic.className = 'nav-player-ico'; bd.insertBefore(ic, bd.firstChild); }
    if (!ic.firstChild) ic.innerHTML = ICO_USER;
  }
  function popSync() {
    popIcone();
    if (!pop) return;
    var p = papel(), on = modoOn(), tipo = p === 'mod' ? 'MOD' : 'ADM';
    pop.innerHTML = '<div class="pn">' + esc(popNome()) + '</div>' +
      (p ? '<div class="pr"><span>Modo ' + tipo + '</span><button type="button" class="kp-sw' + (on ? ' on' : '') + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="Modo ' + tipo + '" data-sw><i></i></button></div>' +
           '<a class="pb" href="/adm">Abrir painel</a>' : '') +
      '<button type="button" class="pb out" data-out>Sair</button>';
  }
  function popFechar() { if (pop) pop.classList.remove('open'); }
  function popAbrir() {
    if (!pop) {
      pop = document.createElement('div'); pop.id = 'kp-pop';
      pop.addEventListener('click', function (e) {
        var t = e.target;
        if (t.closest && t.closest('[data-sw]')) { e.preventDefault(); toggle(); setTimeout(popSync, 320); return; }
        if (t.closest && t.closest('[data-out]')) {
          e.preventDefault(); popFechar();
          var b = document.querySelector('#nav-player-badge .player-logout-btn');
          if (b) b.click(); else if (window.KPNav && window.KPNav.sair) window.KPNav.sair();
        }
      });
      document.body.appendChild(pop);
    }
    if (pop.classList.contains('open')) { popFechar(); return; }
    popSync(); pop.classList.add('open');
  }
  /* captura o toque na pílula ANTES do clique antigo (que levava direto ao /adm) e fecha o menu ao tocar fora */
  document.addEventListener('click', function (e) {
    if (!RONDO || !MQ.matches) return;
    var t = e.target;
    if (t.closest && t.closest('#nav-player-badge')) { e.preventDefault(); e.stopImmediatePropagation(); popAbrir(); return; }
    if (pop && pop.classList.contains('open') && !(t.closest && t.closest('#kp-pop'))) popFechar();
  }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') popFechar(); });
  if (MQ.addEventListener) MQ.addEventListener('change', function () { if (!MQ.matches) popFechar(); });

  function iniciar() {
    Array.prototype.forEach.call(document.querySelectorAll(SEL), function (el) {
      new MutationObserver(pintar).observe(el, { childList: true, characterData: true, subtree: true });
    });
    pintar();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  window.addEventListener('storage', function (e) { if (e.key === KS || e.key === KJ) carregar(false); else if (e.key === KP) { pintar(); emit(); } });

  /* ── carrega a lista de acesso: só vai ao servidor se há player identificado e o cache (local+aba) passou de 10 min ── */
  function carregar(forcar) {
    var fresco = !!js(KC) && Date.now() - (+rd(KT) || 0) < TTL;
    if (!forcar && (!nome() || fresco)) return Promise.resolve().then(function () { pintar(); emit(); });
    return fetch(SU + '/rest/v1/config?chave=eq.kp_staff&select=valor', { headers: { apikey: SKEY, Authorization: 'Bearer ' + SKEY } })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        var v = rows && rows[0] && rows[0].valor; if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { v = null; } }
        var n = norm(v); if (n) { staff = n; wr(KC, JSON.stringify(v)); wr(KT, String(Date.now())); }
      })
      .catch(function () {})
      .then(function () { pintar(); emit(); });
  }
  var ready = carregar(false);

  window.KPAdm = {
    site: SITE, ready: ready,
    papel: papel,                                                   // 'chefe' | 'admin' | 'mod' | null (ignora o botão)
    isStaff: function () { return !!papel(); },                     // tem acesso, mesmo no modo player
    modoOn: modoOn,
    isChefe: function () { return papel() === 'chefe' && modoOn(); },
    isAdm: function () { var p = papel(); return (p === 'chefe' || p === 'admin') && modoOn(); },   // use isto para liberar telas/botões de ADM
    isMod: function () { return papel() === 'mod' && modoOn(); },
    pode: function () { return !!papel() && modoOn(); },            // ADM ou MOD deste site, com o botão ligado
    nome: nome, staff: function () { return staff; },
    toggle: toggle, onChange: function (f) { ouvintes.push(f); },
    cred: cred, credLimpar: credLimpar,                             // {n,s} da senha do player (cache só na aba); mande como admin_nome/admin_senha
    editor: editor                                                  // editor(host): desenha a equipe dentro de 'host'; sem host abre um diálogo (Chefe/ADM)
  };
})();
