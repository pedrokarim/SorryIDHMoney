/*
 * Compagnon de lecteur vidéo : bouton « Passer l'opening » et carte
 * « Épisode suivant », posés par-dessus le lecteur comme sur les grandes
 * plateformes de streaming.
 *
 * Les lecteurs des sites d'anime vivent dans des iframes d'autres domaines
 * (voe, streamtape, filemoon…) : ce script est donc injecté dans toutes les
 * frames. Il reste muet tant que deux conditions ne sont pas réunies :
 *   1. la frame contient une vidéo ;
 *   2. le service worker confirme que l'onglet est une page d'épisode qu'un
 *      content script de plateforme a enregistrée (voir episode-handoff.js).
 * Sur n'importe quel autre site, il ne fait donc qu'un querySelector.
 *
 * Raccourci : la touche S (comme sur Netflix) appuie sur le bouton affiché,
 * « Passer l'opening » ou « Lancer » l'épisode suivant. La frame qui a le
 * focus n'est pas toujours celle du bouton : sans bouton chez elle, elle
 * relaie la touche par le service worker à toutes les frames de l'onglet.
 *
 * L'interface vit dans un Shadow DOM fermé, montée dans l'élément plein écran
 * quand il y en a un : c'est la seule façon d'apparaître au-dessus du lecteur
 * en plein écran.
 */
(() => {
  if (window.__sidhmPlayerCompanion) return;
  window.__sidhmPlayerCompanion = true;

  /** En dessous, c'est une pub ou un extrait : on ne s'en occupe pas. */
  const MIN_EPISODE_DURATION = 300;
  /** Le bouton d'opening n'apparaît que dans ce début d'épisode (secondes). */
  const OPENING_WINDOW = 360;

  const DEFAULTS = {
    enablePlayerSkipOpening: true,
    playerSkipSeconds: 85,
    enablePlayerNextEpisode: true,
    playerNextThreshold: 95,
    playerAutoNext: true,
    playerAutoNextDelay: 10,
  };

  let settings = { ...DEFAULTS };
  let context = null;
  let contextRequested = false;
  let listening = false;
  let ui = null;
  let current = null;
  /** État par vidéo : opening passé, carte refermée, compte à rebours. */
  const states = new WeakMap();

  function stateOf(video) {
    let s = states.get(video);
    if (!s) {
      s = { skipUsed: false, nextDismissed: false, countdown: null, leaving: false };
      states.set(video, s);
    }
    return s;
  }

  function isEpisode(video) {
    return video instanceof HTMLVideoElement
      && Number.isFinite(video.duration)
      && video.duration >= MIN_EPISODE_DURATION;
  }

  /* ── Démarrage : attendre une vidéo, puis demander le contexte ────────── */

  function requestContext() {
    if (contextRequested) return;
    contextRequested = true;
    try {
      chrome.runtime.sendMessage({ action: 'playerContext' }, (response) => {
        if (chrome.runtime.lastError) return;
        applyContext(response);
      });
    } catch {
      // Extension rechargée : ce script orphelin n'a plus de service worker.
    }
  }

  function applyContext(response) {
    if (!response) return;
    context = response;
    chrome.storage.sync.get(DEFAULTS, (items) => {
      settings = { ...DEFAULTS, ...items };
      startListening();
      if (context.autoplay) tryAutoplay();
    });
  }

  function onFirstMedia(event) {
    if (event.target instanceof HTMLVideoElement) requestContext();
  }

  document.addEventListener('loadedmetadata', onFirstMedia, true);
  document.addEventListener('play', onFirstMedia, true);
  for (const delay of [0, 1500, 4000, 8000]) {
    setTimeout(() => { if (document.querySelector('video')) requestContext(); }, delay);
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message.action === 'playerContextChanged') {
      // La page d'épisode s'est (ré)enregistrée après notre première demande.
      // Une frame sans vidéo (la page elle-même) ne fait que relayer la touche S.
      if (!document.querySelector('video')) return listenToKeys();
      contextRequested = false;
      requestContext();
    } else if (message.action === 'playerCommand' && message.command === 'play') {
      tryAutoplay();
    } else if (message.action === 'playerCommand' && message.command === 'skip') {
      pressShown();
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    let touched = false;
    for (const key of Object.keys(DEFAULTS)) {
      if (key in changes) {
        settings[key] = changes[key].newValue ?? DEFAULTS[key];
        touched = true;
      }
    }
    if (touched && current) update(current);
  });

  /* ── Plein écran demandé par la page parente ──────────────────────────── */

  /*
   * Après un enchaînement, le bouton « Reprendre en plein écran » de la page
   * ne passe pas l'iframe en plein écran lui-même : le lecteur ne le saurait
   * pas, et son propre bouton plein écran se dérèglerait. La page nous délègue
   * plutôt le droit d'y passer (postMessage `delegate: 'fullscreen'`), et c'est
   * le lecteur qui s'en charge, par son propre bouton.
   *
   * La délégation exige l'origine exacte de la frame visée, que la page ne
   * connaît pas (les lecteurs redirigent) : elle la demande d'abord (« who »),
   * on répond (« here »), et `event.origin` la lui donne.
   */
  const FULLSCREEN_BUTTONS = [
    '.jw-icon-fullscreen', '.vjs-fullscreen-control', '[data-plyr="fullscreen"]',
    '.fp-fullscreen', '.dplayer-full-icon', '.art-control-fullscreen',
    '.vds-fullscreen-button', 'media-fullscreen-button',
    'button[aria-label*="fullscreen" i]', 'button[aria-label*="plein écran" i]',
    'button[title*="fullscreen" i]', 'button[title*="plein écran" i]',
  ].join(',');

  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || window.parent === window) return;
    const request = event.data?.sorryidhmoneyPlayer;
    if (request === 'who') {
      event.source.postMessage({ sorryidhmoneyPlayer: 'here' }, '*');
    } else if (request === 'fullscreen') {
      enterPlayerFullscreen();
    }
  });

  function enterPlayerFullscreen() {
    if (document.fullscreenElement) return;
    const video = [...document.querySelectorAll('video')].find(isEpisode) || document.querySelector('video');
    const button = document.querySelector(FULLSCREEN_BUTTONS);
    if (button) {
      button.click();
      // Bouton reconnu mais sans effet : on passe le lecteur en plein écran nous-mêmes.
      setTimeout(() => { if (!document.fullscreenElement) fullscreenAround(video); }, 300);
    } else if (video) {
      fullscreenAround(video);
    } else {
      relayFullscreen();
    }
  }

  /** Le conteneur du lecteur (avec ses contrôles), à défaut la page entière. */
  function fullscreenAround(video) {
    const target = video?.closest('.jwplayer, .video-js, .plyr, .dplayer, .artplayer-app, [class*="player" i]')
      || video?.parentElement
      || document.documentElement;
    target.requestFullscreen?.().catch(() => {});
  }

  /** Pas de lecteur ici : il est dans une iframe plus bas, on lui passe la main. */
  function relayFullscreen() {
    const frame = [...document.querySelectorAll('iframe')]
      .sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0];
    if (!frame?.contentWindow) return void document.documentElement.requestFullscreen?.().catch(() => {});
    const onHere = (event) => {
      if (event.source !== frame.contentWindow || event.data?.sorryidhmoneyPlayer !== 'here') return;
      window.removeEventListener('message', onHere);
      try {
        frame.contentWindow.postMessage({ sorryidhmoneyPlayer: 'fullscreen' }, { targetOrigin: event.origin, delegate: 'fullscreen' });
      } catch {
        // Délégation refusée à ce niveau : on passe l'iframe en plein écran d'ici.
        frame.requestFullscreen?.().catch(() => {});
      }
    };
    window.addEventListener('message', onHere);
    setTimeout(() => window.removeEventListener('message', onHere), 1000);
    frame.contentWindow.postMessage({ sorryidhmoneyPlayer: 'who' }, '*');
  }

  /*
   * Outil de test, en mode développeur seulement : la page parente peut
   * déplacer la lecture sans toucher au lecteur (négatif = depuis la fin).
   *   frame.contentWindow.postMessage({ sorryidhmoneyPlayerTest: { seek: -100 } }, '*')
   * Sans vidéo ici, la demande descend dans les iframes du lecteur.
   */
  window.addEventListener('message', (event) => {
    const request = event.data?.sorryidhmoneyPlayerTest;
    if (!request || typeof request !== 'object' || typeof request.seek !== 'number') return;
    chrome.storage.sync.get({ developerMode: false }, ({ developerMode }) => {
      if (!developerMode) return;
      const video = [...document.querySelectorAll('video')].find(isEpisode);
      if (!video) {
        for (const frame of document.querySelectorAll('iframe')) frame.contentWindow?.postMessage(event.data, '*');
        return;
      }
      video.currentTime = request.seek < 0 ? video.duration + request.seek : request.seek;
    });
  });

  /* ── Suivi de la lecture ──────────────────────────────────────────────── */

  function startListening() {
    if (listening) return;
    listening = true;
    // Les événements média ne remontent pas, mais la capture les voit passer.
    for (const type of ['timeupdate', 'seeked', 'play', 'pause', 'durationchange']) {
      document.addEventListener(type, onMediaEvent, true);
    }
    document.addEventListener('ended', onEnded, true);
    document.addEventListener('fullscreenchange', () => ui && mount(), true);
    listenToKeys();
    const video = [...document.querySelectorAll('video')].find(isEpisode);
    if (video) update(video);
  }

  function onMediaEvent(event) {
    if (isEpisode(event.target)) update(event.target);
  }

  function onEnded(event) {
    const video = event.target;
    if (!isEpisode(video) || !context?.next) return;
    const s = stateOf(video);
    s.nextDismissed = false;
    update(video);
  }

  function update(video) {
    current = video;
    const s = stateOf(video);
    const t = video.currentTime;
    const remaining = video.duration - t;

    const showSkip = settings.enablePlayerSkipOpening
      && !s.skipUsed
      && t >= 1 && t <= OPENING_WINDOW
      && remaining > settings.playerSkipSeconds + settings.playerNextThreshold;

    const inEnding = remaining <= settings.playerNextThreshold || video.ended;
    // On repart en arrière, loin de la fin : la carte pourra revenir.
    if (remaining > settings.playerNextThreshold + 5) s.nextDismissed = false;
    const showNext = settings.enablePlayerNextEpisode
      && !!context?.next
      && inEnding
      && !s.nextDismissed;

    if (!showSkip && !showNext && !ui) return;
    ensureUi();

    ui.skip.hidden = !showSkip;
    if (showSkip) ui.skipAmount.textContent = `+${formatDuration(settings.playerSkipSeconds)}`;

    ui.card.hidden = !showNext;
    if (showNext) {
      renderCard();
      if (settings.playerAutoNext) startCountdown(video, s);
    } else {
      stopCountdown(s);
    }
  }

  /* ── Raccourci clavier ────────────────────────────────────────────────── */

  const SKIP_KEY = 'KeyS';
  let keysListened = false;

  function listenToKeys() {
    if (keysListened) return;
    keysListened = true;
    // Phase de capture sur window : on passe avant les raccourcis du lecteur.
    window.addEventListener('keydown', onKeyDown, true);
  }

  function isTyping(target) {
    return target instanceof HTMLElement
      && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
  }

  function onKeyDown(event) {
    if (event.code !== SKIP_KEY || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
    if (isTyping(event.target)) return;
    if (pressShown()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    // Le bouton est peut-être dans une autre frame de l'onglet.
    try {
      chrome.runtime.sendMessage({ action: 'playerCommand', command: 'skip' }, () => void chrome.runtime.lastError);
    } catch {
      // Extension rechargée : plus de service worker pour relayer.
    }
  }

  /** Appuie sur le bouton affiché dans cette frame. Rend vrai s'il y en avait un. */
  function pressShown() {
    if (!ui || !current) return false;
    if (!ui.skip.hidden) {
      skipOpening();
      return true;
    }
    if (!ui.card.hidden && !ui.next.disabled) {
      goNext(stateOf(current));
      return true;
    }
    return false;
  }

  function skipOpening() {
    if (!current) return;
    stateOf(current).skipUsed = true;
    current.currentTime = Math.min(current.currentTime + settings.playerSkipSeconds, current.duration - 1);
    update(current);
  }

  /* ── Compte à rebours de l'épisode suivant ────────────────────────────── */

  let ticker = null;

  function startCountdown(video, s) {
    if (s.countdown) return;
    const total = Math.max(1, settings.playerAutoNextDelay) * 1000;
    s.countdown = { total, left: total, last: performance.now() };
    renderCountdown(s);
    clearInterval(ticker);
    ticker = setInterval(() => {
      const c = s.countdown;
      if (!c) return clearInterval(ticker);
      const now = performance.now();
      // En pause, le compte à rebours attend ; à la fin de la vidéo, il file.
      if (!video.paused || video.ended) c.left -= now - c.last;
      c.last = now;
      renderCountdown(s);
      if (c.left <= 0) {
        clearInterval(ticker);
        goNext(s);
      }
    }, 200);
  }

  function stopCountdown(s) {
    if (!s.countdown) return;
    s.countdown = null;
    clearInterval(ticker);
    if (ui) renderCountdown(s);
  }

  function renderCountdown(s) {
    const c = s.countdown;
    const progress = c ? 1 - Math.max(0, c.left) / c.total : 0;
    ui.next.style.setProperty('--progress', String(progress));
    ui.next.classList.toggle('counting', !!c);
    ui.nextHint.textContent = c ? `dans ${Math.max(1, Math.ceil(c.left / 1000))} s` : '';
    ui.nextHint.hidden = !c;
  }

  function goNext(s) {
    if (s.leaving) return;
    s.leaving = true;
    ui.next.disabled = true;
    ui.nextHint.textContent = 'chargement…';
    ui.nextHint.hidden = false;
    const failed = () => {
      s.leaving = false;
      s.countdown = null;
      ui.next.disabled = false;
      renderCountdown(s);
    };
    try {
      chrome.runtime.sendMessage({ action: 'playerGoNext' }, (ok) => {
        if (chrome.runtime.lastError || !ok) failed();
      });
    } catch {
      failed();
    }
  }

  /* ── Reprise automatique après un changement d'épisode ────────────────── */

  const PLAY_BUTTONS = [
    '.jw-display-icon-display', '.jw-icon-display', '.vjs-big-play-button',
    '.plyr__control--overlaid', '.fp-play', '.play-button', '.big-play-button',
  ].join(',');

  let autoplayDone = false;
  let autoplayAttempts = 0;
  let unmuteTarget = null;

  /** La vidéo de l'épisode, à défaut la plus grande de la frame. */
  function mainVideo() {
    const videos = [...document.querySelectorAll('video')];
    return videos.find(isEpisode)
      || videos.sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0]
      || null;
  }

  /*
   * La page vient d'enchaîner : on relance la lecture sans attendre de clic.
   * Le lecteur n'est pas forcément prêt (pas de source tant qu'on n'a pas
   * appuyé sur son gros bouton lecture) : on réessaie une vingtaine de
   * secondes, en appuyant de temps en temps sur ce bouton.
   */
  function tryAutoplay() {
    if (autoplayDone || autoplayAttempts > 40) return;
    const attempt = autoplayAttempts++;
    const video = mainVideo();
    if (video && video.readyState >= 1) {
      autoplayDone = true;
      startPlayback(video);
      return;
    }
    if (attempt % 4 === 2) document.querySelector(PLAY_BUTTONS)?.click();
    setTimeout(tryAutoplay, 500);
  }

  /*
   * Sans geste de l'utilisateur dans le lecteur, le navigateur peut refuser une
   * lecture avec le son. Une lecture muette, elle, est toujours permise : on la
   * lance, et un bouton rend le son au premier clic (le clic vaut geste).
   */
  function startPlayback(video) {
    if (!video.paused) return;
    const retry = () => {
      autoplayDone = false;
      setTimeout(tryAutoplay, 1000);
    };
    video.play().catch((error) => {
      if (error?.name !== 'NotAllowedError') return retry();
      video.muted = true;
      video.play().then(() => showUnmute(video), retry);
    });
  }

  function showUnmute(video) {
    ensureUi();
    ui.unmute.hidden = false;
    unmuteTarget = video;
    video.addEventListener('volumechange', function onVolume() {
      if (video.muted) return;
      ui.unmute.hidden = true;
      video.removeEventListener('volumechange', onVolume);
    });
  }

  /* ── Interface ────────────────────────────────────────────────────────── */

  const SKIP_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l9 7-9 7z" fill="currentColor"/><path d="M19 5v14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  const SOUND_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const KEY = '<kbd class="key" title="Raccourci : touche S">S</kbd>';
  const PLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5l13 7.5-13 7.5z" fill="currentColor"/></svg>';

  const STYLE = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .layer {
      position: fixed; inset: 0; pointer-events: none;
      font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, sans-serif;
      color: #f5f1e8;
    }
    [hidden] { display: none !important; }
    button { font: inherit; cursor: pointer; pointer-events: auto; }

    .skip {
      position: absolute; right: 4%; bottom: 15%;
      display: inline-flex; align-items: center; gap: 0.6em;
      padding: 0.7em 1.2em;
      font-size: clamp(13px, 1.25vw, 20px); font-weight: 600;
      color: #f5f1e8; background: rgba(23, 19, 31, 0.72);
      border: 1px solid rgba(245, 241, 232, 0.35); border-radius: 8px;
      backdrop-filter: blur(8px);
      animation: rise 0.35s ease-out;
      transition: background 0.15s, color 0.15s, border-color 0.15s, transform 0.15s;
    }
    .skip:hover, .skip:focus-visible {
      background: #ffc233; color: #17131f; border-color: #ffc233; outline: none;
      transform: translateY(-1px);
    }
    .skip svg { width: 1em; height: 1em; flex: none; }

    /* Touche du raccourci, posée sur le bouton qu'elle déclenche. */
    .key {
      display: inline-grid; place-items: center; flex: none;
      min-width: 1.5em; height: 1.5em; padding: 0 0.35em;
      font: 700 0.75em/1 ui-monospace, "Cascadia Mono", Consolas, monospace;
      color: #0b2b1a; background: #3ddc84; border-radius: 5px;
      box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.22);
    }

    .unmute {
      position: absolute; left: 4%; bottom: 15%;
      display: inline-flex; align-items: center; gap: 0.6em;
      padding: 0.7em 1.2em;
      font-size: clamp(13px, 1.25vw, 20px); font-weight: 600;
      color: #17131f; background: #ffc233; border: 0; border-radius: 8px;
      animation: rise 0.35s ease-out;
    }
    .unmute:hover, .unmute:focus-visible { filter: brightness(1.06); outline: 2px solid #f5f1e8; outline-offset: 2px; }
    .unmute svg { width: 1.1em; height: 1.1em; flex: none; }
    .skip .amount { font-weight: 500; opacity: 0.7; font-variant-numeric: tabular-nums; }

    .card {
      position: absolute; right: 4%; bottom: 15%;
      width: clamp(250px, 27vw, 440px); max-width: calc(100% - 8%);
      padding: clamp(14px, 1.4vw, 22px);
      background: rgba(23, 19, 31, 0.88);
      border: 1px solid rgba(255, 255, 255, 0.09); border-radius: 12px;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.38), 0 2px 6px rgba(0, 0, 0, 0.24);
      backdrop-filter: blur(12px);
      pointer-events: auto;
      animation: rise 0.4s ease-out;
    }
    .eyebrow {
      margin: 0; font-size: clamp(11px, 0.85vw, 14px); font-weight: 600;
      letter-spacing: 0.06em; text-transform: uppercase; color: #ffc233;
    }
    .title {
      margin: 0.2em 0 0; font-size: clamp(18px, 1.9vw, 32px); font-weight: 700; line-height: 1.15;
      overflow-wrap: anywhere;
    }
    .series {
      margin: 0.25em 0 0; font-size: clamp(12px, 0.95vw, 15px); color: #a9a2b4;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .actions { display: flex; flex-wrap: wrap; gap: 0.5em; margin-top: clamp(12px, 1.2vw, 18px); }
    .next {
      --progress: 0;
      flex: 1 1 auto; min-width: 0;
      display: inline-flex; align-items: center; justify-content: center; gap: 0.5em;
      padding: 0.7em 1em;
      font-size: clamp(13px, 1vw, 17px); font-weight: 700;
      color: #17131f; background: #ffc233; border: 0; border-radius: 8px;
      transition: filter 0.15s;
    }
    .next.counting {
      background: linear-gradient(90deg, #ffc233 calc(var(--progress) * 100%), #f5f1e8 0);
    }
    .next:hover, .next:focus-visible { filter: brightness(1.06); outline: 2px solid #f5f1e8; outline-offset: 2px; }
    .next:disabled { cursor: progress; }
    .next svg { width: 1em; height: 1em; flex: none; }
    .hint { font-weight: 500; opacity: 0.75; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .stay {
      flex: 0 1 auto; padding: 0.7em 1em;
      font-size: clamp(12px, 0.95vw, 15px); font-weight: 600;
      color: #f5f1e8; background: transparent;
      border: 1px solid rgba(245, 241, 232, 0.3); border-radius: 8px;
      transition: background 0.15s;
    }
    .stay:hover, .stay:focus-visible { background: rgba(245, 241, 232, 0.12); outline: none; }

    @keyframes rise { from { opacity: 0; transform: translateY(10px); } }
    @media (prefers-reduced-motion: reduce) { .skip, .card, .unmute { animation: none; } }
  `;

  function ensureUi() {
    if (ui) return;
    const host = document.createElement('div');
    host.setAttribute('data-sorryidhmoney', 'player');
    host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;';
    const root = host.attachShadow({ mode: 'closed' });
    // « stylus » : la classe que Dark Reader ne recolore pas (STYLE_CLASS de
    // brand.js, qui n'est pas chargé dans les frames des lecteurs).
    root.innerHTML = `
      <style class="stylus">${STYLE}</style>
      <div class="layer">
        <button class="skip" type="button" hidden>${SKIP_ICON}<span>Passer l’opening</span><span class="amount"></span>${KEY}</button>
        <button class="unmute" type="button" hidden>${SOUND_ICON}<span>Activer le son</span></button>
        <section class="card" role="dialog" aria-label="Épisode suivant" hidden>
          <p class="eyebrow">Épisode suivant</p>
          <p class="title"></p>
          <p class="series" hidden></p>
          <div class="actions">
            <button class="next" type="button">${PLAY_ICON}<span>Lancer</span><span class="hint" hidden></span>${KEY}</button>
            <button class="stay" type="button">Voir le générique</button>
          </div>
        </section>
      </div>`;

    ui = {
      host,
      skip: root.querySelector('.skip'),
      skipAmount: root.querySelector('.skip .amount'),
      card: root.querySelector('.card'),
      title: root.querySelector('.title'),
      series: root.querySelector('.series'),
      next: root.querySelector('.next'),
      nextHint: root.querySelector('.next .hint'),
      unmute: root.querySelector('.unmute'),
      stay: root.querySelector('.stay'),
    };

    // Les clics ne doivent pas atteindre le lecteur (pause, pub, plein écran).
    for (const type of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick']) {
      root.addEventListener(type, (e) => e.stopPropagation());
    }

    ui.skip.addEventListener('click', skipOpening);
    ui.unmute.addEventListener('click', () => {
      ui.unmute.hidden = true;
      if (!unmuteTarget) return;
      unmuteTarget.muted = false;
      if (unmuteTarget.paused) unmuteTarget.play().catch(() => {});
    });
    ui.next.addEventListener('click', () => current && goNext(stateOf(current)));
    ui.stay.addEventListener('click', () => {
      if (!current) return;
      const s = stateOf(current);
      s.nextDismissed = true;
      stopCountdown(s);
      update(current);
    });

    mount();
  }

  function renderCard() {
    const next = context.next;
    ui.title.textContent = /^\d+$/.test(next.label || '') ? `Épisode ${next.label}` : (next.label || 'Prochain épisode');
    ui.series.textContent = context.series || '';
    ui.series.title = context.series || '';
    ui.series.hidden = !context.series;
  }

  /** Dans l'élément plein écran s'il y en a un, sinon dans la page. */
  function mount() {
    const fs = document.fullscreenElement;
    // Une <video> en plein écran n'accepte pas d'enfant visible : on reste
    // alors dans la page, invisible jusqu'à la sortie du plein écran.
    const parent = fs && fs.tagName !== 'VIDEO' && fs.tagName !== 'IFRAME' ? fs : document.body;
    if (parent && ui.host.parentNode !== parent) parent.appendChild(ui.host);
  }

  function formatDuration(seconds) {
    const m = Math.floor(seconds / 60);
    const s = String(seconds % 60).padStart(2, '0');
    return m ? `${m}:${s}` : `${seconds} s`;
  }
})();
