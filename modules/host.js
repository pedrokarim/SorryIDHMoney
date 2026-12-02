/*
 * Hôte des modules, côté service worker. Importé par background/index.js.
 *
 * Chaque module de MODULES a un interrupteur maître dans chrome.storage.sync
 * (`module.<id>`, défaut `enabledByDefault`). L'hôte appelle start(ctx) sur
 * les modules actifs et stop() sur les autres, au chargement du service
 * worker, à l'installation, au démarrage du navigateur et à chaque changement
 * d'un interrupteur. Les passages sont sérialisés, et chaque passage rappelle
 * start ou stop de tous les modules : ces deux fonctions doivent supporter
 * d'être appelées plusieurs fois de suite.
 *
 * Messages : { action: "module", module: "<id>", type: "<handler>", ... }
 * reçoit { ok: true, result } ou { ok: false, error }.
 */
import { MODULES } from "./registry.js";
import { enabledDefaults, enabledKey, isEnabledKey } from "./settings.js";

// Espace insécable de la typographie française, dans les textes affichés.
const NBSP = " ";

function contextFor(module) {
  return {
    id: module.id,
    log: (...args) => console.log(`[${module.name}]`, ...args),
  };
}

function readEnabled() {
  return chrome.storage.sync.get(enabledDefaults(MODULES));
}

async function runSync() {
  const enabled = await readEnabled();
  for (const module of MODULES) {
    const on = Boolean(enabled[enabledKey(module.id)]);
    try {
      if (on) await module.start?.(contextFor(module));
      else await module.stop?.();
    } catch (error) {
      console.error(`[${module.name}] ${on ? "start" : "stop"} a échoué${NBSP}:`, error);
    }
  }
}

// Import, installation, démarrage et changements peuvent tomber ensemble :
// un passage attend la fin du précédent, comme syncAll dans age-gate/manager.js.
let syncChain = Promise.resolve();
function syncAll() {
  syncChain = syncChain.then(runSync, runSync);
  return syncChain;
}

async function route(message, sender) {
  const module = MODULES.find((candidate) => candidate.id === message.module);
  if (!module) return { ok: false, error: `Module inconnu${NBSP}: ${message.module}` };

  const handlers = module.handlers ?? {};
  const handler = Object.hasOwn(handlers, message.type) ? handlers[message.type] : null;
  if (typeof handler !== "function") return { ok: false, error: `${module.name} ne connaît pas «${NBSP}${message.type}${NBSP}»` };

  const enabled = await readEnabled();
  if (!enabled[enabledKey(module.id)]) return { ok: false, error: `${module.name} est désactivé` };

  try {
    return { ok: true, result: await handler(message, sender) };
  } catch (error) {
    return { ok: false, error: error?.message || String(error) };
  }
}

// Listeners de premier niveau : ils réveillent le service worker.
chrome.runtime.onInstalled.addListener(() => {
  syncAll();
});

chrome.runtime.onStartup.addListener(() => {
  syncAll();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && Object.keys(changes).some(isEnabledKey)) syncAll();
});

// Seuls les messages `action: "module"` passent ici ; les autres restent au
// switch de background/index.js, qui ignore celui-ci.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.action !== "module") return false;
  route(message, sender).then(sendResponse, (error) => sendResponse({ ok: false, error: error?.message || String(error) }));
  return true;
});

syncAll();
