/*
 * Les sites que le module « ShareX exporter » sait lire. Un site = une ligne
 * ici et un script `sites/<id>.js` (voir README.md du module).
 *
 * `id` reprend l'identifiant de la source dans ShareX Manager (Scan Studio) :
 * le chapitre importé y garde son origine. `hosts` sont les domaines où le
 * script se charge ; un « * » en tête couvre les sous-domaines.
 *
 * Un site marqué `privateHosts` n'a pas ses domaines dans le dépôt (qui est
 * public) : ils sont saisis dans l'espace Modules et rangés dans
 * chrome.storage.local, sous la clé donnée par `hostsKey(id)`.
 */

export const SITES = [
  { id: "mangadex", name: "MangaDex", hosts: ["mangadex.org", "www.mangadex.org"] },
  { id: "lelscanfr", name: "LelscanFR", hosts: ["www.lelscanfr.com", "lelscanfr.com"] },
  { id: "lelscans", name: "Lelscans", hosts: ["lelscans.net", "www.lelscans.net"] },
  { id: "mushokutensei-manga", name: "Mushoku Tensei Manga Online", hosts: ["mushokutensei-manga.com", "*.mushokutensei-manga.com"] },
  { id: "cocomic", name: "Cocomic", hosts: ["cocomic.co", "www.cocomic.co"] },
  { id: "comix", name: "Comix", hosts: ["comix.li", "www.comix.li"] },
  { id: "scan-read", name: "Scan Read", privateHosts: true },
  { id: "gallery-read", name: "Gallery Read", privateHosts: true },
];

/** Clé (chrome.storage.sync) de l'interrupteur d'un site. */
export const siteKey = (id) => `sharexExporter.site.${id}`;

/** Clé (chrome.storage.local) des domaines d'un site privé. */
export const hostsKey = (id) => `sharexExporter.hosts.${id}`;
