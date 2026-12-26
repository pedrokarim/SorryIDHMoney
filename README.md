<div align="center">

<img src="icons/brand/lockup-horizontal-dark.svg" alt="SorryIDHMoney" width="420">

*« Euhh ! On a pas beaucoup d’argent ^^ »*

</div>

SorryIDHMoney relie les sites de streaming d’anime à MyAnimeList et AniList. L’extension
ajoute des commandes au lecteur vidéo et permet aussi d’exporter des chapitres de manga
vers ShareX Manager. Elle fonctionne sur Chrome, Brave et Edge (Manifest V3).

## Installation

1. Téléchargez le fichier `SorryIDHMoney-X.Y.Z.zip` depuis les
   [versions de l’extension](https://github.com/pedrokarim/SorryIDHMoney/releases)
   et décompressez-le dans un dossier que vous conserverez. Si aucune version n’est
   encore publiée, utilisez Git comme indiqué ci-dessous.
2. Ouvrez `chrome://extensions`, `brave://extensions` ou `edge://extensions` et activez
   le mode développeur.
3. Cliquez sur « Charger l’extension non empaquetée ». Sélectionnez le dossier qui
   contient `manifest.json`.

Pour mettre à jour l’extension, remplacez les fichiers dans le même dossier et cliquez
sur « Recharger » dans le navigateur.

### Installation avec Git

```bash
git clone https://github.com/pedrokarim/SorryIDHMoney.git
cd SorryIDHMoney
```

Reprenez à l’étape 2 avec le dossier du dépôt. Après un `git pull`, rechargez
l’extension et actualisez les onglets concernés.

Le dossier `content/local/` est ignoré par git : on y garde ses fichiers privés, comme la
liste de tags à importer dans les paramètres (section « Avancé »).

## Exporter des chapitres

Dans « Modules », activez « ShareX exporter » pour les sites voulus. Ouvrez un chapitre
sur Comix ou MangaDex et cliquez sur « Exporter ». Déposez le fichier `.sxm.zip` dans
la bibliothèque de Scan Studio.

Sur la fiche d’une série MangaDex, cliquez sur « Choisir les chapitres », puis choisissez
une langue. Décochez les chapitres à exclure. Si plusieurs équipes ont traduit le même
chapitre, choisissez la version à garder. Le navigateur télécharge un fichier par chapitre
et peut demander l’autorisation de télécharger plusieurs fichiers.

## D’une base à l’autre : MyAnimeList, AniList, Nautiljon

Sur la fiche d’un anime ou d’un manga, un bouton en bas à gauche ouvre la même œuvre sur l’autre
base. AniList fait la correspondance des identifiants, il n’y a donc pas de recherche par titre
entre MAL et AniList.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/switcher-anilist.png" alt="Fiche AniList de Tensei Shitara Slime Datta Ken, avec le bouton MyAnimeList en bas à gauche"></td>
<td width="50%"><img src="docs/screenshots/switcher-myanimelist.png" alt="La même œuvre sur MyAnimeList, avec le bouton AniList en bas à gauche"></td>
</tr>
<tr>
<td align="center"><sub>Sur AniList, le bouton mène à la fiche MyAnimeList.</sub></td>
<td align="center"><sub>Sur MyAnimeList, il ramène à AniList.</sub></td>
</tr>
</table>

Sur MyAnimeList, le bouton apparaît aussi hors de la fiche : sur un sujet du forum (l’œuvre est
lue dans le fil d’Ariane) et sur la liste des discussions d’un titre. Sur Nautiljon, qui n’a pas
d’identifiant commun avec les deux autres, l’œuvre est cherchée par ses titres et les deux
boutons s’affichent côte à côte.

## Sur les sites de streaming

Sur la page d’un anime, trois boutons apparaissent : MyAnimeList, AniList et une fiche
d’information (bannière, affiche, genres, prochain épisode, synopsis, liens). Le titre est lu
d’abord dans le JSON-LD de la page, sinon dans le DOM ; les données viennent d’AniList et le
service worker les garde dix minutes.

<table>
<tr>
<td align="center" width="20%"><img src="icons/platforms/voiranime.png" width="36" alt=""><br>Voiranime</td>
<td align="center" width="20%"><img src="icons/platforms/crunchyroll.png" width="36" alt=""><br>Crunchyroll</td>
<td align="center" width="20%"><img src="icons/platforms/adkami.png" width="36" alt=""><br>ADKami</td>
<td align="center" width="20%"><img src="icons/platforms/adn.webp" width="36" alt=""><br>ADN</td>
<td align="center" width="20%"><img src="icons/platforms/gumgum.png" width="36" alt=""><br>Gum Gum Streaming</td>
</tr>
</table>

Voiranime est reconnu sous ses différents domaines (`v5.voiranime.com`, `v6.voiranime.com`,
`voiranime.cx`, `voir-anime.to`). Quand un anime est mal reconnu, le mode édition de la popup permet de corriger
à la main la fiche associée ou d’ignorer l’anime ; la correction reste en local et sert aux
visites suivantes.

Mavanimes a en plus une barre de recherche, des flèches pour passer d’un épisode à l’autre
(l’épisode visé est vérifié avant d’afficher la flèche) et un bouton de retour à la liste.

## Lecteur vidéo

Sur une page d’épisode Voiranime, l’extension s’installe dans le lecteur, même quand il vient
d’un autre domaine :

- pendant les six premières minutes, un bouton « Passer l’opening » avance de 85 secondes ;
- 95 secondes avant la fin, une carte « Épisode suivant » lance un compte à rebours de 10
  secondes, puis ouvre l’épisode suivant ;
- la touche <kbd>S</kbd> appuie sur le bouton affiché, l’un ou l’autre ; une petite touche verte
  le rappelle sur chacun ;
- à l’épisode suivant, la lecture repart seule. Si le navigateur refuse le son sans un clic,
  elle repart en muet et un bouton « Activer le son » apparaît. Un bouton en haut du lecteur
  remet le plein écran, que le navigateur ne rend qu’après un clic.

Les durées et l’enchaînement automatique se règlent dans la section « Lecteur vidéo » des
paramètres.

## Progression AniList et MyAnimeList

Chaque utilisateur crée ses propres applications API sur AniList et MyAnimeList, puis colle leurs
client ID dans la section « Listes » des paramètres : le pas-à-pas, avec captures, est dans le
[wiki](https://github.com/pedrokarim/SorryIDHMoney/wiki/Connecter-AniList-et-MyAnimeList).

Une fois un compte AniList ou MyAnimeList connecté, une page
d’épisode Voiranime porte un quatrième bouton, avec le numéro de l’épisode. Il ouvre une fiche
qui montre la couverture et le titre de l’anime visé, puis la progression actuelle et la
nouvelle de chaque compte ; rien n’est écrit avant « Marquer comme vu ». Regarder l’épisode 3
avec une progression à 0 la passe à 3 ; revoir un épisode déjà compté ne touche à rien. Au
dernier épisode, l’anime passe en « Terminé ». Le premier épisode marqué remplit la date
de début, le dernier la date de fin, avec la date du jour ; une date déjà remplie ne change
pas.

Sur un anime déjà terminé, l’épisode vu lance un revisionnage (statut « Rewatching » sur
AniList, case « Re-watching » sur MyAnimeList) et la progression repart à cet épisode, puis
avance comme d’habitude. Au dernier épisode, l’anime repasse en « Terminé » et le compteur de
revisionnages prend +1. Les dates du premier visionnage restent. Revoir le dernier épisode
seul ne lance rien.

Quand le site compte les épisodes à la suite d’une saison à l’autre (épisode 25 d’une saison 2
dont la saison 1 en a 24), l’extension suit les saisons liées sur AniList et retrouve
l’épisode 1. Si MyAnimeList découpe la saison en plusieurs fiches, elle suit aussi ses suites.
Quand aucune lecture ne tombe juste, elle n’écrit rien et le dit.

Passer à l’épisode suivant avec la carte du lecteur (ou la touche <kbd>S</kbd>) marque
l’épisode quitté, et une notification donne le résultat sur la page suivante. Un anime
« À voir » passe alors « En cours », à l’épisode quitté. Deux cas attendent que la fiche
ait été validée une fois avec le bouton : l’épisode appartient à la saison suivante, ou
il lancerait un revisionnage. L’option se coupe dans « Listes ».

## YouTube et Twitch

Sur YouTube, certaines vidéos démarrent figées, le compteur bloqué à 0. L’option « Lecture
fluide des vidéos » recharge la page une fois à l’arrivée sur chaque vidéo, ce qui repart d’un état propre ; une
vidéo déjà rechargée dans l’onglet ne l’est plus. Le défilement automatique
des Shorts passe au suivant à la fin de la lecture, après un nombre de relectures (0 à 50) et un
délai (jusqu’à 10 s) réglables.

Sur Twitch, les points de chaîne sont récupérés dès que le coffre apparaît. La page « Récompenses
Twitch » donne le total, le détail par chaîne et l’historique.

## Vérification d’âge

C’est le portage sur Chromium de deux projets écrits pour Firefox et Tampermonkey. L’API
`webRequest.filterResponseData()` sur laquelle ils reposent n’existe pas sur Chromium : elle est
remplacée par des règles `declarativeNetRequest` et des content scripts qui tournent dans la page
(*MAIN world*).

<table>
<tr>
<td align="center" width="12%"><img src="icons/platforms/reddit.png" width="30" alt=""><br>Reddit<br><sub>posts NSFW</sub></td>
<td align="center" width="12%"><img src="icons/platforms/aliexpress.ico" width="30" alt=""><br>AliExpress<br><sub>produits floutés</sub></td>
<td align="center" width="12%"><img src="icons/platforms/bluesky.png" width="30" alt=""><br>Bluesky<br><sub>contenu sensible</sub></td>
<td align="center" width="12%"><img src="icons/platforms/x.png" width="30" alt=""><br>X<br><sub>contenu sensible</sub></td>
<td align="center" width="12%"><img src="icons/platforms/agechecker.ico" width="30" alt=""><br>AgeChecker</td>
<td align="center" width="12%"><img src="icons/platforms/agego.ico" width="30" alt=""><br>AgeGO</td>
<td align="center" width="12%"><img src="icons/platforms/ageverif.png" width="30" alt=""><br>AgeVerif</td>
<td align="center" width="12%"><img src="icons/platforms/veriff.ico" width="30" alt=""><br>Veriff</td>
</tr>
</table>

Un interrupteur général et un par site. Sur X, la popup montre l’état du contournement (hooks
installés, erreurs) quand l’onglet actif est sur X ; une pastille sur la page elle-même existe en
option. Le fonctionnement site par site, la correspondance avec les projets d’origine et les
limites connues sont dans [`age-gate/README.md`](age-gate/README.md).

## bilibili en français

bilibili.com n’a pas de réglage de langue. Le module « bilibili en français » (page Modules)
traduit les libellés fixes de l’interface : en-tête, catégories de l’accueil, page vidéo et
lecteur, réglages des danmaku, page de chaîne, fil des publications, recherche. Les compteurs et
les dates passent au format français (« 22.4万 » devient « 224 k », « 3天前 » « il y a 3 j ») ;
un réglage du module les laisse tels quels. Titres, pseudos, commentaires et danmaku restent en
chinois.

Sous Windows, bilibili affiche le texte latin en Arial et le chinois en Microsoft YaHei. Le module
passe le latin en Segoe UI, dont YaHei reprend les lettres latines. bilibili TV (bilibili.tv), qui
existe déjà en anglais, n’est pas concerné.

## Les pages de l’extension

| Page | Contenu |
|---|---|
| Popup | Ce qu’on peut faire sur l’onglet ouvert (corriger la fiche d’un anime, état du contournement sur X), raccourcis vers les autres pages |
| Paramètres | Tous les réglages, en sections repliables : apparence, animes, lecteur vidéo, YouTube, Twitch, vérification d’âge, avancé |
| Gestionnaire d’animes | Les fiches corrigées à la main et les animes ignorés |
| Récompenses Twitch | Points récupérés, classement par chaîne |
| À propos | Version, chiffres, permissions, réinitialisation |
| Testeur de toasts | Outil de développement, visible seulement en mode développeur |

Toutes partagent le même système de design (`pages/shared/base.css`) : encre et or, thème clair ou
sombre selon le système, un seul jeu d’icônes (`pages/shared/ui.js`).

## Raccourcis clavier

| Touche | Action | Où |
|---|---|---|
| <kbd>S</kbd> | Passer l’opening, ou lancer l’épisode suivant | Lecteur vidéo |
| <kbd>Ctrl</kbd> + <kbd>←</kbd> / <kbd>→</kbd> | Épisode précédent ou suivant | Mavanimes |
| <kbd>Ctrl</kbd> + <kbd>L</kbd> | Retour à la liste des épisodes | Mavanimes |
| <kbd>Échap</kbd> | Fermer la fiche d’information, quitter le mode édition | Partout |

## Organisation du code

```
SorryIDHMoney/
├── manifest.json
├── background/                # Service worker (modules ES)
│   ├── index.js               # Cache AniList, routage des messages, enchaînement des épisodes
│   ├── cache.js               # Cache persistant (storage.local)
│   └── list-sync.js           # Comptes AniList / MAL et progression
├── content/                   # Scripts posés dans les sites
│   ├── shared/                # Marque, boutons et fiche info (utils.js), toasts, fiches corrigées
│   ├── streaming/             # Un script par site, anime-platform.js (commun), lecteur vidéo
│   ├── youtube/               # Shorts en continu, lecture fluide
│   ├── anime-switcher.js      # MyAnimeList, AniList, Nautiljon
│   ├── twitch-rewards.js      # Points de chaîne Twitch
│   ├── global.js              # Correctif de défilement commun à tous les sites
│   ├── tag-blur.js            # Flou des vignettes selon leurs tags (liste dans les paramètres)
│   └── local/                 # Fichiers privés (ignoré par git)
├── pages/                     # Pages de l'extension, une par dossier (html, js, css)
│   └── shared/                # base.css (système de design), ui.js (icônes), theme.js
├── modules/                   # Modules activables à part : ShareX exporter, bilibili
├── age-gate/                  # Vérification d'âge (avec son propre README)
│   └── spoofs/                # SDK des vérificateurs, remplacés par des règles DNR
├── docs/screenshots/          # Captures du README
├── fonts/                     # Bricolage Grotesque (titres et marque, licence OFL)
├── icons/
│   ├── brand/                 # Logo : symbole, icône, versions horizontales (SVG)
│   └── platforms/             # Logos des plateformes (PNG, SVG, WebP, ICO)
└── tools/                     # Création du ZIP et synchronisation des skills
```

Permissions demandées : `storage`, `unlimitedStorage`, `identity` (fenêtre de connexion à
AniList et MyAnimeList), `activeTab`, `scripting`,
`declarativeNetRequest`, `tabs`, et `<all_urls>` en hôte : sans elle, les règles de
vérification d’âge ne s’appliqueraient pas sur tous les sites qui intègrent un vérificateur.

## Développement

Pour créer l’archive du dernier commit, lancez `node tools/build-extension.mjs`
avec Node.js 22 ou plus récent et Git. Le ZIP se trouve dans `dist/`.
La [politique de versionnement](docs/versioning.md) décrit le choix du numéro
et la publication sur GitHub.

Le navigateur charge le code tel quel. Après une modification, recharger l’extension depuis
`chrome://extensions`.

- Les content scripts écrivent dans la console avec un préfixe : `[NomPlateforme]`.
- AniList est la source des données sur les animes.
- Chaque plateforme a son interrupteur dans les paramètres, lu au début de son `main()`.

L’ajout d’une plateforme de streaming (inspection du DOM, logo, content script, manifest,
interrupteur) est décrit pas à pas dans [`AGENTS.md`](AGENTS.md). Les pull requests sont les
bienvenues.

## Licence

MIT.

<div align="center">
<sub>Fait avec trop de temps libre et pas beaucoup d’argent.</sub>
</div>
