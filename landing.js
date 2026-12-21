/* landing.js — /login (boas-vindas + login/cadastro) e /home (acesso rápido) do Kingdom Platinum + proteção de TODAS as páginas:
   sem sessão → /login ; com sessão em /login → /home. As duas rotas são páginas do index.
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
  /* ROTAS (dentro do index): /login = tela de entrada · /home = acesso rápido (logado).
       sem sessão em qualquer página        → /login
       com sessão em /login                 → /home   (use /login?reentrar=1 para forçar o login, ex.: sessão do Fichário expirada)
       sem sessão em /home                  → /login */
  var rota = path === '/login' ? 'login' : path === '/home' ? 'home' : '';
  var reentrar = /[?&]reentrar=1(&|$)/.test(location.search);
  var modo = rota === 'home' ? 'home' : 'login';
  window.KPLanding = { ativo: true, abrir: function () {
    if (emIframe) return;
    if (rota === 'login') { if (!document.getElementById('kp-lp')) { forcado = true; ligar(); } return; }   /* já está no /login */
    location.replace(temSessao() ? '/login?reentrar=1' : '/login');
  } };
  var auto = false;
  if (!emIframe && !isento) {
    if (rota === 'login') { if (temSessao() && !reentrar) { location.replace('/home'); return; } auto = true; forcado = reentrar; }
    else if (!temSessao()) { location.replace('/login'); return; }
    else if (rota === 'home') auto = true;
  }

  var IU = 'https://ucbkodkjlbatttiuqjtv.supabase.co';
  var IK = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVjYmtvZGtqbGJhdHR0aXVxanR2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc3NjExODcsImV4cCI6MjA5MzMzNzE4N30.a65MSk7m4DvgTw2pHXhaqMOOEpjTB_wPsXJUfvOGiG4';
  var LOGO = 'https://64.media.tumblr.com/bb526b9df0c7703d60a3e491a3f2ecf6/25947a08ea9632bf-74/s1280x1920/cff7702dac61e7830b197041196e3f7da571140b.pnj';

  /* some o conteúdo da página até a tela ser montada (sem "piscar"); a tela fica visível por cima */
  ligar = function () {
    if (modo === 'login' && !document.getElementById('kp-lp-hide')) {
      var hide = document.createElement('style');
      hide.id = 'kp-lp-hide';
      hide.textContent = 'html.kp-lp-on{overflow:hidden!important}html.kp-lp-on body>*:not(#kp-lp){visibility:hidden!important}';
      (document.head || document.documentElement).appendChild(hide);
    }
    if (modo === 'login') document.documentElement.classList.add('kp-lp-on');
    if (document.body) montar();
    else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montar);
    else montar();
  };

  var CSS =
    "@import url('https://fonts.googleapis.com/css2?family=Cinzel:wght@400;600;700&family=Nunito:wght@400;500;600;700;800&family=Pixelify+Sans:wght@500&display=swap');" +
    "@font-face{font-family:'Minecraftia';src:url('/fonts/Minecraftia.woff2') format('woff2'),url('/fonts/Minecraftia.ttf') format('truetype');font-display:swap}" +
    ".kplp{position:fixed;inset:0;z-index:2147483000;overflow-y:auto;overflow-x:hidden;visibility:visible!important;box-sizing:border-box;background:#0c0f33;transition:background .6s;font-family:'Nunito',sans-serif;color:#fff;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}" +
    ".kplp *{box-sizing:border-box}" +
    ".kplp.est-inverno{background:radial-gradient(900px 650px at 12% 35%,rgba(139,92,246,.42),transparent 62%),radial-gradient(800px 600px at 88% 8%,rgba(37,99,235,.38),transparent 60%),radial-gradient(700px 500px at 70% 100%,rgba(168,85,247,.22),transparent 60%),linear-gradient(180deg,#060a1e,#0c0f33 55%,#130a2b)}" +
    ".kplp.est-outono{background:radial-gradient(900px 650px at 12% 35%,rgba(139,92,246,.42),transparent 62%),radial-gradient(800px 600px at 88% 8%,rgba(37,99,235,.38),transparent 60%),radial-gradient(700px 500px at 70% 100%,rgba(168,85,247,.22),transparent 60%),linear-gradient(180deg,#060a1e,#0c0f33 55%,#130a2b)}" +
    ".kplp.est-primavera{background:radial-gradient(900px 650px at 12% 35%,rgba(139,92,246,.42),transparent 62%),radial-gradient(800px 600px at 88% 8%,rgba(37,99,235,.38),transparent 60%),radial-gradient(700px 500px at 70% 100%,rgba(168,85,247,.22),transparent 60%),linear-gradient(180deg,#060a1e,#0c0f33 55%,#130a2b)}" +
    ".kplp.est-verao{background:radial-gradient(900px 650px at 12% 35%,rgba(139,92,246,.42),transparent 62%),radial-gradient(800px 600px at 88% 8%,rgba(37,99,235,.38),transparent 60%),radial-gradient(700px 500px at 70% 100%,rgba(168,85,247,.22),transparent 60%),linear-gradient(180deg,#060a1e,#0c0f33 55%,#130a2b)}" +
    "#kp-lp-fx{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:0}" +
    /* layout: coluna da marca (logo + texto) à esquerda, cartão à direita */
    ".kplp .kp-land{position:relative;z-index:1;width:100%;min-height:100%;display:grid;grid-template-columns:1.15fr 1fr;align-items:center;gap:clamp(24px,6vw,90px);padding:32px clamp(20px,7vw,120px)}" +
    ".kplp .kp-main{max-width:600px;justify-self:end;width:100%}" +
    ".kplp .kp-brand{display:flex;justify-content:center;margin:0 0 26px}" +
    ".kplp .kp-brand img{height:clamp(70px,11vw,120px);max-width:100%;object-fit:contain;display:block;filter:drop-shadow(0 6px 18px rgba(0,0,0,.45));transition:height .3s ease}" +
    ".kplp .kp-info p{font-size:clamp(14px,1.35vw,17px);line-height:1.75;color:rgba(255,255,255,.88);margin:0 0 14px;text-align:justify;text-justify:inter-word;hyphens:auto;-webkit-hyphens:auto}" +
    ".kplp .kp-info p.kp-end{margin-top:22px;text-align:center;font-family:'Minecraftia','Pixelify Sans','Courier New',monospace;font-weight:500;font-size:clamp(12px,1.5vw,17px);line-height:1.6;letter-spacing:.5px;color:#fff;-webkit-font-smoothing:none;text-shadow:2px 2px 0 rgba(0,0,0,.45)}" +
    ".kplp .kp-side{display:flex;justify-content:center;justify-self:start;width:100%}" +
    /* cartão de vidro */
    ".kplp .card{position:relative;width:min(400px,94vw);max-width:100%;padding:30px 28px 26px;border-radius:22px;background:linear-gradient(160deg,rgba(255,255,255,.14),rgba(255,255,255,.05));border:1px solid rgba(255,255,255,.2);-webkit-backdrop-filter:blur(18px) saturate(140%);backdrop-filter:blur(18px) saturate(140%);box-shadow:0 24px 70px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.18);animation:kpIn .45s cubic-bezier(.2,.8,.3,1) both}" +
    "@keyframes kpIn{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}" +
    ".kplp .tabs{position:relative;display:grid;grid-template-columns:1fr 1fr;gap:0;margin-bottom:22px;background:rgba(0,0,0,.28);border-radius:13px;padding:4px}" +
    ".kplp .tab{position:relative;z-index:1;text-align:center;padding:10px 8px;border-radius:10px;font-family:'Nunito',sans-serif;font-size:13px;font-weight:800;letter-spacing:.4px;color:rgba(255,255,255,.6);cursor:pointer;transition:color .2s,background .2s,box-shadow .2s;border:none;background:none}" +
    ".kplp .tab.active{background:linear-gradient(90deg,#4f3fa7,#4541a8);color:#fff;box-shadow:0 3px 10px rgba(79,63,167,.5)}" +
    ".kplp .tab:hover:not(.active),.kplp .tab:focus-visible:not(.active){color:#fff;background:linear-gradient(180deg,rgba(168,130,255,.30),rgba(99,102,241,.18));box-shadow:0 0 0 1px rgba(196,170,255,.45),0 4px 14px rgba(139,92,246,.35);outline:none}" +
    ".kplp .pane{display:none}.kplp .pane.active{display:block;animation:kpPane .3s ease both}" +
    "@keyframes kpPane{from{opacity:0;transform:translateX(8px)}to{opacity:1;transform:none}}" +
    ".kplp .sub{font-size:13px;color:rgba(255,255,255,.72);text-align:center;margin-bottom:20px;line-height:1.5}" +
    ".kplp .field{display:flex;flex-direction:column;gap:6px;margin-bottom:15px}" +
    ".kplp .field label{font-size:11px;font-weight:800;color:rgba(255,255,255,.78);text-transform:uppercase;letter-spacing:.8px}" +
    ".kplp .field input{width:100%;padding:13px 14px;border-radius:12px;border:1.5px solid rgba(255,255,255,.2);background:rgba(0,0,0,.25);color:#fff;font-family:'Nunito',sans-serif;font-size:14.5px;transition:border-color .18s,box-shadow .18s,background .18s}" +
    ".kplp .field input::placeholder{color:rgba(255,255,255,.38)}" +
    ".kplp .field input:hover{border-color:rgba(196,170,255,.45)}.kplp .field input:focus{border-color:rgba(196,170,255,.85);background:rgba(0,0,0,.35);box-shadow:0 0 0 4px rgba(168,130,255,.22);outline:none}" +
    ".kplp .btn{width:100%;padding:14px;border-radius:12px;border:none;background:linear-gradient(90deg,#4f3fa7,#4541a8);color:#fff;font-family:'Cinzel',serif;font-size:15px;font-weight:700;letter-spacing:1.2px;cursor:pointer;transition:transform .18s,filter .2s,box-shadow .2s;margin-top:6px;box-shadow:0 8px 22px rgba(79,63,167,.45),inset 0 1px 0 rgba(255,255,255,.25);-webkit-tap-highlight-color:transparent}" +
    ".kplp .btn:hover:not([disabled]),.kplp .btn:focus-visible{transform:translateY(-3px) scale(1.02);filter:brightness(1.08);box-shadow:0 0 0 1px rgba(196,170,255,.4),0 12px 30px rgba(139,92,246,.5),inset 0 1px 0 rgba(255,255,255,.3);outline:none}.kplp .btn:active{transform:translateY(-1px) scale(1.01)}.kplp .btn[disabled]{opacity:.6;cursor:wait}" +
    ".kplp .msg{display:none;font-size:12.5px;font-weight:700;border-radius:10px;padding:9px 12px;margin-top:6px;text-align:center;line-height:1.4}" +
    ".kplp .msg.err{background:rgba(255,80,80,.2);color:#ffd5d5;border:1px solid rgba(255,100,100,.4)}" +
    ".kplp .msg.ok{background:rgba(90,200,120,.18);color:#c9f5d4;border:1px solid rgba(110,220,150,.4)}" +
    /* botões de entrada (só no celular) e voltar */
    ".kplp:not(.kp-home)::before{content:'';position:fixed;inset:0;background:rgba(2,3,16,.32);pointer-events:none;z-index:0}" +
    ".kplp:not(.kp-home) .card{background:linear-gradient(160deg,rgba(14,10,40,.62),rgba(8,6,26,.46));border-color:rgba(255,255,255,.16)}" +
    ".kplp:not(.kp-home) .kp-cta .kp-go2{background:rgba(8,6,28,.42)}" +
    ".kplp .kp-cta,.kplp .kp-back{display:none}" +
    "@media(max-width:860px){" +
      ".kplp .kp-land{grid-template-columns:1fr;align-items:start;align-content:start;gap:22px;padding-top:max(26px,env(safe-area-inset-top));padding-bottom:max(40px,env(safe-area-inset-bottom))}" +
      ".kplp .kp-main{justify-self:center;max-width:560px}" +
      ".kplp .kp-brand{margin-bottom:20px}" +
      ".kplp .kp-info p{text-align:justify}" +
      ".kplp .kp-side{display:none;justify-self:center}" +
      ".kplp.kp-form .kp-info{display:none}.kplp.kp-form .kp-side{display:flex}" +
      ".kplp.kp-form .kp-brand{margin-bottom:0}.kplp.kp-form .kp-brand img{height:clamp(58px,15vw,84px)}" +
      ".kplp .kp-cta{display:flex;flex-direction:column;gap:10px;width:100%;max-width:380px;margin:28px auto 0;animation:kpIn .5s .1s cubic-bezier(.2,.8,.3,1) both}" +
      ".kplp .kp-cta button{width:100%;padding:15px;border-radius:14px;font-family:'Cinzel',serif;font-size:16px;font-weight:700;letter-spacing:1.3px;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:transform .12s,filter .2s}" +
      ".kplp .kp-cta button:hover,.kplp .kp-cta button:focus-visible{transform:translateY(-3px);border-color:rgba(196,170,255,.75);box-shadow:0 0 0 1px rgba(196,170,255,.25),0 12px 28px rgba(139,92,246,.45);outline:none}.kplp .kp-cta .kp-go2:hover{background:linear-gradient(180deg,rgba(168,130,255,.30),rgba(99,102,241,.18))}.kplp .kp-cta button:active{transform:scale(.98)}" +
      ".kplp .kp-cta .kp-go{border:none;color:#fff;background:linear-gradient(90deg,#4f3fa7,#4541a8);box-shadow:0 10px 26px rgba(79,63,167,.55),inset 0 1px 0 rgba(255,255,255,.25)}" +
      ".kplp .kp-cta .kp-go2{background:rgba(255,255,255,.08);color:#fff;border:1.5px solid rgba(255,255,255,.38);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}" +
      ".kplp .kp-back{display:inline-flex;align-items:center;gap:6px;margin:0 0 16px;padding:6px 12px 6px 8px;border-radius:99px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.18);color:rgba(255,255,255,.85);font:700 12.5px 'Nunito',sans-serif;cursor:pointer;-webkit-tap-highlight-color:transparent}" +
    "}" +
    "@media(max-width:520px){.kplp .kp-land{padding-left:max(16px,env(safe-area-inset-left));padding-right:max(16px,env(safe-area-inset-right))}" +
      ".kplp .card{width:100%;max-width:400px;padding:22px 18px 20px;border-radius:20px}.kplp .field input{font-size:16px}.kplp .tab{padding:12px 8px;font-size:13.5px}.kplp .btn{padding:15px}}" +
    "@media(prefers-reduced-motion:reduce){.kplp *{animation:none!important;transition:none!important}}";

  var HTML =
    '<canvas id="kp-lp-fx"></canvas>' +
    '<div class="kp-land">' +
      '<div class="kp-main">' +
        '<div class="kp-brand"><img src="' + LOGO + '" alt="Kingdom Platinum"></div>' +
        '<div class="kp-info">' +
          '<p>Olá! Seja bem-vindo ao site oficial do PKMN Kingdom Platinum RPG. Aqui você terá acesso a todos os sistemas, assim como mapas, missões, lojas, etc.</p>' +
          '<p>Caso não conheça o RPG: o KPRPG se passa em Nendo, uma região de paisagens diversas, cidades distintas e comunidades que guardam suas próprias histórias. Em meio a descobertas, novas relações e desafios, treinadores têm a oportunidade de explorar a região.</p>' +
          '<p class="kp-end">Dê asas à sua imaginação.</p>' +
          '<div class="kp-cta"><button type="button" class="kp-go" id="lp-open">Entrar</button><button type="button" class="kp-go2" id="lp-open2">Criar conta</button></div>' +
        '</div>' +
      '</div>' +
      '<div class="kp-side"><div class="card">' +
        '<button type="button" class="kp-back" id="lp-back">‹ Voltar</button>' +
        '<div class="tabs"><button type="button" class="tab active" data-tab="entrar">Entrar</button><button type="button" class="tab" data-tab="criar">Cadastro</button></div>' +
        '<div class="pane active" data-pane="entrar">' +
          '<div class="sub" id="lp-sub">Entre com seu player para continuar</div>' +
          '<div class="field"><label>Player</label><input type="text" id="lp-player" placeholder="Ex: João Silva" autocomplete="username"></div>' +
          '<div class="field"><label>Senha</label><input type="password" id="lp-senha" placeholder="••••••••" autocomplete="current-password"></div>' +
          '<div class="field" id="lp-conf-wrap" style="display:none"><label>Confirmar Senha <span style="font-size:10px;font-weight:400;opacity:.7;text-transform:none;letter-spacing:0">(primeiro acesso)</span></label><input type="password" id="lp-conf" placeholder="••••••••" autocomplete="new-password"></div>' +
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

  var CSS_HOME =
    ".kplp#kp-home{z-index:9400;background:radial-gradient(900px 650px at 12% 35%,rgba(139,92,246,.42),transparent 62%),radial-gradient(800px 600px at 88% 8%,rgba(37,99,235,.38),transparent 60%),radial-gradient(700px 500px at 70% 100%,rgba(168,85,247,.22),transparent 60%),linear-gradient(180deg,#060a1e,#0c0f33 55%,#130a2b)}" +
    ".kplp.kp-home .kp-land{z-index:auto}" +
    "@media(min-width:861px){.kplp.kp-home .kp-side{justify-content:flex-start;justify-self:start;width:calc(100% + clamp(24px,6vw,90px));margin-left:calc(-1 * clamp(24px,6vw,90px))}}" +   /* puxa o menu para a esquerda (mais perto da arte) */   /* sem isolar: deixa o preto da arte se misturar ao fundo */
    ".kplp.kp-home .kh-left{justify-self:center;max-width:none;display:flex;justify-content:center}" +
    ".kh-art{display:block;height:min(92vh,980px);width:auto;max-width:100%;object-fit:contain;mix-blend-mode:screen;pointer-events:none;user-select:none}" +
    ".kh-col{width:100%;max-width:560px}.kh-col .kp-brand{margin:0 0 14px}.kh-col .kp-brand img{height:clamp(46px,6.5vw,70px)}" +
    "@media(max-width:860px){" +
    ".kplp#kp-home{background:radial-gradient(700px 520px at 12% 30%,rgba(139,92,246,.26),transparent 62%),radial-gradient(640px 480px at 90% 6%,rgba(37,99,235,.24),transparent 60%),radial-gradient(600px 420px at 70% 100%,rgba(168,85,247,.14),transparent 60%),linear-gradient(180deg,#03051a,#070920 55%,#0b0620)}" +
    ".kplp.kp-home .kh-left{position:fixed;inset:0;z-index:0;display:flex;align-items:center;justify-content:center;max-width:none;width:auto;justify-self:auto;pointer-events:none;mix-blend-mode:screen;opacity:.3;-webkit-mask-image:radial-gradient(ellipse 62% 58% at 50% 50%,#000 38%,transparent 100%);mask-image:radial-gradient(ellipse 62% 58% at 50% 50%,#000 38%,transparent 100%)}" +
    ".kplp.kp-home .kh-art{height:min(82vh,720px);width:auto;max-width:96vw;mix-blend-mode:normal;filter:brightness(.85) contrast(1.15)}" +
    ".kplp.kp-home .kp-side{position:relative;z-index:1}" +
    ".kplp .kh-t{background:rgba(8,6,28,.42);border-color:rgba(255,255,255,.13)}" +
    ".kh-col{margin:0 auto}}" +
    ".kplp.kp-home .kp-back{display:none!important}" +
    ".kplp .card.kh{width:100%;max-width:560px;padding:0 6px 8px;border-radius:0;background:none;border:none;box-shadow:none;-webkit-backdrop-filter:none;backdrop-filter:none;animation:none}" +
    ".kplp .card.kh::before,.kplp .card.kh::after{display:none}" +
    ".kh-hello{text-align:center;margin:0 0 14px}.kh-hello b{display:block;font-family:'Cinzel',serif;font-size:16px;letter-spacing:.8px}.kh-hello span{display:block;font-size:12px;color:rgba(255,255,255,.72);margin-top:3px}" +
    ".kh-grp{font-size:11px;font-weight:800;letter-spacing:.8px;text-transform:uppercase;color:rgba(255,255,255,.7);margin:18px 2px 9px;text-align:center}" +
    ".kh-grid{display:flex;flex-wrap:wrap;justify-content:center;gap:9px;--c:5}" +
    ".kh-t{display:flex;flex-direction:column;align-items:center;justify-content:center;flex:0 0 calc((100% - 9px * (var(--c) - 1)) / var(--c));min-width:0;gap:7px;min-height:76px;padding:11px 5px;border-radius:13px;text-align:center;text-decoration:none;color:#fff;font:700 12px/1.2 'Nunito',sans-serif;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.16);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);transition:transform .18s,background .2s,border-color .2s,box-shadow .2s;-webkit-tap-highlight-color:transparent}" +
    ".kh-t:hover,.kh-t:focus-visible{transform:translateY(-3px) scale(1.04);background:linear-gradient(180deg,rgba(168,130,255,.30),rgba(99,102,241,.18));border-color:rgba(196,170,255,.75);box-shadow:0 0 0 1px rgba(196,170,255,.25),0 10px 26px rgba(139,92,246,.45),inset 0 1px 0 rgba(255,255,255,.18);outline:none}.kh-t:hover svg,.kh-t:focus-visible svg{transform:scale(1.12);filter:drop-shadow(0 0 6px rgba(196,170,255,.8))}.kh-t:active{transform:translateY(-1px) scale(1.01)}" +
    ".kh-t svg{width:21px;height:21px;display:block;transition:transform .2s,filter .2s}" +
    ".kh-out{display:block;margin:12px auto 0;background:none;border:none;color:rgba(255,255,255,.65);font:700 12px 'Nunito',sans-serif;text-decoration:underline;cursor:pointer}.kh-out:hover{color:#fff}" +
    "@media(max-width:1100px){.kh-grid{--c:4}}@media(max-width:860px){.kh-grid{--c:5}}@media(max-width:620px){.kh-grid{--c:4}}@media(max-width:440px){.kh-grid{--c:3}}";

  /* HOME: mesma tela de entrada, mas o cartão do login dá lugar ao acesso rápido (itens do menu) */
  /* ARTE DA HOME (lado esquerdo). Ideal: baixar a imagem, salvar no repositório (ex.: /img/home-arte.jpg) e trocar o link abaixo —
     links de sites externos podem parar de funcionar. Fundo preto some sozinho (mix-blend-mode: screen). */
  var ARTE_HOME = 'https://images-wixmp-ed30a86b8c4ca887773594c2.wixmp.com/f/b3aaa281-9938-410f-8073-ca6bd1651fcd/dcqp2vr-71375fff-2511-4847-88d4-6a90f8769912.png/v1/fill/w_1024,h_1583,q_80,strp/dialga_and_palkia_by_noisywyvern_dcqp2vr-fullview.jpg?token=eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1cm46YXBwOjdlMGQxODg5ODIyNjQzNzNhNWYwZDQxNWVhMGQyNmUwIiwiaXNzIjoidXJuOmFwcDo3ZTBkMTg4OTgyMjY0MzczYTVmMGQ0MTVlYTBkMjZlMCIsIm9iaiI6W1t7ImhlaWdodCI6Ijw9MTU4MyIsInBhdGgiOiIvZi9iM2FhYTI4MS05OTM4LTQxMGYtODA3My1jYTZiZDE2NTFmY2QvZGNxcDJ2ci03MTM3NWZmZi0yNTExLTQ4NDctODhkNC02YTkwZjg3Njk5MTIucG5nIiwid2lkdGgiOiI8PTEwMjQifV1dLCJhdWQiOlsidXJuOnNlcnZpY2U6aW1hZ2Uub3BlcmF0aW9ucyJdfQ.andytt3BljtphgWzrwAlJJFbcl6RF_nOfK3LeuiHfEs';
  var ITENS = [{"g": 0, "t": "Rolador", "h": "/encontro", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"></rect><circle cx=\"8\" cy=\"8\" r=\"1\" fill=\"currentColor\" stroke=\"none\"></circle><circle cx=\"16\" cy=\"8\" r=\"1\" fill=\"currentColor\" stroke=\"none\"></circle><circle cx=\"8\" cy=\"16\" r=\"1\" fill=\"currentColor\" stroke=\"none\"></circle><circle cx=\"16\" cy=\"16\" r=\"1\" fill=\"currentColor\" stroke=\"none\"></circle><circle cx=\"12\" cy=\"12\" r=\"1\" fill=\"currentColor\" stroke=\"none\"></circle></svg>"}, {"g": 0, "t": "Por Local", "h": "/porlocal", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><polygon points=\"16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76\"></polygon></svg>"}, {"g": 0, "t": "Fichário", "h": "/fichas", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"></path></svg>"}, {"g": 0, "t": "Stores", "h": "/stores", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 9l1.5-5h15L21 9\"></path><path d=\"M4 9v11h16V9\"></path><path d=\"M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0\"></path><path d=\"M10 20v-5h4v5\"></path></svg>"}, {"g": 0, "t": "Quests Guild", "h": "/missoes", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M8 21h12a2 2 0 0 0 2-2v-2H10v2a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v3h4\"></path><path d=\"M19 17V5a2 2 0 0 0-2-2H4\"></path><path d=\"M15 8h-5\"></path><path d=\"M15 12h-5\"></path></svg>"}, {"g": 0, "t": "Datadex", "h": "/datadex", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 19.5A2.5 2.5 0 0 1 6.5 17H20\"></path><path d=\"M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z\"></path></svg>"}, {"g": 0, "t": "Calendário", "h": "/calendario", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"4\" width=\"18\" height=\"18\" rx=\"2\"></rect><line x1=\"3\" y1=\"10\" x2=\"21\" y2=\"10\"></line><line x1=\"8\" y1=\"2\" x2=\"8\" y2=\"6\"></line><line x1=\"16\" y1=\"2\" x2=\"16\" y2=\"6\"></line></svg>"}, {"g": 0, "t": "Torneios", "h": "/torneios", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M8 21h8\"></path><path d=\"M12 17v4\"></path><path d=\"M7 4h10v5a5 5 0 0 1-10 0z\"></path><path d=\"M17 5h3v2a3 3 0 0 1-3 3\"></path><path d=\"M7 5H4v2a3 3 0 0 0 3 3\"></path></svg>"}, {"g": 0, "t": "Tramas", "h": "/tramas", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 6.5C10.5 5.2 8.2 4.5 6 4.5c-1 0-2 .1-3 .4v13c1-.3 2-.4 3-.4 2.2 0 4.5.7 6 2 1.5-1.3 3.8-2 6-2 1 0 2 .1 3 .4v-13c-1-.3-2-.4-3-.4-2.2 0-4.5.7-6 2z\"></path><path d=\"M12 6.5v13\"></path></svg>"}, {"g": 0, "t": "Pokégram", "h": "#pokegram", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z\"></path><circle cx=\"12\" cy=\"13\" r=\"4\"></circle></svg>"}, {"g": 1, "t": "Sistemas", "h": "/sistemas", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><line x1=\"4\" y1=\"21\" x2=\"4\" y2=\"14\"></line><line x1=\"4\" y1=\"10\" x2=\"4\" y2=\"3\"></line><line x1=\"12\" y1=\"21\" x2=\"12\" y2=\"12\"></line><line x1=\"12\" y1=\"8\" x2=\"12\" y2=\"3\"></line><line x1=\"20\" y1=\"21\" x2=\"20\" y2=\"16\"></line><line x1=\"20\" y1=\"12\" x2=\"20\" y2=\"3\"></line><line x1=\"1\" y1=\"14\" x2=\"7\" y2=\"14\"></line><line x1=\"9\" y1=\"8\" x2=\"15\" y2=\"8\"></line><line x1=\"17\" y1=\"16\" x2=\"23\" y2=\"16\"></line></svg>"}, {"g": 1, "t": "Ganhos", "h": "/ganhos", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"23 6 13.5 15.5 8.5 10.5 1 18\"></polyline><polyline points=\"17 6 23 6 23 12\"></polyline></svg>"}, {"g": 1, "t": "Natures", "h": "/nature", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z\"></path><path d=\"M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12\"></path></svg>"}, {"g": 1, "t": "Batalhas", "h": "/batalhas", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"14.5 17.5 3 6 3 3 6 3 17.5 14.5\"></polyline><line x1=\"13\" y1=\"19\" x2=\"19\" y2=\"13\"></line><line x1=\"16\" y1=\"16\" x2=\"20\" y2=\"20\"></line><line x1=\"19\" y1=\"21\" x2=\"21\" y2=\"19\"></line><polyline points=\"14.5 6.5 18 3 21 3 21 6 17.5 9.5\"></polyline><line x1=\"5\" y1=\"14\" x2=\"9\" y2=\"18\"></line><line x1=\"7\" y1=\"17\" x2=\"4\" y2=\"20\"></line><line x1=\"3\" y1=\"19\" x2=\"5\" y2=\"21\"></line></svg>"}, {"g": 1, "t": "Berries", "h": "/berries", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"8\" cy=\"16\" r=\"4\"></circle><circle cx=\"16\" cy=\"16\" r=\"4\"></circle><path d=\"M8 12c0-4 3-7 6-9M16 12c0-5-2-8-4-9\"></path></svg>"}, {"g": 1, "t": "Bancos", "h": "/bancos", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><line x1=\"3\" y1=\"22\" x2=\"21\" y2=\"22\"></line><line x1=\"6\" y1=\"18\" x2=\"6\" y2=\"11\"></line><line x1=\"10\" y1=\"18\" x2=\"10\" y2=\"11\"></line><line x1=\"14\" y1=\"18\" x2=\"14\" y2=\"11\"></line><line x1=\"18\" y1=\"18\" x2=\"18\" y2=\"11\"></line><polygon points=\"12 2 20 7 4 7\"></polygon></svg>"}, {"g": 1, "t": "Ambrosia Academy", "h": "/ambrosiaacademy", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M22 10 12 5 2 10l10 5 10-5z\"></path><path d=\"M6 12v5c3 3 9 3 12 0v-5\"></path></svg>"}, {"g": 1, "t": "Instruções", "h": "/sistemas?instrucoes=1", "s": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2z\"></path><path d=\"M22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7z\"></path></svg>"}];
  function htmlModo() {
    if (modo !== 'home') return HTML;
    return '<div class="kp-land">' +
      '<div class="kp-main kh-left"><img class="kh-art" src="' + ARTE_HOME + '" alt="" onerror="this.style.display=\'none\'"></div>' +
      '<div class="kp-side"><div class="kh-col"><div class="kp-brand"><img src="' + LOGO + '" alt="Kingdom Platinum"></div><div class="card kh" id="kh-card"></div></div></div>' +
    '</div>';
  }
  function nomeSessao() {
    var n = '';
    ['player_session', 'kp_ficha_sessao'].some(function (k) { return [localStorage, sessionStorage].some(function (S) { try { var s = JSON.parse(S.getItem(k)); if (s && s.nome) { n = s.nome; return true; } } catch (e) {} return false; }); });
    return n;
  }
  function ehNovato() {   /* recém-cadastrado: só Fichário e Sistemas (mesma regra do menu) */
    try { var s = JSON.parse(localStorage.getItem('player_session')), n = localStorage.getItem('kp_novato'); return !!(s && s.nome && n != null && String(s.id) === n); } catch (e) { return false; }
  }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function montarHome(ov) {
    ov.classList.add('kp-home', 'kp-form');   /* no celular: mostra o cartão direto, sem o texto */
    var nov = ehNovato(), nome = nomeSessao();
    var lista = ITENS.filter(function (x) { return !nov || x.h === '/fichas' || x.h === '/sistemas'; });
    function tiles(g) { return lista.filter(function (x) { return x.g === g; }).map(function (x) {
      return '<a class="kh-t" href="' + esc(x.h) + '"' + (x.h === '#pokegram' ? ' data-pg="1"' : '') + (x.h === '/fichas' ? ' data-fi="1"' : '') + '>' + x.s + '<span>' + esc(x.t) + '</span></a>'; }).join(''); }
    var g0 = tiles(0), g1 = tiles(1);
    var card = ov.querySelector('#kh-card');
    card.innerHTML =
      '<div class="kh-hello"><b>' + (nome ? 'Olá, ' + esc(nome) + '!' : 'Acesso rápido') + '</b><span>Para onde vamos hoje?</span></div>' +
      (g0 ? '<div class="kh-grid">' + g0 + '</div>' : '') +
      (g1 ? '<div class="kh-grp">Mais</div><div class="kh-grid">' + g1 + '</div>' : '') +
      '<button type="button" class="kh-out" id="kh-out">Sair</button>';
    card.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a.kh-t'); if (!a) return;
      if (a.getAttribute('data-pg')) { e.preventDefault(); if (typeof window.abrirPokegram === 'function') window.abrirPokegram(); else window.open('https://pokegramrpg.vercel.app/', '_blank', 'noopener'); }
      else if (a.getAttribute('data-fi') && typeof window.abrirFichas === 'function') { window.abrirFichas(e); }   /* respeita a manutenção do Fichário */
    });
    ov.querySelector('#kh-out').addEventListener('click', function () {
      if (window.KPNav && typeof KPNav.sair === 'function') return KPNav.sair();
      ['player_session', 'kp_ficha_sessao', 'kp_novato', 'ultimo_personagem'].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} try { sessionStorage.removeItem(k); } catch (e) {} });
      location.replace('/login');
    });
  }

  function montar() {
    var OID = modo === 'home' ? 'kp-home' : 'kp-lp';   /* no /home o id é outro: assim o aviso de instruções e o "já tem personagem?" abrem por cima */
    if (document.getElementById(OID)) return;
    var st = document.createElement('style'); st.id = 'kp-lp-css'; st.textContent = CSS + CSS_HOME; document.head.appendChild(st);
    var ov = document.createElement('div'); ov.id = OID; ov.className = 'kplp'; ov.lang = 'pt-BR'; ov.innerHTML = htmlModo();
    document.body.appendChild(ov);

    var $ = function (id) { return ov.querySelector('#' + id); };

    if (modo === 'home') { montarHome(ov); } else {
    /* abas Entrar / Cadastro */
    function aba(a) {
      Array.prototype.forEach.call(ov.querySelectorAll('.tab'), function (x) { x.classList.toggle('active', x.getAttribute('data-tab') === a); });
      Array.prototype.forEach.call(ov.querySelectorAll('.pane'), function (p) { p.classList.toggle('active', p.getAttribute('data-pane') === a); });
      limpa();
    }
    Array.prototype.forEach.call(ov.querySelectorAll('.tab'), function (b) {
      b.addEventListener('click', function () { aba(b.getAttribute('data-tab')); });
    });

    /* celular: começa no texto de boas-vindas (com a logo); os botões trocam o texto pelo formulário na aba escolhida
       — a logo continua no topo — e o Voltar faz o inverso. Se a tela foi forçada por KPLanding.abrir()
       (ex.: sessão expirada), já abre direto no formulário. */
    function verForm(on, a) { if (a) aba(a); ov.classList.toggle('kp-form', !!on); ov.scrollTop = 0; }
    function erro(el, m) { el.textContent = m; el.style.display = 'block'; }
    function limpa() { ['lp-err', 'lc-err', 'lc-ok'].forEach(function (i) { var e = $(i); if (e) e.style.display = 'none'; }); }
    $('lp-open').addEventListener('click', function () { verForm(true, 'entrar'); });
    $('lp-open2').addEventListener('click', function () { verForm(true, 'criar'); });
    $('lp-back').addEventListener('click', function () { verForm(false); });
    if (forcado) verForm(true, 'entrar');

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
        location.replace('/home');   /* logado: vai para o acesso rápido */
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

    }   /* fim do login */

    if (modo === 'login') {   /* a home não tem estação nem partículas (neve etc.); só o /login */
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
    }   /* fim do fundo por estação */

    /* se a sessão aparecer em outra aba, some com a tela */
    window.addEventListener('storage', function () {
      if (modo === 'home') { if (!temSessao()) location.replace('/login'); }
      else if (!forcado && temSessao()) location.replace('/home');
    });
  }

  if (auto) ligar();
})();
