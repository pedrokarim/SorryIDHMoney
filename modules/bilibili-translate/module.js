/*
 * Module « bilibili en français », côté service worker.
 *
 * bilibili.com n'existe qu'en chinois simplifié et n'a aucun réglage de langue
 * (bilibili.tv, la version internationale, n'a pas tout le contenu). Ce module
 * traduit en français les libellés fixes de l'interface : menus, onglets,
 * boutons, réglages du lecteur, filtres de recherche, compteurs et dates. Le
 * contenu des utilisateurs (titres, pseudos, commentaires, danmaku) reste tel
 * quel : seuls les textes connus du dictionnaire changent.
 *
 * Ici : l'enregistrement des content scripts (préfixe `btr-`). Le travail se
 * fait dans la page (`content.js`, avec `dictionary.js`).
 */

const MODULE_ID = "bilibili-translate";
const SCRIPT_PREFIX = "btr-";

let active = false;

const SCRIPTS = [
  {
    id: `${SCRIPT_PREFIX}ui`,
    matches: ["https://*.bilibili.com/*"],
    js: ["modules/bilibili-translate/dictionary.js", "modules/bilibili-translate/content.js"],
    runAt: "document_idle",
    allFrames: true,
    persistAcrossSessions: true,
  },
];

async function syncScripts() {
  const registered = await chrome.scripting.getRegisteredContentScripts();
  const ids = registered.map((script) => script.id).filter((id) => id.startsWith(SCRIPT_PREFIX));
  if (ids.length > 0) await chrome.scripting.unregisterContentScripts({ ids });
  if (active) await chrome.scripting.registerContentScripts(SCRIPTS);
}

export default {
  id: MODULE_ID,
  name: "bilibili en français",
  description: "Traduit l’interface de bilibili.com : menus, onglets, boutons, lecteur, filtres, compteurs et dates. Le texte latin passe en Segoe UI, la police qui va avec le chinois de Windows",
  icon: "languages",
  enabledByDefault: true,
  settings: [
    {
      type: "switch",
      key: "bilibiliTranslate.formats",
      area: "sync",
      label: "Compteurs et dates",
      desc: "« 22.4万 » devient « 224 k », « 3天前 » devient « il y a 3 j », « 12月10日 » devient « 10 déc. »",
      default: true,
    },
    {
      type: "note",
      text: "Seuls les libellés fixes de l’interface sont traduits ; les titres, les pseudos, les commentaires et les danmaku restent en chinois. Rechargez les onglets bilibili déjà ouverts après un changement.",
    },
  ],

  async start() {
    active = true;
    await syncScripts();
  },

  async stop() {
    active = false;
    await syncScripts();
  },

  handlers: {},
};
