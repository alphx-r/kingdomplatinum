/* nav.js — menu lateral ÚNICO do Kingdom Platinum: monta o menu INTEIRO (topo, hambúrguer, logo, links,
   Entrar, badge do player com o switch ADM/MOD e o ✕) e injeta o CSS do menu.
   Uso (no <body>, onde o menu deve ficar):
     <script src="/nav.js"></script>
   Opções no próprio <script>:  data-nav="index"   → no index, itens do app viram goTo(...) em vez de link
                                data-entrar="off"  → sem o botão Entrar (o index tem tela de login própria)
   Para mudar o menu em TODAS as páginas, edite só ITEMS / MAIS / o CSS abaixo.
   O botão Home e o "Mais" (modal com todos os links) também são montados aqui — o landing.js NÃO mexe no menu.
                                data-sub="datadex" → barra de abas do Datadex (Home, NationalDex, MoveDex...) logo abaixo do menu
                                data-adm="/rota"   → atalho "Editar · ADM/MOD" no menu; só aparece com o switch ADM/MOD ligado
                                data-dex="on"      → botão extra do Dex no topo (fichas: chama dxAbrir())
                                data-badge="auto"  → páginas sem login próprio: o badge sai da sessão kp_ficha_sessao
   Funções da página (opcionais): sair() ou fazerLogoutPlayer() = o ✕; navEntrar() = o botão Entrar (padrão: abre #lg).
   Páginas antigas, que ainda têm o próprio <nav> com <div id="nav-links">, continuam funcionando: nelas o nav.js só preenche a lista de links. */
(function () {
  if (window.KPNav) return;
  var cs = document.currentScript;
  var legacyBox = document.getElementById('nav-links');           // página antiga: já tem o <nav> e só quer os links
  var attr = function (n) { return (cs && cs.getAttribute(n)) || (legacyBox && legacyBox.getAttribute(n)) || ''; };
  var IDX = attr('data-nav') === 'index';
  var ENTRAR = attr('data-entrar') !== 'off';
  var SUB = attr('data-sub'), ADMURL = attr('data-adm'), DEX = attr('data-dex') === 'on', AUTO = attr('data-badge') === 'auto';
  var path = location.pathname.replace(/\/+$/, '') || '/';
  var g = function (id) { return document.getElementById(id); };

  var LOGO = 'https://raw.githubusercontent.com/alphx-r/kingdomplatinum/refs/heads/main/sprites/rpg/kp-logo-darkgray.png';
  var CSS = ":root{--sidenav-w:64px;--sidenav-w-open:220px}\nbody{padding-left:var(--sidenav-w);transition:padding-left .25s ease}\n.nav{display:flex;flex-direction:column;align-items:stretch;padding:0;width:var(--sidenav-w);height:100vh;height:100dvh;background:var(--nav-bg,var(--brand));position:fixed;top:0;left:0;z-index:9000;overflow:hidden;transition:width .25s ease;box-shadow:2px 0 12px rgba(0,0,0,.15)}\n.nav.expanded{width:var(--sidenav-w-open);box-shadow:4px 0 24px rgba(0,0,0,.3)}\n.nav-top{display:flex;align-items:center;gap:10px;padding:0 14px;height:58px;flex-shrink:0;border-bottom:1px solid rgba(255,255,255,.1)}\n.nav-hamburger{position:relative;display:flex;justify-content:center;align-items:center;width:36px;height:36px;min-width:36px;background:rgba(255,255,255,.1);border:1.5px solid rgba(255,255,255,.25);border-radius:8px;cursor:pointer;padding:0;flex-shrink:0;color:#fff;transition:background .2s,border-color .2s,color .2s}\n.nav-hamburger svg{width:18px;height:18px;display:block}\n#nav-player-badge.is-admin{border-color:rgba(255,255,255,.3)}\n.nav-logo{font-family:var(--font-title);font-size:15px;font-weight:700;color:#fff;letter-spacing:1px;white-space:nowrap;opacity:0;transition:opacity .2s;pointer-events:none}\n.nav.expanded .nav-logo{opacity:1;transition:opacity .3s ease .1s}\n.nav-logo span{color:var(--accent)}\n.nav-links{display:flex;flex-direction:column;gap:2px;padding:8px;overflow-y:auto;overflow-x:hidden;flex:1}\n.nav-link{display:flex;align-items:center;gap:12px;font-size:13px;font-weight:600;font-family:var(--font-body);padding:10px 12px;border-radius:10px;border:none;background:transparent;color:rgba(255,255,255,.7);cursor:pointer;transition:all .2s;white-space:nowrap;width:100%;text-align:left;text-decoration:none!important}\n.nav-link:hover,.nav-link:visited,.nav-link:active,.nav-link:focus{text-decoration:none!important}\n.nav-link:hover{background:rgba(255,255,255,.12);color:#fff}\n.nav-link.active{background:rgba(255,255,255,.18);color:#fff}\n.nav-link .nav-ico{font-size:17px;min-width:20px;text-align:center;flex-shrink:0;display:flex;align-items:center;justify-content:center}\n.nav-ico svg{width:17px;height:17px;display:block}\n.nav-link .nav-label{opacity:0;transition:opacity .15s;overflow:hidden}\n.nav.expanded .nav-link .nav-label{opacity:1;transition:opacity .25s ease .08s}\n.nav-drop-wrap{position:relative;display:flex;flex-direction:column}\n.nav-drop-btn{font-size:13px;font-weight:600;font-family:var(--font-body);padding:10px 12px;border-radius:10px;border:none;background:transparent;color:rgba(255,255,255,.7);cursor:pointer;transition:all .2s;display:flex;align-items:center;gap:12px;width:100%;text-align:left;white-space:nowrap}\n.nav-drop-btn:hover,.nav-drop-btn.open,.nav-drop-btn.active{background:rgba(255,255,255,.2);color:#fff}\n.nav-drop-btn .nav-ico{font-size:17px;min-width:20px;text-align:center;flex-shrink:0;display:flex;align-items:center;justify-content:center}\n.nav-drop-btn .nav-label{opacity:0;transition:opacity .15s;overflow:hidden;flex:1}\n.nav.expanded .nav-drop-btn .nav-label{opacity:1;transition:opacity .25s ease .08s}\n.nav-drop-btn .nav-drop-arrow{font-size:10px;line-height:1;opacity:0;transition:opacity .15s,transform .2s;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px}\n.nav.expanded .nav-drop-btn .nav-drop-arrow{opacity:1}\n.nav-drop-btn.open .nav-drop-arrow{transform:rotate(180deg)}\n.nav-drop-menu{display:none;flex-direction:column;gap:2px;padding:2px 0 2px 14px;margin-top:2px}\n.nav-drop-menu.open{display:flex}\n.nav-drop-item{font-size:12.5px;font-weight:600;font-family:var(--font-body);padding:9px 12px;border-radius:8px;border:none;background:transparent;color:rgba(255,255,255,.75);cursor:pointer;transition:all .15s;text-align:left;white-space:nowrap;display:flex;align-items:center;gap:10px}\n.nav-drop-item:hover{background:rgba(255,255,255,.15);color:#fff}\n.nav-bottom{padding:8px;border-top:1px solid rgba(255,255,255,.1);flex-shrink:0}\n.nav-login{font-size:12px;font-weight:700;font-family:var(--font-body);padding:10px 12px;border-radius:10px;border:1.5px solid rgba(255,255,255,.5);background:transparent;color:#fff;cursor:pointer;transition:all .2s;display:flex;align-items:center;gap:12px;width:100%;white-space:nowrap}\n.nav-login .nav-ico{font-size:16px;min-width:20px;text-align:center;flex-shrink:0;display:flex;align-items:center;justify-content:center}\n.nav-login .nav-label{opacity:0;transition:opacity .15s;overflow:hidden}\n.nav.expanded .nav-login .nav-label{opacity:1;transition:opacity .25s ease .08s}\n.nav-login:hover{background:var(--accent);border-color:var(--accent)}\n.nav-login.active{background:var(--accent);border-color:var(--accent)}\n.nav-overlay{display:none;position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:8999}\n.nav-overlay.open{display:block}\n#nav-player-badge{display:none;align-items:center;gap:0;justify-content:center;\n  background:rgba(255,255,255,.15);border:1.5px solid rgba(255,255,255,.3);\n  border-radius:20px;padding:8px 0;font-size:12px;font-weight:700;color:#fff;\n  width:100%;overflow:hidden;white-space:nowrap;}\n#nav-player-name{overflow:hidden;text-overflow:ellipsis;text-align:center;opacity:0;width:0;transition:opacity .15s}\n.nav-player-ico{width:14px;height:14px;flex-shrink:0;display:flex;align-items:center;justify-content:center}\n.nav-player-ico svg{width:14px;height:14px;display:block}\n.nav.expanded #nav-player-badge{gap:6px;padding:8px 10px;width:100%}\n.nav.expanded #nav-player-name{opacity:1;width:auto;flex:1;transition:opacity .25s ease .08s}\n#nav-player-badge .player-logout-btn{background:none;border:none;color:rgba(255,255,255,.6);cursor:pointer;\n  font-size:13px;padding:0 0 0 6px;line-height:1;transition:color .15s,opacity .15s;flex-shrink:0;\n  opacity:0;width:0;overflow:hidden;pointer-events:none;}\n.nav.expanded #nav-player-badge .player-logout-btn{opacity:1;width:auto;padding:0 0 0 6px;pointer-events:auto;transition:opacity .2s ease .08s}\n#nav-player-badge .player-logout-btn:hover{color:#fff}\na.nav-login,a.nav-drop-item{text-decoration:none}\na.nav-login{margin-bottom:6px}\n#nav-player-badge .kp-sw{display:none}\n.nav.expanded #nav-player-badge .kp-sw{display:block}\n#nav-player-badge .kp-role{display:none;margin:0}\n.nav.expanded #nav-player-badge .kp-role{display:block}\n#nav-player-badge.kp-staff{cursor:pointer}\n@media(max-width:768px){\n:root{--sidenav-w:0px}\nbody{padding-left:0!important}\nbody.nav-expanded{padding-left:0!important}\nbody.nav-expanded{padding-left:0!important}\n.nav{flex-direction:row;align-items:center;justify-content:flex-start;\n    width:100%!important;height:52px;padding:0 14px;\n    position:sticky;top:0;left:auto;\n    overflow:visible;box-shadow:0 2px 12px rgba(0,0,0,.25);}\n.nav.expanded{width:100%!important;box-shadow:0 2px 12px rgba(0,0,0,.25)}\n.nav-top{padding:0;height:auto;border-bottom:none;flex:0 0 auto;width:auto}\n.nav-logo{font-size:14px;opacity:1!important;pointer-events:auto}\n.nav-links{display:none;position:fixed;top:52px;left:0;right:0;\n    flex-direction:column;flex:none;padding:8px 10px 12px;\n    background:var(--nav-bg,var(--brand));box-shadow:0 6px 20px rgba(0,0,0,.3);\n    max-height:calc(100dvh - 52px);overflow-y:auto;gap:2px;}\n.nav.expanded .nav-links{display:flex}\n.nav-bottom{border-top:none;padding:0;flex:0 0 auto;display:flex;align-items:center;margin-left:auto}\n.nav-login{width:auto;padding:6px 12px;font-size:11px}\n.nav-login .nav-label{opacity:1!important;width:auto!important}\n#nav-player-badge,.nav.expanded #nav-player-badge{width:auto!important;min-width:0!important;flex-shrink:0;gap:14px!important;padding:11px 24px!important}\n#nav-player-name{opacity:1!important;width:auto!important;font-size:14px;letter-spacing:.2px}\n#nav-player-badge .player-logout-btn,.nav.expanded #nav-player-badge .player-logout-btn{opacity:1!important;width:auto!important;pointer-events:auto!important;padding:0!important;font-size:16px}\n.nav.expanded #nav-player-name{flex:none}\na.nav-login{margin:0 6px 0 0}\n#nav-player-badge,.nav.expanded #nav-player-badge{padding:9px 14px!important;gap:8px!important;max-width:42vw}\n.nav-bottom{min-width:0}\n#nav-player-badge .kp-sw,.nav.expanded #nav-player-badge .kp-sw{display:block!important;margin-left:0!important}\n#nav-player-badge .kp-role,.nav.expanded #nav-player-badge .kp-role{display:block!important}\n#nav-player-badge .kp-role,.nav #nav-player-badge .kp-role,.nav.expanded #nav-player-badge .kp-role{display:none!important}\n.nav #nav-player-badge #nav-player-name,.nav.expanded #nav-player-badge #nav-player-name{display:block!important;flex:0 1 auto;min-width:0;max-width:32vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.nav #nav-player-badge .player-logout-btn,.nav.expanded #nav-player-badge .player-logout-btn{display:inline-flex!important;align-items:center;justify-content:center;min-width:24px;height:24px}\n#nav-player-badge,.nav.expanded #nav-player-badge{max-width:56vw}\nhtml #main-nav #nav-player-badge,html #main-nav.expanded #nav-player-badge{box-sizing:border-box;width:34px!important;height:34px!important;min-width:34px!important;max-width:34px!important;padding:0!important;gap:0!important;border-radius:50%!important;justify-content:center!important;align-items:center!important;overflow:visible!important;cursor:pointer;-webkit-tap-highlight-color:transparent;flex-shrink:0}\nhtml #main-nav #nav-player-badge #nav-player-name,html #main-nav #nav-player-badge .kp-role,html #main-nav #nav-player-badge .kp-sw,html #main-nav #nav-player-badge .player-logout-btn{display:none!important}\nhtml #main-nav #nav-player-badge .nav-player-ico{display:flex!important;width:18px!important;height:18px!important;align-items:center;justify-content:center}\nhtml #main-nav #nav-player-badge .nav-player-ico svg{width:18px!important;height:18px!important}\nhtml #main-nav #nav-player-badge.kp-on{box-shadow:0 0 0 2px #3bb54a}\n}\n\n/* faixa de título de página (padrão do index): use <div class=\"kp-pagebar\"><h1>Título</h1></div> logo após o menu */\n:root{--kp-bar-h:58px}\n.kp-pagebar{position:sticky;top:0;z-index:8500;display:flex;align-items:center;justify-content:flex-start;height:var(--kp-bar-h);padding:0 22px;background:linear-gradient(90deg,var(--nav-bg,var(--brand)) 0%,color-mix(in srgb,var(--nav-bg,var(--brand)) 78%,var(--brand-mid) 22%) 100%);border-bottom:1px solid rgba(255,255,255,.1);box-shadow:0 2px 12px rgba(0,0,0,.18)}\n.kp-pagebar[hidden]{display:none}\n.kp-pagebar h1{margin:0;font-family:var(--font-title,'Cinzel',serif);font-weight:700;font-size:24px;line-height:1;letter-spacing:.5px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;text-shadow:0 1px 2px rgba(0,0,0,.25)}\n@media(max-width:768px){:root{--kp-bar-h:44px}.kp-pagebar{top:52px;padding:0 14px}.kp-pagebar h1{font-size:19px}}/* padrão do landing (opt-in): adicione class=kp-landing no <html>. Fundo único + menu transparente, conectados */:root{--kp-landing-bg:radial-gradient(900px 650px at 12% 35%,rgba(139,92,246,.42),transparent 62%),radial-gradient(800px 600px at 88% 8%,rgba(37,99,235,.38),transparent 60%),radial-gradient(700px 500px at 70% 100%,rgba(168,85,247,.22),transparent 60%),linear-gradient(180deg,#060a1e,#0c0f33 55%,#130a2b)}html.kp-landing{background:var(--kp-landing-bg);background-attachment:fixed;background-color:#0c0f33;min-height:100%}html.kp-landing body{background:transparent}html.kp-landing #main-nav{background:transparent;box-shadow:none;border-right:1px solid rgba(255,255,255,.08)}html.kp-landing #main-nav.expanded{background:rgba(9,11,38,.78);-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px);box-shadow:8px 0 30px rgba(0,0,0,.35)}html.kp-landing .nav-link,html.kp-landing .nav-drop-btn{border:1px solid transparent}html.kp-landing .nav-link:hover,html.kp-landing .nav-drop-btn:hover,html.kp-landing .nav-drop-btn.open,html.kp-landing .nav-drop-item:hover{background:linear-gradient(180deg,rgba(168,130,255,.30),rgba(99,102,241,.18));border-color:rgba(196,170,255,.55);color:#fff}html.kp-landing .nav-link.active,html.kp-landing .nav-drop-btn.active{background:linear-gradient(180deg,rgba(168,130,255,.30),rgba(99,102,241,.18));border-color:rgba(196,170,255,.75);color:#fff;box-shadow:0 0 0 1px rgba(196,170,255,.2),0 6px 18px rgba(139,92,246,.35)}html.kp-landing .nav-hamburger{background:rgba(255,255,255,.06);border-color:rgba(255,255,255,.16)}html.kp-landing .nav-hamburger:hover{background:linear-gradient(180deg,rgba(168,130,255,.30),rgba(99,102,241,.18));border-color:rgba(196,170,255,.6)}html.kp-landing .nav-top,html.kp-landing .nav-bottom{border-color:rgba(255,255,255,.08)}html.kp-landing .kp-pagebar{background:rgba(9,11,38,.35);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);border-bottom:1px solid rgba(255,255,255,.1);box-shadow:none}html.kp-landing .kp-sub{background:rgba(9,11,38,.55);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);border-bottom:1px solid rgba(255,255,255,.1);box-shadow:none}html.kp-landing #kp-pop.open{background:rgba(12,14,46,.94);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px)}@media(max-width:768px){html.kp-landing #main-nav{border-right:0;border-bottom:1px solid rgba(255,255,255,.08);background:rgba(9,11,38,.5);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:none}html.kp-landing #main-nav .nav-links{background:rgba(9,11,38,.94);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px)}}\n";
  /* menu, faixa de título e abas do Datadex com o mesmo degradê (fixed = um fundo só, sem emenda). Páginas kp-landing seguem com o menu transparente */
  CSS += 'html body #main-nav,html body .kp-pagebar,html body .kp-sub{background:var(--kp-landing-bg);background-attachment:fixed;background-color:#0c0f33}' +
    '@media(min-width:769px){html body #main-nav{border-right:1px solid rgba(255,255,255,.1)}}' +
    '@media(max-width:768px){html body #main-nav .nav-links{background:var(--kp-landing-bg);background-attachment:fixed;background-color:#0c0f33}}';
  CSS += 'html body #main-nav .nav-login,html body #main-nav .nav-login:visited{background:rgba(255,255,255,.08)!important;border-color:rgba(255,255,255,.35)!important;color:#fff!important}html body #main-nav .nav-login:hover,html body #main-nav .nav-login:focus-visible,html body #main-nav .nav-login:active,html body #main-nav .nav-login.active{background:linear-gradient(180deg,rgba(168,130,255,.30),rgba(99,102,241,.18))!important;border-color:rgba(196,170,255,.75)!important}';   /* Entrar sem amarelo */
  var ICO_MENU = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>';
  var ICO_CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>';
  var ICO_EDIT = '<span class="nav-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></span>';
  var SUBCSS = '.kp-sub{display:flex;flex-wrap:wrap;justify-content:center;gap:4px;padding:8px 12px;background:var(--nav-bg,var(--brand));border-bottom:1px solid rgba(63,232,255,.18);box-shadow:0 1px 24px rgba(0,0,0,.25);position:sticky;top:0;z-index:8000}' +
    '.kp-sub a{font:600 13px var(--font-body,sans-serif);padding:7px 16px;border-radius:20px;color:rgba(255,255,255,.7);text-decoration:none;white-space:nowrap;transition:all .2s}' +
    '.kp-sub a:hover{background:rgba(255,255,255,.12);color:#fff}.kp-sub a.on{background:rgba(255,255,255,.18);color:#fff}' +
    '@media(max-width:768px){.kp-sub{top:52px;flex-wrap:nowrap;justify-content:flex-start;overflow-x:auto;padding:6px 10px}.kp-sub a{padding:6px 12px;font-size:12px}}';
  var ICO_PAD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="11" rx="5.5"/><line x1="7" y1="10.5" x2="7" y2="14.5"/><line x1="5" y1="12.5" x2="9" y2="12.5"/><circle cx="16" cy="10.5" r="1" fill="currentColor" stroke="none"/><circle cx="18.2" cy="13.5" r="1" fill="currentColor" stroke="none"/></svg>';

  // t: go = goTo() no index / link nas demais · fichas = abrirFichas() no index · link = sempre link · pokegram = abrirPokegram()
  var ITEMS = [
  {k:"roller",l:"Rolador",h:"/encontro",m:["/", "/encontro", "/dados"],t:"go",i:"<span class=\"nav-ico\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"/><circle cx=\"8\" cy=\"8\" r=\"1\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"16\" cy=\"8\" r=\"1\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"8\" cy=\"16\" r=\"1\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"16\" cy=\"16\" r=\"1\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"12\" cy=\"12\" r=\"1\" fill=\"currentColor\" stroke=\"none\"/></svg></span>"},
  {k:"bioma",l:"Por Local",h:"/porlocal",m:["/bioma", "/porlocal"],t:"go",i:"<span class=\"nav-ico\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><polygon points=\"16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76\"/></svg></span>"},
  {k:"fichas",l:"Fichário",h:"/fichas",m:["/fichas"],t:"fichas",i:"<span class=\"nav-ico\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"/></svg></span>"},
  {k:"stores",l:"Stores",h:"/stores",m:["/stores", "/pokemart"],t:"link",i:"<span class=\"nav-ico\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 9l1.5-5h15L21 9\"/><path d=\"M4 9v11h16V9\"/><path d=\"M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0\"/><path d=\"M10 20v-5h4v5\"/></svg></span>"},
  {k:"missoes",l:"Quests Guild",h:"/missoes",m:["/missoes"],t:"link",i:"<span class=\"nav-ico\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M8 21h12a2 2 0 0 0 2-2v-2H10v2a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v3h4\"/><path d=\"M19 17V5a2 2 0 0 0-2-2H4\"/><path d=\"M15 8h-5\"/><path d=\"M15 12h-5\"/></svg></span>"},
  {k:"datadex",l:"Datadex",h:"/datadex",m:["/datadex", "/nationaldex", "/movedex", "/abilitydex", "/itemdex", "/npcdex"],t:"link",i:"<span class=\"nav-ico\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 19.5A2.5 2.5 0 0 1 6.5 17H20\"/><path d=\"M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z\"/></svg></span>"},
  {k:"eventos-hub",l:"Calendário",h:"/calendario",m:["/calendario"],t:"go",i:"<span class=\"nav-ico\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"4\" width=\"18\" height=\"18\" rx=\"2\"/><line x1=\"3\" y1=\"10\" x2=\"21\" y2=\"10\"/><line x1=\"8\" y1=\"2\" x2=\"8\" y2=\"6\"/><line x1=\"16\" y1=\"2\" x2=\"16\" y2=\"6\"/></svg></span>"},
  {k:"torneios",l:"Torneios",h:"/torneios",m:["/torneios"],t:"link",i:"<span class=\"nav-ico\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M8 21h8\"></path><path d=\"M12 17v4\"></path><path d=\"M7 4h10v5a5 5 0 0 1-10 0z\"></path><path d=\"M17 5h3v2a3 3 0 0 1-3 3\"></path><path d=\"M7 5H4v2a3 3 0 0 0 3 3\"></path></svg></span>"},
  {k:"tramas",l:"Tramas",h:"/tramas",m:["/tramas"],t:"go",i:"<span class=\"nav-ico\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 6.5C10.5 5.2 8.2 4.5 6 4.5c-1 0-2 .1-3 .4v13c1-.3 2-.4 3-.4 2.2 0 4.5.7 6 2 1.5-1.3 3.8-2 6-2 1 0 2 .1 3 .4v-13c-1-.3-2-.4-3-.4-2.2 0-4.5.7-6 2z\"/><path d=\"M12 6.5v13\"/></svg></span>"},
  {k:"pokegram",l:"Pokégram",h:null,m:[],t:"pokegram",i:"<span class=\"nav-ico\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z\"/><circle cx=\"12\" cy=\"13\" r=\"4\"/></svg></span>"}
  ];
  var MAIS = [['sistemas', 'Sistemas', '/sistemas'], ['ganhos', 'Ganhos', '/ganhos'], ['nature', 'Natures', '/nature'], ['batalhas', 'Batalhas', '/batalhas'], ['berries', 'Berries', '/berries'], ['bancos', 'Bancos', '/bancos'], ['ambrosia', 'Ambrosia Academy', '/ambrosiaacademy', 'link'], ['instrucoes', 'Instruções', '/sistemas?instrucoes=1', 'link']];   // 4º campo 'link' = página fora do index (link também no index)
  var MAIS_ICO = "<span class=\"nav-ico\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"5\" cy=\"12\" r=\"1.5\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"12\" cy=\"12\" r=\"1.5\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"19\" cy=\"12\" r=\"1.5\" fill=\"currentColor\" stroke=\"none\"/></svg></span>";


  /* ── Home + "Mais" (modal): fazem parte do menu, então moram AQUI (não no landing.js).
        Fora de iframe e do /adm e /api. Nesses casos o menu fica como era (sem Home, com o dropdown "Mais"). ── */
  var emIframe = false; try { emIframe = window.top !== window.self; } catch (e) { emIframe = true; }
  var EXTRAS = !emIframe && !/^\/(adm|api)(\/|$)/.test(path);
  var MAIS_SVG = {"sistemas": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><line x1=\"4\" y1=\"21\" x2=\"4\" y2=\"14\"></line><line x1=\"4\" y1=\"10\" x2=\"4\" y2=\"3\"></line><line x1=\"12\" y1=\"21\" x2=\"12\" y2=\"12\"></line><line x1=\"12\" y1=\"8\" x2=\"12\" y2=\"3\"></line><line x1=\"20\" y1=\"21\" x2=\"20\" y2=\"16\"></line><line x1=\"20\" y1=\"12\" x2=\"20\" y2=\"3\"></line><line x1=\"1\" y1=\"14\" x2=\"7\" y2=\"14\"></line><line x1=\"9\" y1=\"8\" x2=\"15\" y2=\"8\"></line><line x1=\"17\" y1=\"16\" x2=\"23\" y2=\"16\"></line></svg>", "ganhos": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"23 6 13.5 15.5 8.5 10.5 1 18\"></polyline><polyline points=\"17 6 23 6 23 12\"></polyline></svg>", "nature": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z\"></path><path d=\"M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12\"></path></svg>", "batalhas": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"14.5 17.5 3 6 3 3 6 3 17.5 14.5\"></polyline><line x1=\"13\" y1=\"19\" x2=\"19\" y2=\"13\"></line><line x1=\"16\" y1=\"16\" x2=\"20\" y2=\"20\"></line><line x1=\"19\" y1=\"21\" x2=\"21\" y2=\"19\"></line><polyline points=\"14.5 6.5 18 3 21 3 21 6 17.5 9.5\"></polyline><line x1=\"5\" y1=\"14\" x2=\"9\" y2=\"18\"></line><line x1=\"7\" y1=\"17\" x2=\"4\" y2=\"20\"></line><line x1=\"3\" y1=\"19\" x2=\"5\" y2=\"21\"></line></svg>", "berries": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"8\" cy=\"16\" r=\"4\"></circle><circle cx=\"16\" cy=\"16\" r=\"4\"></circle><path d=\"M8 12c0-4 3-7 6-9M16 12c0-5-2-8-4-9\"></path></svg>", "bancos": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><line x1=\"3\" y1=\"22\" x2=\"21\" y2=\"22\"></line><line x1=\"6\" y1=\"18\" x2=\"6\" y2=\"11\"></line><line x1=\"10\" y1=\"18\" x2=\"10\" y2=\"11\"></line><line x1=\"14\" y1=\"18\" x2=\"14\" y2=\"11\"></line><line x1=\"18\" y1=\"18\" x2=\"18\" y2=\"11\"></line><polygon points=\"12 2 20 7 4 7\"></polygon></svg>", "ambrosia": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M22 10 12 5 2 10l10 5 10-5z\"></path><path d=\"M6 12v5c3 3 9 3 12 0v-5\"></path></svg>", "instrucoes": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2z\"></path><path d=\"M22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7z\"></path></svg>"};
  var HOME_ICO = '<span class="nav-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/></svg></span>';
  var MAIS_BTN_ICO = '<span class="nav-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg></span>';
  var MAISCSS = 'html.kp-novato #kp-nav-home,html.kp-novato #kp-nav-mais{display:flex!important}' +
    '#kp-mais{border:1px solid rgba(196,170,255,.45);border-radius:18px;padding:18px;width:min(560px,92vw);max-height:86vh;overflow:auto;margin:auto;color:#fff;background:linear-gradient(180deg,#060a1e,#0c0f33 55%,#130a2b)}' +
    '#kp-mais::backdrop{background:rgba(2,3,16,.6)}' +
    '#kp-mais header{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;font:700 18px Cinzel,serif}' +
    '#kp-mais header button{background:none;border:0;color:#fff;font-size:18px;cursor:pointer}' +
    '#kp-mais nav{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:9px}' +
    '#kp-mais nav a{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;min-height:76px;padding:10px 5px;border-radius:13px;border:1px solid rgba(255,255,255,.16);text-align:center;text-decoration:none;color:#fff;font:700 12px/1.2 Nunito,sans-serif}' +
    '#kp-mais nav a:hover,#kp-mais nav a:focus-visible{background:linear-gradient(90deg,#4f3fa7,#4541a8)}' +
    '#kp-mais nav svg{width:20px;height:20px}';

  function ehNovato() {   /* recém-cadastrado: só Fichário e Sistemas (mesma regra do html.kp-novato) */
    try { var s = JSON.parse(localStorage.getItem('player_session')), n = localStorage.getItem('kp_novato'); return !!(s && s.nome && n != null && String(s.id) === n); } catch (e) { return false; }
  }
  function escH(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  /* mesma fonte do menu: ITEMS + MAIS (nada de lista paralela) */
  function maisLista() {
    var l = ITEMS.map(function (it) { return { t: it.l, h: it.t === 'pokegram' ? '#pokegram' : it.h, s: it.i.replace(/^<span class="nav-ico">|<\/span>$/g, '') }; })
      .concat(MAIS.map(function (m) { return { t: m[1], h: m[2], s: MAIS_SVG[m[0]] || '' }; }));
    return ehNovato() ? l.filter(function (x) { return x.h === '/fichas' || x.h === '/sistemas'; }) : l;
  }
  function abrirMais() {
    var dlg = g('kp-mais');
    if (!dlg) {
      dlg = document.createElement('dialog'); dlg.id = 'kp-mais'; document.body.appendChild(dlg);
      dlg.addEventListener('click', function (e) {
        if (e.target === dlg || (e.target.closest && e.target.closest('header button'))) return dlg.close();
        var a = e.target.closest && e.target.closest('a'); if (!a) return;
        var h = a.getAttribute('href');
        if (h === '#pokegram') { e.preventDefault(); if (typeof window.abrirPokegram === 'function') window.abrirPokegram(); else window.open('https://pokegramrpg.vercel.app/', '_blank', 'noopener'); }
        else if (h === '/fichas' && typeof window.abrirFichas === 'function') window.abrirFichas(e);
        dlg.close();
      });
    }
    dlg.innerHTML = '<header>Mais<button type="button" aria-label="Fechar">✕</button></header><nav>' +
      maisLista().map(function (x) { return '<a href="' + escH(x.h) + '">' + x.s + '<span>' + escH(x.t) + '</span></a>'; }).join('') + '</nav>';
    if (dlg.showModal) dlg.showModal();
    try { if (typeof window.closeSidenav === 'function') window.closeSidenav(); } catch (e) {}
  }
  document.addEventListener('click', function (e) {   /* delegado: vale para o menu completo e para páginas antigas (#nav-links) */
    if (e.target.closest && e.target.closest('#kp-nav-mais')) abrirMais();
  });

  function at(list) {
    return list.some(function (p) { return p === '/' ? path === '/' : (path === p || path.indexOf(p + '/') === 0); });
  }
  function lab(l) { return '<span class="nav-label">' + l + '</span>'; }

  function linksHtml() {
    var h = (EXTRAS ? '<a class="nav-link" id="kp-nav-home" href="/home">' + HOME_ICO + lab('Home') + '</a>\n' : '') + ITEMS.map(function (it) {
      var act = IDX ? it.k === 'roller' : at(it.m);
      var cls = 'nav-link' + (act ? ' active' : '');
      var inner = it.i + lab(it.l);
      // páginas sem abrirPokegram() (ex.: mapa) abrem o Pokégram direto em outra aba
      if (it.t === 'pokegram') return '<button class="' + cls + '" onclick="typeof abrirPokegram===\'function\'?abrirPokegram():window.open(\'https://pokegramrpg.vercel.app/\',\'_blank\',\'noopener\')">' + inner + '</button>';
      if (IDX && it.t === 'go') return '<button class="' + cls + '" onclick="goTo(\'' + it.k + '\',this)">' + inner + '</button>';
      if (IDX && it.t === 'fichas') return '<a class="' + cls + '" href="' + it.h + '" onclick="return abrirFichas(event)">' + inner + '</a>';
      // data-r: a página de fichas navega internamente (sem recarregar) nos links com esse atributo
      return '<a class="' + cls + '" href="' + it.h + '"' + (it.k === 'fichas' ? ' data-r' : '') + '>' + inner + '</a>';
    }).join('\n');
    if (ADMURL) h += '\n<a class="nav-link kp-adm-link" id="kp-adm-link" href="' + ADMURL + '" style="display:none">' + ICO_EDIT + lab('<span id="kp-adm-lab">Editar</span>') + '</a>';
    var maisAtivo = !IDX && MAIS.some(function (m) { return at([m[2].split('?')[0]]); });
    if (EXTRAS) return h + '\n<button type="button" class="nav-link' + (maisAtivo ? ' active' : '') + '" id="kp-nav-mais">' + MAIS_BTN_ICO + lab('Mais') + '</button>';
    /* iframe, /adm e /api: segue o dropdown "Mais" de antes */
    h += '\n<div class="nav-drop-wrap" id="nav-drop-wrap"><button class="nav-drop-btn' + (maisAtivo ? ' active' : '') + '" id="nav-drop-btn" onclick="toggleNavDrop(event)">' +
      MAIS_ICO + lab('Mais') + '<span class="nav-drop-arrow">▾</span></button><div class="nav-drop-menu" id="nav-drop-menu">' +
      MAIS.map(function (m) {
        return IDX && m[3] !== 'link'
          ? '<button class="nav-drop-item" onclick="goTo(\'' + m[0] + '\',null);closeNavDrop()">' + lab(m[1]) + '</button>'
          : '<a class="nav-drop-item" href="' + m[2] + '">' + lab(m[1]) + '</a>';
      }).join('') + '</div></div>';
    return h;
  }

  var st = document.createElement('style');
  st.id = 'kp-nav-css';
  /* faixa do título (.pmh): mesma altura da divisória sob o hambúrguer (58px) no desktop */
  var BAND = "/* faixa do título (.pmh): no desktop tem a mesma altura (58px) da divisória sob o hambúrguer do menu */@media(min-width:769px){ .pmh,.pmh.sm{height:58px!important;padding:0 12px!important;display:flex!important;align-items:center!important;transition:none!important} .pmh .pmw{width:100%}.pmh .pmht{flex-wrap:nowrap!important} .pmh .pmb b,.pmh.sm .pmb b{font-size:24px!important;line-height:1!important} .pmh .pmb span{line-height:1.1} .pmh .pmq,.pmh.sm .pmq{padding:9px 18px!important} .pmh .pmcart,.pmh.sm .pmcart{height:38px!important} .pmh .pmlg,.pmh.sm .pmlg{width:40px!important;height:40px!important}}";
  st.textContent = 'a.nav-drop-item,a.nav-drop-item:hover{text-decoration:none}' + BAND + 'html.kp-novato .nav-link:not([href="/fichas"]),html.kp-novato .nav-drop-item:not([href="/sistemas"]){display:none!important}' + MAISCSS;

  if (legacyBox) {
    /* página antiga: só a lista de links (o resto do menu é da própria página) */
    legacyBox.innerHTML = linksHtml();
    document.head.appendChild(st);
  } else {
    /* menu completo. CSS no INÍCIO do <head>: se a página ainda tiver regra própria, a dela prevalece */
    var css = document.createElement('style'); css.id = 'kp-nav-base'; css.textContent = CSS + '\na.nav-login,a.nav-drop-item{text-decoration:none}\na.nav-drop-item,a.nav-drop-item:hover{text-decoration:none}\n' + SUBCSS;
    document.head.insertBefore(css, document.head.firstChild);
    var nav = g('main-nav');
    if (!nav) {
      nav = document.createElement('nav'); nav.className = 'nav'; nav.id = 'main-nav';
      if (cs && cs.parentNode) cs.parentNode.insertBefore(nav, cs); else document.body.insertBefore(nav, document.body.firstChild);
    }
    nav.innerHTML =
      '<div class="nav-top">' +
        '<button class="nav-hamburger" id="nav-hamburger" onclick="toggleSidenav()" aria-label="Menu">' + ICO_MENU + '</button>' +
        (DEX ? '<button type="button" class="nav-dex" id="nav-dex" onclick="dxAbrir()" aria-label="Ver todos os Pokémon"></button>' : '') +
        '<div class="nav-logo"><img src="' + LOGO + '" style="height:26px;object-fit:contain;" alt="Kingdom Platinum"></div>' +
      '</div>' +
      '<div class="nav-links" id="nav-links">' + linksHtml() + '</div>' +
      '<div class="nav-bottom">' +
        (ENTRAR ? '<button class="nav-login" id="btn-entrar" onclick="KPNav.entrar()"><span class="nav-ico">' + ICO_PAD + '</span><span class="nav-label">Entrar</span></button>' : '') +
        '<div id="nav-player-badge">' +
          '<span id="nav-player-ico" class="nav-player-ico"></span>' +
          '<span id="nav-player-name">—</span>' +
          '<button class="player-logout-btn" onclick="KPNav.sair()" title="Sair">✕</button>' +
        '</div>' +
      '</div>';
    if (!g('nav-overlay')) {
      var ov = document.createElement('div'); ov.className = 'nav-overlay'; ov.id = 'nav-overlay'; ov.setAttribute('onclick', 'closeSidenavMobile()');
      nav.parentNode.insertBefore(ov, nav.nextSibling);
    }
    document.head.appendChild(st);
  }

  /* clique no badge do player (ADM/MOD) abre o /adm; o switch e o ✕ têm o próprio clique */
  var bdg = g('nav-player-badge');
  if (bdg) bdg.addEventListener('click', function (e) {
    if (e.target.closest('.kp-sw, .player-logout-btn')) return;
    if (window.KPAdm && KPAdm.isStaff()) location.href = '/adm';
  });

  /* ── barra de abas do Datadex (as páginas dex trocam entre si por aqui) ── */
  if (SUB === 'datadex' && !legacyBox && !g('kp-sub')) {
    var TABS = [['Home', '/datadex'], ['NationalDex', '/datadex/nationaldex', '/nationaldex'], ['MoveDex', '/datadex/movedex', '/movedex'],
      ['AbilityDex', '/datadex/abilitydex', '/abilitydex'], ['ItemDex', '/datadex/itemdex', '/itemdex'], ['NPCdex', '/datadex/npcdex', '/npcdex']];
    var sub = document.createElement('div'); sub.className = 'kp-sub'; sub.id = 'kp-sub';
    sub.innerHTML = TABS.map(function (t) {
      var on = t[0] === 'Home' ? path === '/datadex' : t.slice(1).some(function (p) { return path === p || path.indexOf(p + '/') === 0; });
      return '<a href="' + t[1] + '"' + (on ? ' class="on"' : '') + '>' + t[0] + '</a>';
    }).join('');
    var ancora = g('nav-overlay') || g('main-nav');
    if (ancora && ancora.parentNode) ancora.parentNode.insertBefore(sub, ancora.nextSibling);
  }

  /* ── atalho "Editar · ADM/MOD": só aparece com o switch ligado e acompanha o switch ao vivo ── */
  function syncAdm() {
    var a = g('kp-adm-link'); if (!a) return;
    var A = window.KPAdm, ok = !!(A && A.pode());
    a.style.display = ok ? '' : 'none';
    var l = g('kp-adm-lab'); if (l && A) l.textContent = 'Editar · ' + (A.papel() === 'mod' ? 'MOD' : 'ADM');
  }
  function ligarAdm() {
    syncAdm();
    if (window.KPAdm) { KPAdm.onChange(syncAdm); if (KPAdm.ready && KPAdm.ready.then) KPAdm.ready.then(syncAdm); }
  }
  if (ADMURL) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ligarAdm); else ligarAdm(); }

  /* ── badge automático (páginas sem login próprio): o nome vem da sessão do player ── */
  function badgeAuto() {
    var b = g('nav-player-badge'), n = g('nav-player-name'), ic = g('nav-player-ico'); if (!b || !n) return;
    var nome = '';   /* reconhece localStorage e sessionStorage; Fichário (kp_ficha_sessao) e login do index (player_session) */
    ['kp_ficha_sessao', 'player_session'].some(function (k) { return [localStorage, sessionStorage].some(function (S) { try { var s = JSON.parse(S.getItem(k)); if (s && s.nome) { nome = s.nome; return true; } } catch (e) {} return false; }); });
    var en = g('btn-entrar');   /* com sessão: esconde o Entrar e mostra o nome */
    if (nome) { if (n.textContent !== nome) n.textContent = nome; if (ic && !ic.firstChild) ic.innerHTML = ICO_PAD; b.style.display = 'flex'; if (en) en.style.display = 'none'; }
    else { b.style.display = 'none'; if (en) en.style.display = ''; }
  }
  if (AUTO && !legacyBox) {
    badgeAuto();
    window.addEventListener('storage', function (e) { if (e.key === 'kp_ficha_sessao' || e.key === 'player_session') badgeAuto(); });
  }

  /* index: mostra o badge na hora com o login salvo (player_session), sem esperar a rede; a página corrige depois (mostrarBadgePlayer) */
  if (IDX && !legacyBox) {
    var bn = g('nav-player-name'), bb = g('nav-player-badge'), bi = g('nav-player-ico');
    [localStorage, sessionStorage].some(function (S) { try { var s = JSON.parse(S.getItem('player_session')); if (s && s.nome && bn && bb) { if (!bn.textContent || bn.textContent === '—') bn.textContent = s.nome; if (bi && !bi.firstChild) bi.innerHTML = ICO_PAD; bb.style.display = 'flex'; return true; } } catch (e) {} return false; });
  }

  /* ── abrir/fechar o menu: reserva — se a página definir as dela (declaradas depois), as da página prevalecem ── */
  window.renderHamburgerIcon = window.renderHamburgerIcon || function () {
    var b = g('nav-hamburger'), n = g('main-nav'); if (!b) return;
    b.innerHTML = n && n.classList.contains('expanded') ? ICO_CLOSE : ICO_MENU;
  };
  window.openSidenav = window.openSidenav || function () {
    var n = g('main-nav'), b = g('nav-hamburger'), o = g('nav-overlay');
    if (n) n.classList.add('expanded'); if (b) b.classList.add('open');
    document.body.classList.add('nav-expanded'); if (o) o.classList.add('open'); window.renderHamburgerIcon();
  };
  window.closeSidenav = window.closeSidenav || function () {
    var n = g('main-nav'), b = g('nav-hamburger'), o = g('nav-overlay');
    if (n) n.classList.remove('expanded'); if (b) b.classList.remove('open');
    document.body.classList.remove('nav-expanded'); if (o) o.classList.remove('open');
    var m = g('nav-drop-menu'), d = g('nav-drop-btn'); if (m) m.classList.remove('open'); if (d) d.classList.remove('open');
    window.renderHamburgerIcon();
  };
  window.toggleSidenav = window.toggleSidenav || function () {
    var n = g('main-nav'); if (n && n.classList.contains('expanded')) window.closeSidenav(); else window.openSidenav();
  };
  window.closeSidenavMobile = window.closeSidenavMobile || function () { window.closeSidenav(); };
  window.toggleNavDrop = window.toggleNavDrop || function (e) {
    e.stopPropagation();
    var nav = g('main-nav');
    if (nav && !nav.classList.contains('expanded') && typeof window.openSidenav === 'function') window.openSidenav();
    var m = g('nav-drop-menu'), b = g('nav-drop-btn');
    var open = m.classList.toggle('open');
    b.classList.toggle('open', open);
    if (open) document.addEventListener('click', window.closeNavDrop, { once: true });
  };
  window.closeNavDrop = window.closeNavDrop || function () {
    var m = g('nav-drop-menu'), b = g('nav-drop-btn');
    if (m) m.classList.remove('open');
    if (b) b.classList.remove('open');
  };

  /* ── botões Entrar e ✕ (usam as funções da própria página) ── */
  window.KPNav = {
    entrar: function () {
      if (typeof window.closeSidenav === 'function') window.closeSidenav();
      if (typeof window.navEntrar === 'function') return window.navEntrar();
      if (window.KPLanding && window.KPLanding.abrir) return window.KPLanding.abrir();   /* tela de entrada (landing.js) */
      var d = g('lg'); if (d && d.showModal) return d.showModal();
      var ov = g('player-login-overlay'); if (ov) ov.style.display = 'flex';
    },
    sair: function () {
      var f = window.sair || window.fazerLogoutPlayer || window.logout;
      if (typeof f === 'function') return f();
      if (AUTO) { ['kp_ficha_sessao', 'player_session'].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} try { sessionStorage.removeItem(k); } catch (e) {} }); location.reload(); }
    }
  };
})();

/* ── CELULAR (até 768px): a pílula do player vira um botão redondo de 32px (ícone; anel verde = modo ADM/MOD ligado).
      Tocar abre um mini-menu: nome, switch do modo, Abrir painel (staff) e Sair. No desktop nada muda.
      Fica aqui no nav.js para valer em TODAS as páginas, mesmo as que têm uma cópia antiga do admin-player.js embutida
      (só usa a API pública KPAdm: papel, modoOn, pode, toggle, onChange). ── */
(function () {
  if (window.__kpRound) return; window.__kpRound = 1;
  var MQ = window.matchMedia ? window.matchMedia('(max-width:768px)') : { matches: false };
  var pop = null, ligado = false;
  var ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';
  var g = function (id) { return document.getElementById(id); };
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var A = function () { return window.KPAdm || null; };
  var st = document.createElement('style');
  st.textContent = '#kp-pop{display:none}' +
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
    '#kp-pop .kp-sw{box-sizing:border-box;flex:none;position:relative;display:block!important;width:30px;height:17px;padding:0;margin:0;border-radius:99px;border:1.5px solid rgba(255,255,255,.55);background:rgba(255,255,255,.18);cursor:pointer;transition:background .18s,border-color .18s}' +
    '#kp-pop .kp-sw i{position:absolute;top:1.5px;left:1.5px;width:11px;height:11px;border-radius:50%;background:#fff;transition:transform .18s}' +
    '#kp-pop .kp-sw.on{background:#3bb54a;border-color:#3bb54a}#kp-pop .kp-sw.on i{transform:translateX(13px)}' +
    '}';
  document.head.appendChild(st);

  function nome() { var e = g('nav-player-name'); return ((e && e.textContent) || '').replace(/^(ADM|MOD)\s+/, '').trim(); }
  function papel() { try { var a = A(); return a && a.papel ? a.papel() : null; } catch (e) { return null; } }
  function on() { try { var a = A(); return !!(a && a.pode && a.pode()); } catch (e) { return false; } }
  function anel() {
    var bd = g('nav-player-badge'); if (!bd) return;
    var ic = g('nav-player-ico'); if (ic && !ic.firstChild) ic.innerHTML = ICO;
    bd.classList.toggle('kp-on', on());
  }
  function sync() {
    anel();
    if (!pop) return;
    var p = papel(), o = on(), tipo = p === 'mod' ? 'MOD' : 'ADM';
    pop.innerHTML = '<div class="pn">' + esc(nome()) + '</div>' +
      (p ? '<div class="pr"><span>Modo ' + tipo + '</span><button type="button" class="kp-sw' + (o ? ' on' : '') + '" role="switch" aria-checked="' + (o ? 'true' : 'false') + '" aria-label="Modo ' + tipo + '" data-sw><i></i></button></div>' +
           '<a class="pb" href="/adm">Abrir painel</a>' : '') +
      '<button type="button" class="pb out" data-out>Sair</button>';
  }
  function fechar() { if (pop) pop.classList.remove('open'); }
  function abrir() {
    if (!pop) {
      pop = document.createElement('div'); pop.id = 'kp-pop';
      pop.addEventListener('click', function (e) {
        var t = e.target;
        if (t.closest && t.closest('[data-sw]')) { e.preventDefault(); var a = A(); if (a && a.toggle) a.toggle(); setTimeout(sync, 320); return; }
        if (t.closest && t.closest('[data-out]')) {
          e.preventDefault(); fechar();
          var b = document.querySelector('#nav-player-badge .player-logout-btn');
          if (b) b.click(); else if (window.KPNav && window.KPNav.sair) window.KPNav.sair();
        }
      });
      document.body.appendChild(pop);
    }
    if (pop.classList.contains('open')) { fechar(); return; }
    sync(); pop.classList.add('open');
  }
  /* captura o toque na pílula ANTES do clique antigo (que levava direto ao /adm); fecha o menu ao tocar fora */
  document.addEventListener('click', function (e) {
    if (!MQ.matches) return;
    var t = e.target;
    if (t.closest && t.closest('#nav-player-badge')) { e.preventDefault(); e.stopImmediatePropagation(); abrir(); return; }
    if (pop && pop.classList.contains('open') && !(t.closest && t.closest('#kp-pop'))) fechar();
  }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') fechar(); });
  if (MQ.addEventListener) MQ.addEventListener('change', function () { if (!MQ.matches) fechar(); });

  function iniciar() {
    anel();
    var n = g('nav-player-name'); if (n) new MutationObserver(anel).observe(n, { childList: true, characterData: true, subtree: true });
    var tent = 0, t = setInterval(function () {   /* o KPAdm pode chegar depois: liga o ouvinte assim que existir */
      var a = A(); tent++;
      if (a && a.onChange && !ligado) { ligado = true; a.onChange(function () { anel(); if (pop && pop.classList.contains('open')) sync(); }); if (a.ready && a.ready.then) a.ready.then(anel); anel(); }
      if (ligado || tent > 40) clearInterval(t);
    }, 250);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  window.addEventListener('storage', function () { anel(); });
})();
