// Règle commune à tous les sites : quand le <body> porte la classe « no-touch »
// et un overflow caché (en ligne ou par CSS), la page ne défile plus. On rend
// le défilement, et on le rend à nouveau si le site le recoupe.
(() => {
  function fixNoTouchOverflow() {
    const body = document.body;
    if (!body?.classList.contains('no-touch')) return;
    const computed = getComputedStyle(body);
    if (computed.overflow === 'hidden' || computed.overflowX === 'hidden' || computed.overflowY === 'hidden') {
      body.style.setProperty('overflow', 'visible', 'important');
      body.style.setProperty('overflow-x', 'visible', 'important');
      body.style.setProperty('overflow-y', 'visible', 'important');
    }
  }

  fixNoTouchOverflow();
  if (document.body) {
    new MutationObserver(fixNoTouchOverflow).observe(document.body, {
      attributes: true,
      attributeFilter: ['style', 'class'],
    });
  }
})();
