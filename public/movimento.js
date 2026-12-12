/* Movimento do Bella Agenda — princípios de UX/animação aplicados sem
   copiar vídeo nenhum: números rolando ao mudar, tela esqueleto enquanto
   carrega, elemento compartilhado (o card tocado cresce e vira a tela),
   noção de origem, mudança visível e movimento que dá para interromper.
   Nada aqui atrasa o uso: tudo é curto, não recebe toque por cima e
   respeita quem prefere menos movimento no aparelho. */
(function () {
  function menosMovimento() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* ---- números rolando: o valor desliza até o novo, não pula ---- */
  var anteriores = new Map();
  function formatar(v, fmt) {
    if (fmt === 'money') return 'R$ ' + (v / 100).toFixed(2).replace('.', ',');
    if (fmt === 'nota') return (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');
    return String(Math.round(v));
  }
  function rolar(el) {
    var alvo = Number(el.getAttribute('data-value'));
    if (!isFinite(alvo)) return;
    var fmt = el.getAttribute('data-roll') || 'int';
    var chave = el.getAttribute('data-roll-key');
    var de;
    if (chave && anteriores.has(chave)) de = anteriores.get(chave);
    else if (el.hasAttribute('data-from')) de = Number(el.getAttribute('data-from')) || 0;
    else de = 0;
    if (chave) anteriores.set(chave, alvo);
    if (el._rollRaf) cancelAnimationFrame(el._rollRaf); /* interrompível */
    if (menosMovimento() || de === alvo) { el.textContent = formatar(alvo, fmt); return; }
    var inicio = null, dur = 680;
    function passo(t) {
      if (!el.isConnected) return; /* tela trocou no meio: para sem travar */
      if (inicio === null) inicio = t;
      var p = Math.min(1, (t - inicio) / dur);
      var e = 1 - Math.pow(1 - p, 3); /* rápido no começo, assenta no fim */
      el.textContent = formatar(de + (alvo - de) * e, fmt);
      if (p < 1) el._rollRaf = requestAnimationFrame(passo);
      else { el.textContent = formatar(alvo, fmt); el._rollRaf = null; }
    }
    el._rollRaf = requestAnimationFrame(passo);
  }
  function animarNumeros(raiz) {
    (raiz || document).querySelectorAll('[data-roll]').forEach(rolar);
  }

  /* ---- mudança visível: o item que mudou pulsa uma vez ---- */
  function destacar(el) {
    if (!el) return;
    el.classList.remove('mudou');
    void el.offsetWidth;
    el.classList.add('mudou');
    setTimeout(function () { el.classList.remove('mudou'); }, menosMovimento() ? 60 : 1500);
  }

  /* ---- elemento compartilhado: o card tocado cresce e vira a tela ----
     Um clone voa do lugar do toque até o destino e desvanece por cima;
     a tela de verdade já está montada e tocável embaixo, sem espera. */
  function elementoCompartilhado(origem, destino) {
    if (!origem || !destino || menosMovimento()) return;
    var a = origem.getBoundingClientRect(), b = destino.getBoundingClientRect();
    if (!a.width || !b.width || a.bottom < 0 || a.top > innerHeight) return;
    var clone = origem.cloneNode(true);
    clone.removeAttribute('id');
    clone.querySelectorAll('[id]').forEach(function (n) { n.removeAttribute('id'); });
    clone.querySelectorAll('video').forEach(function (v) { v.remove(); });
    clone.className += ' voando';
    clone.setAttribute('aria-hidden', 'true');
    clone.style.cssText = 'position:fixed;left:' + a.left + 'px;top:' + a.top + 'px;'
      + 'width:' + a.width + 'px;height:' + a.height + 'px;margin:0;z-index:90;'
      + 'pointer-events:none;transform-origin:0 0;will-change:transform,opacity;';
    document.body.appendChild(clone);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        clone.style.transition = 'transform .55s cubic-bezier(.34,1.22,.64,1),opacity .45s ease .12s';
        clone.style.transform = 'translate(' + (b.left - a.left) + 'px,' + (b.top - a.top) + 'px)'
          + ' scale(' + (b.width / a.width) + ',' + (b.height / a.height) + ')';
        clone.style.opacity = '0';
      });
    });
    setTimeout(function () { clone.remove(); }, 680);
  }

  /* ---- noção de origem: a tela nasce de onde a pessoa tocou ---- */
  function origemDoToque(el, evento) {
    if (!el) return;
    var r = el.getBoundingClientRect();
    var x = evento && evento.clientX ? evento.clientX - r.left : r.width / 2;
    var y = evento && evento.clientY ? evento.clientY - r.top : r.height / 2;
    el.style.setProperty('--ox', Math.max(0, Math.min(100, x / r.width * 100)) + '%');
    el.style.setProperty('--oy', Math.max(0, Math.min(100, y / r.height * 100)) + '%');
  }

  window.BellaMov = {
    menosMovimento: menosMovimento,
    animarNumeros: animarNumeros,
    destacar: destacar,
    elementoCompartilhado: elementoCompartilhado,
    origemDoToque: origemDoToque,
    formatar: formatar
  };
  window.animarNumeros = animarNumeros;
  window.destacarMudanca = destacar;
})();
