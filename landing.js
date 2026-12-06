/* landing.js — TELA INICIAL (boas-vindas + login/cadastro) do Kingdom Platinum, para QUALQUER página quando o player NÃO está logado.
   Uso (no <head> de cada html, logo no começo):  <script src="/landing.js"></script>
   - Roda em todas as páginas, inclusive no index (e rotas dele: /sistemas, /ganhos…). Não aparece no /adm nem dentro de iframe.
   - KPLanding.abrir() força a tela mesmo com sessão (ex.: sessão do Fichário expirada).
   - Fundo e partículas trocam com a estação (config.estacao_ativa; sem ela, pelo mês em horário de Brasília).
   - Considera "logado" quem tem player_session OU kp_ficha_sessao OU adm_session (localStorage/sessionStorage).
   - Login/cadastro usam as mesmas funções do banco do index (player_check, player_login, player_set_initial_password, player_register)
     e gravam as mesmas sessões; depois recarrega a página já logada.
   Para mudar o texto/estilo da tela em TODAS as páginas, edite só este arquivo. */
(function () {
  if (window.KPLanding) return;
  var emIframe = false;
  try { emIframe = window.top !== window.self; } catch (e) { emIframe = true; }
  var path = location.pathname.replace(/\/+$/, '') || '/';
  var isento = emIframe || /^\/(adm|api)(\/|$)/.test(path);

  function temSessao() {
    var ks = ['player_session', 'kp_ficha_sessao', 'adm_session'], ok = false;
    ks.forEach(function (k) {
      [window.localStorage, window.sessionStorage].forEach(function (S) {
        try { var v = S && S.getItem(k); if (v && v !== 'null' && v !== '{}') ok = true; } catch (e) {}
      });
    });
    return ok;
  }
  var forcado = false;
  var ligar;   /* definida abaixo */
  window.KPLanding = { ativo: true, abrir: function () { if (emIframe) return; forcado = true; ligar(); } };
  var auto = !(isento || temSessao());   /* sem sessão: abre sozinha; com sessão: só via KPLanding.abrir() */

  var IU = 'https://ucbkodkjlbatttiuqjtv.supabase.co';
  var IK = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVjYmtvZGtqbGJhdHR0aXVxanR2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc3NjExODcsImV4cCI6MjA5MzMzNzE4N30.a65MSk7m4DvgTw2pHXhaqMOOEpjTB_wPsXJUfvOGiG4';
  var LOGO = 'https://64.media.tumblr.com/bb526b9df0c7703d60a3e491a3f2ecf6/25947a08ea9632bf-74/s1280x1920/cff7702dac61e7830b197041196e3f7da571140b.pnj';

  /* some o conteúdo da página até a tela ser montada (sem "piscar"); a tela fica visível por cima */
  ligar = function () {
    if (!document.getElementById('kp-lp-hide')) {
      var hide = document.createElement('style');
      hide.id = 'kp-lp-hide';
      hide.textContent = 'html.kp-lp-on{overflow:hidden!important}html.kp-lp-on body>*:not(#kp-lp){visibility:hidden!important}';
      (document.head || document.documentElement).appendChild(hide);
    }
    document.documentElement.classList.add('kp-lp-on');
    if (document.body) montar();
    else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montar);
    else montar();
  };

  var CSS =
    "@import url('https://fonts.googleapis.com/css2?family=Cinzel:wght@400;600;700&family=Nunito:wght@400;500;600;700&family=Pixelify+Sans:wght@500&display=swap');" +
    "@font-face{font-family:'Minecraftia';src:url('/fonts/Minecraftia.woff2') format('woff2'),url('/fonts/Minecraftia.ttf') format('truetype');font-display:swap}" +
    "#kp-lp{position:fixed;inset:0;z-index:2147483000;overflow-y:auto;overflow-x:hidden;visibility:visible!important;box-sizing:border-box;" +
      "background:#08111e;transition:background .6s;" +
      "font-family:'Nunito',sans-serif;color:#fff}" +
    "#kp-lp *{box-sizing:border-box}" +
    "#kp-lp.est-inverno{background:radial-gradient(900px 600px at 20% 10%,rgba(147,197,253,.18),transparent 60%),linear-gradient(180deg,#0a1a30,#12294a 60%,#0b1a2e)}" +
    "#kp-lp.est-outono{background:radial-gradient(900px 600px at 80% 0%,rgba(232,140,40,.25),transparent 60%),linear-gradient(180deg,#24120a,#4a230c 60%,#2a1408)}" +
    "#kp-lp.est-primavera{background:radial-gradient(900px 600px at 80% 0%,rgba(244,170,210,.2),transparent 60%),linear-gradient(180deg,#08241a,#144a30 60%,#0a2a1c)}" +
    "#kp-lp.est-verao{background:radial-gradient(700px 500px at 85% -5%,rgba(255,200,80,.5),transparent 60%),linear-gradient(180deg,#0b2d52,#14588a 55%,#b9731a 130%)}" +
    "#kp-lp-fx{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:0}" +
    "#kp-lp .kp-land{position:relative;z-index:1;width:100%;min-height:100%;display:grid;grid-template-columns:1.15fr 1fr;align-items:center;gap:clamp(24px,6vw,90px);padding:32px clamp(20px,7vw,120px)}" +
    "#kp-lp .kp-info{max-width:600px;justify-self:end}" +
    "#kp-lp .kp-info img{height:clamp(70px,11vw,120px);max-width:100%;object-fit:contain;margin:0 auto 26px;display:block}" +
    "#kp-lp .kp-info p{font-size:clamp(14px,1.35vw,17px);line-height:1.75;color:rgba(255,255,255,.88);margin:0 0 14px;text-align:justify}" +
    "#kp-lp .kp-info p.kp-end{margin-top:22px;text-align:center;font-family:'Minecraftia','Pixelify Sans','Courier New',monospace;font-weight:500;font-size:clamp(12px,1.5vw,17px);line-height:1.6;letter-spacing:.5px;color:#fff;-webkit-font-smoothing:none;text-shadow:2px 2px 0 rgba(0,0,0,.45)}" +
    "#kp-lp .kp-side{display:flex;justify-content:center;justify-self:start;width:100%}" +
    "#kp-lp .card{background:#717171;border:1.5px solid rgba(255,255,255,.15);border-radius:16px;padding:36px 32px 28px;width:min(380px,94vw);box-shadow:0 16px 60px rgba(0,0,0,.5)}" +
    "#kp-lp .card-logo{display:flex;justify-content:center;margin-bottom:18px}" +
    "#kp-lp .card-logo img{height:48px;object-fit:contain}" +
    "#kp-lp .ttl{font-family:'Cinzel',serif;font-size:20px;color:#fff;text-align:center;margin-bottom:4px;letter-spacing:.5px}" +
    "#kp-lp .sub{font-size:13px;color:rgba(255,255,255,.65);text-align:center;margin-bottom:24px}" +
    "#kp-lp .tabs{display:flex;gap:4px;margin-bottom:22px;background:rgba(255,255,255,.08);border-radius:10px;padding:4px}" +
    "#kp-lp .tab{flex:1;text-align:center;padding:9px 8px;border-radius:7px;font-family:'Nunito',sans-serif;font-size:12.5px;font-weight:700;letter-spacing:.3px;color:rgba(255,255,255,.6);cursor:pointer;transition:all .18s;border:none;background:none}" +
    "#kp-lp .tab.active{background:#2563a8;color:#fff}" +
    "#kp-lp .tab:hover:not(.active){color:#fff;background:rgba(255,255,255,.08)}" +
    "#kp-lp .pane{display:none}#kp-lp .pane.active{display:block}" +
    "#kp-lp .field{display:flex;flex-direction:column;gap:5px;margin-bottom:14px}" +
    "#kp-lp .field label{font-size:11px;font-weight:700;color:rgba(255,255,255,.8);text-transform:uppercase;letter-spacing:.6px}" +
    "#kp-lp .field input{width:100%;padding:11px 12px;border-radius:10px;border:1.5px solid rgba(255,255,255,.25);background:rgba(255,255,255,.12);color:#fff;font-family:'Nunito',sans-serif;font-size:14px}" +
    "#kp-lp .field input::placeholder{color:rgba(255,255,255,.4)}" +
    "#kp-lp .field input:focus{border-color:rgba(255,255,255,.6);outline:none}" +
    "#kp-lp .btn{width:100%;padding:12px;border-radius:10px;border:none;background:#2563a8;color:#fff;font-family:'Cinzel',serif;font-size:15px;letter-spacing:1px;cursor:pointer;transition:background .2s;margin-top:8px}" +
    "#kp-lp .btn:hover{background:#1a3a5c}#kp-lp .btn[disabled]{opacity:.6;cursor:wait}" +
    "#kp-lp .msg{display:none;font-size:12px;font-weight:700;border-radius:6px;padding:7px 12px;margin-top:8px;text-align:center}" +
    "#kp-lp .msg.err{background:rgba(255,80,80,.2);color:#ffcccc;border:1px solid rgba(255,100,100,.35)}" +
    "#kp-lp .msg.ok{background:rgba(90,200,120,.18);color:#c9f5d4;border:1px solid rgba(110,220,150,.35)}" +
    "#kp-lp{-webkit-overflow-scrolling:touch;overscroll-behavior:contain}#kp-lp .card{max-width:100%}" +
    "#kp-lp .kp-go,#kp-lp .kp-back{display:none}" +
    "@media(max-width:860px){#kp-lp .kp-land{grid-template-columns:1fr;align-items:start;gap:28px;padding-top:max(28px,env(safe-area-inset-top));padding-bottom:max(40px,env(safe-area-inset-bottom))}" +
      "#kp-lp .kp-info{justify-self:center}#kp-lp .kp-info p{text-align:left}#kp-lp .kp-side{display:none;justify-self:center}" +
    "#kp-lp.kp-form .kp-info{display:none}#kp-lp.kp-form .kp-side{display:flex}" +
    "#kp-lp .kp-go{display:block;width:100%;max-width:380px;margin:26px auto 0;padding:14px;border-radius:10px;border:none;background:#2563a8;color:#fff;font-family:'Cinzel',serif;font-size:16px;letter-spacing:1px;cursor:pointer;-webkit-tap-highlight-color:transparent}" +
    "#kp-lp .kp-back{display:block;margin:0 0 14px;padding:4px 0;background:none;border:none;color:rgba(255,255,255,.75);font:700 13px 'Nunito',sans-serif;cursor:pointer}}" +
    "@media(max-width:520px){#kp-lp .kp-land{padding-left:max(16px,env(safe-area-inset-left));padding-right:max(16px,env(safe-area-inset-right))}" +
      "#kp-lp .card{width:100%;max-width:380px;padding:26px 20px 22px}#kp-lp .field input{font-size:16px}#kp-lp .tab{padding:11px 8px;font-size:13px}#kp-lp .btn{padding:14px}}";

  var HTML =
    '<canvas id="kp-lp-fx"></canvas>' +
    '<div class="kp-land">' +
      '<div class="kp-info">' +
        '<img src="' + LOGO + '" alt="Kingdom Platinum">' +
        '<p>Olá! Seja bem-vindo ao site oficial do PKMN Kingdom Platinum RPG. Aqui você terá acesso a todos os sistemas, assim como mapas, missões, lojas, etc.</p>' +
        '<p>Caso não conheça o RPG: o KPRPG se passa em Nendo, uma região de paisagens diversas, cidades distintas e comunidades que guardam suas próprias histórias. Em meio a descobertas, novas relações e desafios, treinadores têm a oportunidade de explorar a região.</p>' +
        '<p class="kp-end">Dê asas à sua imaginação.</p>' +
        '<button type="button" class="kp-go" id="lp-open">Entrar / Cadastrar</button>' +
      '</div>' +
      '<div class="kp-side"><div class="card">' +
        '<button type="button" class="kp-back" id="lp-back">← Voltar</button>' +
        '<div class="card-logo"><img src="' + LOGO + '" alt="Kingdom Platinum"></div>' +
        '<div class="ttl">Kingdom Platinum</div>' +
        '<div class="tabs"><button type="button" class="tab active" data-tab="entrar">Entrar</button><button type="button" class="tab" data-tab="criar">Cadastro</button></div>' +
        '<div class="pane active" data-pane="entrar">' +
          '<div class="sub" id="lp-sub">Entre com seu player para continuar</div>' +
          '<div class="field"><label>Player</label><input type="text" id="lp-player" placeholder="Ex: João Silva" autocomplete="username"></div>' +
          '<div class="field"><label>Senha</label><input type="password" id="lp-senha" placeholder="••••••••" autocomplete="current-password"></div>' +
          '<div class="field" id="lp-conf-wrap" style="display:none"><label>Confirmar Senha <span style="font-size:10px;font-weight:400;opacity:.7">(primeiro acesso)</span></label><input type="password" id="lp-conf" placeholder="••••••••" autocomplete="new-password"></div>' +
          '<div class="msg err" id="lp-err"></div>' +
          '<button type="button" class="btn" id="lp-go">Entrar</button>' +
        '</div>' +
        '<div class="pane" data-pane="criar">' +
          '<div class="sub">Crie seu player para começar</div>' +
          '<div class="field"><label>Player</label><input type="text" id="lc-player" placeholder="Ex: João Silva" autocomplete="username"></div>' +
          '<div class="field"><label>Senha</label><input type="password" id="lc-senha" placeholder="••••••••" autocomplete="new-password"></div>' +
          '<div class="field" id="lc-conf-wrap" style="display:none"><label>Confirmar Senha</label><input type="password" id="lc-conf" placeholder="••••••••" autocomplete="new-password"></div>' +
          '<div class="msg err" id="lc-err"></div><div class="msg ok" id="lc-ok"></div>' +
          '<button type="button" class="btn" id="lc-go">Cadastrar</button>' +
        '</div>' +
      '</div></div>' +
    '</div>';

  var H = { apikey: IK, Authorization: 'Bearer ' + IK, 'Content-Type': 'application/json' };
  function rpc(fn, args) {
    return fetch(IU + '/rest/v1/rpc/' + fn, { method: 'POST', headers: H, body: JSON.stringify(args) }).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
        if (!r.ok) throw new Error((j && (j.message || j.hint)) || ('Erro ' + r.status));
        return Array.isArray(j) ? j[0] : j;
      });
    });
  }
  function getRows(q) {
    return fetch(IU + '/rest/v1/' + q, { headers: H }).then(function (r) { return r.ok ? r.json().catch(function () { return []; }) : []; }).catch(function () { return []; });
  }

  function montar() {
    if (document.getElementById('kp-lp')) return;
    var st = document.createElement('style'); st.id = 'kp-lp-css'; st.textContent = CSS; document.head.appendChild(st);
    var ov = document.createElement('div'); ov.id = 'kp-lp'; ov.innerHTML = HTML;
    document.body.appendChild(ov);

    var $ = function (id) { return ov.querySelector('#' + id); };

    /* celular: começa no texto de boas-vindas; o botão troca o texto pelo formulário (e o voltar faz o inverso).
       Se a tela foi forçada por KPLanding.abrir() (ex.: sessão expirada), já abre direto no formulário. */
    function verForm(on) { ov.classList.toggle('kp-form', !!on); ov.scrollTop = 0; }
    $('lp-open').addEventListener('click', function () { verForm(true); });
    $('lp-back').addEventListener('click', function () { verForm(false); });
    if (forcado) verForm(true);
    function erro(el, m) { el.textContent = m; el.style.display = 'block'; }
    function limpa() { ['lp-err', 'lc-err', 'lc-ok'].forEach(function (i) { $(i).style.display = 'none'; }); }

    /* abas Entrar / Cadastro */
    Array.prototype.forEach.call(ov.querySelectorAll('.tab'), function (b) {
      b.addEventListener('click', function () {
        var a = b.getAttribute('data-tab');
        Array.prototype.forEach.call(ov.querySelectorAll('.tab'), function (x) { x.classList.toggle('active', x === b); });
        Array.prototype.forEach.call(ov.querySelectorAll('.pane'), function (p) { p.classList.toggle('active', p.getAttribute('data-pane') === a); });
        limpa();
      });
    });

    /* primeiro acesso: mostra "Confirmar senha" quando o player existe mas ainda não tem senha */
    var tmr = null;
    $('lp-player').addEventListener('input', function () {
      clearTimeout(tmr);
      tmr = setTimeout(function () {
        var n = $('lp-player').value.trim(), w = $('lp-conf-wrap');
        if (!n) { w.style.display = 'none'; $('lp-sub').textContent = 'Entre com seu player para continuar'; return; }
        rpc('player_check', { p_nome: n }).then(function (s) {
          var p = !!(s && s.existe && s.precisa_senha);
          w.style.display = p ? '' : 'none';
          $('lp-sub').textContent = p ? 'Primeiro acesso — crie sua senha' : 'Entre com seu player para continuar';
        }).catch(function () {});
      }, 400);
    });
    $('lc-senha').addEventListener('input', function () {
      var has = !!$('lc-senha').value;
      $('lc-conf-wrap').style.display = has ? '' : 'none';
      if (!has) $('lc-conf').value = '';
    });

    /* grava as mesmas sessões do index e recarrega a página já logada */
    function concluir(player, senha, novato, cadastro) {
      if (cadastro) { try { sessionStorage.setItem('kp_pos_cadastro', '1'); } catch (e) {} }
      try { localStorage.setItem('player_session', JSON.stringify({ nome: player.nome, id: player.id })); } catch (e) {}
      var p = senha
        ? fetch('/api/ficha-token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome: player.nome, senha: senha }) })
            .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { if (r.ok && j && j.token) { try { localStorage.setItem('kp_ficha_sessao', JSON.stringify(j)); } catch (e) {} } }); })
            .catch(function () {})
        : Promise.resolve();
      return p.then(function () {
        var q = novato === true ? Promise.resolve(true)
          : getRows('players?id=eq.' + encodeURIComponent(player.id) + '&select=novato').then(function (j) { return !!(j && j[0] && j[0].novato === true); });
        return q;
      }).then(function (nv) {
        try { if (nv) localStorage.setItem('kp_novato', String(player.id)); else localStorage.removeItem('kp_novato'); } catch (e) {}
        location.reload();
      });
    }

    function entrar() {
      var err = $('lp-err'), btn = $('lp-go'); err.style.display = 'none';
      var nome = $('lp-player').value.trim(), senha = $('lp-senha').value, conf = $('lp-conf').value;
      if (!nome) return erro(err, 'Informe seu nome de player.');
      if (!senha) return erro(err, 'Informe a senha.');
      btn.disabled = true;
      var fim = function () { btn.disabled = false; };
      rpc('player_check', { p_nome: nome }).then(function (s) {
        if (!s || !s.existe) throw new Error('Player não encontrado.');
        if (s.precisa_senha) {
          if (!conf) throw new Error('Confirme sua senha.');
          if (senha !== conf) throw new Error('As senhas não coincidem.');
          if (senha.length < 4) throw new Error('A senha deve ter pelo menos 4 caracteres.');
          return rpc('player_set_initial_password', { p_nome: nome, p_senha: senha }).then(function (m) {
            if (!m) throw new Error('Este player já possui uma senha definida.');
            return m;
          });
        }
        return rpc('player_login', { p_nome: nome, p_senha: senha }).then(function (m) {
          if (!m) throw new Error('Senha incorreta.');
          return m;
        });
      }).then(function (m) {
        return getRows('players?id=eq.' + encodeURIComponent(m.id) + '&select=ativo').then(function (j) {
          if (j && j[0] && j[0].ativo === false) throw new Error('Este player está desativado. Fale com a administração.');
          return concluir({ nome: m.nome, id: m.id }, senha);
        });
      }).catch(function (e) { erro(err, e.message || 'Falha de conexão.'); fim(); });
    }

    function cadastrar() {
      var err = $('lc-err'), ok = $('lc-ok'), btn = $('lc-go'); err.style.display = 'none'; ok.style.display = 'none';
      var nome = $('lc-player').value.trim(), senha = $('lc-senha').value, conf = $('lc-conf').value;
      if (!nome) return erro(err, 'Informe o nome do player.');
      if (!senha) return erro(err, 'Informe uma senha.');
      if (senha.length < 4) return erro(err, 'A senha deve ter pelo menos 4 caracteres.');
      if (senha !== conf) return erro(err, 'As senhas não coincidem.');
      btn.disabled = true;
      rpc('player_register', { p_nome: nome, p_senha: senha }).then(function (r) {
        if (!r || !r.id) throw new Error('Este nome de player já existe. Escolha outro ou faça login na aba "Entrar".');
        ok.textContent = 'Perfil criado com sucesso! Entrando...'; ok.style.display = 'block';
        /* recém-cadastrado: só Sistemas e Fichas até o ADM liberar (mesma regra do index) */
        return fetch(IU + '/rest/v1/players?id=eq.' + encodeURIComponent(r.id), { method: 'PATCH', headers: Object.assign({ Prefer: 'return=representation' }, H), body: JSON.stringify({ novato: true }) })
          .then(function (x) { return x.ok ? x.json().catch(function () { return []; }) : []; })
          .catch(function () { return []; })
          .then(function (rows) { return concluir({ nome: r.nome, id: r.id }, senha, !!(rows && rows.length), true); });
      }).catch(function (e) { erro(err, 'Erro ao criar o player: ' + (e.message || 'falha de conexão.')); btn.disabled = false; });
    }

    $('lp-go').addEventListener('click', entrar);
    $('lc-go').addEventListener('click', cadastrar);
    var enter = function (el, fn) { el.addEventListener('keydown', function (e) { if (e.key === 'Enter') fn(); }); };
    enter($('lp-player'), function () { $('lp-senha').focus(); });
    enter($('lp-senha'), function () { if ($('lp-conf-wrap').style.display !== 'none') $('lp-conf').focus(); else entrar(); });
    enter($('lp-conf'), entrar);
    enter($('lc-player'), function () { $('lc-senha').focus(); });
    enter($('lc-senha'), function () { $('lc-conf').focus(); });
    enter($('lc-conf'), cadastrar);

    /* ── fundo por estação (mesma regra do index: estação ativa da config; sem ela, a do mês em horário de Brasília) ── */
    var CFG = {
      inverno: { n: 80, cols: ['#ffffff', '#dbeafe', '#bfdbfe'], f: 'dot', vy: [.35, 1.1], r: [1, 3.2] },
      outono: { n: 28, cols: ['#e8a020', '#c2410c', '#a0522d', '#d97706', '#b45309'], f: 'leaf', vy: [.5, 1.3], r: [5, 10] },
      primavera: { n: 34, cols: ['#f9a8d4', '#fbcfe8', '#ffffff', '#fda4af'], f: 'petal', vy: [.4, 1], r: [4, 8] },
      verao: { n: 45, cols: ['#fde68a', '#fff7cc', '#fbbf24'], f: 'glow', vy: [-.5, -.15], r: [2, 6] }
    };
    var MES = { 1: 'primavera', 2: 'verao', 3: 'outono', 4: 'inverno', 5: 'primavera', 6: 'verao', 7: 'outono', 8: 'inverno', 9: 'primavera', 10: 'verao', 11: 'outono', 12: 'inverno' };
    function estacaoDoMes() {
      try { return MES[parseInt(new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', month: 'numeric' }).format(new Date()), 10)] || 'inverno'; }
      catch (e) { return MES[new Date().getMonth() + 1] || 'inverno'; }
    }
    var cv = $('kp-lp-fx'), ctx = cv.getContext && cv.getContext('2d'), P = [], raf = 0, est = '', W = 0, H = 0, reduz = false;
    try { reduz = matchMedia('(prefers-reduced-motion:reduce)').matches; } catch (e) {}
    function rnd(a, b) { return a + Math.random() * (b - a); }
    function resize() { W = cv.width = innerWidth; H = cv.height = innerHeight; }
    function nova(c, ini) {
      var up = c.vy[1] < 0;
      return { x: rnd(0, W), y: ini ? rnd(0, H) : (up ? H + 10 : -10), vy: rnd(c.vy[0], c.vy[1]), r: rnd(c.r[0], c.r[1]),
        col: c.cols[Math.floor(Math.random() * c.cols.length)], ph: rnd(0, 6.28), sw: rnd(.2, .8), rot: rnd(0, 6.28), vr: rnd(-.03, .03) };
    }
    function quadro(t) {
      var c = CFG[est]; ctx.clearRect(0, 0, W, H);
      for (var i = 0; i < P.length; i++) {
        var p = P[i]; p.y += p.vy; p.x += Math.sin(t / 1000 * p.sw + p.ph) * .5; p.rot += p.vr;
        if (p.y > H + 14 || p.y < -14 || p.x < -20 || p.x > W + 20) { P[i] = nova(c, false); continue; }
        ctx.save(); ctx.translate(p.x, p.y); ctx.fillStyle = p.col;
        if (c.f === 'dot') { ctx.globalAlpha = .85; ctx.beginPath(); ctx.arc(0, 0, p.r, 0, 6.283); ctx.fill(); }
        else if (c.f === 'glow') { var a = .35 + .35 * Math.sin(t / 700 + p.ph); var g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.r * 3); g.addColorStop(0, p.col); g.addColorStop(1, 'rgba(255,220,120,0)'); ctx.globalAlpha = a; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, p.r * 3, 0, 6.283); ctx.fill(); }
        else { ctx.rotate(p.rot); ctx.globalAlpha = .8; ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r * (c.f === 'leaf' ? .5 : .62), 0, 0, 6.283); ctx.fill(); }
        ctx.restore();
      }
      raf = requestAnimationFrame(quadro);
    }
    function aplicarEstacao(nome) {
      est = CFG[nome] ? nome : estacaoDoMes();
      ['inverno', 'outono', 'primavera', 'verao'].forEach(function (k) { ov.classList.toggle('est-' + k, k === est); });
      cancelAnimationFrame(raf);
      if (!ctx || reduz) { if (ctx) ctx.clearRect(0, 0, W, H); return; }
      resize(); P = []; for (var i = 0; i < CFG[est].n; i++) P.push(nova(CFG[est], true));
      raf = requestAnimationFrame(quadro);
    }
    window.addEventListener('resize', function () { if (ctx) resize(); });
    aplicarEstacao(estacaoDoMes());   /* na hora, pelo mês */
    getRows('config?chave=eq.estacao_ativa&select=valor').then(function (j) {   /* depois, confirma com a estação ativa do site */
      var v = j && j[0] && j[0].valor;
      if (v && CFG[v] && v !== est) aplicarEstacao(v);
    });

    /* se a sessão aparecer em outra aba, some com a tela */
    window.addEventListener('storage', function () { if (!forcado && temSessao()) location.reload(); });
  }

  if (auto) ligar();
})();
