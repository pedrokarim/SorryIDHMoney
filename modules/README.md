# Modules

Un module est une fonction de l’extension qu’on active à part, avec ses propres réglages. Chacun vit dans son dossier (`modules/<id>/`) et se déclare dans `module.js`. La page « Modules » (popup › Outils, ou en haut des Paramètres) les liste avec leur interrupteur.

## Ajouter un module

1. Créer `modules/<id>/module.js`, qui exporte par défaut la déclaration ci-dessous.
2. L’importer dans `modules/registry.js` et l’ajouter à `MODULES`.

Rien d’autre à toucher : le service worker (`modules/host.js`) et la page (`pages/modules/`) lisent `MODULES`.

`module.js` est importé par le service worker et par la page. À l’import, il ne fait rien d’autre que déclarer : son travail commence dans `start()`. Un listener `chrome.*` de premier niveau reste permis (il réveille le service worker), à condition de ne rien faire tant que `start()` n’a pas été appelé, car il tourne aussi dans la page.

## Déclaration

```js
export default {
  id: "mon-module",              // dossier, clé de l'interrupteur, adresse des messages
  name: "Mon module",            // préfixe des journaux : [Mon module]
  description: "Ce qu'il fait, en une ligne",
  icon: "send",                  // un nom du jeu d'icônes de pages/shared/ui.js
  enabledByDefault: true,
  settings: [],                  // voir « Réglages »
  async start(ctx) {},           // ctx = { id, log(...args) }
  async stop() {},
  handlers: {
    async monAction(message, sender) { return { … }; },
  },
};
```

L’interrupteur maître est rangé dans `chrome.storage.sync`, sous la clé `module.<id>`. L’hôte appelle `start(ctx)` si le module est actif et `stop()` sinon, à chaque chargement du service worker, à l’installation, au démarrage du navigateur et à chaque changement de l’interrupteur. Il ne fait pas la différence avec l’état précédent : `start` et `stop` doivent supporter d’être appelés plusieurs fois de suite. Les appels passent les uns après les autres, jamais en même temps.

Chaque module réserve ses identifiants pour ne gêner personne : un préfixe pour ses content scripts enregistrés, une plage pour ses règles `declarativeNetRequest`. Le module « Vérification d’âge » (`age-gate/`) utilise la plage 9000 ; ShareX exporter, le préfixe `sxe-` et la plage 9200 ; bilibili en français, le préfixe `btr-`.

## Réglages

La page rend les réglages déclarés, dans l’ordre, et les grise quand l’interrupteur maître est coupé. Le module lit et écoute lui-même ses clés.

| `type` | Champs | Rendu et valeur enregistrée |
|---|---|---|
| `switch` | `key`, `area` (`sync` ou `local`), `label`, `desc`, `default` | un interrupteur ; un booléen |
| `hosts` | `key`, `area`, `label`, `desc`, `placeholder` | une zone de texte, un domaine par ligne ; un tableau de domaines nus |
| `note` | `text` | une ligne d’explication |

Pour `hosts`, la page enregistre des domaines en minuscules, sans `https://`, sans `www.`, sans chemin : « https://www.exemple.org/galerie » devient `exemple.org`. Une ligne qui ne donne pas un domaine (port, adresse IP, joker) est refusée et signalée sous le champ ; elle reste affichée pour être corrigée. La règle est dans `modules/settings.js` (`parseHosts`).

Un domaine privé, qu’on ne veut pas voir dans le dépôt, passe par un réglage `hosts` en `area: "local"`.

## Messages

Depuis une page de l’extension ou un content script :

```js
const response = await chrome.runtime.sendMessage({
  action: "module",
  module: "mon-module",
  type: "monAction",
  // … les données du handler
});
// { ok: true, result } ou { ok: false, error: "message" }
```

L’hôte appelle `handlers[type](message, sender)` et renvoie son résultat. Un module inconnu ou désactivé, un `type` sans handler, une erreur levée par le handler : la réponse est `{ ok: false, error }`.
