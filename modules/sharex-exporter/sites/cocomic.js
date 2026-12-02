/*
 * ShareX exporter : Cocomic (https://cocomic.co), un site WordPress du thème
 * de lecture Madara.
 *
 * - un chapitre a l'adresse `/manga/<série>/<chapitre>/` ;
 * - le lecteur actuel du site (vérifié le 02/12/2026) range les pages d'un
 *   chapitre dans `.asura-chapter-stream-section[data-chapter-slug]`, une
 *   `img.asura-webtoon-slice` par page, rang dans `data-page`. La première
 *   est un bandeau du site (`/wp-content/uploads/…/page_00.jpg`, 1024 × 248),
 *   pas une page du chapitre : les images servies par le site lui-même hors de
 *   `WP-manga/` sont écartées. Les pages sont sur `cdn2.cocomic.co` ;
 * - le lecteur Madara classique, celui que lit l'adaptateur de ShareX
 *   Manager, met chaque page dans une `img.wp-manga-chapter-img`. En mode
 *   « page par page », la page n'en montre qu'une : le module lit alors la
 *   version « liste » du chapitre (`?style=list`) par `ctx.fetchText`.
 *
 * Série : en-tête du chapitre, sinon fil d'Ariane, sinon `og:title`.
 * Couverture : `og:image`, qui est celle de la série.
 */
(() => {
  const { clean, humanizeSlug, imageUrl, pageLanguage } = SorryIDHMoney.sharexExporter.helpers;
  /** `/manga/<série>/<chapitre>/`, avec parfois un tome entre les deux. */
  const CHAPTER_PATH = /^\/manga\/([^/]{1,200})\/((?:[^/]{1,80}\/)?[^/]{1,120})\/?$/i;
  /** Ce qui suit la série dans une adresse sans être un chapitre. */
  const NOT_A_CHAPTER = new Set(["feed", "ajax", "page", "comments", "embed", "amp"]);
  const CHAPTER_LABEL = /^(?:chapter|chapitre|chap|ch|episode|ep)\.?\s*\d+(?:[.-]\d+)?\s*(?:[-:–]\s*(.+))?$/i;
  const BLOCKED = ".chapter-protector, [id^='chapter-protector'], .content-blocked, .login-required, .premium-block";

  /** La série et le chapitre d'une adresse, ou rien si ce n'est pas un chapitre. */
  function partsOf(url) {
    const match = CHAPTER_PATH.exec(url.pathname);
    if (!match) return null;
    const segments = match[2].split("/");
    const last = segments[segments.length - 1];
    if (segments.some((segment) => NOT_A_CHAPTER.has(segment.toLowerCase())) || !/\d/.test(last)) return null;
    return { series: match[1], chapter: match[2], slug: last };
  }

  /** Les adresses des images, chacune une fois, dans l'ordre donné. */
  function addresses(images, base, keep = () => true) {
    const seen = new Set();
    for (const img of images) {
      const url = imageUrl(img, base);
      if (url && keep(url)) seen.add(url.href);
    }
    return [...seen];
  }

  /** Lecteur actuel : la section du chapitre ouvert (la page peut en enchaîner d'autres). */
  function streamPages(doc, base, slug) {
    const sections = [...doc.querySelectorAll(".asura-chapter-stream-section")];
    const section = sections.find((element) => element.dataset.chapterSlug === slug) ?? (sections.length === 1 ? sections[0] : null);
    if (!section) return [];
    const rank = (img) => (/^\d{1,5}$/.test(img.dataset.page ?? "") ? Number(img.dataset.page) : Number.MAX_SAFE_INTEGER);
    const images = [...section.querySelectorAll("img.asura-webtoon-slice")].sort((left, right) => rank(left) - rank(right));
    // Une image servie par le site lui-même, hors des fichiers de chapitre de Madara, est un bandeau.
    return addresses(images, base, (url) => url.hostname !== base.hostname || url.pathname.includes("/WP-manga/"));
  }

  SorryIDHMoney.sharexExporter.registerSite({
    id: "cocomic",
    name: "Cocomic",

    isChapter(url) {
      return partsOf(url) !== null;
    },

    async extract(ctx) {
      const parts = partsOf(ctx.url);
      if (!parts) throw new Error("Cette page n’est pas un chapitre Cocomic (/manga/<série>/<chapitre>/).");
      const doc = ctx.document;

      const blocked = doc.querySelector(BLOCKED) !== null;
      let pages = streamPages(doc, ctx.url, parts.slug);
      if (pages.length === 0 && !blocked) {
        const classic = doc.querySelectorAll("img.wp-manga-chapter-img");
        const paged = doc.querySelector("select.selectpicker_page, #single-pager, .select-pagination");
        if (classic.length > 0 && !paged) {
          pages = addresses(classic, ctx.url);
        } else if (classic.length > 0 || doc.querySelector(".reading-content")) {
          // Mode page par page : la version « liste » porte tout le chapitre.
          const listUrl = `${ctx.url.origin}/manga/${parts.series}/${parts.chapter}/?style=list`;
          let html;
          try {
            html = await ctx.fetchText(listUrl);
          } catch (error) {
            throw new Error(`La version « liste » du chapitre n’a pas pu être lue (${error.message}).`);
          }
          const list = new DOMParser().parseFromString(html, "text/html");
          pages = addresses(list.querySelectorAll("img.wp-manga-chapter-img"), ctx.url);
        }
      }
      if (pages.length === 0) {
        if (blocked) {
          throw new Error("Cocomic réserve ce chapitre ou protège ses images (compte, achat ou chiffrement) : le module ne passe pas outre.");
        }
        throw new Error("Aucune image de chapitre sur cette page : le site a peut-être changé de mise en page.");
      }

      // La série : l'en-tête du chapitre, le fil d'Ariane, puis « <série> Chapter <n> » dans `og:title`.
      const seriesPath = `/manga/${parts.series}`.toLowerCase();
      const crumb = [...doc.querySelectorAll(".breadcrumb a, ol a")].find((link) => link.pathname?.replace(/\/$/, "").toLowerCase() === seriesPath);
      const ogTitle = doc.querySelector('meta[property="og:title"]')?.content ?? doc.title;
      const series =
        clean(doc.querySelector("h1 .manga-title-prefix")?.textContent) ??
        clean(crumb?.textContent) ??
        clean(/^(.+?)\s+[-|–—]?\s*(?:chapter|chapitre|ch\.?)\s*\d/i.exec(ogTitle)?.[1]) ??
        humanizeSlug(parts.series);

      // Le titre du chapitre, quand l'en-tête ou le fil d'Ariane en écrivent un après « Chapter <n> ».
      let chapterTitle;
      for (const label of doc.querySelectorAll(".chap-title-highlight, li.active, h1#chapter-heading")) {
        chapterTitle = clean(CHAPTER_LABEL.exec(clean(label.textContent) ?? "")?.[1]);
        if (chapterTitle) break;
      }

      const number = /(?:chapter|chapitre|chap|ch|episode|ep)[-_.]?(\d+(?:[-_.]\d+)?)/i.exec(parts.slug)?.[1] ?? /\d+(?:[-_.]\d+)?/.exec(parts.slug)?.[0];

      let coverUrl;
      try {
        const cover = new URL(doc.querySelector('meta[property="og:image"]')?.content?.trim() ?? "", ctx.url);
        // Le logo du site (dans le dossier du thème) n'est pas une couverture.
        if (cover.href !== ctx.url.href && !cover.pathname.includes("/themes/")) coverUrl = cover.href;
      } catch {
        // Pas de couverture lisible : l'export s'en passe.
      }

      return {
        series,
        chapterNumber: number?.replace(/[-_]/, "."),
        chapterTitle,
        language: pageLanguage(doc, "en"),
        coverUrl,
        pages: pages.map((url) => ({ url })),
      };
    },
  });
})();
