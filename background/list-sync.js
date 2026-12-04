/*
 * Progression des listes AniList et MyAnimeList.
 *
 * Module ES partagé : la page d'options s'en sert pour connecter les comptes
 * (la fenêtre de connexion doit partir d'une page, un service worker peut
 * s'endormir pendant qu'on tape son mot de passe), le service worker pour
 * mettre à jour la progression quand on clique sur le bouton d'un épisode.
 *
 * Les deux sites ne retiennent pas des épisodes cochés mais un nombre :
 * marquer l'épisode 3 revient à passer la progression à 3. Elle ne baisse
 * pas : revoir un vieil épisode ne touche à rien, sauf sur un anime terminé,
 * où il lance un revisionnage (voir startsRewatch).
 *
 * Jetons dans chrome.storage.local (`listAccounts`), jamais dans sync.
 *
 * Chacun crée ses propres applications API (wiki du dépôt, « Connecter
 * AniList et MyAnimeList ») : leur adresse de retour dépend de l'identifiant
 * de l'extension, propre à chaque installation. Les client ID se saisissent
 * dans les paramètres et restent dans storage.local (`listClients`).
 */

const ACCOUNTS_KEY = 'listAccounts';
const CLIENTS_KEY = 'listClients';
const ANILIST_GRAPHQL = 'https://graphql.anilist.co';
const MAL_API = 'https://api.myanimelist.net/v2';
const MAL_OAUTH = 'https://myanimelist.net/v1/oauth2';
/** Marge avant l'expiration d'un jeton MAL : on le renouvelle un peu avant. */
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

export const SERVICES = ['anilist', 'mal'];
/** Espace insécable des textes affichés (guillemets, deux-points). */
const NBSP = String.fromCharCode(0xa0);

/* ── Applications API ────────────────────────────────────────────────────── */

/** Client ID saisis dans les paramètres : { anilist, mal }, chaînes vides si absents. */
export async function readClients() {
  const { [CLIENTS_KEY]: clients } = await chrome.storage.local.get(CLIENTS_KEY);
  return { anilist: '', mal: '', ...(clients && typeof clients === 'object' ? clients : {}) };
}

/** Enregistre un client ID. Le compte relié à l'ancien est déconnecté : ses jetons ne valent plus. */
export async function saveClientId(service, clientId) {
  if (!SERVICES.includes(service)) return;
  const clients = await readClients();
  const value = String(clientId || '').trim();
  if (clients[service] === value) return;
  await chrome.storage.local.set({ [CLIENTS_KEY]: { ...clients, [service]: value } });
  await disconnect(service);
}

async function clientIdOf(service) {
  const clientId = (await readClients())[service];
  if (!clientId) throw new Error(`Client ID ${service === 'mal' ? 'MyAnimeList' : 'AniList'} manquant (voir le wiki)`);
  return clientId;
}

/* ── Comptes ─────────────────────────────────────────────────────────────── */

async function readAccounts() {
  const { [ACCOUNTS_KEY]: accounts } = await chrome.storage.local.get(ACCOUNTS_KEY);
  return accounts && typeof accounts === 'object' ? accounts : {};
}

async function writeAccount(service, account) {
  const accounts = await readAccounts();
  if (account) accounts[service] = account;
  else delete accounts[service];
  await chrome.storage.local.set({ [ACCOUNTS_KEY]: accounts });
}

/** Ce que la page d'options et le bouton ont besoin de savoir, sans les jetons. */
export async function accountsSummary() {
  const [accounts, clients] = await Promise.all([readAccounts(), readClients()]);
  const summary = {};
  for (const service of SERVICES) {
    const account = accounts[service];
    summary[service] = {
      configured: Boolean(clients[service]),
      connected: Boolean(account?.accessToken) && !account.expired,
      expired: Boolean(account?.expired),
      user: account?.user?.name || null,
    };
  }
  return summary;
}

export async function disconnect(service) {
  await writeAccount(service, null);
}

/* ── Connexion ───────────────────────────────────────────────────────────── */

function randomString(length) {
  // Caractères non réservés d'une URL, ce que PKCE accepte pour code_verifier.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
}

/*
 * La connexion se fait dans une petite fenêtre ordinaire, et le service worker
 * guette le passage de son onglet par l'adresse de retour (index.js appelle
 * finishConnect et cancelConnect depuis ses écouteurs d'onglets et de fenêtres).
 *
 * Pas de chrome.identity.launchWebAuthFlow : ouvert depuis la popup de
 * l'extension, il perd sa réponse, car la popup se ferme dès que la fenêtre de
 * connexion prend le focus. La demande en cours vit dans storage.session, ce qui
 * survit aussi à la mise en veille du service worker pendant qu'on tape son mot
 * de passe.
 */
const PENDING_KEY = 'listAuthPending';
/** Dernier résultat, lu par la page d'options : { service, user } ou { service, error }. */
export const AUTH_RESULT_KEY = 'listAuthResult';
/** Une demande plus vieille est abandonnée : personne ne tape son mot de passe aussi longtemps. */
const PENDING_TTL_MS = 15 * 60 * 1000;
const REDIRECT_PATTERN = /^https:\/\/([a-p]{32})\.chromiumapp\.org\//;

/** Ouvre la fenêtre de connexion d'un service. Le résultat arrive dans storage.session. */
export async function startConnect(service) {
  if (!SERVICES.includes(service)) throw new Error(`Service inconnu : ${service}`);
  const clientId = await clientIdOf(service);
  const pending = { service, clientId, redirectUri: chrome.identity.getRedirectURL(), startedAt: Date.now() };

  let url;
  if (service === 'anilist') {
    // « Implicit grant » : le jeton revient directement dans l'adresse, valable un an.
    url = new URL('https://anilist.co/api/v2/oauth/authorize');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('response_type', 'token');
  } else {
    // Code + PKCE (MAL n'accepte que la méthode « plain »). Jeton de 31 jours, renouvelable.
    pending.verifier = randomString(96);
    pending.state = randomString(24);
    url = new URL(`${MAL_OAUTH}/authorize`);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('code_challenge', pending.verifier);
    url.searchParams.set('code_challenge_method', 'plain');
    url.searchParams.set('state', pending.state);
    url.searchParams.set('redirect_uri', pending.redirectUri);
  }

  await chrome.storage.session.remove(AUTH_RESULT_KEY);
  await chrome.storage.session.set({ [PENDING_KEY]: pending });
  const created = await chrome.windows.create({ url: url.href, type: 'popup', width: 520, height: 760, focused: true });
  // Le retour peut arriver avant cette ligne (application déjà autorisée) : finishConnect
  // accepte alors une demande sans fenêtre connue.
  const { [PENDING_KEY]: current } = await chrome.storage.session.get(PENDING_KEY);
  if (current?.startedAt === pending.startedAt) {
    await chrome.storage.session.set({ [PENDING_KEY]: { ...current, windowId: created.id } });
  }
}

async function takePending(windowId) {
  const { [PENDING_KEY]: pending } = await chrome.storage.session.get(PENDING_KEY);
  if (!pending) return null;
  if (Date.now() - pending.startedAt > PENDING_TTL_MS) {
    await chrome.storage.session.remove(PENDING_KEY);
    return null;
  }
  if (pending.windowId != null && pending.windowId !== windowId) return null;
  await chrome.storage.session.remove(PENDING_KEY);
  return pending;
}

/**
 * Un onglet passe par une adresse en …chromiumapp.org : si c'est la fenêtre de
 * connexion, on lit le jeton ou le code, on ferme la fenêtre et l'on enregistre le compte.
 */
export async function finishConnect(redirect, windowId) {
  if (!REDIRECT_PATTERN.test(redirect)) return;
  const pending = await takePending(windowId);
  if (!pending) return;
  chrome.windows.remove(windowId).catch(() => {});

  let result;
  try {
    const user = pending.service === 'anilist'
      ? await finishAnilist(redirect)
      : await finishMal(redirect, pending);
    result = { service: pending.service, user };
  } catch (error) {
    result = { service: pending.service, error: error?.message || String(error) };
  }
  await chrome.storage.session.set({ [AUTH_RESULT_KEY]: { ...result, at: Date.now() } });
}

/** Fenêtre de connexion fermée à la main, avant le retour. */
export async function cancelConnect(windowId) {
  const { [PENDING_KEY]: pending } = await chrome.storage.session.get(PENDING_KEY);
  if (!pending || pending.windowId !== windowId) return;
  await chrome.storage.session.remove(PENDING_KEY);
  await chrome.storage.session.set({ [AUTH_RESULT_KEY]: { service: pending.service, cancelled: true, at: Date.now() } });
}

async function finishAnilist(redirect) {
  const url = new URL(redirect);
  const params = new URLSearchParams(url.hash.slice(1));
  const accessToken = params.get('access_token');
  if (!accessToken) {
    throw new Error(params.get('error_description') || url.searchParams.get('error_description') || 'AniList n’a pas donné de jeton');
  }

  const data = await anilistRequest('query { Viewer { id name } }', {}, accessToken);
  const expiresIn = Number(params.get('expires_in')) || 365 * 24 * 3600;
  await writeAccount('anilist', {
    accessToken,
    expiresAt: Date.now() + expiresIn * 1000,
    user: { id: data.Viewer.id, name: data.Viewer.name },
  });
  return data.Viewer.name;
}

async function finishMal(redirect, pending) {
  const params = new URL(redirect).searchParams;
  if (params.get('state') !== pending.state) throw new Error('Réponse de MyAnimeList inattendue (state)');
  const code = params.get('code');
  if (!code) throw new Error(params.get('message') || params.get('error') || 'MyAnimeList n’a pas donné de code');

  const tokens = await malTokenRequest(pending.clientId, {
    grant_type: 'authorization_code',
    code,
    code_verifier: pending.verifier,
    redirect_uri: pending.redirectUri,
  });
  const me = await malFetch('/users/@me', {}, tokens.accessToken);
  await writeAccount('mal', { ...tokens, user: { id: me.id, name: me.name } });
  return me.name;
}

async function malTokenRequest(clientId, params) {
  const response = await fetch(`${MAL_OAUTH}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, ...params }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    throw new Error(data.message || data.error || `MyAnimeList a refusé le jeton (${response.status})`);
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 0) * 1000,
  };
}

/** Jeton MAL valide, renouvelé s'il expire bientôt. null si le compte n'est pas (ou plus) connecté. */
async function malAccessToken() {
  const account = (await readAccounts()).mal;
  if (!account?.accessToken || account.expired) return null;
  if (account.expiresAt - REFRESH_MARGIN_MS > Date.now()) return account.accessToken;
  try {
    const clientId = (await readClients()).mal;
    if (!clientId) throw new Error('Client ID MyAnimeList manquant');
    const tokens = await malTokenRequest(clientId, { grant_type: 'refresh_token', refresh_token: account.refreshToken });
    await writeAccount('mal', { ...account, ...tokens });
    return tokens.accessToken;
  } catch {
    await writeAccount('mal', { ...account, expired: true });
    return null;
  }
}

async function anilistAccessToken() {
  const account = (await readAccounts()).anilist;
  if (!account?.accessToken || account.expired) return null;
  if (account.expiresAt <= Date.now()) {
    await writeAccount('anilist', { ...account, expired: true });
    return null;
  }
  return account.accessToken;
}

/** Jeton refusé par le site : le compte est à reconnecter. */
async function markExpired(service) {
  const account = (await readAccounts())[service];
  if (account) await writeAccount(service, { ...account, expired: true });
}

/* ── Appels aux API ──────────────────────────────────────────────────────── */

class AuthError extends Error {}

async function anilistRequest(query, variables, token) {
  const response = await fetch(ANILIST_GRAPHQL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = await response.json().catch(() => ({}));
  if (response.status === 401) throw new AuthError('Session AniList expirée');
  if (!response.ok || body.errors?.length) {
    throw new Error(body.errors?.[0]?.message || `AniList a répondu ${response.status}`);
  }
  return body.data;
}

async function malFetch(path, init, token) {
  const response = await fetch(`${MAL_API}${path}`, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) throw new AuthError('Session MyAnimeList expirée');
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || body.error || `MyAnimeList a répondu ${response.status}`);
  return body;
}

/* ── Progression ─────────────────────────────────────────────────────────── */

/** Formats comptés comme des saisons ; films, OAV et spéciaux n'entrent pas dans la numérotation. */
const SERIES_FORMATS = new Set(['TV', 'TV_SHORT', 'ONA']);
const MAL_SERIES_TYPES = new Set(['tv', 'ona']);
/** Saisons parcourues au plus, dans chaque sens. */
const MAX_SEASONS = 8;

const MEDIA_FIELDS = `
  id idMal episodes format seasonYear siteUrl
  title { userPreferred english }
  coverImage { large color }
  nextAiringEpisode { episode }
  relations { edges { relationType node { id type format episodes } } }
`;
const MEDIA_QUERY = `query ($id: Int) { Media(id: $id, type: ANIME) { ${MEDIA_FIELDS} } }`;
const FUZZY_DATE = '{ year month day }';
const MEDIA_WITH_ENTRY_QUERY = `query ($id: Int) {
  Media(id: $id, type: ANIME) {
    ${MEDIA_FIELDS}
    mediaListEntry { status progress repeat startedAt ${FUZZY_DATE} completedAt ${FUZZY_DATE} }
  }
}`;

// Une variable absente laisse le champ tel quel chez AniList.
const SAVE_MUTATION = `mutation ($mediaId: Int, $progress: Int, $status: MediaListStatus, $repeat: Int,
  $startedAt: FuzzyDateInput, $completedAt: FuzzyDateInput) {
  SaveMediaListEntry(mediaId: $mediaId, progress: $progress, status: $status, repeat: $repeat,
    startedAt: $startedAt, completedAt: $completedAt) {
    progress status repeat startedAt ${FUZZY_DATE} completedAt ${FUZZY_DATE}
  }
}`;

/* Dates de visionnage, au format AAAA-MM-JJ de MyAnimeList. */

/** Date du jour dans le fuseau de l'ordinateur : vers minuit, l'heure UTC donnerait la veille ou le lendemain. */
function localToday() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function toFuzzyDate(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  return { year, month, day };
}

/** Date AniList complète en AAAA-MM-JJ, sinon null (AniList accepte une année seule). */
function fromFuzzyDate(date) {
  if (!date?.year || !date.month || !date.day) return null;
  return `${date.year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
}

/**
 * Dates que le marquage pose : le début quand l'épisode fait passer l'anime
 * en cours ou en terminé, la fin quand il le termine ; une date déjà remplie
 * (même partielle) n'est jamais écrasée. Un revisionnage garde les dates du
 * premier visionnage.
 */
function plannedDates({ hasStart, hasFinish, finishing, rewatch }) {
  if (rewatch) return { startDate: null, finishDate: null };
  const today = localToday();
  return {
    startDate: hasStart ? null : today,
    finishDate: finishing && !hasFinish ? today : null,
  };
}

/** Date écrite, si le service l'a bien gardée (MyAnimeList ignore une date qu'il juge future). */
function keptDate(sent, saved) {
  return sent && saved === sent ? sent : null;
}

/** Épisodes connus d'une fiche : son total, sinon ceux déjà diffusés, sinon null. */
function knownEpisodes(media) {
  if (media.episodes) return media.episodes;
  if (media.nextAiringEpisode?.episode) return media.nextAiringEpisode.episode - 1;
  return null;
}

/** Saison voisine (PREQUEL ou SEQUEL) qui est une série, ou null. */
function seasonEdge(media, relationType) {
  return media.relations?.edges?.find((edge) => edge.relationType === relationType
    && edge.node.type === 'ANIME' && SERIES_FORMATS.has(edge.node.format)) || null;
}

async function fetchMedia(id, token) {
  return (await anilistRequest(MEDIA_QUERY, { id }, token)).Media;
}

/**
 * Numéro d'épisode de la page rapporté à une fiche AniList.
 *
 * - « same » : le numéro tient dans la fiche ;
 * - « absolute » : la page compte à la suite des saisons (épisode 15 d'une
 *   saison 2 dont la saison 1 a 12 épisodes : épisode 3) ;
 * - « sequel » : le numéro dépasse la fiche trouvée, c'est un épisode d'une
 *   saison suivante (fiche différente, montrée avant toute écriture) ;
 * - « unchecked » : la fiche ne dit pas combien elle a d'épisodes.
 * Rend null si aucune lecture ne tombe juste.
 */
async function resolveNumbering(media, episode, token) {
  const limit = knownEpisodes(media);
  if (!limit) return { kind: 'unchecked', target: media, episode };
  if (episode <= limit) return { kind: 'same', target: media, episode };

  // Saisons précédentes : la page compte-t-elle depuis la première ?
  let offset = 0;
  let current = media;
  for (let i = 0; i < MAX_SEASONS; i++) {
    const prequel = seasonEdge(current, 'PREQUEL');
    if (!prequel?.node.episodes) break;
    offset += prequel.node.episodes;
    const local = episode - offset;
    if (local >= 1 && local <= limit) return { kind: 'absolute', target: media, episode: local, offset };
    current = await fetchMedia(prequel.node.id, token);
  }

  // Saisons suivantes : l'épisode appartient-il à une suite ?
  let remaining = episode - limit;
  current = media;
  for (let i = 0; i < MAX_SEASONS; i++) {
    const sequel = seasonEdge(current, 'SEQUEL');
    if (!sequel) break;
    current = await fetchMedia(sequel.node.id, token);
    const count = knownEpisodes(current);
    // Suite pas encore diffusée ou sans nombre connu : on ne devine pas.
    if (!count) break;
    if (remaining <= count) return { kind: 'sequel', target: current, episode: remaining };
    remaining -= count;
  }
  return null;
}

function numberingNote(resolution, pageEpisode, media) {
  const title = (m) => `«${NBSP}${m.title.userPreferred}${NBSP}»`;
  switch (resolution.kind) {
    case 'absolute':
      return `La page compte à la suite des saisons${NBSP}: l’épisode ${pageEpisode} est l’épisode ${resolution.episode} de cette saison (${resolution.offset} épisodes avant elle).`;
    case 'sequel':
      return `L’épisode ${pageEpisode} dépasse les ${knownEpisodes(media)} épisodes de ${title(media)}${NBSP}: c’est l’épisode ${resolution.episode} de la suite, ${title(resolution.target)}.`;
    case 'unchecked':
      return 'AniList ne connaît pas encore le nombre d’épisodes de cette fiche.';
    default:
      return null;
  }
}

/** Statut AniList après avoir vu `episode` : terminé au dernier, sinon en cours (ou revisionnage). */
function anilistStatusFor(current, episode, total) {
  if (total && episode >= total) return 'COMPLETED';
  if (current === 'REPEATING') return 'REPEATING';
  return 'CURRENT';
}

function malStatusFor(current, episode, total) {
  if (total && episode >= total) return 'completed';
  if (current?.is_rewatching) return current.status;
  return 'watching';
}

/*
 * Revisionnage. Un épisode vu sur un anime déjà terminé lance un revisionnage
 * (AniList : statut REPEATING ; MyAnimeList : is_rewatching) avec la progression
 * repartie à cet épisode ; ensuite elle avance comme d'habitude. Au dernier
 * épisode, l'anime repasse en terminé et son compteur de revisionnages prend +1.
 * Le dernier épisode seul, revu sur un anime terminé, ne lance rien : un seul
 * épisode revu ne compte pas comme un revisionnage.
 */
function startsRewatch(finished, episode, total) {
  return finished && (!total || episode < total);
}

/** État AniList actuel et changement prévu. */
function planAnilist(target, episode) {
  const entry = target.mediaListEntry;
  const from = entry?.progress ?? 0;
  const total = target.episodes;
  const rewatching = entry?.status === 'REPEATING';

  if (entry && episode <= from) {
    if (!startsRewatch(entry.status === 'COMPLETED', episode, total)) {
      return { from, to: from, status: entry.status, rewatching, change: false };
    }
    return { from, to: episode, status: entry.status, nextStatus: 'REPEATING', rewatchStart: true, change: true };
  }

  const plan = { from, to: episode, status: entry?.status || null, nextStatus: anilistStatusFor(entry?.status, episode, total), rewatching, change: true };
  if (rewatching && plan.nextStatus === 'COMPLETED') plan.rewatchCount = (entry.repeat || 0) + 1;
  Object.assign(plan, plannedDates({
    hasStart: Boolean(entry?.startedAt?.year),
    hasFinish: Boolean(entry?.completedAt?.year),
    finishing: plan.nextStatus === 'COMPLETED',
    rewatch: rewatching,
  }));
  return plan;
}

async function malAnime(idMal, token) {
  const listFields = 'my_list_status{status,num_episodes_watched,is_rewatching,num_times_rewatched,start_date,finish_date}';
  return malFetch(`/anime/${idMal}?fields=num_episodes,media_type,${listFields},related_anime`, {}, token);
}

/**
 * Fiche MAL et épisode correspondants. MAL découpe parfois une saison
 * AniList en plusieurs parties : si l'épisode dépasse la partie trouvée, on
 * suit ses suites chez MAL.
 */
async function resolveMal(idMal, episode, token) {
  let anime = await malAnime(idMal, token);
  let remaining = episode;
  for (let i = 0; i < MAX_SEASONS; i++) {
    const total = anime.num_episodes || 0;
    if (!total || remaining <= total) {
      return { anime, episode: remaining, split: anime.id !== Number(idMal) };
    }
    const sequel = anime.related_anime?.find((r) => r.relation_type === 'sequel');
    if (!sequel) break;
    remaining -= total;
    anime = await malAnime(sequel.node.id, token);
    if (!MAL_SERIES_TYPES.has(anime.media_type)) break;
  }
  return null;
}

/**
 * État MyAnimeList actuel et changement prévu. Pendant un revisionnage, MAL garde
 * le statut « completed » et coche is_rewatching ; `rewatchingAfter` est l'état
 * de cette case après l'écriture.
 */
function planMal(resolved) {
  const { anime, episode } = resolved;
  const current = anime.my_list_status;
  const from = current?.num_episodes_watched ?? 0;
  const total = anime.num_episodes || 0;
  const rewatching = Boolean(current?.is_rewatching);
  const base = { malId: anime.id, malTitle: anime.title, episode, total };

  if (current && episode <= from) {
    if (!startsRewatch(current.status === 'completed' && !rewatching, episode, total)) {
      return { ...base, from, to: from, status: current.status, rewatching, change: false };
    }
    return { ...base, from, to: episode, status: current.status, nextStatus: 'completed', rewatching, rewatchingAfter: true, rewatchStart: true, change: true };
  }

  const plan = {
    ...base,
    from,
    to: episode,
    status: current?.status || null,
    nextStatus: malStatusFor(current, episode, total),
    rewatching,
    rewatchingAfter: rewatching,
    change: true,
  };
  if (rewatching && total && episode >= total) {
    plan.rewatchingAfter = false;
    // Compteur écrit seulement s'il a été lu : un 0 supposé écraserait le vrai nombre.
    const times = current.num_times_rewatched;
    plan.rewatchCount = Number.isInteger(times) ? times + 1 : null;
    plan.rewatchEnd = true;
  }
  Object.assign(plan, plannedDates({
    hasStart: Boolean(current?.start_date),
    hasFinish: Boolean(current?.finish_date),
    finishing: plan.nextStatus === 'completed',
    rewatch: rewatching,
  }));
  return plan;
}

/** Ce que la page affiche d'un revisionnage : lancé, terminé (avec le nouveau compteur s'il est connu). */
function rewatchFlags(plan) {
  return {
    rewatchStart: Boolean(plan.rewatchStart),
    rewatchEnd: Boolean(plan.rewatchEnd || plan.rewatchCount),
    rewatchCount: plan.rewatchCount || null,
  };
}

/** Lance une étape pour un compte ; une session refusée marque le compte à reconnecter. */
async function runService(service, task) {
  try {
    return await task();
  } catch (error) {
    if (error instanceof AuthError) {
      await markExpired(service);
      return { error: 'Compte à reconnecter dans les options' };
    }
    return { error: error.message || String(error) };
  }
}

/**
 * Ce que marquer l'épisode `episode` (numéro de la page) ferait, sans rien
 * écrire : fiche visée (pour la reconnaître à l'œil), numéro retenu, et pour
 * chaque compte connecté sa progression actuelle et la nouvelle.
 */
export async function planEpisode({ anilistId, episode }) {
  const id = Number(anilistId);
  const pageEpisode = Number(episode);
  if (!Number.isInteger(id) || !Number.isInteger(pageEpisode) || pageEpisode < 1) {
    return { error: 'Épisode ou fiche inconnus' };
  }

  const [anilistToken, malToken] = await Promise.all([anilistAccessToken(), malAccessToken()]);
  if (!anilistToken && !malToken) return { error: 'Aucun compte connecté' };
  const accounts = await readAccounts();

  let media;
  let resolution;
  try {
    media = (await anilistRequest(MEDIA_QUERY, { id }, anilistToken)).Media;
    if (!media) return { error: 'Fiche AniList introuvable' };
    resolution = await resolveNumbering(media, pageEpisode, anilistToken);
  } catch (error) {
    if (error instanceof AuthError) await markExpired('anilist');
    return { error: error.message };
  }
  if (!resolution) {
    return {
      media: describeMedia(media),
      error: `L’épisode ${pageEpisode} dépasse les ${knownEpisodes(media)} épisodes de la fiche, et les saisons liées ne l’expliquent pas.`,
    };
  }

  // La fiche visée, avec l'entrée de liste du compte AniList.
  let target = resolution.target;
  if (anilistToken) {
    const withEntry = await runService('anilist', async () => (await anilistRequest(MEDIA_WITH_ENTRY_QUERY, { id: target.id }, anilistToken)).Media);
    if (withEntry && !withEntry.error) target = withEntry;
  }

  const services = {};
  if (anilistToken) {
    services.anilist = { user: accounts.anilist?.user?.name, ...planAnilist(target, resolution.episode) };
  }
  if (malToken) {
    services.mal = { user: accounts.mal?.user?.name };
    if (!target.idMal) {
      services.mal.error = 'Pas de fiche MyAnimeList liée';
    } else {
      const resolved = await runService('mal', () => resolveMal(target.idMal, resolution.episode, malToken));
      if (!resolved) services.mal.error = `MyAnimeList ne compte pas d’épisode ${resolution.episode} pour cette fiche`;
      else if (resolved.error) services.mal.error = resolved.error;
      else {
        Object.assign(services.mal, planMal(resolved));
        if (resolved.split) services.mal.note = `MyAnimeList découpe cette saison${NBSP}: c’est l’épisode ${resolved.episode} de «${NBSP}${resolved.anime.title}${NBSP}».`;
      }
    }
  }

  return {
    media: describeMedia(target),
    pageEpisode,
    episode: resolution.episode,
    numbering: { kind: resolution.kind, note: numberingNote(resolution, pageEpisode, media) },
    services,
  };
}

/** Ce que la fiche de confirmation affiche d'une fiche AniList. */
function describeMedia(media) {
  return {
    id: media.id,
    idMal: media.idMal,
    title: media.title.userPreferred,
    titleEnglish: media.title.english,
    cover: media.coverImage?.large || null,
    color: media.coverImage?.color || null,
    format: media.format,
    seasonYear: media.seasonYear,
    episodes: knownEpisodes(media),
    siteUrl: media.siteUrl,
  };
}

/**
 * Ce qui empêche le marquage automatique d'écrire sur une fiche jamais
 * validée à la main, ou null. Avancer la progression de la fiche de la page
 * passe sans validation ; deux cas l'attendent : l'épisode appartient à une
 * autre fiche (la suite), ou il lancerait un revisionnage d'un anime terminé.
 */
export function autoMarkBlocker(plan) {
  if (plan.numbering?.kind === 'sequel') return 'sequel';
  if (Object.values(plan.services || {}).some((service) => service.rewatchStart)) return 'rewatch';
  return null;
}

/**
 * Écrit ce que `planEpisode` a prévu. Le plan est recalculé ici : entre
 * l'aperçu et le clic, la liste a pu changer ailleurs. Avec `unconfirmed`
 * (marquage automatique sur une fiche jamais validée), rien n'est écrit si
 * `autoMarkBlocker` trouve un empêchement : le résultat porte alors `skipped`.
 */
export async function markEpisodeWatched({ anilistId, episode }, { unconfirmed = false } = {}) {
  const plan = await planEpisode({ anilistId, episode });
  if (plan.error) return plan;
  const blocker = unconfirmed ? autoMarkBlocker(plan) : null;
  if (blocker) return { ...plan, skipped: blocker };

  const [anilistToken, malToken] = await Promise.all([anilistAccessToken(), malAccessToken()]);
  const results = {};

  const anilist = plan.services.anilist;
  if (anilist && anilistToken) {
    results.anilist = anilist.change
      ? await runService('anilist', async () => {
        const variables = { mediaId: plan.media.id, progress: anilist.to, status: anilist.nextStatus };
        if (anilist.rewatchCount) variables.repeat = anilist.rewatchCount;
        if (anilist.startDate) variables.startedAt = toFuzzyDate(anilist.startDate);
        if (anilist.finishDate) variables.completedAt = toFuzzyDate(anilist.finishDate);
        const saved = (await anilistRequest(SAVE_MUTATION, variables, anilistToken)).SaveMediaListEntry;
        return {
          ...rewatchFlags(anilist),
          from: anilist.from,
          to: saved.progress,
          status: saved.status,
          startDate: keptDate(anilist.startDate, fromFuzzyDate(saved.startedAt)),
          finishDate: keptDate(anilist.finishDate, fromFuzzyDate(saved.completedAt)),
          change: true,
        };
      })
      : { from: anilist.from, to: anilist.to, status: anilist.status, change: false };
  }

  const mal = plan.services.mal;
  if (mal && malToken) {
    if (mal.error) results.mal = { error: mal.error };
    else if (!mal.change) results.mal = { from: mal.from, to: mal.to, status: mal.status, change: false };
    else {
      results.mal = await runService('mal', async () => {
        const body = new URLSearchParams({ num_watched_episodes: String(mal.to), status: mal.nextStatus });
        if (mal.rewatchingAfter !== mal.rewatching) body.set('is_rewatching', String(mal.rewatchingAfter));
        if (mal.rewatchCount) body.set('num_times_rewatched', String(mal.rewatchCount));
        if (mal.startDate) body.set('start_date', mal.startDate);
        if (mal.finishDate) body.set('finish_date', mal.finishDate);
        const saved = await malFetch(`/anime/${mal.malId}/my_list_status`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
        }, malToken);
        return {
          ...rewatchFlags(mal),
          from: mal.from,
          to: saved.num_episodes_watched,
          status: saved.status,
          startDate: keptDate(mal.startDate, saved.start_date),
          finishDate: keptDate(mal.finishDate, saved.finish_date),
          change: true,
        };
      });
    }
  }

  return { ...plan, results };
}

/* ── Fiches confirmées ───────────────────────────────────────────────────────
 *
 * Une fiche validée une fois à la main pour ce titre de page laisse le
 * passage automatique à l'épisode suivant tout écrire, suite et revisionnage
 * compris ; sans validation, il n'avance que la progression (`autoMarkBlocker`).
 */

const CONFIRMED_KEY = 'listSyncConfirmed';

export async function confirmMedia(pageTitle, anilistId) {
  const key = String(pageTitle || '').trim().toLowerCase();
  if (!key) return;
  const { [CONFIRMED_KEY]: confirmed = {} } = await chrome.storage.local.get(CONFIRMED_KEY);
  confirmed[key] = Number(anilistId);
  await chrome.storage.local.set({ [CONFIRMED_KEY]: confirmed });
}

export async function isConfirmed(pageTitle, anilistId) {
  const key = String(pageTitle || '').trim().toLowerCase();
  const { [CONFIRMED_KEY]: confirmed = {} } = await chrome.storage.local.get(CONFIRMED_KEY);
  return confirmed[key] === Number(anilistId);
}
