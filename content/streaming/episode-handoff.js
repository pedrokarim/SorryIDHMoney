/*
 * Passage d'un épisode au suivant, côté page d'épisode (frame principale).
 *
 * La page connaît l'épisode suivant ; le lecteur, lui, vit dans une iframe
 * d'un autre domaine et ne peut pas le lire. La page l'enregistre donc auprès
 * du service worker, qui le transmet au compagnon de lecteur
 * (player-companion.js) de la même tab.
 *
 * Après un enchaînement, la lecture repart seule (player-companion.js), mais
 * le plein écran est perdu : le navigateur exige un geste de l'utilisateur
 * pour y revenir. La page nouvellement chargée pose alors un bouton
 * « Reprendre en plein écran » en haut du lecteur, sans le recouvrir.
 */
(() => {
  const ns = (globalThis.SorryIDHMoney ??= {});
  // Déjà chargé dans cette page (script injecté deux fois) : on garde le premier.
  if (ns.episodeHandoff) return;

  const { BRAND, STYLE_CLASS } = ns.brand;

  /** Durée d'affichage du bouton « Reprendre en plein écran ». */
  const RESUME_VISIBLE_MS = 20000;

  /**
   * Enregistre la page d'épisode. Renvoie `refresh()`, à rappeler quand
   * l'épisode suivant change (autre lecteur choisi, par exemple).
   *
   * @param {object} episode
   * @param {() => {url: string, label?: string}|null} episode.getNext Épisode suivant, lu à chaque envoi.
   * @param {string} [episode.series] Nom de la série.
   * @param {() => HTMLIFrameElement|null} [episode.findPlayer] Iframe du lecteur.
   */
  async function registerEpisodePage({ getNext, series = '', findPlayer = () => null }) {
    const send = () => new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: 'registerEpisode', next: getNext(), series }, (response) => {
        void chrome.runtime.lastError;
        resolve(response || {});
      });
    });

    const response = await send();
    if (response.resume) resumeAfterHandoff(findPlayer, response.label);
    return { refresh: send };
  }

  /* ── Reprise ─────────────────────────────────────────────────────────────── */

  function resumeAfterHandoff(findPlayer, label) {
    let attempts = 0;
    const wait = () => {
      const frame = findPlayer();
      if (frame) return showResume(frame, label);
      if (++attempts < 20) setTimeout(wait, 250);
    };
    wait();
  }

  function showResume(frame, label) {
    // On ne touche JAMAIS aux attributs de l'iframe (`allow`, `allowfullscreen`) :
    // un `allow` posé par-dessus remplace `allowfullscreen`, et les lecteurs qui
    // redirigent ou s'imbriquent perdent alors le vrai plein écran (ils se
    // rabattent sur un « plein écran » limité à la fenêtre).
    frame.scrollIntoView({ block: 'center', behavior: 'smooth' });

    const holder = frame.parentElement;
    if (getComputedStyle(holder).position === 'static') holder.style.position = 'relative';

    const overlay = document.createElement('div');
    overlay.setAttribute('data-sorryidhmoney', 'resume');
    const root = overlay.attachShadow({ mode: 'closed' });
    // Le lecteur repart tout seul (player-companion.js) : rien ne le recouvre,
    // seul un bouton reste en haut, le temps de revenir en plein écran.
    root.innerHTML = `
    <style class="${STYLE_CLASS}">
      :host { all: initial; position: absolute; z-index: 2147483646; pointer-events: none; }
      .bar {
        position: absolute; top: 14px; left: 0; right: 0;
        display: flex; justify-content: center; padding: 0 14px;
        font-family: ${BRAND.font};
      }
      button {
        pointer-events: auto;
        display: inline-flex; align-items: center; gap: 10px; max-width: 100%; min-width: 0;
        padding: 10px 18px; border: 0; border-radius: 10px;
        background: ${BRAND.gold}; color: ${BRAND.onGold};
        font: 700 15px/1.2 ${BRAND.font}; cursor: pointer;
        box-shadow: ${BRAND.shadow};
        animation: rise 0.35s ease-out;
        transition: transform 0.15s, background 0.15s;
      }
      button:hover, button:focus-visible { background: ${BRAND.goldHover}; transform: scale(1.03); outline: none; }
      svg { width: 18px; height: 18px; flex: none; }
      small { font-weight: 500; font-size: 13px; opacity: 0.75; white-space: nowrap; }
      .text { min-width: 0; overflow-wrap: anywhere; }
      @keyframes rise { from { opacity: 0; transform: translateY(-8px); } }
      @media (prefers-reduced-motion: reduce) { button { animation: none; } }
    </style>
    <div class="bar">
      <button type="button">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <span class="text">Reprendre en plein écran</span><small></small>
      </button>
    </div>`;
    root.querySelector('small').textContent = label ? `Épisode ${label}` : '';

    const place = () => {
      overlay.style.left = `${frame.offsetLeft}px`;
      overlay.style.top = `${frame.offsetTop}px`;
      overlay.style.width = `${frame.offsetWidth}px`;
      overlay.style.height = `${frame.offsetHeight}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(frame);
    holder.appendChild(overlay);

    const close = () => {
      clearTimeout(timer);
      observer.disconnect();
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey, true);
    // Personne n'a voulu du plein écran : le bouton s'efface.
    const timer = setTimeout(close, RESUME_VISIBLE_MS);

    root.querySelector('button').addEventListener('click', () => {
      delegateFullscreen(frame);
      chrome.runtime.sendMessage({ action: 'playerCommand', command: 'play' }, () => void chrome.runtime.lastError);
      close();
    });
  }

  /**
   * Le clic vient d'ici, mais c'est au lecteur de passer en plein écran : si la
   * page le faisait sur l'iframe, le lecteur ne le saurait pas et son propre
   * bouton plein écran se dérèglerait. On lui délègue donc ce droit
   * (player-companion.js s'en sert), ce qui demande l'origine exacte de l'iframe :
   * on la lui demande d'abord, le clic reste valable quelques secondes.
   */
  function delegateFullscreen(frame) {
    const target = frame.contentWindow;
    if (!target) return;
    const onHere = (event) => {
      if (event.source !== target || event.data?.sorryidhmoneyPlayer !== 'here') return;
      window.removeEventListener('message', onHere);
      try {
        target.postMessage({ sorryidhmoneyPlayer: 'fullscreen' }, { targetOrigin: event.origin, delegate: 'fullscreen' });
      } catch (error) {
        console.warn(`[SorryIDHMoney] Plein écran non délégué au lecteur :`, error);
      }
    };
    window.addEventListener('message', onHere);
    setTimeout(() => window.removeEventListener('message', onHere), 1000);
    target.postMessage({ sorryidhmoneyPlayer: 'who' }, '*');
  }

  ns.episodeHandoff = { registerEpisodePage };
})();
