// Boutons AniList / MAL / Info sur ADN (Animation Digital Network).
// Pages série (/video/{id}-{slug}) et épisode (/video/{id}-{slug}/{epId}-episode-{n}).
// ADN est une SPA React : le titre arrive après le chargement et l'URL change
// sans rechargement (géré par anime-platform.js avec `spa: true`).
(() => {
  /**
   * Titre de l'anime : JSON-LD d'abord (TVSeries.name sur la page série,
   * TVEpisode.partOfSeries.name sur l'épisode), puis le h1, puis og:title.
   */
  function extractAnimeTitle() {
    const path = location.pathname;
    if (!/^\/video\/\d+-.+/.test(path)) return null;
    const isEpisodePage = path.replace(/^\/video\//, '').split('/').filter(Boolean).length >= 2;

    const ldTitle = titleFromJsonLd(isEpisodePage);
    if (ldTitle) return ldTitle;

    // Sur la page épisode, le h1 mélange série et épisode : on ne le prend que sur la série.
    if (!isEpisodePage) {
      const h1 = document.querySelector('h1');
      if (h1) return h1.textContent.trim();
    }

    // « Titre - Anime en streaming… » (série) ou « Titre - 1 Épisode… » (épisode)
    const ogTitle = document.querySelector('meta[property="og:title"]')?.content;
    return ogTitle ? ogTitle.split(' - ')[0].trim() : null;
  }

  function titleFromJsonLd(isEpisodePage) {
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const data = JSON.parse(script.textContent);
        if (isEpisodePage && data['@type'] === 'TVEpisode' && data.partOfSeries?.name) return data.partOfSeries.name;
        if (!isEpisodePage && data['@type'] === 'TVSeries' && data.name) return data.name;
      } catch {
        // Bloc JSON-LD invalide : on passe au suivant.
      }
    }
    return null;
  }

  SorryIDHMoney.animePlatform.start({
    name: 'ADN',
    settingKey: 'enableAdn',
    getTitle: extractAnimeTitle,
    spa: true,
  });
})();
