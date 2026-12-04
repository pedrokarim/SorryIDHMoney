import { cacheData, getCachedDataByKey } from "./cache.js";
import {
  accountsSummary, cancelConnect, confirmMedia, finishConnect, isConfirmed, markEpisodeWatched, planEpisode, startConnect,
} from "./list-sync.js";

// Module « Vérification d'âge » : il agit dès l'import (règles DNR dynamiques,
// injection dans la page Bluesky, écoute des interrupteurs). Voir age-gate/.
import "../age-gate/manager.js";

// Espace des modules (modules/) : interrupteurs, start/stop et messages
// `action: "module"`. Voir modules/README.md.
import "../modules/host.js";

// Ancien module « Téléchargement Facebook », retiré : sa règle d'en-têtes
// dynamique survivrait à la mise à jour, on la supprime au démarrage.
chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [9101] }).catch(() => {});
chrome.storage.local.remove("fbFile");

/*
 * Anciens modules « Pont navigateur » et « Publication X », retirés avec leurs
 * serveurs locaux : on efface leurs réglages, leur journal et leur file. Leurs
 * alarmes sont parties avec la permission `alarms`, rendue au rechargement.
 */
chrome.storage.sync.remove([
  "enableBrowserBridge", "browserBridgePort", "browserBridgeToken", "browserBridgeBlockedSites",
  "browserBridgeShowWidget", "browserBridgeAllowDebugger", "browserBridgeAllowStorage",
  "enableXPoster", "xposterAutoriserPublication", "xposterPort", "xposterToken",
  "xposterModeProgrammation", "xposterComptes",
]);
chrome.storage.local.remove([
  "browserBridgeLastContact", "browserBridgeHistory", "browserBridgeWidgetPosition",
  "xposterFile", "xposterDernierContact",
]);
chrome.storage.session.remove("browserBridgeTabs");

// Cache mémoire pour éviter de spammer l'API AniList (durée de vie = durée du service worker)
const apiCache = new Map();
const API_CACHE_TTL = 10 * 60 * 1000; // 10 minutes en mémoire

function getApiCache(key) {
  const entry = apiCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > API_CACHE_TTL) {
    apiCache.delete(key);
    return null;
  }
  return entry.data;
}

function setApiCache(key, data) {
  apiCache.set(key, { data, timestamp: Date.now() });
}

// Cache persistant (chrome.storage.local via cache.js) — L2 qui SURVIT à la mort du
// service worker MV3, contrairement au Map en mémoire (L1) vidé à chaque arrêt du SW.
// C'est lui qui évite de re-spammer l'API AniList quand on enchaîne les épisodes.
// TTL adaptés au statut : une fiche terminée ne change plus, un anime en cours évolue
// (nextAiringEpisode, nombre d'épisodes) → on la garde moins longtemps.
const PERSIST_TTL_FINISHED = 7 * 24 * 60 * 60;   // 7 jours
const PERSIST_TTL_RELEASING = 12 * 60 * 60;      // 12 heures
const PERSIST_TTL_DEFAULT = 24 * 60 * 60;        // 24 heures
const ANILIST_CACHE_PREFIX = 'sorryidhmoney.anilist:'; // préfixe des clés (namespace cache.js)

function persistTtlFor(media) {
  switch (media?.status) {
    case 'FINISHED':
    case 'CANCELLED':
      return PERSIST_TTL_FINISHED;
    case 'RELEASING':
    case 'NOT_YET_RELEASED':
    case 'HIATUS':
      return PERSIST_TTL_RELEASING;
    default:
      return PERSIST_TTL_DEFAULT;
  }
}

// Lecture L2 tolérante aux erreurs (renvoie null si storage HS ou entrée expirée)
async function getPersistentCache(key) {
  try { return await getCachedDataByKey(key); } catch { return null; }
}

// Écrit en L2 uniquement les résultats trouvés (jamais les null : un not-found ou une
// erreur réseau transitoire ne doit pas être figé pendant des heures).
function setPersistentCache(key, result) {
  if (result) cacheData(key, result, persistTtlFor(result));
}

// Nettoyage des entrées AniList expirées (cache.js ne supprime jamais, il ignore juste
// les entrées périmées). Appelé aux moments peu fréquents (démarrage / install/màj).
async function pruneExpiredAnilistCache() {
  try {
    const all = await chrome.storage.local.get(null);
    const now = Date.now();
    const toRemove = [];
    for (const key in all) {
      if (key.startsWith(ANILIST_CACHE_PREFIX)) {
        const entry = all[key];
        if (!entry || typeof entry.expires !== 'number' || entry.expires <= now) {
          toRemove.push(key);
        }
      }
    }
    if (toRemove.length) {
      await chrome.storage.local.remove(toRemove);
      console.log(`[AnilistCache] ${toRemove.length} entrées expirées supprimées`);
    }
  } catch (e) {
    console.warn('[AnilistCache] Nettoyage échoué:', e);
  }
}

const collapseSpaces = (text) => text.replace(/\s+/g, ' ').trim();

/**
 * Termes à essayer pour un titre relevé sur une plateforme.
 *
 * Le titre passe d'abord avec ses accents et sa ponctuation, qu'AniList attend
 * (Pokémon, Steins;Gate). La forme réduite aux lettres latines sert de repli,
 * elle seule retrouve saiki kusuo no ψ-nan.
 */
function getSearchTerms(search) {
  if (!search) return [];

  // Les crochets portent des étiquettes, sauf s'ils entourent tout le titre (Oshi no Ko)
  const untagged = collapseSpaces(search.replace(/\[.*?\]/g, '')) || collapseSpaces(search.replace(/[[\]]/g, ''));
  // Séparateur resté en fin de titre quand la plateforme coupe avant le mot Episode
  const title = untagged.replace(/(?:\s+[-–—:|~])+$/, '');
  const simplified = collapseSpaces(title.replace(/[^\w\s-]/g, ''));

  return [...new Set([title, simplified])].filter(Boolean);
}

// Champs complets utilisés pour la fiche détaillée
const ANILIST_FULL_FIELDS = `
    id
    idMal
    siteUrl
    type
    title { romaji english native }
    description(asHtml: false)
    format
    status
    episodes
    duration
    season
    seasonYear
    startDate { year month day }
    endDate { year month day }
    averageScore
    meanScore
    popularity
    favourites
    genres
    isAdult
    coverImage { large extraLarge color }
    bannerImage
    nextAiringEpisode { airingAt timeUntilAiring episode }
    studios(isMain: true) { nodes { name siteUrl } }
    trailer { id site thumbnail }
`;

async function getAnilistMediaById(id) {
  if (!id || isNaN(parseInt(id))) return null;

  const cacheKey = `anilist:id:${id}`;
  const cached = getApiCache(cacheKey);            // L1 mémoire
  if (cached) return cached;
  const persisted = await getPersistentCache(cacheKey); // L2 storage (survit au SW)
  if (persisted) {
    setApiCache(cacheKey, persisted);
    return persisted;
  }

  const query = `query ($id: Int) {
    Media(id: $id, type: ANIME) {
      ${ANILIST_FULL_FIELDS}
    }
  }`;

  const res = await fetch("https://graphql.anilist.co", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify({ query, variables: { id: parseInt(id) } }),
  })
    .then((r) => r.json())
    .catch(() => null);

  const idMal = res?.data?.Media?.idMal;
  const result = res?.data?.Media
    ? {
        ...res.data.Media,
        siteMalUrl: idMal
          ? `https://myanimelist.net/${res.data.Media.type?.toLowerCase()}/${idMal}`
          : null,
      }
    : null;

  setApiCache(cacheKey, result);
  setPersistentCache(cacheKey, result);
  return result;
}

async function getAnilistMediaInfo(search) {
  return getAnilistMediaByTitles(getSearchTerms(search), "ANIME");
}

/** Première fiche trouvée parmi les titres donnés, essayés tels quels et dans l'ordre. */
async function getAnilistMediaByTitles(titles, type) {
  for (const title of titles) {
    const media = await searchAnilistMedia(title, type);
    if (media) return media;
  }
  return null;
}

async function searchAnilistMedia(term, type) {
  // L1 mémoire. Un anime et son manga portent souvent le même titre, le type
  // entre donc dans la clé (sauf ANIME, pour garder les entrées déjà en cache).
  const cacheKey = `anilist:${type === "ANIME" ? "" : `${type}:`}${term.toLowerCase()}`;
  const cached = getApiCache(cacheKey);
  if (cached) return cached;
  // L2 storage persistant (survit à la mort du service worker)
  const persisted = await getPersistentCache(cacheKey);
  if (persisted) {
    setApiCache(cacheKey, persisted);
    return persisted;
  }

  const query = `query ($search: String, $type: MediaType) {
            Media(search: $search, type: $type) {
                ${ANILIST_FULL_FIELDS}
            }
        }`;
  const variables = {
    search: term,
    type,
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
  const result = res?.data?.Media
    ? {
      ...res?.data?.Media,
      siteMalUrl: idMal
        ? `https://myanimelist.net/${res?.data?.Media?.type?.toLowerCase()}/${idMal}`
        : null,
    }
    : null;

  // Mise en cache : L1 mémoire (court terme) + L2 storage (uniquement si trouvé)
  setApiCache(cacheKey, result);
  setPersistentCache(cacheKey, result);

  return result;
}

chrome.runtime.onStartup.addListener(pruneExpiredAnilistCache);
chrome.runtime.onInstalled.addListener(pruneExpiredAnilistCache);

// Messages des content scripts et des pages de l'extension.

/*
 * Enchaînement des épisodes.
 *
 * La page d'épisode (frame principale) enregistre l'épisode suivant ; le
 * compagnon de lecteur, dans l'iframe du lecteur, vient le chercher ici. Le
 * tout vit dans storage.session : le service worker peut s'endormir entre
 * deux messages.
 */
const EPISODE_KEY = (tabId) => `episode:${tabId}`;
const HANDOFF_KEY = (tabId) => `handoff:${tabId}`;
/** Délai pendant lequel la page suivante sait qu'elle vient d'un enchaînement. */
const HANDOFF_TTL = 2 * 60 * 1000;
const AUTOPLAY_TTL = 60 * 1000;

function samePage(a, b) {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.origin === y.origin && x.pathname === y.pathname;
  } catch {
    return false;
  }
}

async function sessionGet(key) {
  return (await chrome.storage.session.get(key))[key] ?? null;
}

function broadcastToTab(tabId, message) {
  chrome.tabs.sendMessage(tabId, message, () => void chrome.runtime.lastError);
}

async function registerEpisode(message, sender) {
  const tabId = sender.tab?.id;
  if (tabId == null || sender.frameId !== 0) return {};

  let next = null;
  try {
    const url = new URL(message.next?.url);
    if (url.origin === new URL(sender.url).origin) {
      next = { url: url.href, label: String(message.next.label || '').slice(0, 80) };
    }
  } catch { /* pas d'épisode suivant */ }

  const handoff = await sessionGet(HANDOFF_KEY(tabId));
  const resume = !!handoff && samePage(handoff.url, sender.url) && Date.now() - handoff.at < HANDOFF_TTL;
  if (handoff) await chrome.storage.session.remove(HANDOFF_KEY(tabId));

  // Une même page se réenregistre quand on change de lecteur : elle garde
  // alors sa fenêtre de lecture automatique.
  const previous = await sessionGet(EPISODE_KEY(tabId));
  const keptAutoplay = previous && samePage(previous.pageUrl, sender.url) ? previous.autoplayUntil : 0;

  await chrome.storage.session.set({
    [EPISODE_KEY(tabId)]: {
      pageUrl: sender.url,
      next,
      series: String(message.series || '').slice(0, 200),
      autoplayUntil: resume ? Date.now() + AUTOPLAY_TTL : keptAutoplay,
    },
  });
  broadcastToTab(tabId, { action: 'playerContextChanged' });
  return { resume, label: resume ? handoff.label : '' };
}

async function getPlayerContext(sender) {
  const tabId = sender.tab?.id;
  if (tabId == null) return null;
  const episode = await sessionGet(EPISODE_KEY(tabId));
  // La tab a pu quitter la page d'épisode depuis l'enregistrement.
  if (!episode || !samePage(episode.pageUrl, sender.tab.url)) return null;
  return {
    next: episode.next,
    series: episode.series,
    autoplay: Date.now() < episode.autoplayUntil,
  };
}

async function goToNextEpisode(sender) {
  const tabId = sender.tab?.id;
  if (tabId == null) return false;
  const episode = await sessionGet(EPISODE_KEY(tabId));
  if (!episode?.next || !samePage(episode.pageUrl, sender.tab.url)) return false;
  // Lu avant la navigation : la page suivante enregistrera son propre contexte.
  const watched = await sessionGet(LIST_CONTEXT_KEY(tabId));
  await chrome.storage.session.set({
    [HANDOFF_KEY(tabId)]: { url: episode.next.url, label: episode.next.label, at: Date.now() },
  });
  await chrome.tabs.update(tabId, { url: episode.next.url });
  // Sans attendre : le lecteur qui a demandé l'enchaînement n'a pas à patienter.
  if (watched && samePage(watched.pageUrl, episode.pageUrl)) {
    autoMarkWatched(tabId, watched).catch((error) => console.error('[Listes] Marquage automatique :', error));
  }
  return true;
}

/*
 * Progression des listes AniList et MyAnimeList (background/list-sync.js).
 *
 * La page d'épisode enregistre ici sa fiche et son numéro. En passant à
 * l'épisode suivant, l'épisode quitté est marqué vu si l'option est active.
 * Sur une fiche jamais validée à la main pour ce titre (bouton de la page),
 * seule la progression de la fiche avance : une suite ou un revisionnage
 * attend la validation (`autoMarkBlocker`). Le résultat attend la page
 * suivante, qui l'affiche en notification.
 */
const LIST_CONTEXT_KEY = (tabId) => `listsync:${tabId}`;
const LIST_RESULT_KEY = (tabId) => `listsync-result:${tabId}`;
const LIST_RESULT_TTL = 2 * 60 * 1000;

async function setListContext(message, sender) {
  const tabId = sender.tab?.id;
  if (tabId == null || sender.frameId !== 0) return;
  await chrome.storage.session.set({
    [LIST_CONTEXT_KEY(tabId)]: {
      pageUrl: sender.url,
      anilistId: Number(message.anilistId),
      episode: Number(message.episode),
      pageTitle: String(message.pageTitle || '').slice(0, 200),
    },
  });
}

async function autoMarkWatched(tabId, watched) {
  const { listSyncAutoNext } = await chrome.storage.sync.get({ listSyncAutoNext: true });
  if (!listSyncAutoNext) return;
  const unconfirmed = !(await isConfirmed(watched.pageTitle, watched.anilistId));
  const result = await markEpisodeWatched(watched, { unconfirmed });
  await chrome.storage.session.set({ [LIST_RESULT_KEY(tabId)]: { result, at: Date.now() } });
  // La page suivante le lit en arrivant ; si elle est déjà chargée, on la prévient.
  broadcastToTab(tabId, { action: 'listSyncResult' });
}

async function takeListResult(sender) {
  const tabId = sender.tab?.id;
  if (tabId == null) return null;
  const stored = await sessionGet(LIST_RESULT_KEY(tabId));
  if (!stored) return null;
  await chrome.storage.session.remove(LIST_RESULT_KEY(tabId));
  return Date.now() - stored.at < LIST_RESULT_TTL ? stored.result : null;
}

/** Marque l'épisode à la main, puis retient la fiche comme validée pour ce titre. */
async function markFromPage(message) {
  const result = await markEpisodeWatched(message);
  const wrote = result.results && Object.values(result.results).some((r) => !r.error);
  if (wrote) await confirmMedia(message.pageTitle, message.anilistId);
  return result;
}

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove([EPISODE_KEY(tabId), HANDOFF_KEY(tabId), LIST_CONTEXT_KEY(tabId), LIST_RESULT_KEY(tabId)]);
});

// Fenêtre de connexion AniList / MyAnimeList (list-sync.js) : écouteurs posés au
// premier niveau pour qu'ils réveillent le service worker s'il s'est endormi.
chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (changeInfo.url?.includes(".chromiumapp.org/")) finishConnect(changeInfo.url, tab.windowId);
});
chrome.windows.onRemoved.addListener((windowId) => {
  cancelConnect(windowId);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.action) {
    case "registerEpisode":
      registerEpisode(message, sender).then(sendResponse, () => sendResponse({}));
      return true;
    case "playerContext":
      getPlayerContext(sender).then(sendResponse, () => sendResponse(null));
      return true;
    case "playerGoNext":
      goToNextEpisode(sender).then(sendResponse, () => sendResponse(false));
      return true;
    case "listSyncConnect":
      startConnect(message.service).then(() => sendResponse({ ok: true }), (error) => sendResponse({ error: error.message }));
      return true;
    case "listSyncAccounts":
      accountsSummary().then(sendResponse, () => sendResponse(null));
      return true;
    case "listSyncContext":
      setListContext(message, sender).then(() => sendResponse(true), () => sendResponse(false));
      return true;
    case "listSyncPlan":
      planEpisode(message).then(sendResponse, (error) => sendResponse({ error: error.message }));
      return true;
    case "listSyncMark":
      markFromPage(message).then(sendResponse, (error) => sendResponse({ error: error.message }));
      return true;
    case "listSyncTakeResult":
      takeListResult(sender).then(sendResponse, () => sendResponse(null));
      return true;
    case "playerCommand":
      // Vient de la page (bouton « Reprendre », touche S) ou d'une frame sans
      // bouton : relayé à toutes les frames de l'onglet, lecteur compris.
      if (sender.tab?.id != null && (message.command === "play" || message.command === "skip")) {
        broadcastToTab(sender.tab.id, { action: "playerCommand", command: message.command });
      }
      return false;
    case "getAnilistMedia":
      if (!message.search) return false;
      getAnilistMediaInfo(message.search).then(sendResponse, () => sendResponse(null));
      // true : la réponse arrive plus tard, le canal doit rester ouvert.
      return true;
    case "getAnilistMediaByTitles":
      getAnilistMediaByTitles(message.titles, message.type).then(sendResponse, () => sendResponse(null));
      return true;
    case "getAnilistMediaById":
      if (!message.id) return false;
      getAnilistMediaById(message.id).then(sendResponse, () => sendResponse(null));
      return true;
    case "openTab": {
      // Un onglet ouvert par l'extension n'est pas une pop-up de la page :
      // uBlock Origin ne le bloque pas, contrairement à window.open.
      let target;
      try {
        target = new URL(message.url);
      } catch {
        return false;
      }
      if (target.protocol !== "https:" && target.protocol !== "http:") return false;
      const createProps = { url: target.href, active: true };
      if (sender.tab) {
        createProps.windowId = sender.tab.windowId;
        createProps.index = sender.tab.index + 1;
      }
      chrome.tabs.create(createProps);
      return false;
    }
    default:
      return false;
  }
});
