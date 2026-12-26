# Versions de SorryIDHMoney

Le champ `version` de `manifest.json` donne la version de l’extension. Les anciens
tags `v0.*` désignent la passerelle vocale. Pour distinguer les deux produits,
les tags de l’extension commencent par `extension-v`.

## Choisir le numéro

La version historique (`0.1`) correspond à `0.1.0`. La première bêta publiée
est la `0.2.0`. Pendant la bêta, garder la majeure à zéro. GitHub Actions marque
les versions `0.x.y` comme préversions. Reprendre le numéro suivi de « bêta »
dans `version_name` pour l’affichage dans le navigateur.

Écrire les trois nombres dans `version`. Chaque nombre va de 0 à 65 535,
sans zéro initial. La version doit augmenter à chaque publication.

| Changement | Exemple |
| --- | --- |
| Correction sans nouvelle fonction | De `0.1.0` à `0.1.1` |
| Ajout compatible, comme un nouveau site | De `0.1.1` à `0.2.0` |
| Rupture de compatibilité pendant la bêta, à signaler dans les notes | De `0.2.0` à `0.3.0` |

Un commit ordinaire conserve le numéro actuel. Changer la version au moment
de préparer une publication et expliquer les nouvelles permissions éventuelles.

## Tester une archive

Exécuter `node tools/build-extension.mjs` à la racine du dépôt. Le script utilise
les fichiers du commit `HEAD`. Les changements locaux, même indexés, restent hors
du ZIP. Le dossier privé `content/local/` est exclu.

Extraire le ZIP de `dist/` dans un dossier vide. Charger ce dossier en mode
développeur, vérifier les erreurs du service worker et tester les modules modifiés.
Dans GitHub Actions, le lancement manuel du workflow « Extension Chromium »
produit aussi une archive de test sans publier de version.

## Publier sur GitHub

Une fois la publication décidée, pousser le commit testé sur `main`, puis créer
et pousser son tag annoté. Pour la version `0.2.0`, les commandes seraient

```bash
git tag -a extension-v0.2.0 -m "SorryIDHMoney 0.2.0"
git push origin refs/tags/extension-v0.2.0
```

Le workflow refuse un tag qui ne correspond pas au manifeste. Il joint
`SorryIDHMoney-0.2.0.zip` à la release GitHub. Vérifier la pièce jointe et
les notes de version. En cas de correction, publier un nouveau numéro et
conserver les tags existants.
