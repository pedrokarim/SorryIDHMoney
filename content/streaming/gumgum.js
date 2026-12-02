// Boutons AniList / MAL / Info sur Gum Gum Streaming (WordPress, sans SPA).
// Page série : /{slug}-vostfr/ ou /{slug}-vf/ (article « page »).
// Page épisode : /{slug}-{n}-vostfr/ (article « post »).
(() => {
  /**
   * Page épisode : JSON-LD Article.articleSection[0] (ex. « Pokemon (2023) »).
   * Sinon : h1.entry-title, sans le numéro d'épisode ni le suffixe VOSTFR/VF.
   */
  function extractAnimeTitle() {
    const article = document.querySelector('article');
    if (!article) return null;

    if (article.classList.contains('post')) {
      for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
        try {
          const data = JSON.parse(script.textContent);
          const section = (data['@graph'] || [data]).find((item) => item['@type'] === 'Article' && item.articleSection?.length);
          if (section) return section.articleSection[0];
        } catch {
          // Bloc JSON-LD invalide : on passe au suivant.
        }
      }
    }

    const h1 = document.querySelector('h1.entry-title');
    const title = h1?.textContent.trim()
      .replace(/\s+\d+\s+(VOSTFR|VF)\s*:.*$/i, '') // « Titre 12 VOSTFR : nom de l'épisode »
      .replace(/\s+(VOSTFR|VF)$/i, '')
      .trim();
    return title || null;
  }

  SorryIDHMoney.animePlatform.start({
    name: 'GumGum',
    settingKey: 'enableGumgum',
    getTitle: extractAnimeTitle,
  });
})();
