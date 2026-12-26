# SorryIDHMoney — Extension Chrome

## Architecture

Extension Chrome MV3 pour enrichir les sites d'anime avec des boutons MAL/AniList/Info.

### Fichiers clés

- `background/index.js` — Service worker. Cache mémoire AniList (10 min TTL), actions `getAnilistMedia` (recherche par titre) et `getAnilistMediaById` (fetch par ID). Query enrichie avec tous les champs (`ANILIST_FULL_FIELDS`).
- `content/shared/utils.js` — Fonctions partagées : `addCustomButton`, `addInfoButton`, `addEditButtons`, `enableEditModeOnButtons`, `resetButton`, animations CSS. Le popover info affiche bannière/cover, titre, meta, genres, next episode, description, liens.
- `content/streaming/anime-platform.js` — Tronc commun des sites de streaming : `SorryIDHMoney.animePlatform.start({ name, settingKey, getTitle, spa, getMalFallback, onEnabled })`. Chaque `scripts/{nom}-content.js` ne fournit que la lecture du titre.
- `content/shared/anime-cache-manager.js` — Cache local (`chrome.storage.local`) pour les URLs personnalisées et les animes ignorés.
- `pages/options/options.html` + `options.js` — Page de configuration avec toggles par plateforme.
- `manifest.json` — Versionné, identique pour tout le monde : rien de privé n'y entre (aucun site à cacher, aucune donnée personnelle).
- `content/tag-blur.js` — Floute les vignettes des galeries d'images selon leurs tags. Chargé partout, il ne fait rien sans grille de vignettes. La liste des tags n'est jamais dans le dépôt : `chrome.storage.local` (`blurTags`), remplie dans Paramètres › Avancé (champ ou import d'un `.txt`).

### Dossiers

- `background/` — Service worker (`index.js`) et ses modules ES (`cache.js`, `list-sync.js`)
- `content/` — Content scripts, rangés par usage : `shared/` (briques communes : `brand.js`, `utils.js`, `toast-manager.js`…), `streaming/` (un script par site de streaming, `anime-platform.js`, le lecteur), `youtube/`, puis `anime-switcher.js`, `twitch-rewards.js`, `global.js` ; `local/` est privé (ignoré par git)
- `pages/` — Pages de l'extension, une par dossier (html, js, css ensemble) ; `pages/shared/` porte `base.css` (tout le système de design), `ui.js` et `theme.js`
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

### Langue du code : identifiants en anglais, prose en français

Les fonctions, constantes, variables, champs et clés sont en **anglais**. Les
commentaires, les messages de log et les textes affichés restent en
**français**. C'est la règle du poste, elle n'a pas d'exception ici.

## Popup : pas de saut à l'ouverture

Les panneaux qui dépendent de `chrome.storage` arrivaient après le premier
affichage et faisaient descendre toute la popup. Leur dernier rendu est gardé
dans `localStorage` (synchrone) et reposé avant le premier dessin
(`restoreSnapshots` dans `pages/popup/popup.js`). Tout panneau ajouté à la
popup qui dépend d'une lecture asynchrone doit rejoindre `SNAPSHOT_IDS`.
