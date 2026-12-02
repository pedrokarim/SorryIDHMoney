// Boutons AniList / MAL / Info sur Voiranime (voiranime.com, voir-anime.to,
// voiranime.cx), et passage de l'épisode suivant au compagnon du lecteur.
(() => {
  /** Dernier segment d'une page d'épisode : {slug}-NN-vostfr ou {slug}-NN-vf. */
  const EPISODE_SLUG = /-(\d+)-(?:vostfr|vf)\/?$/;

  /** Numéro de l'épisode affiché, lu dans l'adresse, ou null hors page d'épisode. */
  function extractEpisodeNumber() {
    const match = location.pathname.match(EPISODE_SLUG);
    return match ? Number(match[1]) : null;
  }

  /**
   * Page épisode (/anime/{slug}/{slug}-NN-vostfr/) : le 2e élément du fil
   * d'Ariane, qui mène à la fiche. Page fiche (/anime/{slug}/) : le h1.
   */
  function extractAnimeTitle() {
    const path = location.pathname;
    const isEpisodePage = path.startsWith('/anime/') && EPISODE_SLUG.test(path);
    const parts = path.replace(/^\/|\/$/g, '').split('/');
    const isAnimePage = parts.length === 2 && parts[0] === 'anime';

    if (isAnimePage) {
      const h1 = document.querySelector('.post-title h1') || document.querySelector('h1');
      return h1?.textContent.trim() || null;
    }
    if (isEpisodePage) {
      const crumb = document.querySelector('.entry-header_wrap ol.breadcrumb li:nth-child(2) a')
        || document.querySelector('.c-breadcrumb ol.breadcrumb li:nth-child(2) a')
        || document.querySelector('ol.breadcrumb li:nth-child(2) a');
      return crumb?.textContent.trim() || null;
    }
    return null;
  }

  /**
   * Transmet l'épisode suivant au lecteur (carte « Épisode suivant »). On garde
   * le lecteur choisi : le site accepte `?host=` et ouvre alors le même.
   */
  async function setupEpisodeHandoff() {
    const nextLink = document.querySelector('.nav-next a.next_page, .nav-next a[href]');
    const playerFrame = document.getElementById('chapter-video-frame');
    if (!playerFrame) return;

    const getNext = () => {
      if (!nextLink?.href) return null;
      const url = new URL(nextLink.href);
      const host = document.querySelector('select.host-select')?.value;
      if (host) url.searchParams.set('host', host);
      return { url: url.href, label: (nextLink.title || nextLink.textContent || '').trim() };
    };

    try {
      const handoff = await SorryIDHMoney.episodeHandoff.registerEpisodePage({
        getNext,
        series: extractAnimeTitle() || '',
        findPlayer: () => playerFrame.querySelector('iframe'),
      });
      // Changer de lecteur remplace l'iframe (jQuery, sans événement natif).
      new MutationObserver((mutations) => {
        const swapped = mutations.some((m) => [...m.addedNodes].some((n) => n.tagName === 'IFRAME' || n.querySelector?.('iframe')));
        if (swapped) handoff.refresh();
      }).observe(playerFrame, { childList: true, subtree: true });
    } catch (error) {
      console.error('[Voiranime] Enchaînement des épisodes indisponible :', error);
    }
  }

  SorryIDHMoney.animePlatform.start({
    name: 'Voiranime',
    settingKey: 'enableVoiranime',
    getTitle: extractAnimeTitle,
    getEpisode: extractEpisodeNumber,
    onEnabled: setupEpisodeHandoff,
  });
})();
