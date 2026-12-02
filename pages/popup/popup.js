/* ── Pas de saut à l'ouverture ─────────────────────────────────────────────
 *
 * Quelques lignes de la popup (lien de dev, récompenses Twitch) dépendent de
 * `chrome.storage`, qui ne répond qu'après le premier affichage : la popup
 * s'ouvrait courte, puis s'allongeait d'un coup et tout descendait.
 *
 * On garde donc dans `localStorage` – synchrone, lui – le dernier rendu de
 * chaque bloc, et on le repose ici, avant que le navigateur ne dessine quoi
 * que ce soit. Les vraies valeurs arrivent ensuite et remplacent l'instantané,
 * presque toujours à l'identique.
 */
const SNAPSHOT_IDS = ['dev-link', 'twitch-summary'];
const SNAPSHOT_PREFIX = 'popupSnapshot:';

function saveSnapshot(id) {
  const node = document.getElementById(id);
  if (!node) return;
  try {
    localStorage.setItem(SNAPSHOT_PREFIX + id, JSON.stringify({
      hidden: node.hidden,
      html: node.innerHTML,
    }));
  } catch {
    // Stockage plein ou refusé : on retombe sur l'ancien comportement.
  }
}

(function restoreSnapshots() {
  for (const id of SNAPSHOT_IDS) {
    const node = document.getElementById(id);
    if (!node) continue;
    try {
      const snapshot = JSON.parse(localStorage.getItem(SNAPSHOT_PREFIX + id));
      if (!snapshot || typeof snapshot.hidden !== 'boolean') continue;
      node.hidden = snapshot.hidden;
      // Ce HTML vient de cette même page, à sa précédente ouverture.
      node.innerHTML = snapshot.html;
    } catch {
      // Instantané illisible : on l'ignore.
    }
  }
})();

const { el, icon, formatNumber } = window.UI;

function setBadge(node, kind, text) {
  node.className = 'badge' + (kind ? ' ' + kind : '');
  node.textContent = text;
}

/* ── En-tête et pied ─────────────────────────────────────────────────────── */

const manifest = chrome.runtime.getManifest();
document.getElementById('version-tag').textContent = 'v' + manifest.version;

chrome.storage.sync.get({ developerMode: false }, ({ developerMode }) => {
  document.getElementById('dev-link').hidden = !developerMode;
  saveSnapshot('dev-link');
});

chrome.storage.local.get({ twitchRewardStats: null }, ({ twitchRewardStats }) => {
  const points = twitchRewardStats?.pointsCollected || 0;
  document.getElementById('twitch-summary').textContent = points
    ? `${formatNumber(points)} points récupérés`
    : 'Points de chaîne récupérés';
  saveSnapshot('twitch-summary');
});

/* ── Sur cet onglet ──────────────────────────────────────────────────────── */

/*
 * Les plateformes d'anime se reconnaissent aux motifs du manifeste : la
 * popup ne propose la correction de fiche que là où le script tourne.
 */
const PLATFORMS = {
  'content/streaming/mavanimes.js': { name: 'Mavanimes', key: null, icon: null },
  'content/streaming/voiranime.js': { name: 'Voiranime', key: 'enableVoiranime', icon: 'voiranime.png' },
  'content/streaming/crunchyroll.js': { name: 'Crunchyroll', key: 'enableCrunchyroll', icon: 'crunchyroll.png' },
  'content/streaming/adkami.js': { name: 'ADKami', key: 'enableAdkami', icon: 'adkami.png' },
  'content/streaming/adn.js': { name: 'ADN', key: 'enableAdn', icon: 'adn.webp' },
  'content/streaming/gumgum.js': { name: 'Gum Gum Streaming', key: 'enableGumgum', icon: 'gumgum.png' },
};

/** Motif de correspondance Chrome (`https://www.site.com/*`) → RegExp. */
function matchPatternToRegExp(pattern) {
  const [, scheme, host, path] = pattern.match(/^(\*|https?):\/\/([^/]+)(\/.*)$/) || [];
  if (!scheme) return null;
  const esc = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  const schemeRe = scheme === '*' ? 'https?' : scheme;
  const hostRe = host === '*' ? '[^/]+' : host.startsWith('*.') ? '(?:[^/]+\\.)?' + esc(host.slice(2)) : esc(host);
  const pathRe = esc(path).replace(/\*/g, '.*');
  return new RegExp(`^${schemeRe}://${hostRe}${pathRe}$`);
}

function findPlatform(url) {
  for (const script of manifest.content_scripts || []) {
    const js = (script.js || []).find((file) => PLATFORMS[file]);
    if (!js) continue;
    if ((script.matches || []).some((p) => matchPatternToRegExp(p)?.test(url))) return PLATFORMS[js];
  }
  return null;
}

function isXHost(host) {
  return host === 'x.com' || host === 'twitter.com'
    || host.endsWith('.x.com') || host.endsWith('.twitter.com');
}

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs && tabs[0];
  if (!tab || !tab.url) return;
  let url;
  try { url = new URL(tab.url); } catch { return; }

  const section = document.getElementById('tab-section');
  document.getElementById('tab-host').textContent = url.hostname.replace(/^www\./, '');

  const platform = findPlatform(tab.url);
  if (platform) {
    section.hidden = false;
    document.getElementById('platform-card').hidden = false;
    document.getElementById('platform-name').textContent = platform.name;
    const img = document.getElementById('platform-icon');
    if (platform.icon) img.src = '../../icons/platforms/' + platform.icon;
    else img.replaceWith(icon('tv'));

    const badge = document.getElementById('platform-state');
    if (platform.key) {
      chrome.storage.sync.get({ [platform.key]: true }, (cfg) => {
        setBadge(badge, cfg[platform.key] ? 'ok' : '', cfg[platform.key] ? 'Actif' : 'Coupé');
      });
    } else {
      setBadge(badge, 'ok', 'Actif');
    }

    document.getElementById('toggle-edit-mode').addEventListener('click', () => {
      chrome.tabs.sendMessage(tab.id, { action: 'toggleEditMode', enabled: true }, () => void chrome.runtime.lastError);
      window.close();
    });
  }

  if (isXHost(url.hostname)) {
    section.hidden = false;
    showXcomStatus(tab);
  }
});

/* Statut du contournement « contenu sensible » sur X. */
function showXcomStatus(tab) {
  const card = document.getElementById('xcom-status');
  const badge = document.getElementById('xcom-badge');
  const detail = document.getElementById('xcom-detail');
  const hooks = document.getElementById('xcom-hooks');
  card.hidden = false;

  chrome.tabs.sendMessage(tab.id, { action: 'getXcomStatus' }, (res) => {
    hooks.replaceChildren();
    if (chrome.runtime.lastError || !res) {
      setBadge(badge, '', 'Indisponible');
      detail.textContent = 'Recharge la page X pour activer le suivi.';
      return;
    }
    if (!res.moduleEnabled) {
      setBadge(badge, '', 'Coupé');
      detail.textContent = 'Module désactivé dans les paramètres.';
      return;
    }
    if (!res.active) {
      setBadge(badge, 'warn', 'En attente');
      detail.textContent = 'Chargement de la page…';
      return;
    }
    const ok = res.status === 'ok';
    setBadge(badge, ok ? 'ok' : 'err', ok ? 'Actif' : 'Erreur');
    detail.textContent = ok ? 'Les publications masquées sont dévoilées.' : 'Un point d’accroche a échoué.';
    const list = res.hooks && res.hooks.length ? res.hooks : ['__INITIAL_STATE__', 'Object.assign', 'JSON.parse'];
    hooks.replaceChildren(...list.map((name) => {
      const li = el('li');
      li.append(el('span', 'dot ok'), el('span', 'mono truncate', name));
      return li;
    }));
  });
}
