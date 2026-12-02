/*
 * Cache persistant du service worker, dans chrome.storage.local : il survit à
 * l'arrêt du service worker, contrairement au cache en mémoire. Une entrée
 * périmée n'est jamais renvoyée ; background/index.js fait le ménage au démarrage.
 */

const NAMESPACE = 'sorryidhmoney';

const fullKey = (cacheKey) => `${NAMESPACE}.${cacheKey}`;

/** Enregistre `data` sous `cacheKey` pour `expirationInSeconds` secondes. */
export function cacheData(cacheKey, data, expirationInSeconds) {
  return chrome.storage.local.set({
    [fullKey(cacheKey)]: { data, expires: Date.now() + expirationInSeconds * 1000 },
  });
}

/** Les données encore valides de `cacheKey`, sinon null. */
export async function getCachedDataByKey(cacheKey) {
  const key = fullKey(cacheKey);
  const { [key]: entry } = await chrome.storage.local.get(key);
  return entry && entry.expires > Date.now() ? entry.data : null;
}
