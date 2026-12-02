/*
 * Règles communes aux réglages des modules, lues par le service worker
 * (modules/host.js) et par la page « Modules » (pages/modules/).
 * Aucun effet à l'import.
 */

const ENABLED_PREFIX = "module.";

/** Clé de l'interrupteur maître d'un module, dans chrome.storage.sync. */
export function enabledKey(id) {
  return ENABLED_PREFIX + id;
}

/** Vrai si la clé de stockage est l'interrupteur maître d'un module. */
export function isEnabledKey(key) {
  return key.startsWith(ENABLED_PREFIX);
}

/** Valeurs par défaut des interrupteurs maîtres, pour un `storage.sync.get`. */
export function enabledDefaults(modules) {
  return Object.fromEntries(modules.map((module) => [enabledKey(module.id), module.enabledByDefault !== false]));
}

// Un nom de domaine : des étiquettes de lettres, chiffres et tirets (sans tiret
// au bord), séparées par des points ; la dernière a au moins deux caractères,
// ce qui écarte aussi les adresses IP.
const DOMAIN_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]*[a-z][a-z0-9-]*$/;

/**
 * Lit une liste de domaines, un par ligne, telle qu'on la tape ou la colle :
 * « https://www.exemple.fr/galerie » donne « exemple.fr ». Les lignes vides
 * sont ignorées, les doublons retirés ; une ligne qui ne donne pas un domaine
 * (port, chemin seul, joker, adresse IP) part dans `invalid`, avec son numéro.
 */
export function parseHosts(text) {
  const hosts = [];
  const invalid = [];
  const lines = String(text ?? "").split(/\r?\n/);
  lines.forEach((raw, index) => {
    const value = raw.trim().toLowerCase();
    if (!value) return;
    const host = toHost(value);
    if (!host) {
      invalid.push({ line: index + 1, value: raw.trim() });
      return;
    }
    if (!hosts.includes(host)) hosts.push(host);
  });
  return { hosts, invalid };
}

function toHost(value) {
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.port || url.username || url.password) return null;
  const host = url.hostname.replace(/^www\./, "").replace(/\.$/, "");
  return DOMAIN_PATTERN.test(host) ? host : null;
}
