import {
  addTermToCache,
  cacheData,
  getCachedDataByKey,
  getCachedDataByTerm,
} from "./scripts/cache.js";

// Module "Bypass verification d'age" : effet de bord a l'import (regles DNR
// dynamiques + injection MAIN world bsky + ecoute des toggles). Voir scripts/avb/.
import "./scripts/avb/avb-manager.js";

/*
 * Module « Publication X » — coupe par defaut.
 *
 * Il n'ouvre rien tant que la case n'est pas cochee ET qu'un jeton n'est pas
 * renseigne dans les options. La file d'attente vit dans l'extension pour
 * qu'une publication programmee parte meme si l'outil qui l'a deposee est
 * eteint.
 */
// Ancien module « Telechargement Facebook », retire : sa regle d en-tetes
// dynamique survivrait a la mise a jour, on la supprime au demarrage.
chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [9101] }).catch(() => {});
chrome.storage.local.remove("fbFile");

import { poll, installIdlePoll, isIdleAlarm } from "./scripts/xposter-bridge.js";
import { onAlarm as onXPosterAlarm, cancel as cancelPost, captureComposer, rearm, replay } from "./scripts/xposter-queue.js";

installIdlePoll();
poll();

/*
 * Module « Pont navigateur » – coupé par défaut, en lecture seule.
 *
 * Même porte d'entrée que la publication X (case + jeton, serveur local sondé
 * par l'extension), mais il ne fait que lire : contenu d'une page, éléments,
 * captures, requêtes. Voir scripts/browser-bridge.js.
 */
import {
  pump as pumpBrowserBridge,
  installIdlePoll as installBrowserBridgePoll,
  isIdleAlarm as isBrowserBridgeAlarm,
  isSetting as isBrowserBridgeSetting,
} from "./scripts/browser-bridge.js";

installBrowserBridgePoll();
pumpBrowserBridge();

chrome.alarms.onAlarm.addListener((alarm) => {
  if (isBrowserBridgeAlarm(alarm)) {
    pumpBrowserBridge();
    return;
  }
  // L'alarme de veille rallume le worker et lui fait demander s'il y a du
  // travail ; les autres alarmes sont des publications programmees.
  if (isIdleAlarm(alarm)) {
    poll();
    return;
  }
  onXPosterAlarm(alarm);
});

chrome.storage.onChanged.addListener((changes, zone) => {
  if (zone !== "sync") return;
  if ("enableXPoster" in changes || "xposterPort" in changes || "xposterToken" in changes) {
    poll();
  }
  if (isBrowserBridgeSetting(changes)) pumpBrowserBridge();
});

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
  if (cached) {
    console.log("Cache hit (mémoire) for:", term);
    return cached;
  }
  // L2 storage persistant (survit à la mort du service worker)
  const persisted = await getPersistentCache(cacheKey);
  if (persisted) {
    console.log("Cache hit (storage) for:", term);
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

chrome.runtime.onStartup.addListener(() => {
  pruneExpiredAnilistCache();
  rearm();
});

chrome.runtime.onInstalled.addListener(() => {
  pruneExpiredAnilistCache();
  // Vaut aussi pour un simple rechargement de l extension : les alarmes sont
  // parties, la file est restee.
  rearm();
});

// Listen for messages from the content script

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
  await chrome.storage.session.set({
    [HANDOFF_KEY(tabId)]: { url: episode.next.url, label: episode.next.label, at: Date.now() },
  });
  await chrome.tabs.update(tabId, { url: episode.next.url });
  return true;
}

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove([EPISODE_KEY(tabId), HANDOFF_KEY(tabId)]);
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
    case "playerCommand":
      // Vient de la page (bouton « Reprendre », touche S) ou d'une frame sans
      // bouton : relayé à toutes les frames de l'onglet, lecteur compris.
      if (sender.tab?.id != null && (message.command === "play" || message.command === "skip")) {
        broadcastToTab(sender.tab.id, { action: "playerCommand", command: message.command });
      }
      return false;
    case "disableConsoleClear":
      console.log("console.clear has been disabled.");
      return false;
    case "getAnilistMedia":
      console.log("Received demand media from anilist: ", message);
      if (message.search) {
        getAnilistMediaInfo(message.search).then((res) => {
          console.log("And the response is: ", res);
          sendResponse(res);
        });
      }
      // Le retour de true est important car il indique au runtime
      // que nous voulons qu'il reste actif tout au long de la transition
      return true;
    case "getAnilistMediaByTitles":
      getAnilistMediaByTitles(message.titles, message.type).then(sendResponse, () => sendResponse(null));
      return true;
    case "getAnilistMediaById":
      if (message.id) {
        getAnilistMediaById(message.id).then((res) => sendResponse(res));
      } else {
        sendResponse(null);
      }
      return true;
    case "cacheData":
      if (message.cacheKey && message.data && message.expirationInSeconds) {
        cacheData(
          message.cacheKey,
          message.data,
          message.expirationInSeconds,
          message.terms || []
        );
        console.log("Data cached:", message.cacheKey);
      }
      return false;
    case "getCachedDataByKey":
      if (message.cacheKey) {
        getCachedDataByKey(message.cacheKey).then((data) => {
          sendResponse(data);
        });
      }
      return true;
    case "getCachedDataByTerm":
      if (message.term) {
        getCachedDataByTerm(message.term).then((data) => {
          sendResponse(data);
        });
      }
      return true;
    case "addTermToCache":
      if (message.cacheKey && message.term) {
        addTermToCache(message.cacheKey, message.term);
        console.log("Term added to cache:", message.term);
      }
      return false;
    case "xposterCapturer":
      // Une page de l extension ne peut pas photographier le composeur
      // elle-meme : elle est l onglet actif au moment ou elle demande.
      captureComposer()
        .then((r) => sendResponse({ ok: true, ...r }))
        .catch((e) => sendResponse({ ok: false, erreur: String(e.message || e) }));
      return true;
    case "xposterRelancer":
      replay(message.id)
        .then((rapport) => sendResponse({ ok: true, rapport }))
        .catch((e) => sendResponse({ ok: false, erreur: String(e.message || e) }));
      return true;
    case "xposterAnnuler":
      // Vient de l ecran dedie, pas d une page web : les content scripts ne
      // connaissent pas cette action.
      cancelPost(message.id).then(() => sendResponse({ ok: true }));
      return true;
    case "openBrowserBridge":
      // Vient de la pastille posée sur une page : elle ne peut pas ouvrir
      // elle-même une page de l extension.
      chrome.tabs.create({
        url: chrome.runtime.getURL("interfaces/browser-bridge.html"),
      });
      return false;
    case "openStatsPopup":
      chrome.windows.create({
        url: chrome.runtime.getURL("interfaces/twitch-stats.html"),
        type: "popup",
        width: 350,
        height: 400
      });
      return false;
    case "openTab": {
      // Un onglet ouvert par l extension n est pas une pop-up de la page :
      // uBlock Origin ne le bloque pas, contrairement a window.open.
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
    case "openAnimeManager":
      const searchTerm = message.searchTerm || '';
      const url = chrome.runtime.getURL(`interfaces/anime-manager.html${searchTerm ? `?highlight=${encodeURIComponent(searchTerm)}` : ''}`);
      chrome.tabs.create({ url });
      return false;
    default:
      return false;
  }
});
