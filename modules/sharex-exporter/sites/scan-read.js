/*
 * ShareX exporter : Scan Read. Chapitres en anglais.
 *
 * Le domaine du site n'est pas dans le dépôt : le service worker charge ce
 * script sur les domaines saisis dans les réglages du module (stockage local
 * de l'extension). Ici, une page de chapitre se reconnaît à son chemin seul.
 *
 * Mêmes règles que l'adaptateur de ShareX Manager :
 *
 * - un chapitre a l'adresse `/<série>-<n° série>/chapter-<numéro>-<n°
 *   chapitre>/`, et la page porte tout le chapitre. Le nom de la série peut
 *   contenir des lettres accentuées ;
 * - chaque page est une `<img data-index="<rang>">`, rang compté à partir
 *   de 1 ;
 * - le titre `<h1 id="title-detail-manga">` porte le nom de la série dans un
 *   lien, puis « - Chapter <numéro> » dans un `<span>` ; `og:image` est la
 *   couverture.
 *
 * Le serveur d'images refuse une image demandée sans `Referer` : l'export
 * envoie l'adresse de la page du chapitre avec chaque image.
 */
(() => {
  const { clean, escapeRegExp, humanizeSlug, imageAddress, pageLanguage } = SorryIDHMoney.sharexExporter.helpers;
  /**
   * `/<série>-<n° série>/chapter-<numéro>-<n° chapitre>/`. Le numéro peut avoir
   * une partie (`chapter-12-5-…` pour 12.5) : le dernier nombre est toujours
   * l'identifiant du chapitre.
   */
  const CHAPTER_PATH = /^\/([^/]{1,300}?)-(\d{1,10})\/chapter-(\d{1,5}(?:-\d{1,3})?)-(\d{1,12})\/?$/i;

  SorryIDHMoney.sharexExporter.registerSite({
    id: "scan-read",
    name: "Scan Read",

    isChapter(url) {
      return CHAPTER_PATH.test(url.pathname);
    },

    async extract(ctx) {
      const match = CHAPTER_PATH.exec(ctx.url.pathname);
      if (!match) throw new Error("Cette page n’est pas un chapitre Scan Read (/<série>-<numéro>/chapter-<numéro>-<identifiant>/).");
      const [, slug, seriesId, chapter] = match;
      const doc = ctx.document;

      // Les images rangées par `data-index` ; une image sans rang n'est pas une page.
      const ranked = new Map();
      for (const img of doc.querySelectorAll("img[data-index]")) {
        const rank = img.getAttribute("data-index").trim();
        if (!/^\d{1,5}$/.test(rank) || ranked.has(Number(rank))) continue;
        const address = imageAddress(img, ctx.url);
        if (address) ranked.set(Number(rank), address);
      }
      // Une même image sous deux rangs n'est comptée qu'une fois.
      const pages = [...new Set([...ranked.entries()].sort(([left], [right]) => left - right).map(([, address]) => address))];
      if (pages.length === 0) throw new Error("Aucune image de chapitre sur cette page : le site a peut-être changé de mise en page.");

      const number = chapter.replace("-", ".");
      const title = doc.querySelector("h1#title-detail-manga");

      // La série : le lien du titre, le lien vers sa fiche, « <série> Chapter <n> » dans le titre de la page, puis l'adresse.
      const fiche = new Set([`/${slug}-${seriesId}`, `/manga/${slug}-${seriesId}`].map((path) => path.toLowerCase()));
      const ficheLink = [...doc.querySelectorAll("a[href]")].find((link) => fiche.has(link.pathname?.replace(/\/$/, "").toLowerCase()) && clean(link.textContent));
      const series =
        clean(title?.querySelector("a")?.textContent) ??
        clean(ficheLink?.textContent) ??
        clean(new RegExp(`^(.+?)\\s+Chapter\\s+${escapeRegExp(number)}\\b`, "i").exec(doc.title)?.[1]) ??
        humanizeSlug(slug);

      // Le titre du chapitre, quand le `<span>` du titre en écrit un après « Chapter <n> ».
      const span = clean(title?.querySelector("span")?.textContent) ?? "";
      const chapterTitle = clean(new RegExp(`\\bChapter\\s+${escapeRegExp(number)}\\s*[-:–]\\s*(.+)$`, "i").exec(span)?.[1]);

      let coverUrl;
      try {
        const cover = doc.querySelector('meta[property="og:image"]')?.content?.trim();
        if (cover) coverUrl = new URL(cover, ctx.url).href;
      } catch {
        // Pas de couverture lisible : l'export s'en passe.
      }

      return {
        series,
        chapterNumber: number,
        chapterTitle,
        language: pageLanguage(doc, "en"),
        coverUrl,
        pages: pages.map((url) => ({ url })),
        // Le serveur d'images exige l'adresse de la page qui affiche l'image.
        referer: ctx.url.href,
      };
    },
  });
})();
