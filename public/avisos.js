/* Avisos bonitos do Bella Agenda — nada de caixinha branca do navegador.
   toastAviso('Visual salvo ✓')            -> recado creme/vinho que some sozinho
   toastAviso('Algo deu errado', 'erro')   -> recado de erro, fica um pouco mais
   await confirmarAviso({titulo, mensagem, acao}) -> modal próprio, true/false */
(function () {
  var toastEl = null, toastTimer = null;
  function menosMovimento() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function toastAviso(mensagem, tipo) {
    if (!document.body) return;
    if (toastEl) toastEl.remove();
    clearTimeout(toastTimer);
    toastEl = document.createElement('div');
    toastEl.className = 'toast-aviso' + (tipo === 'erro' ? ' erro' : '');
    toastEl.setAttribute('role', tipo === 'erro' ? 'alert' : 'status');
    toastEl.setAttribute('aria-live', 'polite');
    var icone = document.createElement('span');
    icone.className = 'toast-icone';
    icone.setAttribute('aria-hidden', 'true');
    icone.textContent = tipo === 'erro' ? '!' : '✓';
    var texto = document.createElement('span');
    texto.textContent = String(mensagem == null ? '' : mensagem);
    toastEl.appendChild(icone);
    toastEl.appendChild(texto);
    toastEl.addEventListener('click', esconderToast);
    document.body.appendChild(toastEl);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { if (toastEl) toastEl.classList.add('on'); });
    });
    toastTimer = setTimeout(esconderToast, tipo === 'erro' ? 5200 : 3400);
  }

  function esconderToast() {
    clearTimeout(toastTimer);
    if (!toastEl) return;
    var el = toastEl;
    toastEl = null;
    el.classList.remove('on');
    el.classList.add('saindo'); /* desce com molinha no fim, sem receber toque */
    setTimeout(function () { el.remove(); }, menosMovimento() ? 0 : 430);
  }

  function confirmarAviso(opcoes) {
    var o = typeof opcoes === 'string' ? { mensagem: opcoes } : (opcoes || {});
    var titulo = o.titulo || 'Tem certeza?';
    var mensagem = o.mensagem || '';
    var acao = o.acao || 'Confirmar';
    return new Promise(function (resolve) {
      var antes = document.activeElement;
      var fundo = document.createElement('div');
      fundo.className = 'modal-back confirm-back';

      var caixa = document.createElement('div');
      caixa.className = 'modal confirm-modal';
      caixa.setAttribute('role', 'alertdialog');
      caixa.setAttribute('aria-modal', 'true');
      caixa.setAttribute('aria-labelledby', 'confirmTitulo');
      if (mensagem) caixa.setAttribute('aria-describedby', 'confirmTexto');

      var flor = document.createElement('div');
      flor.className = 'confirm-flor';
      flor.setAttribute('aria-hidden', 'true');
      flor.textContent = '✿';

      var h = document.createElement('h2');
      h.id = 'confirmTitulo';
      h.className = 'center';
      h.textContent = titulo;

      caixa.appendChild(flor);
      caixa.appendChild(h);

      if (mensagem) {
        var p = document.createElement('p');
        p.id = 'confirmTexto';
        p.className = 'muted center confirm-texto';
        p.textContent = mensagem;
        caixa.appendChild(p);
      }

      var acoes = document.createElement('div');
      acoes.className = 'modal-actions';
      var cancelar = document.createElement('button');
      cancelar.type = 'button';
      cancelar.className = 'btn ghost';
      cancelar.textContent = 'Cancelar';
      var confirmar = document.createElement('button');
      confirmar.type = 'button';
      confirmar.className = 'btn';
      confirmar.textContent = acao;
      acoes.appendChild(cancelar);
      acoes.appendChild(confirmar);
      caixa.appendChild(acoes);
      /* noção de origem: a telinha nasce de onde a pessoa tocou */
      if (antes && antes.getBoundingClientRect) {
        var r = antes.getBoundingClientRect();
        if (r.width) caixa.style.transformOrigin =
          Math.max(0, Math.min(100, (r.left + r.width / 2) / innerWidth * 100)) + '% 100%';
      }
      fundo.appendChild(caixa);
      document.body.appendChild(fundo);
      document.body.classList.add('modal-aberto');

      var pronto = false;
      function fechar(valor) {
        if (pronto) return;
        pronto = true;
        document.removeEventListener('keydown', aoTeclar, true);
        fundo.classList.add('saindo');
        setTimeout(function () {
          fundo.remove();
          if (!document.querySelector('.modal-back')) document.body.classList.remove('modal-aberto');
        }, menosMovimento() ? 0 : 390);
        if (antes && antes.focus) { try { antes.focus(); } catch (e) {} }
        resolve(valor);
      }
      function aoTeclar(e) {
        if (e.key === 'Escape') { e.preventDefault(); fechar(false); }
        if (e.key === 'Tab') {
          var botoes = [cancelar, confirmar];
          var i = botoes.indexOf(document.activeElement);
          e.preventDefault();
          botoes[(i + (e.shiftKey ? botoes.length - 1 : 1)) % botoes.length].focus();
        }
      }
      cancelar.addEventListener('click', function () { fechar(false); });
      confirmar.addEventListener('click', function () { fechar(true); });
      fundo.addEventListener('click', function (e) { if (e.target === fundo) fechar(false); });
      document.addEventListener('keydown', aoTeclar, true);
      /* foco no Cancelar: um toque sem querer não exclui nada */
      setTimeout(function () { cancelar.focus(); }, 60);
    });
  }

  window.toastAviso = toastAviso;
  window.confirmarAviso = confirmarAviso;
})();
