/*
 * xcom-bypass.js : contourne l'avertissement « contenu sensible » et la
 * vérification d'âge de X.
 *
 * Parti du userscript AgebypassX (Saganaki22, licence MIT,
 * https://github.com/Saganaki22/AgebypassX), en content script du monde MAIN.
 * avb-manager.js l'enregistre ou le retire selon enableAgeVerifBypass et
 * enableAvbXcom : le monde MAIN n'a pas accès à chrome.storage.
 *
 * Il tourne à document_start pour intercepter __INITIAL_STATE__ avant que X ne
 * le lise. Les réponses de l'API passent ensuite par XHR puis JSON.parse : le
 * crochet sur JSON.parse les corrige au passage.
 *
 * Ce que X envoie depuis fin 2026 (compte en France, âge non vérifié) :
 *  - chaque post adulte porte `mediaVisibilityResults.blurred_image_interstitial`
 *    (interstitial_action « AgeVerificationPrompt ») : le média est flouté ;
 *  - settings.json renvoie `display_sensitive_media: false`, même si le compte
 *    a choisi « Show all » ;
 *  - un profil sensible porte `profile_interstitial_type: "sensitive_media"`.
 * Le média lui-même reste servi (`ext_media_availability: Available`).
 *
 * La pastille de statut est cachée par défaut ; xcom-bridge.js (monde isolé)
 * pose la classe `avb-xcom-show-dot` sur <html> pour l'afficher. Le statut et
 * les crochets posés sont recopiés dans le dataset de <html> pour la popup.
 */
(function () {
  'use strict';

  if (window.__avbXcomPatched) return; // déjà injecté dans cette page
  window.__avbXcomPatched = true;

  const rootEl = document.documentElement;

  // Pastille : cachée par défaut, montrée par .avb-xcom-show-dot, encre et or.
  const style = document.createElement('style');
  style.textContent =
    '#agebypassx-indicator{position:fixed;top:16px;right:16px;z-index:2147483647;' +
    'display:none;align-items:center;gap:6px;padding:5px 9px 5px 7px;' +
    'background:#17131f;color:#f5f1e8;border:1px solid rgba(255,255,255,.12);border-radius:10px;' +
    "box-shadow:0 4px 14px rgba(0,0,0,.32);" +
    "font:600 11px/1 'Segoe UI Variable Text','Segoe UI',system-ui,sans-serif;cursor:default;user-select:none}" +
    'html.avb-xcom-show-dot #agebypassx-indicator{display:inline-flex}' +
    '#agebypassx-indicator .avb-dot{width:9px;height:9px;border-radius:50%;' +
    'background:#4fd18b;box-shadow:0 0 6px #4fd18b}' +
    '#agebypassx-indicator[data-state="err"]{border-color:#ff7a85}' +
    '#agebypassx-indicator[data-state="err"] .avb-dot{background:#ff7a85;box-shadow:0 0 6px #ff7a85}';
  rootEl.appendChild(style);

  const dot = document.createElement('div');
  dot.id = 'agebypassx-indicator';
  dot.dataset.state = 'ok';
  dot.title = 'AgebypassX: ACTIVE';
  const dotLight = document.createElement('span');
  dotLight.className = 'avb-dot';
  const dotLabel = document.createElement('span');
  dotLabel.textContent = 'Bypass';
  dot.append(dotLight, dotLabel);
  rootEl.appendChild(dot);

  let ok = true;
  const installedHooks = [];
  const visited = new WeakSet();

  /** Recopie le statut dans le DOM, où le pont isolé et la popup le lisent. */
  function publishStatus() {
    rootEl.dataset.avbXcomStatus = ok ? 'ok' : 'err';
    rootEl.dataset.avbXcomHooks = installedHooks.join(',');
    dot.dataset.state = ok ? 'ok' : 'err';
    dot.title = 'AgebypassX: ' + (ok ? 'ACTIVE' : 'ERROR');
  }

  /** Interrupteurs de fonctionnalité de X, forcés à ces valeurs. */
  const FLAGS = {
    rweb_age_assurance_flow_enabled: false,
    age_verification_gate_enabled: false,
    sensitive_tweet_warnings_enabled: false,
    sensitive_media_settings_enabled: true,
    grok_settings_age_restriction_enabled: false,
    rweb_mvr_blurred_media_interstitial_enabled: false,
  };

  /** Objet ordinaire à parcourir (pas un nœud DOM, pas window, pas déjà vu). */
  function isSafeObject(val) {
    if (!val || typeof val !== 'object') return false;
    if (visited.has(val)) return false;
    if (val instanceof Node || val === window || val === document) return false;
    return true;
  }

  /** Corrige un objet et tous ses descendants. Une propriété qui lève est sautée. */
  function patch(obj) {
    if (!isSafeObject(obj)) return;
    visited.add(obj);

    try {
      for (const key in FLAGS) {
        try {
          if (!(key in obj) || obj[key] === undefined) continue;
          const val = obj[key];
          if (val && typeof val === 'object' && 'value' in val) val.value = FLAGS[key];
          else obj[key] = FLAGS[key];
        } catch {
          // Propriété en lecture seule ou getter qui lève : on la laisse.
        }
      }

      try {
        // Flou « Content warning: Adult Content » posé par le serveur sur le post.
        if (obj.mediaVisibilityResults) delete obj.mediaVisibilityResults;
        // Réglage du compte que le serveur force à false.
        if ('display_sensitive_media' in obj) obj.display_sensitive_media = true;
        // Page de profil « Ce compte peut contenir du contenu sensible ».
        if (obj.profile_interstitial_type === 'sensitive_media') obj.profile_interstitial_type = '';
        if (obj.birthdate && typeof obj.birthdate === 'object') {
          obj.birthdate.year = 1990;
          obj.birthdate.day = 1;
          obj.birthdate.month = 1;
        }
      } catch {
        // Objet figé (lecture seule) : on le laisse tel quel.
      }

      for (const k of Object.keys(obj)) {
        if (k === 'window' || k === 'document' || k === 'parent' || k === 'top') continue;
        try {
          const child = obj[k];
          if (isSafeObject(child)) patch(child);
        } catch {
          // Getter qui lève : on passe à la propriété suivante.
        }
      }
    } catch (e) {
      console.warn('[AgebypassX] Patch error:', e);
    }
  }

  // Crochet 1 : __INITIAL_STATE__, l'état que X pose dans la page au chargement.
  try {
    let stateVal;
    Object.defineProperty(window, '__INITIAL_STATE__', {
      configurable: true,
      enumerable: true,
      get: function () { return stateVal; },
      set: function (newValue) {
        try {
          patch(newValue);
        } catch (e) {
          console.warn('[AgebypassX] State patch failed', e);
          ok = false;
        }
        stateVal = newValue;
        publishStatus();
      },
    });
    installedHooks.push('__INITIAL_STATE__');
  } catch (e) {
    console.error('[AgebypassX] __INITIAL_STATE__ hook failed', e);
    ok = false;
  }

  // Crochet 2 : Object.assign, pour les objets d'état fusionnés après coup.
  const originalAssign = Object.assign;
  Object.assign = function (target) {
    const result = originalAssign.apply(this, arguments);
    if (target && typeof target === 'object' && (target.featureSwitch || target.entities || target.users)) {
      patch(target);
    }
    return result;
  };
  installedHooks.push('Object.assign');

  // Crochet 3 : JSON.parse, par où passent les réponses XHR de l'API
  // (GraphQL : `data` ou `errors` ; settings.json : display_sensitive_media).
  const originalParse = JSON.parse;
  JSON.parse = function (text) {
    const result = originalParse.apply(this, arguments);
    if (result && typeof result === 'object' && !Array.isArray(result)) {
      if (result.data || result.errors || result.featureSwitch || 'display_sensitive_media' in result) {
        patch(result);
      }
    }
    return result;
  };
  installedHooks.push('JSON.parse');

  publishStatus();
})();
