/*
 * ShareX exporter : MangaDex (https://mangadex.org).
 *
 * Le site est une application d'une seule page : tout se lit par l'API
 * publique (api.mangadex.org), comme le fait l'adaptateur de ShareX Manager.
 *
 * - `GET /chapter/<id>?includes[]=manga&includes[]=scanlation_group` : numéro,
 *   titre, langue, série (titre anglais, sinon le premier donné), équipes ;
 * - `GET /at-home/server/<id>` : serveur d'images, empreinte et fichiers, en
 *   qualité « data » (`<baseUrl>/data/<hash>/<fichier>`) ;
 * - `GET /manga/<série>?includes[]=cover_art` : la couverture, vignette de
 *   512 px sur uploads.mangadex.org. Facultative.
 *
 * Les requêtes partent de la page, avec ses cookies : l'API répond 403
 * (« Bot challenge ») à une requête sans le cookie que pose la vérification
 * du navigateur de mangadex.org, et elle autorise https://mangadex.org avec
 * cookies. Le service worker (`ctx.fetchJson`) n'a pas ce cookie. Les
 * serveurs d'images, eux, n'en demandent aucun.
 */
(() => {
  const API = "https://api.mangadex.org";
  const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  /** `/chapter/<id>`, suivi ou non du numéro de la page ouverte dans le lecteur. */
  const CHAPTER_PATH = new RegExp(`^/chapter/(${UUID})(?:/\\d+)?/?$`, "i");
  const SERIES_ID = new RegExp(`^${UUID}$`, "i");
  const TITLE_PATH = new RegExp(`^/title/(${UUID})(?:/[^/]+)?/?$`, "i");
  /** Noms tels que l'API les donne : rien qui change de dossier ou de domaine. */
  const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;
  const HASH = /^[A-Za-z0-9]{8,128}$/;
  const COVER_FILE = /^[A-Za-z0-9-]{8,80}\.(?:jpe?g|png|gif|webp)$/i;

  const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
  const text = (value, max = 200) => {
    if (typeof value !== "string") return undefined;
    const clean = value.replace(/\s+/g, " ").trim().slice(0, max);
    return clean || undefined;
  };
  const outdated = (detail) => new Error(`La réponse de MangaDex n’a plus la forme attendue (${detail}) : le module est à revoir.`);

  /** Un GET de l'API depuis la page, cookies compris. */
  async function api(path, what, signal) {
    let response;
    try {
      response = await fetch(`${API}${path}`, { credentials: "include", signal });
    } catch {
      signal?.throwIfAborted();
      throw new Error(`MangaDex ne répond pas (${what}). Vérifiez la connexion, puis réessayez.`);
    }
    if (response.status === 404) throw new Error("MangaDex ne connaît pas ce chapitre : il a pu être supprimé.");
    if (response.status === 403) {
      throw new Error("MangaDex refuse la requête (HTTP 403). Rechargez la page pour repasser sa vérification, puis réessayez.");
    }
    if (response.status === 429) throw new Error("MangaDex limite les requêtes pour l’instant (HTTP 429). Réessayez dans une minute.");
    if (!response.ok) throw new Error(`MangaDex a répondu HTTP ${response.status} (${what}).`);
    try {
      return await response.json();
    } catch {
      throw outdated(`${what} illisible`);
    }
  }

  /** Titre d'une série : l'anglais s'il existe, sinon le premier donné. */
  function seriesTitle(attributes) {
    if (!isRecord(attributes) || !isRecord(attributes.title)) return undefined;
    return text(attributes.title.en) ?? Object.values(attributes.title).map((value) => text(value)).find(Boolean);
  }

  /** Couverture principale de la série. Au moindre doute, aucune. */
  async function seriesCover(seriesId, ctx) {
    if (!seriesId) return undefined;
    try {
      const data = await api(`/manga/${seriesId}?includes[]=cover_art`, "couverture");
      const cover = (isRecord(data?.data) && Array.isArray(data.data.relationships) ? data.data.relationships : []).find(
        (entry) => isRecord(entry) && entry.type === "cover_art"
      );
      const fileName = isRecord(cover?.attributes) ? cover.attributes.fileName : undefined;
      if (typeof fileName !== "string" || !COVER_FILE.test(fileName)) return undefined;
      return `https://uploads.mangadex.org/covers/${seriesId}/${fileName}.512.jpg`;
    } catch (error) {
      ctx.log("couverture non lue :", error.message);
      return undefined;
    }
  }

  function groupNames(relationships) {
    return relationships.filter((entry) => entry.type === "scanlation_group")
      .map((entry) => text(entry.attributes?.name, 80)).filter(Boolean).slice(0, 5).join(", ");
  }

  // Le flux de la série couvre aussi les pages que le lecteur n’a pas encore ouvertes.
  async function listChapters(url, signal) {
    const seriesId = TITLE_PATH.exec(url.pathname)[1];
    const params = new URLSearchParams({ limit: "100", includeUnavailable: "0", "includes[]": "scanlation_group",
      "order[volume]": "asc", "order[chapter]": "asc" });
    for (const rating of ["safe", "suggestive", "erotica", "pornographic"]) params.append("contentRating[]", rating);
    const entries = new Map();
    let offset = 0;
    while (true) {
      params.set("offset", String(offset));
      const feed = await api(`/manga/${seriesId}/feed?${params}`, "liste des chapitres", signal);
      if (!Array.isArray(feed?.data) || !Number.isInteger(feed.total)) throw outdated("liste des chapitres");
      for (const { id, attributes: item, relationships } of feed.data) {
        const language = text(item?.translatedLanguage, 12);
        if (!language || !SERIES_ID.test(id) || item.externalUrl || item.isUnavailable || item.pages === 0) continue;
        const number = text(item.chapter, 20);
        const volume = text(item.volume, 20);
        entries.set(id, {
          url: new URL("/chapter/" + id, url), language, seriesId,
          key: number ? JSON.stringify([volume, number]) : id,
          label: [volume && "T. " + volume, number ? "Ch. " + number : text(item.title, 52) ?? "Hors série"].filter(Boolean).join(" · "),
          version: groupNames(relationships ?? []) || "Sans équipe · " + id.slice(0, 6),
          date: item.publishAt,
        });
      }
      offset += feed.data.length;
      if (offset >= feed.total) break;
      if (!feed.data.length) throw outdated("liste incomplète");
      await SorryIDHMoney.sharexExporter.helpers.sleep(300);
    }
    return [...entries.values()];
  }

  SorryIDHMoney.sharexExporter.registerSite({
    id: "mangadex",
    name: "MangaDex",
    listChapters,
    isChapterList(url) {
      return TITLE_PATH.test(url.pathname) && (url.searchParams.get("tab") ?? "chapters") === "chapters";
    },

    isChapter(url) {
      return CHAPTER_PATH.test(url.pathname);
    },

    async extract(ctx) {
      const match = CHAPTER_PATH.exec(ctx.url.pathname);
      if (!match) throw new Error("Cette page n’est pas un chapitre MangaDex (https://mangadex.org/chapter/<identifiant>).");
      const id = match[1].toLowerCase();

      const chapter = await api(`/chapter/${id}?includes[]=manga&includes[]=scanlation_group`, "lecture du chapitre", ctx.signal);
      if (!isRecord(chapter) || chapter.result !== "ok" || !isRecord(chapter.data) || !isRecord(chapter.data.attributes)) {
        throw outdated("chapitre sans attributs");
      }
      const attributes = chapter.data.attributes;
      const relationships = Array.isArray(chapter.data.relationships) ? chapter.data.relationships.filter(isRecord) : [];

      // Ces chapitres ne sont pas servis par l'API : rien ne se contourne.
      const external = text(attributes.externalUrl, 500);
      if (external) {
        let host = "un autre site";
        try {
          host = new URL(external).hostname;
        } catch {
          // Adresse illisible : le message reste général.
        }
        throw new Error(`MangaDex ne fait que signaler ce chapitre : il se lit chez son éditeur (${host}).`);
      }
      if (attributes.isUnavailable === true) throw new Error("MangaDex a retiré les pages de ce chapitre.");

      const manga = relationships.find((entry) => entry.type === "manga");
      const seriesId = typeof manga?.id === "string" && SERIES_ID.test(manga.id) ? manga.id : undefined;
      if (ctx.entry && (seriesId !== ctx.entry.seriesId || attributes.translatedLanguage !== ctx.entry.language)) {
        throw new Error("La série ou la langue de ce chapitre a changé. Rechargez la liste.");
      }
      const server = await api(`/at-home/server/${id}`, "adresse des pages", ctx.signal);
      if (!isRecord(server) || server.result !== "ok" || !isRecord(server.chapter)) throw outdated("serveur d’images sans « chapter »");
      const { hash, data: files } = server.chapter;
      if (typeof hash !== "string" || !HASH.test(hash)) throw outdated("empreinte du chapitre absente");
      if (!Array.isArray(files) || !files.every((file) => typeof file === "string" && FILE_NAME.test(file))) throw outdated("liste des pages illisible");
      if (files.length === 0) throw new Error("MangaDex n’a aucune page pour ce chapitre.");

      let base;
      try {
        base = new URL(String(server.baseUrl));
      } catch {
        throw outdated("adresse du serveur d’images illisible");
      }
      if (base.protocol !== "https:" || base.username || base.password) throw outdated("adresse du serveur d’images inattendue");
      const baseUrl = base.href.replace(/\/$/, "");

      return {
        series: seriesTitle(manga?.attributes),
        chapterNumber: text(attributes.chapter, 20),
        chapterTitle: text(attributes.title),
        language: text(attributes.translatedLanguage, 12),
        credit: groupNames(relationships) || undefined,
        coverUrl: await seriesCover(seriesId, ctx),
        pages: files.map((file) => ({ url: `${baseUrl}/data/${hash}/${file}` })),
      };
    },
  });
})();
