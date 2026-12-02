/*
 * ShareX exporter : Mushoku Tensei Manga Online (https://w7.mushokutensei-manga.com,
 * le préfixe du domaine change avec le temps). Un site WordPress qui publie
 * chaque chapitre comme un article fait d'images.
 *
 * Mêmes règles que l'adaptateur de ShareX Manager (famille « article
 * WordPress ») :
 *
 * - un chapitre a l'adresse `/<série>-chapter-<numéro>/`, à la racine ou sous
 *   un dossier (`/manga/`) ;
 * - les pages sont les images servies par `img.mangarchive.com`, dans l'ordre
 *   du document : le logo et les bannières sont ailleurs (le logo du serveur
 *   d'images est servi par le site lui-même) ;
 * - le titre de l'article est « <série> Chapter <numéro> », parfois suivi d'un
 *   titre.
 *
 * La page ne montre pas de couverture de série.
 */
(() => {
  const { clean, imageAddress, pageLanguage } = SorryIDHMoney.sharexExporter.helpers;
  /** `/<série>-chapter-<numéro>/`, à la racine ou sous un seul dossier. Le numéro peut avoir une partie : « 86-5 ». */
  const CHAPTER_PATH = /^(?:\/[a-z0-9_-]{1,40})?\/((?:[a-z0-9_]+-)*?)chapter-(\d+(?:[-_.]\d+)?)(?:-[a-z0-9_-]{1,80})?\/?$/i;
  /** « <série> Chapter <numéro> », suivi ou non d'un titre. */
  const HEADING = /^(.*?)\s*\bchapter\s+\d+(?:[.-]\d+)?\b\s*(?:[-:–]\s*(.+))?$/i;
  const IMAGE_HOSTS = ["img.mangarchive.com"];

  /** Le titre de l'article : `h1.entry-title`, sinon le premier `h1`, sinon `og:title` sans le nom du site. */
  function heading(doc) {
    const h1 = doc.querySelector("h1.entry-title") ?? [...doc.querySelectorAll("h1")].find((element) => clean(element.textContent));
    if (h1) return clean(h1.textContent);
    const shared = clean(doc.querySelector('meta[property="og:title"]')?.content) ?? clean(doc.title);
    const site = clean(doc.querySelector('meta[property="og:site_name"]')?.content);
    // « <série> Chapter <numéro> - <nom du site> » : on s'arrête au nom du site.
    return shared && site && shared.endsWith(site) ? shared.slice(0, -site.length).replace(/\s*[-|–—]\s*$/, "") : shared;
  }

  SorryIDHMoney.sharexExporter.registerSite({
    id: "mushokutensei-manga",
    name: "Mushoku Tensei Manga Online",

    isChapter(url) {
      return CHAPTER_PATH.test(url.pathname);
    },

    async extract(ctx) {
      const match = CHAPTER_PATH.exec(ctx.url.pathname);
      if (!match) throw new Error("Cette page n’est pas un chapitre de Mushoku Tensei Manga Online (/manga/<série>-chapter-<numéro>/).");
      const doc = ctx.document;

      const pages = new Set();
      for (const img of doc.querySelectorAll("img")) {
        const url = imageAddress(img, ctx.url);
        if (url && IMAGE_HOSTS.includes(url.hostname)) pages.add(url.href);
      }
      if (pages.size === 0) throw new Error("Aucune image de chapitre sur cette page : le site a peut-être changé de mise en page.");

      const parsed = HEADING.exec(heading(doc) ?? "");
      return {
        series: clean(parsed?.[1]) ?? "Mushoku Tensei",
        chapterNumber: match[2].replace(/[-_]/, "."),
        chapterTitle: clean(parsed?.[2]),
        language: pageLanguage(doc, "en"),
        pages: [...pages].map((url) => ({ url })),
      };
    },
  });
})();
