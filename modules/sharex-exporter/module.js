/*
 * Module « ShareX exporter », côté service worker.
 *
 * Sur la page d'un chapitre ouverte dans le navigateur, un bouton relève les
 * pages et prépare un ZIP que ShareX Manager (Scan Studio) importe tel quel.
 * Les images sont lues par ce navigateur, comme pendant la lecture : certains
 * sites refusent les requêtes du serveur de ShareX Manager, pas celles-ci.
 *
 * Ici : l'enregistrement des content scripts (un par site, sur ses domaines
 * seulement) et le téléchargement des images, une à la fois. Le reste vit dans
 * la page : `core.js`, `sites/<id>.js`, `content.js`.
 */

import { SITES, hostsKey, siteKey } from "./catalog.js";

const MODULE_ID = "sharex-exporter";
const SCRIPT_PREFIX = "sxe-";

/** Règle DNR de session qui pose le Referer des images (plage 9200, réservée à ce module). */
const REFERER_RULE_ID = 9201;

/** Taille maximale d'une image (le contrat avec ShareX Manager : 40 Mio). */
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;
const MAX_JSON_BYTES = 8 * 1024 * 1024;

let active = false;
let log = (...args) => console.log("[ShareX exporter]", ...args);

// ─── Domaines et content scripts ───────────────────────────────────

/** Un domaine nu valide : « exemple.org ». */
const HOSTNAME = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Les motifs de correspondance Chrome d'une liste de domaines. */
function matchPatterns(hosts) {
  return hosts.map((host) => `https://${host}/*`);
}

/** Les domaines d'un site : ceux du catalogue, ou ceux rangés dans le stockage pour un site privé. */
function siteHosts(site, local) {
  if (!site.privateHosts) return site.hosts;
  const saved = Array.isArray(local[hostsKey(site.id)]) ? local[hostsKey(site.id)] : [];
  const hosts = saved.map((host) => String(host).trim().toLowerCase()).filter((host) => HOSTNAME.test(host));
  return [...new Set(hosts.flatMap((host) => [host, `www.${host}`]))];
}

function scriptDefinition(site, hosts) {
  return {
    id: `${SCRIPT_PREFIX}${site.id}`,
    matches: matchPatterns(hosts),
    js: [
      "content/shared/brand.js",
      "modules/sharex-exporter/core.js",
      `modules/sharex-exporter/sites/${site.id}.js`,
      "modules/sharex-exporter/content.js",
    ],
    runAt: "document_idle",
    allFrames: false,
    persistAcrossSessions: true,
  };
}

async function unregisterAll() {
  const registered = await chrome.scripting.getRegisteredContentScripts();
  const ids = registered.map((script) => script.id).filter((id) => id.startsWith(SCRIPT_PREFIX));
  if (ids.length > 0) await chrome.scripting.unregisterContentScripts({ ids });
}

/** Remet les content scripts en accord avec les interrupteurs des sites et les domaines privés. */
async function syncScripts() {
  const sync = await chrome.storage.sync.get(SITES.map((site) => siteKey(site.id)));
  const local = await chrome.storage.local.get(SITES.filter((site) => site.privateHosts).map((site) => hostsKey(site.id)));
  await unregisterAll();
  if (!active) return;

  const definitions = [];
  for (const site of SITES) {
    if (sync[siteKey(site.id)] === false) continue;
    const hosts = siteHosts(site, local);
    if (hosts.length > 0) definitions.push(scriptDefinition(site, hosts));
  }
  if (definitions.length > 0) await chrome.scripting.registerContentScripts(definitions);
  log(`${definitions.length} site(s) actif(s) :`, definitions.map((definition) => definition.id.slice(SCRIPT_PREFIX.length)).join(", "));
}

// Plusieurs déclencheurs (démarrage, changements de réglages) : on les sérialise.
let syncChain = Promise.resolve();
function queueSync() {
  const run = () => syncScripts().catch((error) => console.error("[ShareX exporter] Enregistrement des scripts impossible :", error));
  syncChain = syncChain.then(run, run);
  return syncChain;
}

// Listener de premier niveau : il réveille le service worker. Inactif, le module l'ignore.
chrome.storage.onChanged.addListener((changes, area) => {
  if (!active || (area !== "sync" && area !== "local")) return;
  if (Object.keys(changes).some((key) => key.startsWith("sharexExporter."))) queueSync();
});

// ─── Téléchargement des images ─────────────────────────────────────

function parseHttpUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Adresse illisible.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Seules les adresses http(s) sont lues.");
  if (url.username || url.password) throw new Error("Adresse refusée : elle contient des identifiants.");
  return url;
}

/** Le Referer de la page qui affiche l'image, posé par une règle de session sur ce seul domaine. */
async function setReferer(target, referer) {
  const rule = {
    id: REFERER_RULE_ID,
    priority: 1,
    action: { type: "modifyHeaders", requestHeaders: [{ header: "referer", operation: "set", value: referer }] },
    // Requêtes hors onglet (celles du service worker), vers le domaine de l'image seulement.
    condition: { requestDomains: [target.hostname], tabIds: [chrome.tabs.TAB_ID_NONE], resourceTypes: ["xmlhttprequest", "other"] },
  };
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [REFERER_RULE_ID], addRules: [rule] });
}

function clearReferer() {
  return chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [REFERER_RULE_ID] }).catch(() => {});
}

function toBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(binary);
}

async function readBody(response, limit) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) throw new Error(`Fichier trop lourd (${Math.round(declared / 1048576)} Mio).`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > limit) throw new Error(`Fichier trop lourd (${Math.round(bytes.length / 1048576)} Mio).`);
  return bytes;
}

/** Une image à la fois, toutes pages confondues : la règle du Referer est unique. */
let imageChain = Promise.resolve();

async function downloadImage(rawUrl, rawReferer) {
  const target = parseHttpUrl(rawUrl);
  const referer = rawReferer ? parseHttpUrl(rawReferer) : null;
  if (referer) referer.hash = "";

  if (referer) await setReferer(target, referer.href);
  try {
    const response = await fetch(target.href, { credentials: "include", redirect: "follow" });
    if (!response.ok) throw new Error(`Le serveur d’images répond ${response.status}.`);
    const mime = response.headers.get("content-type") ?? "";
    if (/^text\//i.test(mime)) throw new Error("Le serveur a renvoyé une page au lieu d’une image (vérification du navigateur ?).");
    const bytes = await readBody(response, MAX_IMAGE_BYTES);
    if (bytes.length === 0) throw new Error("Image vide.");
    return { base64: toBase64(bytes), mime, size: bytes.length };
  } finally {
    if (referer) await clearReferer();
  }
}

function fetchImage(message) {
  const run = () => downloadImage(message.url, message.referer);
  const result = imageChain.then(run, run);
  imageChain = result.catch(() => {});
  return result;
}

/** Une API publique en JSON (MangaDex), sans cookie. */
async function fetchJson(message) {
  const target = parseHttpUrl(message.url);
  const response = await fetch(target.href, { credentials: "omit", headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`${target.hostname} répond ${response.status}.`);
  const bytes = await readBody(response, MAX_JSON_BYTES);
  return JSON.parse(new TextDecoder().decode(bytes));
}

// ─── Déclaration du module ─────────────────────────────────────────

export default {
  id: MODULE_ID,
  name: "ShareX exporter",
  description: "Prépare un chapitre de manga ouvert dans le navigateur pour l’importer dans ShareX Manager",
  icon: "send",
  enabledByDefault: true,
  settings: [
    {
      type: "note",
      text: "Sur la page d’un chapitre, un bouton « Exporter vers ShareX Manager » relève les pages et télécharge un fichier .sxm.zip. Dans ShareX Manager, Scan Studio, déposez ce fichier : la série et le chapitre se créent avec leurs pages.",
    },
    ...SITES.flatMap((site) => [
      { type: "switch", key: siteKey(site.id), area: "sync", label: site.name, desc: site.privateHosts ? "Domaines saisis ci-dessous" : site.hosts.filter((host) => !host.startsWith("*")).join(", "), default: true },
      ...(site.privateHosts
        ? [{ type: "hosts", key: hostsKey(site.id), area: "local", label: `Domaines de ${site.name}`, desc: "Un domaine par ligne, sans https:// ni www. Ils restent dans ce navigateur.", placeholder: "exemple.org" }]
        : []),
    ]),
  ],

  async start(ctx) {
    if (ctx?.log) log = ctx.log;
    active = true;
    await queueSync();
  },

  async stop() {
    active = false;
    await queueSync();
    await clearReferer();
  },

  handlers: {
    fetchImage,
    fetchJson,
  },
};
