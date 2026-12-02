// by @AliasPedroKarim
// This code adds a custom button to MyAnimeList and AniList websites that
// allows users to switch between the two platforms for a given anime or manga.
// It uses GraphQL queries to retrieve the necessary information and dynamically
// injects the button into the page.
// This code retrieves information about an anime or manga from MyAnimeList or
// AniList, and adds a custom button to switch between the two platforms.

let enableMal = true;
let enableAnilist = true;

let buttonMal = null;
let buttonAnilist = null;

// Token incrémenté à chaque navigation — utilisé pour ignorer les réponses
// d'anciennes requêtes qui résolvent après qu'on a changé de page
let navToken = 0;

(async () => {
  // utils.js passe avant ce script (manifest).
  const { addCustomButton, setupAnimationCSS, resetButton } = SorryIDHMoney.utils;

  async function getUrlAnilist(id, type) {
    if (isNaN(parseInt(id))) return null;
    if (!["ANIME", "MANGA"].includes(type)) return null;
    const query = `
          query ($id: Int, $type: MediaType) {
              Media(idMal: $id, type: $type) {
                  siteUrl
              }
          }
  `;
    const variables = {
      id: parseInt(id),
      type: type,
    };
    const url = "https://graphql.anilist.co";
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: query,
        variables: variables,
      }),
    })
      .then((response) => response.json())
      .catch((error) => console.error("An error occurred:", error));
    console.log("res", res);
    return res?.data?.Media?.siteUrl;
  }

  async function getUrlMal(id, type) {
    if (isNaN(parseInt(id))) return null;
    if (!["ANIME", "MANGA"].includes(type)) return null;

    const query = `
        query ($id: Int, $type: MediaType) {
            Media(id: $id, type: $type) {
                idMal
            }
        }
        `;
    const variables = {
      id: parseInt(id),
      type: type,
    };
    const url = "https://graphql.anilist.co";
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: query,
        variables: variables,
      }),
    })
      .then((response) => response.json())
      .catch((_) => null);
    const idMal = res?.data?.Media?.idMal;
    return idMal
      ? `https://myanimelist.net/${type.toLowerCase()}/${idMal}`
      : null;
  }

  function extractAnimeIdFromUrl(urlObj) {
    const pathParts = urlObj.pathname.split("/");

    if (pathParts.length >= 3) {
      const type = pathParts[1];
      const id = pathParts[2];

      return { type, id };
    }

    return { type: null, id: null };
  }

  /**
   * Anime ou manga dont parle une page MyAnimeList qui n'est pas sa fiche
   * (sujet du forum, liste des discussions d'un titre…).
   *
   * - `forum/?animeid=` / `?mangaid=` : l'identifiant est dans l'adresse ;
   * - édition d'une entrée de sa liste (`/ownlist/anime/123/edit`) et ajout
   *   (`/ownlist/anime/add?selected_series_id=123`) : la page n'a pas de fil
   *   d'Ariane, l'identifiant est dans l'adresse ;
   * - sujet du forum (`forum/?topicid=`) : l'adresse ne dit rien, mais le
   *   fil d'Ariane du haut mène à la fiche (`/anime/60057/…`). On ne lit que
   *   le fil d'Ariane : la page contient d'autres liens d'animes (barre
   *   latérale, messages) qui n'ont rien à voir avec le sujet.
   */
  function extractMalMediaFromPage(urlObj) {
    for (const type of ["anime", "manga"]) {
      const id = urlObj.searchParams.get(`${type}id`);
      if (/^\d+$/.test(id || "")) return { type, id };
    }

    const ownList = urlObj.pathname.match(/^\/ownlist\/(anime|manga)\/(?:(\d+)\/edit|add)\/?$/);
    if (ownList) {
      const id = ownList[2] || urlObj.searchParams.get("selected_series_id");
      if (/^\d+$/.test(id || "")) return { type: ownList[1], id };
    }

    const crumbs = document.querySelectorAll('.breadcrumb a[itemprop="item"]');
    for (const link of crumbs) {
      const match = link.href.match(/^https:\/\/myanimelist\.net\/(anime|manga)\/(\d+)(?:\/|$)/);
      if (match) return { type: match[1], id: match[2] };
    }

    return { type: null, id: null };
  }

  // async function getMediaInfoByTitle(title, type) {
  //   return new Promise((resolve) => {
  //     chrome.runtime.sendMessage({
  //       action: "getAnilistMedia",
  //       search: title,
  //       typePreference: type.toUpperCase()
  //     }, (response) => {
  //       resolve(response);
  //     });
  //   });
  // }

  /**
   * Titres et type de l'œuvre d'une page Nautiljon.
   *
   * On vise itemprop, car les classes de l'en-tête changent à chaque refonte
   * du site. Le titre affiché est souvent inconnu d'AniList, les titres
   * alternatifs le suivent donc, japonais en tête. Une page de volume porte le
   * nom du volume, on prend alors celui de la série dans le lien qui y ramène.
   */
  function extractNautiljonInfo() {
    const path = window.location.pathname;
    const type = path.startsWith('/animes/') ? 'ANIME' : path.startsWith('/mangas/') ? 'MANGA' : null;
    const nameElement = document.querySelector('h1 [itemprop="name"]');
    if (!type || !nameElement) return null;

    const volume = path.match(/^(\/mangas\/[^/]+)\/volume-/);
    const seriesLink = volume && Array.from(document.links).find(
      (link) => link.pathname === `${volume[1]}.html` && link.textContent.trim()
    );

    // Même itemscope que le titre, car les personnages cités ont aussi des autres noms.
    const work = nameElement.closest('[itemscope]');
    const isEastAsian = (text) => /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u.test(text);
    const alternates = Array.from(document.querySelectorAll('[itemprop="alternateName"]'))
      .filter((element) => element.closest('[itemscope]') === work)
      .map((element) => element.textContent.trim())
      .sort((a, b) => isEastAsian(b) - isEastAsian(a));

    const mainTitle = (seriesLink || nameElement).textContent.trim();
    const titles = [...new Set([mainTitle, ...alternates])].filter(Boolean);

    // shortcut: 4 titres par page (AniList limite à 30 requêtes/min), relever si des fiches restent introuvables
    return { titles: titles.slice(0, 4), type };
  }

  function animeSwitcher(url) {
    // Toujours nettoyer en premier, quelque soit la façon dont on est arrivé ici
    resetButton();
    buttonMal?.remove();
    buttonAnilist?.remove();
    buttonMal = null;
    buttonAnilist = null;

    // Nouveau token de navigation — les anciens callbacks async seront ignorés
    const thisNav = ++navToken;
    const isStale = () => thisNav !== navToken;

    const currentUrl = new URL(url || window.location.href);
    const currentHostname = currentUrl.hostname;
    const { type, id } = extractAnimeIdFromUrl(currentUrl);

    switch (currentHostname) {
      case "myanimelist.net": {
        // Fiche (/anime/123/…) d'abord, sinon ce que la page désigne.
        const media = ["anime", "manga"].includes(type) && id
          ? { type, id }
          : extractMalMediaFromPage(currentUrl);
        if (media.type && media.id && enableAnilist) {
          getUrlAnilist(media.id, media.type.toUpperCase()).then((url) => {
            if (isStale() || !url) return;
            buttonAnilist = addCustomButton("anilist", url);
          });
        }

        break;
      }
      case "anilist.co":
        if (["anime", "manga"].includes(type) && id && enableMal) {
          getUrlMal(id, type.toUpperCase()).then((url) => {
            if (isStale() || !url) return;
            buttonMal = addCustomButton("myanimelist", url);
          });
        }
        break;
      case "www.nautiljon.com":
      case "nautiljon.com": {
        const mediaInfo = extractNautiljonInfo();
        if (!mediaInfo?.titles.length) return;

        if (enableAnilist || enableMal) {
          chrome.runtime.sendMessage(
            { action: "getAnilistMediaByTitles", ...mediaInfo },
            function (response) {
              if (isStale() || !response) return;

              if (response.siteUrl && enableAnilist) {
                buttonAnilist = addCustomButton("anilist", response.siteUrl);
              }
              if (response.siteMalUrl && enableMal) {
                buttonMal = addCustomButton("myanimelist", response.siteMalUrl, {
                  // À droite du bouton AniList, ou à sa place s'il est coupé
                  styles: buttonAnilist ? { left: `${20 * 2 + 50}px` } : {},
                });
              }
            }
          );
        }
        break;
      }
      default:
        break;
    }
  }

  // Navigation SPA (anilist.co est une SPA Vue/Nuxt)
  if (window.location.hostname === "anilist.co") {
    let lastHandledUrl = window.location.href;

    const handleNavigation = (targetUrl) => {
      // Éviter les appels multiples pour la même URL (pushState + navigate API
      // peuvent fire les deux pour la même navigation)
      if (targetUrl === lastHandledUrl) return;
      lastHandledUrl = targetUrl;

      // animeSwitcher s'occupe lui-même de nettoyer les anciens boutons
      animeSwitcher(targetUrl);
    };

    // 1. Navigation API (moderne)
    if (typeof navigation !== "undefined" && navigation.addEventListener) {
      navigation.addEventListener("navigate", (e) => {
        try {
          const targetUrl = new URL(e.destination.url);
          if (targetUrl.hostname !== window.location.hostname) return;
          // Attendre un tick que l'URL soit effectivement mise à jour
          setTimeout(() => handleNavigation(targetUrl.href), 0);
        } catch { /* ignore */ }
      });
    }

    // 2. Patch pushState / replaceState + popstate (fallback fiable)
    const wrapHistoryMethod = (method) => {
      const original = history[method];
      history[method] = function (...args) {
        const result = original.apply(this, args);
        setTimeout(() => handleNavigation(window.location.href), 0);
        return result;
      };
    };
    wrapHistoryMethod("pushState");
    wrapHistoryMethod("replaceState");
    window.addEventListener("popstate", () => {
      setTimeout(() => handleNavigation(window.location.href), 0);
    });
  }

  // On suit le stockage, car un message des options n'atteint que l'onglet
  // actif, qui est la page d'options quand elle a son propre onglet.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync" || !(changes.enableMal || changes.enableAnilist)) return;
    if (changes.enableMal) enableMal = changes.enableMal.newValue ?? true;
    if (changes.enableAnilist) enableAnilist = changes.enableAnilist.newValue ?? true;
    animeSwitcher(window.location.href);
  });

  ({ enableMal, enableAnilist } = await chrome.storage.sync.get({ enableMal: true, enableAnilist: true }));

  setupAnimationCSS();
  animeSwitcher();
})();
