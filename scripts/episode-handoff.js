/*
 * Passage d'un épisode au suivant, côté page d'épisode (frame principale).
 *
 * La page connaît l'épisode suivant ; le lecteur, lui, vit dans une iframe
 * d'un autre domaine et ne peut pas le lire. La page l'enregistre donc auprès
 * du service worker, qui le transmet au compagnon de lecteur
 * (player-companion.js) de la même tab.
 *
 * Après un enchaînement, le plein écran est perdu : le navigateur exige un
 * geste de l'utilisateur pour y revenir. La page nouvellement chargée pose
 * alors un grand bouton « Reprendre » sur le lecteur : un clic, et on repart
 * en plein écran.
 */
import { BRAND } from './brand.js';

/**
 * Enregistre la page d'épisode. Renvoie `refresh()`, à rappeler quand
 * l'épisode suivant change (autre lecteur choisi, par exemple).
 *
 * @param {object} episode
 * @param {() => {url: string, label?: string}|null} episode.getNext Épisode suivant, lu à chaque envoi.
 * @param {string} [episode.series] Nom de la série.
 * @param {() => HTMLIFrameElement|null} [episode.findPlayer] Iframe du lecteur.
 */
export async function registerEpisodePage({ getNext, series = '', findPlayer = () => null }) {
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
  root.innerHTML = `
    <style>
      :host { all: initial; position: absolute; z-index: 2147483646; }
      .veil {
        position: absolute; inset: 0; display: grid; place-items: center;
        padding: 16px; background: rgba(23, 19, 31, 0.62);
        font-family: ${BRAND.font}; color: ${BRAND.text};
        backdrop-filter: blur(3px); cursor: pointer;
      }
      button {
        display: inline-flex; align-items: center; gap: 12px; max-width: 100%;
        padding: 16px 26px; border: 0; border-radius: 12px;
        background: ${BRAND.gold}; color: ${BRAND.onGold};
        font: 700 18px/1.2 ${BRAND.font}; cursor: pointer;
        box-shadow: ${BRAND.shadow};
        transition: transform 0.15s, background 0.15s;
      }
      button:hover, button:focus-visible { background: ${BRAND.goldHover}; transform: scale(1.03); outline: none; }
      svg { width: 22px; height: 22px; flex: none; }
      small { display: block; font-weight: 500; font-size: 13px; opacity: 0.75; }
      .text { text-align: left; min-width: 0; overflow-wrap: anywhere; }
    </style>
    <div class="veil">
      <button type="button">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5l13 7.5-13 7.5z" fill="currentColor"/></svg>
        <span class="text">Reprendre en plein écran<small></small></span>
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
    observer.disconnect();
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey, true);

  root.querySelector('.veil').addEventListener('click', () => {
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
