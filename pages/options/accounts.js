/*
 * Comptes AniList et MyAnimeList de la page d'options (groupe « Listes »).
 *
 * La connexion est confiée au service worker (« listSyncConnect ») : cette page
 * peut être la popup de l'extension, qui se ferme dès que la fenêtre de
 * connexion s'ouvre. Le résultat revient par storage.session (AUTH_RESULT_KEY).
 */
import {
  AUTH_RESULT_KEY, SERVICES, accountsSummary, disconnect, readClients, saveClientId,
} from '../../background/list-sync.js';

/** Un résultat plus ancien date d'une autre ouverture de la page : on ne l'affiche pas. */
const RESULT_MAX_AGE_MS = 2 * 60 * 1000;

function rowFor(service) {
  return document.querySelector(`[data-account="${service}"]`);
}

function render(summary) {
  for (const [service, account] of Object.entries(summary)) {
    const row = rowFor(service);
    if (!row) continue;
    const state = row.querySelector('[data-account-state]');
    const action = row.querySelector('[data-account-action]');
    action.disabled = false;
    action.classList.toggle('btn-primary', !account.connected);
    if (!account.configured) {
      state.textContent = 'Client ID à saisir ci-dessus';
      action.textContent = 'Connecter';
      action.disabled = true;
    } else if (account.connected) {
      state.textContent = `Connecté : ${account.user}`;
      action.textContent = 'Déconnecter';
    } else if (account.expired) {
      state.textContent = `Session expirée${account.user ? ` (${account.user})` : ''}`;
      action.textContent = 'Reconnecter';
    } else {
      state.textContent = 'Non connecté';
      action.textContent = 'Connecter';
    }
    action.dataset.connected = String(account.connected);
  }
}

async function refresh() {
  render(await accountsSummary());
}

function showFailure(service, message) {
  const state = rowFor(service)?.querySelector('[data-account-state]');
  if (state) state.textContent = `Échec : ${message}`;
}

for (const service of SERVICES) {
  const row = rowFor(service);
  const action = row?.querySelector('[data-account-action]');
  action?.addEventListener('click', async () => {
    const state = row.querySelector('[data-account-state]');
    action.disabled = true;
    if (action.dataset.connected === 'true') {
      await disconnect(service);
      await refresh();
      return;
    }
    state.textContent = 'Connexion dans la fenêtre ouverte…';
    const response = await chrome.runtime.sendMessage({ action: 'listSyncConnect', service }).catch((error) => ({ error: error.message }));
    if (response?.error) {
      await refresh();
      showFailure(service, response.error);
    }
  });
}

/** Fin de la connexion, écrite par le service worker. Une fenêtre fermée à la main n'est pas une erreur. */
async function showAuthResult(result) {
  if (!result || Date.now() - result.at > RESULT_MAX_AGE_MS) return;
  await refresh();
  if (result.error) showFailure(result.service, result.error);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.listAccounts || changes.listClients)) refresh();
  if (area === 'session' && changes[AUTH_RESULT_KEY]?.newValue) showAuthResult(changes[AUTH_RESULT_KEY].newValue);
});

/* ── Applications API ──────────────────────────────────────────────────────── */

const redirectInput = document.getElementById('list-redirect-url');
redirectInput.value = chrome.identity.getRedirectURL();
redirectInput.addEventListener('focus', () => redirectInput.select());

const copyButton = document.getElementById('list-redirect-copy');
copyButton.addEventListener('click', async () => {
  await navigator.clipboard.writeText(redirectInput.value);
  copyButton.textContent = 'Copié';
  setTimeout(() => { copyButton.textContent = 'Copier'; }, 1500);
});

const clientInputs = document.querySelectorAll('[data-client]');
readClients().then((clients) => {
  for (const input of clientInputs) input.value = clients[input.dataset.client];
});
for (const input of clientInputs) {
  input.addEventListener('change', () => saveClientId(input.dataset.client, input.value));
}

refresh().then(async () => {
  const { [AUTH_RESULT_KEY]: result } = await chrome.storage.session.get(AUTH_RESULT_KEY);
  showAuthResult(result);
});
