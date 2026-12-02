/*
 * Paramètres de l'extension.
 *
 * Chaque contrôle écrit dans `chrome.storage.sync` dès qu'il change : pas de
 * bouton « Enregistrer ». Les clés de stockage sont celles d'origine – les
 * content scripts et le service worker les lisent telles quelles.
 */

const $ = (id) => document.getElementById(id);

const DEFAULTS = {
  listSyncAutoNext: true,
  theme: 'auto',
  enableToasts: true,
  enableMal: true,
  enableAnilist: true,
  disableAnimeSwitcherAnimations: false,
  enableVoiranime: true,
  enableCrunchyroll: true,
  enableAdkami: true,
  enableAdn: true,
  enableGumgum: true,
  enablePlayerSkipOpening: true,
  playerSkipSeconds: 85,
  enablePlayerNextEpisode: true,
  playerNextThreshold: 95,
  playerAutoNext: true,
  playerAutoNextDelay: 10,
  enableTwitchRewards: true,
  enableYoutubeShortsAutoscroll: false,
  youtubeShortsReplayCount: 0,
  youtubeShortsScrollDelay: 0,
  enableYoutubeSmoothPlayback: true,
  enableAgeVerifBypass: true,
  enableAvbReddit: true,
  enableAvbAliexpress: true,
  enableAvbBsky: true,
  enableAvbXcom: true,
  enableAvbXcomIndicator: false,
  enableAvbAgechecker: true,
  enableAvbAgego: true,
  enableAvbAgeverif: true,
  enableAvbVeriff: true,
  developerMode: false,
};

/** Cases simples : identifiant de la case → clé de réglage. */
const SIMPLE_SWITCHES = {
  'list-sync-auto-next': 'listSyncAutoNext',
  'enable-toasts': 'enableToasts',
  'enable-voiranime': 'enableVoiranime',
  'enable-crunchyroll': 'enableCrunchyroll',
  'enable-adkami': 'enableAdkami',
  'enable-adn': 'enableAdn',
  'enable-gumgum': 'enableGumgum',
  'enable-player-skip-opening': 'enablePlayerSkipOpening',
  'enable-player-next-episode': 'enablePlayerNextEpisode',
  'player-auto-next': 'playerAutoNext',
  'enable-yt-smooth-playback': 'enableYoutubeSmoothPlayback',
  'enable-avb-reddit': 'enableAvbReddit',
  'enable-avb-aliexpress': 'enableAvbAliexpress',
  'enable-avb-bsky': 'enableAvbBsky',
  'enable-avb-xcom': 'enableAvbXcom',
  'enable-avb-xcom-indicator': 'enableAvbXcomIndicator',
  'enable-avb-agechecker': 'enableAvbAgechecker',
  'enable-avb-agego': 'enableAvbAgego',
  'enable-avb-ageverif': 'enableAvbAgeverif',
  'enable-avb-veriff': 'enableAvbVeriff',
};

const AVB_SITES = ['reddit', 'aliexpress', 'bsky', 'xcom', 'agechecker', 'agego', 'ageverif', 'veriff'];

/** Prévient l'onglet actif ; sans content script pour répondre, on ignore. */
function notifyActiveTab(message) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs[0]) return;
    chrome.tabs.sendMessage(tabs[0].id, message, () => void chrome.runtime.lastError);
  });
}

/* ── Sections repliables : l'état ouvert/fermé est retenu par appareil ───── */

const GROUPS_KEY = 'sorryidhmoney:optionsOpenGroups';

(function rememberGroups() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(GROUPS_KEY)); } catch { saved = null; }
  const groups = document.querySelectorAll('details.group[data-group]');
  if (saved && typeof saved === 'object') {
    for (const group of groups) {
      if (group.dataset.group in saved) group.open = !!saved[group.dataset.group];
    }
  }
  for (const group of groups) {
    group.addEventListener('toggle', () => {
      const state = {};
      for (const g of groups) state[g.dataset.group] = g.open;
      try { localStorage.setItem(GROUPS_KEY, JSON.stringify(state)); } catch { /* sans mémoire */ }
    });
  }
})();

/* ── Chargement ──────────────────────────────────────────────────────────── */

chrome.storage.sync.get(DEFAULTS, (items) => {
  $('theme').value = ['auto', 'light', 'dark'].includes(items.theme) ? items.theme : 'auto';

  for (const [id, key] of Object.entries(SIMPLE_SWITCHES)) $(id).checked = items[key];

  $('enable-mal').checked = items.enableMal;
  $('enable-anilist').checked = items.enableAnilist;
  $('switcher-animations').checked = !items.disableAnimeSwitcherAnimations;
  $('enable-twitch-rewards').checked = items.enableTwitchRewards;

  $('enable-yt-shorts-autoscroll').checked = items.enableYoutubeShortsAutoscroll;
  $('yt-shorts-replay-count').value = items.youtubeShortsReplayCount;
  $('yt-shorts-scroll-delay').value = items.youtubeShortsScrollDelay;

  for (const [id, [key]] of Object.entries(PLAYER_NUMBERS)) $(id).value = items[key];
  reflectPlayerSwitches();

  $('enable-age-verif-bypass').checked = items.enableAgeVerifBypass;
  reflectAvbMaster();

  $('developer-mode').checked = items.developerMode;
  reflectDeveloperMode();
});

// Réglages abandonnés (couleur de fond, censure) : ils n'étaient lus nulle part.
chrome.storage.sync.remove(['backgroundColor', 'censure']);

/* ── Écouteurs simples ───────────────────────────────────────────────────── */

for (const [id, key] of Object.entries(SIMPLE_SWITCHES)) {
  $(id).addEventListener('change', (e) => chrome.storage.sync.set({ [key]: e.target.checked }));
}

$('theme').addEventListener('change', (e) => chrome.storage.sync.set({ theme: e.target.value }));

/* ── Animes ──────────────────────────────────────────────────────────────── */

$('enable-mal').addEventListener('change', (e) => {
  chrome.storage.sync.set({ enableMal: e.target.checked });
});

$('enable-anilist').addEventListener('change', (e) => {
  chrome.storage.sync.set({ enableAnilist: e.target.checked });
});

$('switcher-animations').addEventListener('change', (e) => {
  chrome.storage.sync.set({ disableAnimeSwitcherAnimations: !e.target.checked });
});

/* ── Twitch ──────────────────────────────────────────────────────────────── */

$('enable-twitch-rewards').addEventListener('change', (e) => {
  chrome.storage.sync.set({ enableTwitchRewards: e.target.checked });
  notifyActiveTab({ action: 'updateTwitchRewards', enabled: e.target.checked });
});

/* ── YouTube Shorts : prévient tous les onglets Shorts ouverts ───────────── */

function sendShortsUpdate(payload) {
  chrome.tabs.query({ url: ['https://www.youtube.com/shorts/*', 'https://m.youtube.com/shorts/*'] }, (tabs) => {
    for (const tab of tabs || []) {
      chrome.tabs.sendMessage(tab.id, { action: 'updateYoutubeShortsAutoscroll', ...payload }, () => void chrome.runtime.lastError);
    }
  });
}

$('enable-yt-shorts-autoscroll').addEventListener('change', (e) => {
  chrome.storage.sync.set({ enableYoutubeShortsAutoscroll: e.target.checked });
  sendShortsUpdate({ enabled: e.target.checked });
});

function bindClampedNumber(id, key, min, max) {
  $(id).addEventListener('change', (e) => {
    const value = Math.max(min, Math.min(max, parseInt(e.target.value, 10) || 0));
    e.target.value = value;
    chrome.storage.sync.set({ [key]: value });
    sendShortsUpdate({ config: { [key]: value } });
  });
}

bindClampedNumber('yt-shorts-replay-count', 'youtubeShortsReplayCount', 0, 50);
bindClampedNumber('yt-shorts-scroll-delay', 'youtubeShortsScrollDelay', 0, 10000);

/* ── Lecteur vidéo ───────────────────────────────────────────────────────
 *
 * Le compagnon de lecteur écoute storage.onChanged : rien à prévenir.
 */

/** Champ numérique → [clé de réglage, minimum, maximum]. */
const PLAYER_NUMBERS = {
  'player-skip-seconds': ['playerSkipSeconds', 10, 300],
  'player-next-threshold': ['playerNextThreshold', 10, 600],
  'player-auto-next-delay': ['playerAutoNextDelay', 3, 60],
};

for (const [id, [key, min, max]] of Object.entries(PLAYER_NUMBERS)) {
  $(id).addEventListener('change', (e) => {
    const value = Math.max(min, Math.min(max, parseInt(e.target.value, 10) || DEFAULTS[key]));
    e.target.value = value;
    chrome.storage.sync.set({ [key]: value });
  });
}

/** Les réglages d'une option coupée sont grisés. */
function reflectPlayerSwitches() {
  const skip = $('enable-player-skip-opening').checked;
  const next = $('enable-player-next-episode').checked;
  setRowDisabled($('player-skip-seconds'), !skip);
  setRowDisabled($('player-next-threshold'), !next);
  setRowDisabled($('player-auto-next'), !next);
  setRowDisabled($('player-auto-next-delay'), !next || !$('player-auto-next').checked);
}

for (const id of ['enable-player-skip-opening', 'enable-player-next-episode', 'player-auto-next']) {
  $(id).addEventListener('change', reflectPlayerSwitches);
}

/* ── Vérification d'âge ──────────────────────────────────────────────────
 *
 * Persistance seulement : avb-manager (service worker) écoute
 * storage.onChanged et réapplique règles DNR et injections. Les scripts DOM
 * (Reddit, AliExpress) prennent effet au prochain chargement de page.
 */

function setRowDisabled(input, disabled) {
  input.disabled = disabled;
  input.closest('.row')?.classList.toggle('is-disabled', disabled);
}

function reflectAvbMaster() {
  const master = $('enable-age-verif-bypass').checked;
  for (const site of AVB_SITES) setRowDisabled($(`enable-avb-${site}`), !master);
  // La pastille X n'a de sens que si le module ET le contournement X sont actifs.
  setRowDisabled($('enable-avb-xcom-indicator'), !(master && $('enable-avb-xcom').checked));
}

$('enable-age-verif-bypass').addEventListener('change', (e) => {
  chrome.storage.sync.set({ enableAgeVerifBypass: e.target.checked });
  reflectAvbMaster();
});
$('enable-avb-xcom').addEventListener('change', reflectAvbMaster);

/* ── Mode développeur ────────────────────────────────────────────────────── */

function reflectDeveloperMode() {
  $('dev-tools-group').hidden = !$('developer-mode').checked;
}

$('developer-mode').addEventListener('change', (e) => {
  chrome.storage.sync.set({ developerMode: e.target.checked });
  reflectDeveloperMode();
});

/* ── Tags floutés (content/tag-blur.js) ──────────────────────────────────────
 * Dans storage.local et non sync : la liste ne quitte pas ce navigateur.
 */

/** Un tag par ligne ; les lignes vides et celles qui commencent par # sont ignorées. */
function parseBlurTags(text) {
  const tags = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
  return [...new Set(tags)];
}

function showBlurTagsState(count) {
  $('blur-tags-state').textContent = count ? `${count} tag${count > 1 ? 's' : ''}` : 'Aucun tag : rien n’est flouté';
}

chrome.storage.local.get({ blurTags: [] }, ({ blurTags }) => {
  $('blur-tags').value = blurTags.join('\n');
  showBlurTagsState(blurTags.length);
});

function saveBlurTags(text) {
  const tags = parseBlurTags(text);
  chrome.storage.local.set({ blurTags: tags });
  showBlurTagsState(tags.length);
  return tags;
}

$('blur-tags').addEventListener('change', (e) => saveBlurTags(e.target.value));

$('blur-tags-import').addEventListener('click', () => $('blur-tags-file').click());
$('blur-tags-file').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const tags = saveBlurTags(await file.text());
  $('blur-tags').value = tags.join('\n');
  e.target.value = '';
});
