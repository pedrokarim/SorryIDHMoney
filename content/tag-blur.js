/*
 * Flou des vignettes selon leurs tags, sur les galeries d'images.
 *
 * Chargé sur tous les sites, mais il ne fait rien tant que la page n'a pas de
 * grille de vignettes à tags (`.thumb .preview`, `.post-preview-image`). La
 * liste des tags à flouter n'est pas dans le dépôt : elle vit dans
 * `chrome.storage.local` (clé `blurTags`), remplie depuis les paramètres
 * (section « Avancé »). Sans liste, rien n'est flouté.
 *
 * Chaque vignette floutée garde un bouton pour l'afficher ou la reflouter. Les
 * images générées par IA (tags ai-created, ai-generated) portent une pastille.
 */
(() => {
  const THUMB_SELECTOR = '.thumb .preview, .post-preview-image';
  const GRID_SELECTOR = '#content .content';
  const AI_TAGS = ['ai-created', 'ai-generated'];
  const BLUR = 'blur(15px)';
  const BADGE_COLOR = '#FF761C';

  const grid = document.querySelector(GRID_SELECTOR);
  if (!grid && !document.querySelector(THUMB_SELECTOR)) return;

  let blurTags = new Set();
  /** Vignettes qui portent déjà leur pastille IA, et vignettes déjà floutées. */
  const aiMarked = new WeakSet();
  const blurred = new WeakSet();
  const toggles = [];

  /**
   * Calques posés par-dessus la grille (bannières, fenêtres déplaçables). Le
   * script tourne sur toutes les galeries : seuls les enfants directs de
   * <body> avec un z-index en ligne partent, pas les menus du site.
   */
  function removeOverlays() {
    document.querySelector('#party-mayhem')?.remove();
    document.querySelector('#draggableElement')?.remove();
    for (const div of document.querySelectorAll('body > div')) {
      if (div.style.zIndex) div.remove();
    }
  }

  function tagsOf(image) {
    const text = image.getAttribute('title') || Object.values(image.dataset || {}).join(' ');
    return text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  }

  function badge(text, position) {
    const node = document.createElement('div');
    Object.assign(node.style, {
      position: 'absolute', ...position,
      width: '30px', height: '30px', borderRadius: '50%',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      backgroundColor: BADGE_COLOR, color: '#000', pointerEvents: 'all',
    });
    node.textContent = text;
    return node;
  }

  function process(image) {
    const tags = tagsOf(image);
    const tile = image.parentElement;
    if (!tags.length || !tile?.parentElement) return;
    tile.parentElement.style.position = 'relative';

    if (!aiMarked.has(image) && tags.some((tag) => AI_TAGS.includes(tag))) {
      aiMarked.add(image);
      tile.appendChild(badge('AI', { left: '1px', top: '1px' }));
    }

    if (blurred.has(image) || !image.hasAttribute('src') || !tags.some((tag) => blurTags.has(tag))) return;
    blurred.add(image);
    image.style.filter = BLUR;
    const toggle = badge('x', { right: '1px', bottom: '1px' });
    toggle.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const isBlurred = image.style.filter === BLUR;
      image.style.filter = isBlurred ? '' : BLUR;
      toggle.textContent = isBlurred ? 'o' : 'x';
    });
    tile.appendChild(toggle);
    toggles.push({ image, toggle });
  }

  function scan(root = document) {
    if (root.nodeType !== Node.ELEMENT_NODE && root !== document) return;
    if (root.matches?.(THUMB_SELECTOR)) process(root);
    root.querySelectorAll?.(THUMB_SELECTOR).forEach(process);
  }

  /** Liste modifiée dans les paramètres : on retire le flou posé et on repasse sur la page. */
  function reset() {
    for (const { image, toggle } of toggles.splice(0)) {
      image.style.filter = '';
      toggle.remove();
      blurred.delete(image);
    }
    scan();
  }

  function setTags(list) {
    blurTags = new Set((Array.isArray(list) ? list : []).map((tag) => String(tag).trim().toLowerCase()).filter(Boolean));
  }

  chrome.storage.local.get({ blurTags: [] }, ({ blurTags: list }) => {
    setTags(list);
    removeOverlays();
    scan();
    if (grid) {
      new MutationObserver((mutations) => {
        for (const mutation of mutations) mutation.addedNodes.forEach(scan);
      }).observe(grid, { childList: true, subtree: true });
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.blurTags) return;
    setTags(changes.blurTags.newValue);
    reset();
  });
})();
