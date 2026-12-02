// Boutons AniList / MAL / Info sur Crunchyroll : pages série (/series/) et
// épisode (/watch/). Crunchyroll est une SPA React (géré par anime-platform.js
// avec `spa: true`).
(() => {
  /** Titre de l'anime : JSON-LD d'abord, puis le DOM, puis og:title. */
  function extractAnimeTitle() {
    const path = location.pathname;
    const isSeriesPage = /^\/[a-z]{2}\/series\//.test(path);
    const isWatchPage = /^\/[a-z]{2}\/watch\//.test(path);
    if (!isSeriesPage && !isWatchPage) return null;

    const ldTitle = titleFromJsonLd(isWatchPage);
    if (ldTitle) return ldTitle;

    const ogTitle = document.querySelector('meta[property="og:title"]')?.content;
    if (isWatchPage) {
      const showLink = document.querySelector('a[data-t="show-title-link"]');
      if (showLink) return showLink.textContent.trim();
      if (ogTitle?.includes(' | ')) return ogTitle.split(' | ')[0].trim();
      return null;
    }

    const h1 = document.querySelector('h1');
    if (h1) return h1.textContent.trim();
    return ogTitle ? ogTitle.replace(/^Watch\s+/i, '').trim() : null;
  }

  /**
   * Page épisode : TVEpisode.partOfSeries.name.
   * Page série : TVSeries.name, sans son préfixe « Watch ».
   */
  function titleFromJsonLd(isWatchPage) {
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const data = JSON.parse(script.textContent);
        if (isWatchPage && data['@type'] === 'TVEpisode' && data.partOfSeries?.name) return data.partOfSeries.name;
        if (!isWatchPage && data['@type'] === 'TVSeries' && data.name) return data.name.replace(/^Watch\s+/i, '').trim();
      } catch {
        // Bloc JSON-LD invalide : on passe au suivant.
      }
    }
    return null;
  }

  SorryIDHMoney.animePlatform.start({
    name: 'Crunchyroll',
    settingKey: 'enableCrunchyroll',
    getTitle: extractAnimeTitle,
    spa: true,
  });
})();
