/*
 * ShareX exporter : Gallery Read. Œuvres en japonais.
 *
 * Comme pour Scan Read, le domaine du site n'est pas dans le dépôt : le
 * service worker charge ce script sur les domaines saisis dans les réglages
 * du module. Ici, une œuvre se reconnaît à son chemin seul.
 *
 * Mêmes règles que l'adaptateur de ShareX Manager (`gallery-read.ts`) :
 *
 * - une œuvre a l'adresse `/<rubrique><numéro>/` (`/galerie1366/`), et la
 *   page la porte entière ;
 * - ses pages sont les `<img class="manga-tate-image">`, dans l'ordre du
 *   document ; les cases `data-type="blank"` ne sont qu'un lien vers le site
 *   de vente ;
 * - le site ne montre qu'un extrait de chaque œuvre : seul l'extrait est
 *   exporté ;
 * - le titre `<h1 class="entry-title">` s'écrit « No.1366『<titre>』 », la
 *   ligne « 【術師】 » nomme l'auteur ; `og:image` est la couverture.
 *
 * Les images sont servies sans `Referer` particulier ; l'export envoie quand
 * même l'adresse de la page, comme pour tout site.
 */
(() => {
  const { clean, imageAddress, pageLanguage } = SorryIDHMoney.sharexExporter.helpers;
  /** `/<rubrique><numéro>/`, la rubrique en lettres, parfois suivie d'un « _ ». */
  const WORK_PATH = /^\/([a-z]{2,20}_?)(\d{1,7})\/?$/i;

  /** Le titre de l'œuvre : ce qui est entre 『』, sinon le titre sans son « No.<n> ». */
  function workTitle(doc) {
    const text = clean(doc.querySelector("h1.entry-title")?.textContent, 300) ?? clean(doc.title.split(/\s+[|–-]\s+/)[0], 300);
    if (!text) return undefined;
    const quoted = /『([^』]{1,200})』/.exec(text)?.[1];
    return clean(quoted ?? text.replace(/^No\.\s*\d+\s*/i, ""));
  }

  /** L'auteur : le paragraphe qui suit « 【術師】 » dans la fiche de l'œuvre. */
  function workAuthor(doc) {
    const fiche = doc.querySelector("#manga-tate-viewer .content-wrapper, .entry-body");
    if (!fiche) return undefined;
    const walker = doc.createTreeWalker(fiche, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.includes("【術師】")) continue;
      let next = node.nextSibling;
      while (next && next.nodeType !== Node.ELEMENT_NODE) next = next.nextSibling;
      return clean(next?.textContent);
    }
    return undefined;
  }

  SorryIDHMoney.sharexExporter.registerSite({
    id: "gallery-read",
    name: "Gallery Read",

    isChapter(url) {
      return WORK_PATH.test(url.pathname);
    },

    async extract(ctx) {
      if (!WORK_PATH.test(ctx.url.pathname)) throw new Error("Cette page n’est pas une œuvre Gallery Read (/<rubrique><numéro>/).");
      const doc = ctx.document;

      // Les pages dans l'ordre du document ; une même image n'est comptée qu'une fois.
      const pages = [...new Set([...doc.querySelectorAll("img.manga-tate-image")].map((img) => imageAddress(img, ctx.url)).filter(Boolean))];
      if (pages.length === 0) {
        const hasViewer = Boolean(doc.querySelector("#manga-tate-viewer, .manga-tate-page"));
        throw new Error(hasViewer ? "Aucune image de page dans le lecteur : le site a peut-être changé de mise en page." : "Cette œuvre n’a pas de pages à lire (tableau ou vidéo) : rien à exporter.");
      }

      let coverUrl;
      try {
        const cover = doc.querySelector('meta[property="og:image"]')?.content?.trim();
        if (cover) coverUrl = new URL(cover, ctx.url).href;
      } catch {
        // Pas de couverture lisible : l'export s'en passe.
      }

      return {
        series: workTitle(doc),
        credit: workAuthor(doc),
        language: pageLanguage(doc, "ja"),
        coverUrl,
        pages: pages.map((url) => ({ url })),
      };
    },
  });
})();
