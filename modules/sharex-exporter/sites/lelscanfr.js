/*
 * ShareX exporter : LelscanFR (https://www.lelscanfr.com).
 *
 * Mêmes règles que l'adaptateur de ShareX Manager :
 *
 * - un chapitre a l'adresse `/manga/<série>/<chapitre>`, et la page porte
 *   tout le chapitre ;
 * - chaque page est une `<img class="chapter-image">`, adresse dans
 *   `data-src` (images chargées à la demande) ou `src`, rang dans `data-id` ;
 * - la série est le texte du lien vers sa fiche, le numéro vient de
 *   l'adresse, le titre suit « Chapitre <numéro> » dans un `<h2>`.
 *
 * La page ne montre aucune couverture : il n'y en a pas dans l'export.
 */
(() => {
  const { clean, escapeRegExp, humanizeSlug, imageAddress, pageLanguage } = SorryIDHMoney.sharexExporter.helpers;
  /** `/manga/<série>/<chapitre>` : le chapitre est un numéro, parfois suivi d'une partie (« 59.1 »). */
  const CHAPTER_PATH = /^\/manga\/([a-z0-9][a-z0-9_-]{0,150})\/(\d[0-9a-z._-]{0,19})\/?$/i;

  SorryIDHMoney.sharexExporter.registerSite({
    id: "lelscanfr",
    name: "LelscanFR",

    isChapter(url) {
      return CHAPTER_PATH.test(url.pathname);
    },

    async extract(ctx) {
      const doc = ctx.document;
      const match = CHAPTER_PATH.exec(ctx.url.pathname);
      if (!match) throw new Error("Cette page n’est pas un chapitre LelscanFR (/manga/<série>/<chapitre>).");
      const slug = match[1].toLowerCase();
      const chapter = match[2];

      // Les images, rangées par `data-id` quand chacune en a un distinct, sinon dans l'ordre du document.
      const found = [];
      const seen = new Set();
      for (const img of doc.querySelectorAll("img.chapter-image")) {
        const address = imageAddress(img, ctx.url);
        if (!address || seen.has(address)) continue;
        seen.add(address);
        const id = img.getAttribute("data-id")?.trim() ?? "";
        found.push({ address, rank: /^\d{1,5}$/.test(id) ? Number(id) : Number.NaN });
      }
      if (found.length === 0) throw new Error("Aucune image de chapitre sur cette page : le site a peut-être changé de mise en page.");
      const ranked = found.every((entry) => Number.isFinite(entry.rank)) && new Set(found.map((entry) => entry.rank)).size === found.length;
      if (ranked) found.sort((left, right) => left.rank - right.rank);

      // La série : le lien vers sa fiche, sinon « lelscanfr | Scan <série> <chapitre> VF… », sinon l'adresse.
      let series;
      for (const link of doc.querySelectorAll("a[href]")) {
        if (link.pathname?.replace(/\/$/, "").toLowerCase() === `/manga/${slug}` && clean(link.textContent)) {
          series = clean(link.textContent);
          break;
        }
      }
      series ??= clean(new RegExp(`\\bScan\\s+(.+?)\\s+${escapeRegExp(chapter)}\\b`, "i").exec(doc.title)?.[1]) ?? humanizeSlug(slug);

      // Le titre, quand un `<h2>` en écrit un après « Chapitre <numéro> ».
      const heading = new RegExp(`\\bChapitre\\s+${escapeRegExp(chapter)}\\s*[-:–]?\\s*(.+)$`, "i");
      let chapterTitle;
      for (const h2 of doc.querySelectorAll("h2")) {
        chapterTitle = clean(heading.exec(clean(h2.textContent) ?? "")?.[1]);
        if (chapterTitle) break;
      }

      return {
        series,
        chapterNumber: chapter,
        chapterTitle,
        language: pageLanguage(doc, "fr"),
        pages: found.map((entry) => ({ url: entry.address })),
      };
    },
  });
})();
