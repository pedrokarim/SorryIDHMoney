# SorryIDHMoney — Extension Chrome

## Architecture

Extension Chrome MV3 pour enrichir les sites d'anime avec des boutons MAL/AniList/Info.

### Fichiers clés

- `background/index.js` — Service worker. Cache mémoire AniList (10 min TTL), actions `getAnilistMedia` (recherche par titre) et `getAnilistMediaById` (fetch par ID). Query enrichie avec tous les champs (`ANILIST_FULL_FIELDS`).
- `content/shared/utils.js` — Fonctions partagées : `addCustomButton`, `addInfoButton`, `addEditButtons`, `enableEditModeOnButtons`, `resetButton`, animations CSS. Le popover info affiche bannière/cover, titre, meta, genres, next episode, description, liens.
- `content/streaming/player-companion.js` — Injecté dans **toutes les frames** (les lecteurs sont des iframes d'autres domaines). Bouton « Passer l'opening » (+85 s, 6 premières minutes) et carte « Épisode suivant » avec compte à rebours, montés dans l'élément plein écran. La touche S appuie sur le bouton affiché (relayée par le service worker quand le focus est dans une autre frame). Après un enchaînement, la lecture repart seule ; si le navigateur refuse le son sans geste, elle repart en muet avec un bouton « Activer le son ». Muet tant que le service worker ne confirme pas une page d'épisode enregistrée. Réglages : section « Lecteur vidéo » des options.
- `content/streaming/episode-handoff.js` — Côté page d'épisode : `registerEpisodePage({ getNext, series, findPlayer })` transmet l'épisode suivant au service worker (`registerEpisode` / `playerContext` / `playerGoNext`, état dans `storage.session`). Après un enchaînement, pose en haut du lecteur, sans le recouvrir, un bouton « Reprendre en plein écran » (le navigateur exige un clic pour le plein écran) ; ce clic ne passe pas l'iframe en plein écran depuis la page (le lecteur ne le saurait pas), il délègue ce droit au lecteur (`postMessage` avec `delegate: 'fullscreen'`, origine obtenue par l'échange « who » / « here »), qui appuie sur son propre bouton. Pour brancher une autre plateforme, appeler ce module depuis son content script.
- `background/list-sync.js` — Module ES (service worker et `pages/options/accounts.js`) : connexion AniList (implicit grant) et MyAnimeList (code + PKCE « plain », jeton renouvelé). Aucun client ID dans le code : chacun crée ses applications API (wiki, « Connecter AniList et MyAnimeList »), car l'adresse de retour dépend de l'identifiant de l'extension ; client ID dans `storage.local` (`listClients`), jetons aussi (`listAccounts`). La connexion s'ouvre dans une petite fenêtre ordinaire ; le service worker guette son passage par `…chromiumapp.org` (`finishConnect`, `cancelConnect`) et range le résultat dans `storage.session`, car la popup de l'extension se ferme dès que la fenêtre prend le focus (`launchWebAuthFlow` y perdait sa réponse). `planEpisode` lit la fiche, résout la numérotation (saisons précédentes : numérotation continue ; suivantes : suite ; découpage MAL par `related_anime`) et prévoit la progression de chaque compte ; `markEpisodeWatched` recalcule le plan puis écrit. La progression ne baisse jamais, sauf quand un épisode vu sur un anime terminé lance un revisionnage (AniList `REPEATING`, MAL `is_rewatching`, progression repartie à cet épisode ; à la fin, compteur de revisionnages +1, celui de MAL seulement s'il a été lu). Le marquage automatique (carte « Épisode suivant », `goToNextEpisode`) avance la progression de toute fiche ; une suite ou un revisionnage attend une fiche validée une fois à la main (`listSyncConfirmed`, `autoMarkBlocker`). Dates (AniList `startedAt` / `completedAt`, MAL `start_date` / `finish_date`) : début au passage en cours ou terminé, fin au passage en terminé, jour local, seulement si la date est vide, jamais pendant un revisionnage (`plannedDates`). Côté page : `getEpisode` dans `animePlatform.start`, bouton `addProgressButton` de `utils.js` (4e emplacement).
- `content/streaming/anime-platform.js` — Tronc commun des sites de streaming : `SorryIDHMoney.animePlatform.start({ name, settingKey, getTitle, spa, getMalFallback, onEnabled })`. Chaque `scripts/{nom}-content.js` ne fournit que la lecture du titre.
- `content/shared/anime-cache-manager.js` — Cache local (`chrome.storage.local`) pour les URLs personnalisées et les animes ignorés.
- `pages/options/options.html` + `options.js` — Page de configuration avec toggles par plateforme.
- `manifest.json` — Versionné, identique pour tout le monde : rien de privé n'y entre (aucun site à cacher, aucune donnée personnelle).
- `modules/` – Espace des modules, des fonctions qu’on active à part (premier : `sharex-exporter/`). `registry.js` les liste ; `host.js`, importé par le service worker, gère l’interrupteur `module.<id>` (storage.sync), appelle `start` / `stop` et route les messages `action: "module"`. La page `pages/modules/` rend les réglages que chaque module déclare (`switch`, `hosts`, `note`). Ajouter un module : `modules/README.md`.
- `modules/bilibili-translate/` – L’interface de bilibili.com en français. `dictionary.js` porte les libellés (`TERMS`, et `CONTEXT` pour un libellé qui change selon l’endroit). `content.js`, enregistré sous `btr-ui` dans toutes les frames de `*.bilibili.com`, ne remplace un texte que s’il correspond en entier, réécrit compteurs et dates par motifs (réglage `bilibiliTranslate.formats`), suit la page par un MutationObserver et entre dans les shadow roots ouverts des commentaires. Il redéclare « Helvetica Neue » sur Segoe UI pour les seuls caractères latins et élargit les quelques boutons taillés pour deux caractères chinois. Danmaku, texte riche et champs de saisie ne sont jamais touchés.
- `content/tag-blur.js` — Floute les vignettes des galeries d'images selon leurs tags. Chargé partout, il ne fait rien sans grille de vignettes. La liste des tags n'est jamais dans le dépôt : `chrome.storage.local` (`blurTags`), remplie dans Paramètres › Avancé (champ ou import d'un `.txt`).

### Dossiers

- `background/` — Service worker (`index.js`) et ses modules ES (`cache.js`, `list-sync.js`)
- `content/` — Content scripts, rangés par usage : `shared/` (briques communes : `brand.js`, `utils.js`, `toast-manager.js`…), `streaming/` (un script par site de streaming, `anime-platform.js`, le lecteur), `youtube/`, puis `anime-switcher.js`, `twitch-rewards.js`, `global.js` ; `local/` est privé (ignoré par git)
- `pages/` — Pages de l'extension, une par dossier (html, js, css ensemble) ; `pages/shared/` porte `base.css` (tout le système de design), `ui.js` et `theme.js`
- `modules/` – Un dossier par module, plus le registre, l’hôte et les règles de réglage communes (`settings.js`)
- `age-gate/` — Vérification d'âge : gestionnaire (module du service worker), content scripts, SDK remplacés (`spoofs/`), avec son README
- `icons/platforms/` — Logos des plateformes (PNG, SVG, WebP, ICO)
- `icons/brand/` — le logo (symbole, icône, versions horizontales) ; `fonts/` — Bricolage Grotesque

## Versions de l’extension

Consulter [la politique de versionnement](docs/versioning.md) avant de préparer
une publication. Un changement ordinaire conserve la version du manifeste.

## Skills (Claude Code et Codex)

Les skills tiers et leur fichier `skills-lock.json` restent sur la machine.
Si ce fichier existe, `npx skills experimental_install` installe les skills
dans `.agents/skills/` (ignoré par Git), où Codex les lit. Claude Code lit
`.claude/skills/` : `node tools/sync-skills.js` y pose un lien vers chacun (à
relancer après une installation).

Les skills maison viennent du dépôt public
[`pedrokarim/custom-skills`](https://github.com/pedrokarim/custom-skills),
installé une fois pour toute la machine. `fetch-logo`, qui récupère le logo d'une
plateforme, en fait partie ; il ne se recopie pas ici.

## Ajout d'une nouvelle plateforme de streaming

### Processus complet (étapes dans l'ordre)

#### 1. Inspecter le DOM de la plateforme

Naviguer sur la plateforme avec le navigateur DevTools MCP et inspecter :
- **Page série/fiche** et **page épisode** séparément
- Chercher dans cet ordre de priorité :
  1. **JSON-LD** (`script[type="application/ld+json"]`) — source la plus fiable et stable
  2. **Sélecteurs DOM** (`h1`, `[data-t="..."]`, breadcrumbs)
  3. **Meta tags** (`og:title`)
  4. **`document.title`** — dernier recours, nécessite du parsing

Script d'inspection standard à exécuter via `evaluate_script` :
```js
() => {
  return {
    documentTitle: document.title,
    pathname: window.location.pathname,
    h1: Array.from(document.querySelectorAll('h1')).map(el => ({ text: el.textContent.trim(), classes: el.className })),
    ogTitle: document.querySelector('meta[property="og:title"]')?.content,
    jsonLd: Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map(s => { try { return JSON.parse(s.textContent); } catch { return null; } }),
    icons: Array.from(document.querySelectorAll('link[rel*="icon"]')).map(l => ({ rel: l.rel, href: l.href, sizes: l.sizes?.value })),
  };
}
```

#### 2. Télécharger le logo

Avec le skill `fetch-logo` (dépôt `custom-skills`), dans `icons/platforms/{nom}.png`
(ou .svg/.webp/.ico selon ce que le site fournit). Si aucune source ne donne
d'image exploitable, demander le logo à l'utilisateur.

#### 3. Créer le content script

Fichier : `content/streaming/{nom}.js`

Le script ne fait que lire le titre. `content/streaming/anime-platform.js` fait le reste :
interrupteur des options, cache des corrections, recherche AniList, boutons MAL,
AniList et info, mode édition, et pour une SPA l'attente du titre (500 ms × 15)
et le suivi de pushState / replaceState / popstate.

```js
(() => {
  /** JSON-LD d'abord, puis le DOM (h1, fil d'Ariane), puis og:title. */
  function extractAnimeTitle() {
    // …
    return null;
  }

  SorryIDHMoney.animePlatform.start({
    name: 'Example',              // préfixe des messages de console
    settingKey: 'enableExample',  // interrupteur des options (étape 5)
    getTitle: extractAnimeTitle,
    spa: true,                    // SPA React : attendre le titre, suivre la navigation
    // getMalFallback: () => url, // lien MAL donné par la page, si AniList n'en a pas
    // onEnabled: () => {},       // travail propre au site, plateforme activée
  });
})();
```

Modèles : `gumgum.js` (WordPress, sans SPA), `adn.js` (SPA React),
`adkami.js` (lien MAL tiré du JSON-LD), `voiranime.js`
(enchaînement des épisodes dans `onEnabled`, numéro d'épisode dans `getEpisode`).

#### 4. Mettre à jour le manifest

Ajouter dans `manifest.json` :
```json
{
  "matches": ["https://www.example.com/*"],
  "js": ["content/shared/brand.js", "content/shared/anime-cache-manager.js", "content/shared/utils.js",
         "content/streaming/anime-platform.js", "content/streaming/example.js"]
}
```
Ajouter `"run_at": "document_idle"` pour les SPA React.

**Scripts partagés** : `brand.js`, `utils.js`, `anime-cache-manager.js`,
`anime-platform.js`, `content/shared/toast-manager.js` et `episode-handoff.js` sont des
scripts classiques qui s'inscrivent dans `globalThis.SorryIDHMoney` (`.brand`,
`.utils`, `.animeCacheManager`, `.animePlatform`, `.toast`, `.episodeHandoff`).
On les liste dans `js` **avant** le script qui s'en sert : `brand.js` en premier
(utils.js, toast-manager.js et episode-handoff.js lisent ses couleurs), puis
`anime-cache-manager.js` et `utils.js` avant `anime-platform.js`.
Jamais de `import()` depuis un content script : le navigateur journalise alors
un « Unsafe attempt to load URL chrome-extension://… » à chaque page, même
quand le chargement réussit, et la page Erreurs de l'extension s'en remplit.

#### 5. Ajouter le toggle dans la config

**`pages/options/options.html`** — ajouter dans la section « Animes », sous « Plateformes de streaming » :
```html
<label class="row">
  <span class="row-icon"><img src="../icons/platforms/{nom}.png" alt=""></span>
  <span class="row-text"><span class="row-label">{Nom}</span></span>
  <span class="switch"><input type="checkbox" id="enable-{nom}"><span class="track"></span></span>
</label>
```

**`pages/options/options.js`** — 2 modifications :
1. Ajouter `enable{Nom}: true` dans `DEFAULTS`
2. Ajouter `'enable-{nom}': 'enable{Nom}'` dans `SIMPLE_SWITCHES`

**`pages/popup/popup.js`** — ajouter le script dans `PLATFORMS` (nom, clé, icône) : c'est ce
qui fait apparaître « Sur cet onglet » et la correction de fiche dans la popup.

## Conventions

- Rien de privé dans le dépôt : un mot, un site ou une donnée qu'on ne veut pas publier passe par `chrome.storage.local`, rempli depuis les paramètres. `content/local/` (ignoré par git) sert de brouillon à ces fichiers privés
- Les content scripts loguent avec le préfixe `[NomPlateforme]`
- AniList est la source de vérité pour les données anime
- Le bouton info (3ème, encre et or) occupe le même slot que le bouton "quitter édition" — il est caché en mode édition

## Direction artistique

Logo : le **« S sans barre »**, un $ dont on a arraché la barre (il n'en reste que deux
encoches). L'idée de « Sorry, I Don't Have Money » tient dans ce qui manque. Fichiers dans
`icons/brand/` ; `icon-small.svg` est la coupe 16–32 px (trait plus gras, encoches plus
larges), utilisée pour `icon16.png` et `icon32.png`.

| Rôle | Valeur |
|---|---|
| Encre (texte, surfaces sombres, tuile de l'icône) | `#17131F` |
| Or (marque, bouton principal, interrupteur actif) | `#FFC233` |
| Papier (fond clair) | `#F6F3EC` |
| Titres et mot-symbole | Bricolage Grotesque (`fonts/`, OFL) |
| Texte d'interface | Segoe UI Variable / police système |

### Règles

- **Tout passe par `pages/shared/base.css`** : jetons de couleur, composants (`.app`, `.card`,
  `.rows` / `.row`, `.switch`, `.btn`, `.badge`, `.stat`, `details.group`, `.pager`,
  `.empty`). Une page n'ajoute que ce qui lui est propre.
- **L'or ne sert jamais de couleur de texte sur fond clair** (contraste insuffisant) : on
  prend `--accent-text`. Sur l'or, le texte est encre (`--on-gold`).
- **Thème** : automatique, clair ou sombre (clé `theme`). `pages/shared/theme.js` se charge
  dans le `<head>` de chaque page, sans `defer`, pour éviter le flash ; il pose aussi
  `.in-popup` sur `<html>` quand la page est dans la popup. Là, c'est `.app` qui défile
  (`max-height: 600px`) : Chrome n'élargit pas la popup pour une barre de défilement.
- **Icônes** : un seul jeu, dans `pages/shared/ui.js` (`<i data-icon="nom">` dans le HTML,
  `UI.icon('nom')` en JS). Pas de SVG recopié à la main dans les pages.
- **Ce qui est posé sur les sites** (toasts, fiche info, boutons, pastilles) garde
  toujours l'habillage encre et or, quel que soit le site : couleurs dans
  `content/shared/brand.js`. Les toasts vivent dans un Shadow DOM. Seuls les boutons MyAnimeList
  et AniList gardent les couleurs de leur marque.
- **Pas de barre ni de bordure colorée décorative** autour d'une carte ou d'une section.
- Un compteur au-delà de 100 000 s'abrège (`UI.setStat`), la valeur exacte en infobulle.
- **Mode développeur** (clé `developerMode`, coupé par défaut) : les outils de test
  n'apparaissent que s'il est coché.
