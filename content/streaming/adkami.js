// Boutons AniList / MAL / Info sur ADKami : pages épisode (/anime/{id}/...)
// et info (/anime/{id}/info). Site rendu côté serveur, sans navigation SPA.
(() => {
  /** Le JSON-LD de la page épisode donne le nom et, souvent, l'identifiant MAL. */
  function readJsonLd() {
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const data = JSON.parse(script.textContent);
        if (data.name && data.main_url) return { name: data.name, malId: data.mal_id || null };
      } catch {
        // Bloc JSON-LD invalide : on passe au suivant.
      }
    }
    return null;
  }

  /** Sur la page épisode, le h1 vaut « Titre - Episode X vostfr » : on garde le titre. */
  function titleFromDom() {
    const h1 = document.querySelector('h1.title-header-video');
    return h1?.textContent.trim().replace(/\s*-\s*Episode\s+\d+.*$/i, '').trim() || null;
  }

  if (!location.pathname.startsWith('/anime/')) return;
  const ld = readJsonLd();

  SorryIDHMoney.animePlatform.start({
    name: 'ADKami',
    settingKey: 'enableAdkami',
    getTitle: () => ld?.name || titleFromDom(),
    // Si AniList ne donne pas de lien MAL, celui de la page fait l'affaire.
    getMalFallback: () => (ld?.malId ? `https://myanimelist.net/anime/${ld.malId}` : null),
  });
})();
