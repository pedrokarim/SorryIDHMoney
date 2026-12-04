/*
 * Ce que font tous les sites de streaming : lire le titre de l'anime, le
 * chercher sur AniList (ou dans les corrections faites à la main), puis poser
 * les boutons MyAnimeList, AniList et info. Chaque script de plateforme ne
 * fournit que ce qui lui est propre : comment lire le titre, et s'il s'agit
 * d'une SPA dont l'URL change sans rechargement.
 *
 *   SorryIDHMoney.animePlatform.start({
 *     name: 'ADN',                 // préfixe des messages de console
 *     settingKey: 'enableAdn',     // interrupteur des paramètres
 *     getTitle: () => '…' | null,  // titre lu dans la page
 *     spa: true,                   // attendre le titre et suivre la navigation
 *     getMalFallback: () => url,   // lien MAL connu par la page (facultatif)
 *     getEpisode: () => 3 | null,  // numéro de l'épisode affiché : bouton de progression (facultatif)
 *     onEnabled: () => {},         // travail propre au site, plateforme activée
 *   });
 *
 * Dépend de utils.js et anime-cache-manager.js, placés avant dans le manifest ;
 * avec getEpisode, de content/shared/toast-manager.js aussi (résultat du marquage automatique).
 */
(() => {
  const ns = (globalThis.SorryIDHMoney ??= {});
  // Déjà chargé dans cette page (script injecté deux fois) : on garde le premier.
  if (ns.animePlatform) return;

  // Espace insécable de la typographie française, dans les notifications.
  const NBSP = ' ';

  /** Une SPA peut mettre quelques secondes à afficher le titre. */
  const TITLE_ATTEMPTS = 15;
  const TITLE_INTERVAL_MS = 500;
  /** Après une navigation, un titre inchangé au bout de 2 s est bien le même anime. */
  const SAME_TITLE_ATTEMPTS = 4;
  /** Le bouton AniList se place à droite du bouton MAL (20 px de marge, 50 px de large). */
  const SECOND_BUTTON_LEFT = `${20 * 2 + 50}px`;

  /** L'identifiant d'une URL anilist.co/anime/<id>, ou null. */
  function anilistIdFromUrl(url) {
    try {
      const { hostname, pathname } = new URL(url);
      if (hostname !== 'anilist.co') return null;
      const [type, id] = pathname.split('/').filter(Boolean);
      return type === 'anime' && /^\d+$/.test(id ?? '') ? id : null;
    } catch {
      return null;
    }
  }

  async function isEnabled(settingKey) {
    const items = await new Promise((resolve) => chrome.storage.sync.get({ [settingKey]: true }, resolve));
    return items[settingKey] !== false;
  }

  /** Résumé d'un marquage pour une notification : comptes mis à jour, déjà à jour, en échec. */
  function describeListResult(result) {
    // Marquage automatique retenu sur une fiche jamais validée (autoMarkBlocker).
    if (result.skipped === 'sequel') {
      return { type: 'info', text: `Épisode ${result.pageEpisode} non marqué${NBSP}: c’est l’épisode ${result.episode} de «${NBSP}${result.media?.title}${NBSP}», une autre fiche. Le bouton de progression la valide une fois, ensuite tout se marque seul.` };
    }
    if (result.skipped === 'rewatch') {
      return { type: 'info', text: `Épisode ${result.pageEpisode} non marqué${NBSP}: ${result.media?.title} est déjà terminé. Le bouton de progression lance le revisionnage, ensuite tout se marque seul.` };
    }
    if (result.error) return { type: 'error', text: `Épisode non marqué${NBSP}: ${result.error}` };
    const label = { anilist: 'AniList', mal: 'MyAnimeList' };
    const parts = Object.entries(result.results || {}).map(([service, r]) => {
      if (r.error) return `${label[service]}${NBSP}: ${r.error}`;
      if (r.rewatchStart) return `${label[service]}${NBSP}: revisionnage lancé, épisode ${r.to}`;
      if (!r.change) return `${label[service]} déjà à ${r.to}`;
      return `${label[service]} ${r.from} → ${r.to}${r.rewatchEnd ? ', revisionnage terminé' : ''}`;
    });
    const failed = Object.values(result.results || {}).some((r) => r.error);
    // Les dates posées sont celles du jour, les mêmes pour chaque compte : une seule mention.
    const dated = Object.values(result.results || {}).find((r) => r.startDate || r.finishDate);
    const dates = dated ? `. ${ns.utils.describeListDates(dated)}` : '';
    return { type: failed ? 'warning' : 'success', text: `${result.media?.title || 'Épisode'}${NBSP}: ${parts.join(', ')}${dates}` };
  }

  async function start({ name, settingKey, getTitle, spa = false, getMalFallback = () => null, getEpisode, onEnabled }) {
    const log = (...args) => console.log(`[${name}]`, ...args);
    const fail = (...args) => console.error(`[${name}]`, ...args);

    if (!(await isEnabled(settingKey))) return;
    try {
      onEnabled?.();
    } catch (error) {
      fail('Erreur du script de la plateforme :', error);
    }

    const { animeCache } = ns.animeCacheManager;
    const utils = ns.utils;
    await animeCache.ensureCacheReady();

    // Titre de la page en cours, lu par le mode édition. Une SPA le change à
    // chaque navigation : un seul écouteur, qui lit toujours le dernier.
    let currentTitle = null;
    // Incrémenté à chaque navigation : une réponse arrivée après coup est ignorée.
    let navigationCount = 0;

    async function saveCorrection(selection) {
      await animeCache.setCustomUrl(selection.animeName, selection.anilistUrl);
    }

    /** Résultat du marquage fait en quittant l'épisode précédent (carte « Épisode suivant »). */
    async function showListResult() {
      const result = await chrome.runtime.sendMessage({ action: 'listSyncTakeResult' }).catch(() => null);
      if (!result) return;
      const { type, text } = describeListResult(result);
      ns.toast?.showToast(text, { type, duration: 6000 });
    }

    chrome.runtime.onMessage.addListener((message) => {
      if (message.action === 'toggleEditMode' && message.enabled && currentTitle) {
        utils.enableEditModeOnButtons(currentTitle, saveCorrection);
      }
      if (message.action === 'listSyncResult') showListResult();
    });
    if (getEpisode) showListResult();

    /**
     * Bouton de progression, seulement si un compte est connecté et que la
     * page donne son numéro d'épisode. Le contexte est aussi confié au service
     * worker, qui marque l'épisode quand on passe au suivant depuis le lecteur.
     */
    function addProgressButton(anilistId, isStale) {
      const episode = getEpisode?.();
      if (!anilistId || !Number.isInteger(episode) || episode < 1) return;
      chrome.runtime.sendMessage({ action: 'listSyncAccounts' }, (accounts) => {
        void chrome.runtime.lastError;
        if (isStale() || !accounts || !Object.values(accounts).some((account) => account.connected)) return;
        const context = { anilistId: Number(anilistId), episode, pageTitle: currentTitle };
        chrome.runtime.sendMessage({ action: 'listSyncContext', ...context }, () => void chrome.runtime.lastError);
        utils.addProgressButton({
          episode,
          load: () => chrome.runtime.sendMessage({ action: 'listSyncPlan', ...context }),
          apply: () => chrome.runtime.sendMessage({ action: 'listSyncMark', ...context }),
        });
      });
    }

    function addButtons(data, isStale) {
      const malUrl = data?.siteMalUrl || data?.malUrl || getMalFallback();
      if (malUrl) utils.addCustomButton('myanimelist', malUrl, { openInNewTab: true });

      const anilistUrl = data?.siteUrl || data?.anilistUrl;
      if (anilistUrl) {
        utils.addCustomButton('anilist', anilistUrl, { styles: { left: SECOND_BUTTON_LEFT }, openInNewTab: true });
      }
      const anilistId = data?.id || (anilistUrl ? anilistIdFromUrl(anilistUrl) : null);
      addProgressButton(anilistId, isStale);

      // Bouton info : la donnée complète si on l'a déjà, sinon on la demande par l'identifiant.
      if (data?.description || data?.genres?.length || data?.coverImage) {
        utils.addInfoButton(data);
        return;
      }
      if (!anilistId) return;
      chrome.runtime.sendMessage({ action: 'getAnilistMediaById', id: anilistId }, (full) => {
        void chrome.runtime.lastError;
        if (full && !isStale()) utils.addInfoButton(full);
      });
    }

    async function detect(titleRaw) {
      const thisNavigation = navigationCount;
      const isStale = () => thisNavigation !== navigationCount;
      currentTitle = titleRaw;
      utils.setupAnimationCSS();

      const title = titleRaw.toLowerCase();
      const cached = await animeCache.isInCache(title);
      if (isStale()) return;
      if (cached === true) {
        log(`Anime ignoré : ${title}`);
        return;
      }
      if (cached) {
        log(`Fiche corrigée à la main : ${title}`);
        addButtons({ siteUrl: cached.anilistUrl || cached, malUrl: cached.malUrl || null }, isStale);
        return;
      }

      chrome.runtime.sendMessage({ action: 'getAnilistMedia', search: title }, (response) => {
        void chrome.runtime.lastError;
        if (isStale()) return;
        if (response) addButtons(response, isStale);
        else utils.addEditButtons(titleRaw, saveCorrection);
      });
    }

    /**
     * Cherche le titre, plusieurs fois sur une SPA. Après une navigation, la
     * page affiche encore un moment l'ancien titre : on attend qu'il change.
     * S'il reste le même (épisode suivant du même anime), les boutons restent.
     */
    async function findTitleAndDetect(previousTitle = null) {
      const thisNavigation = navigationCount;
      const attempts = spa ? TITLE_ATTEMPTS : 1;
      for (let attempt = 1; attempt <= attempts; attempt++) {
        if (thisNavigation !== navigationCount) return;
        const title = getTitle();
        if (title && title !== previousTitle) {
          if (previousTitle !== null) utils.resetButton();
          log(`Titre trouvé : « ${title} »`);
          return detect(title);
        }
        if (title && attempt >= SAME_TITLE_ATTEMPTS) return;
        if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, TITLE_INTERVAL_MS));
      }
      if (previousTitle !== null) utils.resetButton();
      currentTitle = null;
      if (spa) log('Aucun titre sur cette page');
    }

    if (spa) {
      // L'API Navigation est partagée avec la page. Remplacer history.pushState
      // ne servirait à rien : le content script vit dans un monde isolé, et la
      // page appelle sa propre version.
      let lastUrl = location.href;
      const onNavigation = () => {
        if (location.href === lastUrl) return;
        lastUrl = location.href;
        navigationCount++;
        findTitleAndDetect(currentTitle).catch((error) => fail('Erreur :', error));
      };
      if (globalThis.navigation) globalThis.navigation.addEventListener('currententrychange', onNavigation);
      // shortcut: sans API Navigation (Firefox avant 2026), on relit l'URL toutes les secondes ; à retirer quand tous les navigateurs visés l'auront.
      else setInterval(onNavigation, 1000);
      window.addEventListener('popstate', onNavigation);
    }

    await findTitleAndDetect();
  }

  /** Lance la plateforme et journalise une erreur au lieu de la laisser filer. */
  function run(options) {
    start(options).catch((error) => console.error(`[${options.name}] Erreur :`, error));
  }

  ns.animePlatform = { start: run, anilistIdFromUrl };
})();
