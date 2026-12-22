/* Lembrete de intervalo entre commits (abilitydex_adm e movedex_adm).
   Depois de um commit, mostra uma contagem de 5 min ao lado do botão de commitar. Commitar antes do fim pede confirmação;
   não bloqueia. 5 min é o tempo que o raw.githubusercontent (de onde o site lê os JSON) pode levar para mostrar o arquivo novo.
   O horário fica no localStorage: vale para todas as abas e sobrevive a recarregar a página.
   Uso: KPTimer.ligar(tipo, idDoBotao) · KPTimer.marcar(tipo) após commitar · KPTimer.confirmar(tipo) antes de commitar. */
(function () {
  var ESPERA = 5 * 60 * 1000, ligados = {}, relogio = null;
  var chave = function (t) { return 'kp_ultimo_commit_' + t; };
  function falta(t) {
    var v = 0; try { v = +localStorage.getItem(chave(t)) || 0; } catch (e) {}
    var passou = Date.now() - v;
    return v && passou >= 0 && passou < ESPERA ? ESPERA - passou : 0;
  }
  function mmss(ms) { var s = Math.ceil(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function pintar() {
    var algum = false;
    Object.keys(ligados).forEach(function (t) {
      var ms = falta(t), el = ligados[t];
      el.style.display = ms ? '' : 'none';
      if (ms) { algum = true; el.textContent = '⏱️ Próximo commit em ' + mmss(ms); }
    });
    if (algum && !relogio) relogio = setInterval(pintar, 1000);
    if (!algum && relogio) { clearInterval(relogio); relogio = null; }
  }
  window.KPTimer = {
    ligar: function (t, idBotao) {
      var b = document.getElementById(idBotao); if (!b) return;
      var el = document.createElement('span');
      el.id = 'kp-timer-' + t;
      el.title = 'Você commitou há pouco. Espere a contagem terminar antes do próximo commit: o site pode levar até 5 minutos para mostrar a versão nova.';
      el.style.cssText = 'display:none;padding:5px 10px;border-radius:99px;background:#fff3cd;border:1px solid #e0b84c;color:#6b4e00;font-size:11px;font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums';
      b.insertAdjacentElement('afterend', el);
      ligados[t] = el; pintar();
    },
    marcar: function (t) { try { localStorage.setItem(chave(t), String(Date.now())); } catch (e) {} pintar(); },
    confirmar: function (t) {
      var ms = falta(t);
      return !ms || confirm('⏱️ Você commitou há pouco. O recomendado é esperar mais ' + mmss(ms) + ' antes do próximo commit.\n\nSuas edições continuam nesta aba enquanto ela estiver aberta.\n\nOK = commitar mesmo assim\nCancelar = esperar');
    }
  };
  window.addEventListener('storage', function (e) { if (e.key && e.key.indexOf('kp_ultimo_commit_') === 0) pintar(); });
})();
