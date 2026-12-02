/*
 * ShareX exporter : Lelscans (https://lelscans.net).
 *
 * Mêmes règles que l'adaptateur de ShareX Manager :
 *
 * - un chapitre a l'adresse `/scan-<série>/<chapitre>/<page>`, la page
 *   pouvant manquer ;
 * - une page du lecteur ne montre qu'UNE image
 *   (`/mangas/<série>/<chapitre>/<n>.<ext>`), et porte un lien numéroté vers
 *   chaque page du chapitre ;
 * - l'extension change d'une page à l'autre : l'adresse d'une image ne se
 *   devine pas, elle se lit dans la page du lecteur qui la montre.
 *
 * L'image de la page ouverte se lit dans le document ; pour les autres, la
 * page du lecteur est lue par `ctx.fetchText`, une à la fois, avec une pause
 * entre deux. `og:image` est la couverture de la série
 * (`/mangas/<série>/thumb_cover.jpg`).
 */
(() => {
  const { clean, escapeRegExp, sleep, humanizeSlug, pageLanguage } = SorryIDHMoney.sharexExporter.helpers;
  /** `/scan-<série>/<chapitre>` ou `/scan-<série>/<chapitre>/<page>`. */
  const CHAPTER_PATH = /^\/scan-([a-z0-9][a-z0-9_-]{0,150})\/(\d[0-9a-z._-]{0,19})(?:\/(\d{1,4}))?\/?$/i;
  /** L'image d'une page : `/mangas/<série>/<chapitre>/<fichier>`. Les couvertures sont un étage plus haut. */
  const PAGE_IMAGE_PATH = /^\/mangas\/[^/]+\/[^/]+\/[^/]+\.(?:png|jpe?g|webp|gif)$/i;
  const COVER_PATH = /^\/mangas\/[^/]+\/[^/]*cover[^/]*\.(?:png|jpe?g|webp|gif)$/i;
  /** Pause entre deux pages du lecteur lues : le site sert une image par page. */
  const READER_DELAY_MS = 600;

  /** L'image que montre une page du lecteur, sur le domaine du site. */
  function shownImage(doc, base) {
    for (const img of doc.querySelectorAll("img[src]")) {
      try {
        const url = new URL(img.getAttribute("src").trim(), base);
        if (url.hostname === base.hostname && PAGE_IMAGE_PATH.test(url.pathname)) return url.href;
      } catch {
        // Adresse illisible : image suivante.
      }
    }
    return undefined;
  }

  /**
   * Les numéros des pages du chapitre, d'après les liens du lecteur. Les liens
   * « Prec » et « Suiv » mènent aux mêmes adresses : seuls comptent ceux dont
   * le texte est le numéro de la page.
   */
  function pageNumbers(doc, slug, chapter) {
    const pattern = new RegExp(`^/scan-${escapeRegExp(slug)}/${escapeRegExp(chapter)}/(\\d{1,4})/?$`, "i");
    const numbers = new Set();
    for (const link of doc.querySelectorAll("a[href]")) {
      const number = pattern.exec(link.pathname ?? "")?.[1];
      if (number && clean(link.textContent) === number) numbers.add(number);
    }
    return [...numbers].sort((left, right) => Number(left) - Number(right));
  }

  SorryIDHMoney.sharexExporter.registerSite({
    id: "lelscans",
    name: "Lelscans",

    isChapter(url) {
      return CHAPTER_PATH.test(url.pathname);
    },

    async extract(ctx) {
      const doc = ctx.document;
      const match = CHAPTER_PATH.exec(ctx.url.pathname);
      if (!match) throw new Error("Cette page n’est pas un chapitre Lelscans (/scan-<série>/<chapitre>).");
      const slug = match[1].toLowerCase();
      const chapter = match[2];
      const readerAddress = (number) => `${ctx.url.origin}/scan-${slug}/${chapter}/${number}`;

      const shown = shownImage(doc, ctx.url);
      if (!shown) throw new Error("Aucune image de chapitre sur cette page : le site a peut-être changé de mise en page.");
      let numbers = pageNumbers(doc, slug, chapter);
      // Sans numéro dans l'adresse, le lecteur montre la première page.
      const current = match[3] ? String(Number(match[3])) : (numbers[0] ?? "1");
      // Un chapitre d'une seule page n'a pas forcément de liens numérotés.
      if (numbers.length === 0) numbers = [current];

      const pages = [];
      for (const [index, number] of numbers.entries()) {
        if (number === current) {
          pages.push({ url: shown });
          continue;
        }
        if (pages.length > 0) await sleep(READER_DELAY_MS);
        ctx.log(`page ${index + 1}/${numbers.length} : lecture du lecteur`);
        let html;
        try {
          html = await ctx.fetchText(readerAddress(number));
        } catch (error) {
          throw new Error(`La page ${number} du lecteur n’a pas pu être lue (${error.message}).`);
        }
        const page = new DOMParser().parseFromString(html, "text/html");
        const image = shownImage(page, new URL(readerAddress(number)));
        if (!image) throw new Error(`La page ${number} du lecteur ne montre pas d’image là où le module la cherche : le site a peut-être changé de mise en page.`);
        pages.push({ url: image });
      }

      // « Scan <série> <chapitre> Page <n> » dans le titre, ou le début de `og:title`.
      const number = escapeRegExp(chapter);
      const ogTitle = doc.querySelector('meta[property="og:title"]')?.content ?? "";
      const series =
        clean(new RegExp(`^\\s*Scan\\s+(.+?)\\s+${number}\\b`, "i").exec(doc.title)?.[1]) ??
        clean(new RegExp(`^\\s*(.+?)\\s+${number}\\b`, "i").exec(ogTitle)?.[1]) ??
        humanizeSlug(slug);

      let coverUrl;
      try {
        const cover = new URL(doc.querySelector('meta[property="og:image"]')?.content?.trim() ?? "", ctx.url);
        if (cover.hostname === ctx.url.hostname && COVER_PATH.test(cover.pathname)) coverUrl = cover.href;
      } catch {
        // Pas de couverture lisible : l'export s'en passe.
      }

      return {
        series,
        chapterNumber: chapter,
        language: pageLanguage(doc, "fr"),
        coverUrl,
        pages,
      };
    },
  });
})();
