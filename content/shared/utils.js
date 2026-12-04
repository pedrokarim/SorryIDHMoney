// Les éléments posés sur les sites reprennent les couleurs de content/shared/brand.js
// (encre et or) ; seuls les boutons MyAnimeList et AniList gardent les leurs.
//
// Deux façons de poser du style, selon ce qui est posé :
// - les boutons flottants restent dans le DOM de la page (des scripts cherchent
//   `a.custom-button`) ; leur style vient d'une seule feuille, injectée une fois,
//   dont chaque déclaration est en !important pour que le CSS du site ne les
//   déforme pas ;
// - les deux fiches (information, recherche) vivent dans un Shadow DOM, comme
//   les toasts (content/shared/toast-manager.js).
// Les données d'AniList et de la page passent toujours par textContent.

(() => {
  const ns = (globalThis.SorryIDHMoney ??= {});
  // Déjà chargé dans cette page (script injecté deux fois) : on garde le premier.
  if (ns.utils) return;

  const { BRAND } = ns.brand;

  let linkElement = null;
  let secondLinkElement = null;
  let infoButtonElement = null;
  let infoPopoverElement = null;
  let infoPopoverOpen = false;
  let style = null;
  let popoverElement = null;
  let popoverOpen = false;

  // ─── Constantes ─────────────────────────────────────────────────────────

  /** Couleurs propres à MyAnimeList et AniList : les seules hors de la marque. */
  const SITES = {
    myanimelist: {
      className: "sidhm-btn--mal",
      logo: "https://myanimelist.net/img/common/pwa/launcher-icon-3x.png",
      alt: "MyAnimeList Logo",
      color: "#2e51a2",
      hover: "#4169cc",
    },
    anilist: {
      className: "sidhm-btn--anilist",
      logo: "https://anilist.co/img/icons/icon.svg",
      alt: "AniList Logo",
      color: "#19212d",
      hover: "#2c3a4f",
    },
  };

  const BUTTON_SHADOW = "0 4px 14px rgba(0, 0, 0, 0.28), 0 1px 3px rgba(0, 0, 0, 0.2)";

  const SVG_NS = "http://www.w3.org/2000/svg";

  /** Tracés des icônes (viewBox 24 × 24) ; taille, couleur et épaisseur viennent du CSS. */
  const ICON_PATHS = {
    pencil: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
    close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
  };

  const STATUS = {
    RELEASING: { label: "En cours", color: BRAND.ok },
    FINISHED: { label: "Terminé", color: BRAND.info },
    NOT_YET_RELEASED: { label: "À venir", color: BRAND.gold },
    CANCELLED: { label: "Annulé", color: BRAND.danger },
    HIATUS: { label: "En pause", color: BRAND.paused },
  };

  const NBSP = " ";

  // ─── Feuille des boutons posés dans la page ─────────────────────────────

  const PAGE_STYLE_ID = "sorryidhmoney-ui";

  /** Ajoute !important à chaque déclaration (toutes finissent par « ; »). */
  function important(css) {
    return css.replace(/;/g, " !important;");
  }

  const PAGE_CSS = important(`
  .sidhm-host { all: initial; }

  .sidhm-btn {
    box-sizing: content-box;
    margin: 0;
    padding: 0;
    position: fixed;
    bottom: 20px;
    left: 20px;
    z-index: 99999;
    width: 50px;
    height: 50px;
    border: none;
    border-radius: 12px;
    box-shadow: ${BUTTON_SHADOW};
    color: ${BRAND.textBright};
    font-size: 14px;
    cursor: pointer;
    overflow: hidden;
    transition: background-color 0.2s;
  }
  .sidhm-btn img {
    box-sizing: content-box;
    width: 100%;
    height: 100%;
    max-width: none;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
  }
  .sidhm-slot-2 { left: 90px; }
  .sidhm-slot-3 { left: 160px; }
  .sidhm-slot-4 { left: 230px; }

  .sidhm-btn--mal { background-color: ${SITES.myanimelist.color}; }
  .sidhm-btn--anilist { background-color: ${SITES.anilist.color}; }
  .custom-button.sidhm-btn--mal:hover,
  .sidhm-btn--faded.sidhm-btn--mal:hover { background-color: ${SITES.myanimelist.hover}; }
  .custom-button.sidhm-btn--anilist:hover,
  .sidhm-btn--faded.sidhm-btn--anilist:hover { background-color: ${SITES.anilist.hover}; }

  .custom-button-edit { overflow: visible; animation: none; }
  .sidhm-btn--faded { opacity: 0.7; }
  .sidhm-btn--faded:hover { opacity: 1; }
  .sidhm-btn--faded img { border-radius: 8px; }

  .sidhm-btn--ink {
    display: flex;
    align-items: center;
    justify-content: center;
    background-color: ${BRAND.ink};
    animation: none;
  }
  .custom-button-exit-edit { color: ${BRAND.text}; }
  .custom-button-exit-edit:hover { background-color: ${BRAND.surface3}; }
  .custom-button-exit-edit .sidhm-icon { width: 24px; height: 24px; stroke-width: 2.5; }
  .custom-button-info { color: ${BRAND.gold}; transition: background-color 0.2s, transform 0.2s; }
  .custom-button-info:hover { transform: scale(1.05); }
  .custom-button-info .sidhm-icon { width: 26px; height: 26px; stroke-width: 2.4; }
  .custom-button-progress { overflow: visible; color: ${BRAND.gold}; }
  .custom-button-progress:hover { background-color: ${BRAND.surface3}; }
  .custom-button-progress.is-done { color: ${BRAND.ok}; }
  .custom-button-progress .sidhm-icon { width: 26px; height: 26px; stroke-width: 2.6; }

  .sidhm-badge {
    box-sizing: content-box;
    margin: 0;
    padding: 0;
    position: absolute;
    top: -5px;
    right: -5px;
    z-index: 100000;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 2px solid ${BRAND.ink};
    background-color: ${BRAND.gold};
    color: ${BRAND.onGold};
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 10px;
    font-weight: bold;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
  }
  .sidhm-badge .sidhm-icon { width: 10px; height: 10px; stroke-width: 3; }
  .sidhm-badge--count { width: auto; min-width: 22px; padding: 0 5px; border-radius: 11px; box-sizing: border-box; height: 22px; font-family: ${BRAND.font}; font-size: 11px; }

  .sidhm-icon {
    display: block;
    flex: none;
    position: static;
    margin: 0;
    padding: 0;
    max-width: none;
    background: none;
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .sidhm-icon > * { fill: inherit; stroke: inherit; stroke-width: inherit; }

  .search-popover-input {
    box-sizing: border-box;
    display: block;
    width: 100%;
    height: auto;
    margin: 0;
    padding: 8px 12px;
    border: 1px solid ${BRAND.borderStrong};
    border-radius: 6px;
    background-color: ${BRAND.surface2};
    box-shadow: none;
    color: ${BRAND.text};
    font-size: 13px;
    line-height: normal;
    outline: none;
    transition: border-color 0.2s;
  }
  .search-popover-input:focus { border-color: ${BRAND.gold}; }
`) +
  // Sans !important : une déclaration !important passerait devant l'animation
  // de rebond (injectCSSAnimation), qui anime justement ces deux propriétés.
  // La classe suffit à battre un sélecteur de balise du site (a { opacity }).
  `
  .sidhm-btn { opacity: 1; transform: none; }
`;

  /** Pose la feuille des boutons une seule fois (et la repose si le site l'a retirée). */
  function ensurePageStyle() {
    if (document.getElementById(PAGE_STYLE_ID)) return;
    const sheet = ns.brand.createStyle(PAGE_CSS);
    sheet.id = PAGE_STYLE_ID;
    (document.head || document.documentElement).appendChild(sheet);
  }

  /**
   * Styles passés par l'appelant (`options.styles`, ex. `{ left: '90px' }`).
   * En !important dans l'attribut style : ils passent devant la feuille.
   */
  function applyStyleOverrides(element, styles) {
    for (const [name, value] of Object.entries(styles)) {
      if (value == null) continue;
      const property = name.startsWith("--")
        ? name
        : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
      element.style.setProperty(property, String(value), "important");
    }
  }

  /** Icône en SVG inline, tracés pris dans ICON_PATHS. */
  function icon(name) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("sidhm-icon");
    // Chaînes constantes de ce fichier, jamais de donnée extérieure.
    svg.innerHTML = ICON_PATHS[name];
    return svg;
  }

  /** Élément avec ses classes et, s'il y en a un, son texte (toujours en textContent). */
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function siteLogo(site) {
    const img = document.createElement("img");
    img.src = site.logo;
    img.alt = site.alt;
    return img;
  }

  function editBadge() {
    const badge = el("div", "sidhm-badge");
    badge.appendChild(icon("pencil"));
    return badge;
  }

  /** Hôte d'un Shadow DOM fermé, avec sa feuille. */
  function createShadowHost(className, css) {
    ensurePageStyle();
    const host = el("div", `sidhm-host ${className}`);
    const root = host.attachShadow({ mode: "closed" });
    root.appendChild(ns.brand.createStyle(css));
    return { host, root };
  }

  // ─── Boutons ────────────────────────────────────────────────────────────

  /**
   * Ouvre un lien dans un nouvel onglet via le service worker.
   * Un window.open depuis la page est vu comme une pop-up par les bloqueurs
   * (uBlock Origin), alors qu'un onglet créé par l'extension ne l'est pas.
   */
  function openLinkInNewTab(url) {
    try {
      chrome.runtime.sendMessage({ action: "openTab", url });
    } catch {
      // Contexte de l'extension invalidé (rechargement) : repli sur la page.
      window.open(url, "_blank");
    }
  }

  function addCustomButton(site, link, options = {}) {
    const { openInNewTab = false, styles = {} } = options;
    ensurePageStyle();

    const brand = site === "anilist" ? SITES.anilist : SITES.myanimelist;
    const element = document.createElement("a");
    element.classList.add("custom-button", "sidhm-btn", brand.className);
    element.href = link;
    element.target = openInNewTab ? "_blank" : "_self";
    applyStyleOverrides(element, styles);

    element.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (openInNewTab) {
        openLinkInNewTab(link);
      } else {
        window.open(link, "_self");
      }
    });

    document.body.appendChild(element);

    if (site === "myanimelist") {
      element.appendChild(siteLogo(SITES.myanimelist));
      linkElement = element;
    } else if (site === "anilist") {
      element.appendChild(siteLogo(SITES.anilist));
      secondLinkElement = element;
    }

    return element;
  }

  /**
   * Crée les deux boutons en mode édition (non animés, avec badge)
   * Au clic, ouvre le popover de recherche AniList
   */
  function addEditButtons(animeName, onAnimeSelected) {
    ensurePageStyle();
    const buttons = [];

    const slots = [
      { site: "myanimelist", slotClass: null },
      { site: "anilist", slotClass: "sidhm-slot-2" },
    ];

    for (const { site, slotClass } of slots) {
      const brand = SITES[site];
      const element = el("div", `custom-button-edit sidhm-btn sidhm-btn--faded ${brand.className}`);
      if (slotClass) element.classList.add(slotClass);
      element.setAttribute("data-site", site);
      element.append(siteLogo(brand), editBadge());

      element.addEventListener("click", (e) => {
        e.stopPropagation();
        e.preventDefault();
        togglePopover(element, animeName, onAnimeSelected);
      });

      document.body.appendChild(element);
      buttons.push(element);
    }

    // Bouton quitter le mode édition
    addExitEditButton();

    return buttons;
  }

  /**
   * Supprime les boutons d'édition et le bouton quitter
   */
  function removeEditButtons() {
    document.querySelectorAll('.custom-button-edit').forEach(el => el.remove());
    document.querySelectorAll('.custom-button-exit-edit').forEach(el => el.remove());
    destroyPopover();
  }

  /**
   * Ajoute un bouton "quitter le mode édition" (3ème bouton à droite des deux autres)
   * Au clic, recharge la page pour restaurer l'état normal
   */
  function addExitEditButton() {
    // Supprimer un éventuel ancien bouton
    document.querySelectorAll('.custom-button-exit-edit').forEach(el => el.remove());
    ensurePageStyle();

    const btn = el("div", "custom-button-exit-edit sidhm-btn sidhm-btn--ink sidhm-slot-3");
    btn.appendChild(icon("close"));

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      window.location.reload();
    });

    document.body.appendChild(btn);
    return btn;
  }

  // ─── Bouton Info (3ème bouton) ──────────────────────────────────────────

  /**
   * Ajoute un bouton "info" à droite des boutons MAL/Anilist.
   * Au clic, affiche une fiche détaillée tirée d'AniList (source de vérité).
   *
   * @param {object} animeData - Données AniList (idéalement enrichies). Champs supportés :
   *   id, idMal, siteUrl, siteMalUrl, anilistUrl, malUrl, title{romaji,english,native},
   *   description, format, status, episodes, duration, season, seasonYear,
   *   averageScore, meanScore, genres, coverImage{large,extraLarge,color},
   *   bannerImage, nextAiringEpisode{airingAt,timeUntilAiring,episode},
   *   studios{nodes:[{name,siteUrl}]}, startDate, endDate
   */
  function addInfoButton(animeData) {
    if (!animeData) return null;

    // Nettoyer un éventuel ancien bouton
    if (infoButtonElement) {
      infoButtonElement.remove();
      infoButtonElement = null;
    }
    ensurePageStyle();

    const element = el("div", "custom-button-info sidhm-btn sidhm-btn--ink sidhm-slot-3");
    element.appendChild(icon("info"));

    element.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      toggleInfoPopover(element, animeData);
    });

    document.body.appendChild(element);
    infoButtonElement = element;
    return element;
  }

  /**
   * Toggle du popover d'information ancré au-dessus du bouton info
   */
  function toggleInfoPopover(anchorElement, animeData) {
    if (infoPopoverOpen) {
      destroyInfoPopover();
      return;
    }
    createInfoPopover(anchorElement, animeData);
  }

  /**
   * Détruit le popover d'information
   */
  function destroyInfoPopover() {
    if (infoPopoverElement) {
      infoPopoverElement.remove();
      infoPopoverElement = null;
    }
    infoPopoverOpen = false;
    document.removeEventListener("click", handleInfoOutsideClick);
    document.removeEventListener("keydown", handleInfoEscapeKey);
  }

  function handleInfoOutsideClick(e) {
    if (
      infoPopoverElement &&
      !infoPopoverElement.contains(e.target) &&
      !e.target.closest(".custom-button-info")
    ) {
      destroyInfoPopover();
    }
  }

  function handleInfoEscapeKey(e) {
    if (e.key === "Escape") destroyInfoPopover();
  }

  /**
   * Formatte un nombre de secondes en "Xj Yh Zm" ou similaire (compact)
   */
  function formatTimeUntil(seconds) {
    if (!seconds || seconds <= 0) return null;
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const parts = [];
    if (days > 0) parts.push(`${days}j`);
    if (hours > 0) parts.push(`${hours}h`);
    if (parts.length < 2 && minutes > 0) parts.push(`${minutes}m`);
    return parts.join(" ") || "< 1m";
  }

  /**
   * Convertit un statut AniList en libellé FR
   */
  function formatStatus(status) {
    return STATUS[status]?.label || status || "?";
  }

  function statusColor(status) {
    return STATUS[status]?.color || BRAND.faint;
  }

  /** Une couleur venue d'AniList n'entre dans le CSS que si c'est un hexadécimal. */
  function safeColor(color, fallback) {
    return /^#[0-9a-f]{6}$/i.test(color || "") ? color : fallback;
  }

  const SCROLLBAR_CSS = (selector, width) => `
  ${selector}::-webkit-scrollbar { width: ${width}; }
  ${selector}::-webkit-scrollbar-track { background: transparent; }
  ${selector}::-webkit-scrollbar-thumb { background: ${BRAND.borderStrong}; border-radius: 3px; }
  ${selector}::-webkit-scrollbar-thumb:hover { background: ${BRAND.borderStrongHover}; }
`;

  // Les pourcentages de color-mix reprennent les anciens suffixes hexadécimaux
  // d'opacité : 13,3 % = 22, 6,3 % = 10, 26,7 % = 44.
  const INFO_POPOVER_CSS = `
  :host { all: initial; }
  .panel {
    position: fixed;
    bottom: 80px;
    left: 12px;
    z-index: 999999;
    width: 420px;
    max-height: 560px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 14px;
    background-color: ${BRAND.surface};
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(255, 255, 255, 0.05);
    color: ${BRAND.text};
    font-family: ${BRAND.font};
    animation: infoPopoverIn 0.18s ease-out;
    --accent-13: color-mix(in srgb, var(--accent) 13.3%, transparent);
    --accent-6: color-mix(in srgb, var(--accent) 6.3%, transparent);
    --accent-27: color-mix(in srgb, var(--accent) 26.7%, transparent);
  }
  .arrow {
    position: absolute;
    bottom: -7px;
    z-index: -1;
    width: 14px;
    height: 14px;
    background-color: ${BRAND.surface};
    transform: rotate(45deg);
    box-shadow: 3px 3px 6px rgba(0, 0, 0, 0.25);
  }

  .banner {
    position: relative;
    flex-shrink: 0;
    width: 100%;
    height: 120px;
    background-color: ${BRAND.surface2};
    background-size: cover;
    background-position: center;
  }
  .banner.from-cover { background-position: center 20%; }
  .banner-shade {
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg,
      color-mix(in srgb, ${BRAND.surface} 35%, transparent) 0%,
      color-mix(in srgb, ${BRAND.surface} 72%, transparent) 60%,
      ${BRAND.surface} 100%);
  }
  .close {
    position: absolute;
    top: 8px;
    right: 8px;
    z-index: 2;
    width: 26px;
    height: 26px;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: 50%;
    background-color: rgba(0, 0, 0, 0.55);
    color: ${BRAND.textBright};
    cursor: pointer;
    transition: background-color 0.15s;
  }
  .close:hover { background-color: rgba(0, 0, 0, 0.8); }
  .close svg { width: 14px; height: 14px; stroke-width: 2.5; }

  .header {
    position: relative;
    z-index: 1;
    flex-shrink: 0;
    display: flex;
    gap: 12px;
    padding: 0 16px;
    margin-top: -50px;
  }
  .cover {
    flex-shrink: 0;
    width: 78px;
    height: 112px;
    border-radius: 8px;
    border: 2px solid var(--accent);
    object-fit: cover;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.5);
  }
  .titles { flex: 1; min-width: 0; padding-top: 52px; }
  .title {
    font-size: 16px;
    font-weight: 700;
    line-height: 1.25;
    color: ${BRAND.textBright};
    text-shadow: 0 2px 6px rgba(0, 0, 0, 0.7);
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }
  .subtitle {
    margin-top: 3px;
    font-size: 11px;
    color: ${BRAND.muted};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .body {
    flex: 1;
    overflow-y: auto;
    padding: 12px 16px 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  ${SCROLLBAR_CSS(".body", "6px")}

  .meta { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
  .chip {
    display: flex;
    align-items: center;
    padding: 5px 9px;
    border-radius: 6px;
    background-color: rgba(255, 255, 255, 0.06);
    color: ${BRAND.text};
    font-size: 12px;
  }
  .chip-label {
    margin-right: 4px;
    opacity: 0.6;
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }
  .chip-value { font-weight: 600; }
  .chip.score {
    background-color: color-mix(in srgb, ${BRAND.gold} 16%, transparent);
    color: ${BRAND.gold};
  }
  .chip.status {
    background-color: color-mix(in srgb, var(--status) 13.3%, transparent);
    color: var(--status);
    font-weight: 600;
  }
  .dot {
    display: inline-block;
    width: 7px;
    height: 7px;
    margin-right: 6px;
    border-radius: 50%;
    background: var(--status);
  }
  .dot.live {
    box-shadow: 0 0 6px var(--status);
    animation: infoPulse 1.6s ease-in-out infinite;
  }

  .next {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 8px;
    border: 1px solid var(--accent-27);
    background: linear-gradient(135deg, var(--accent-13) 0%, var(--accent-6) 100%);
  }
  .next svg {
    flex-shrink: 0;
    width: 20px;
    height: 20px;
    fill: none;
    stroke: var(--accent);
    stroke-width: 2.2;
  }
  .next-text { flex: 1; min-width: 0; }
  .next-episode {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    color: ${BRAND.muted};
  }
  .next-time {
    margin-top: 2px;
    font-size: 13px;
    font-weight: 600;
    color: ${BRAND.textBright};
  }

  .genres { display: flex; flex-wrap: wrap; gap: 5px; }
  .genre {
    padding: 3px 8px;
    border-radius: 999px;
    border: 1px solid var(--accent-27);
    background-color: var(--accent-13);
    color: var(--accent);
    font-size: 11px;
    font-weight: 600;
  }

  .studio-label {
    margin-right: 6px;
    opacity: 0.55;
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.6px;
  }
  .studio-names { font-size: 12px; font-weight: 500; color: ${BRAND.text}; }

  .description {
    font-size: 12px;
    line-height: 1.55;
    color: ${BRAND.textSoft};
    white-space: pre-wrap;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 5;
    -webkit-box-orient: vertical;
    /* Sans cela, la fiche pleine la rétrécit et le clic ne la déplie plus. */
    flex-shrink: 0;
    cursor: pointer;
  }
  .description.expanded { display: block; -webkit-line-clamp: unset; }

  .actions { display: flex; gap: 8px; margin-top: 4px; }
  .action {
    flex: 1;
    padding: 9px 10px;
    border-radius: 7px;
    color: ${BRAND.textBright};
    font-size: 12px;
    font-weight: 600;
    text-align: center;
    text-decoration: none;
    transition: background-color 0.15s;
  }
  .action.anilist { background-color: ${SITES.anilist.color}; }
  .action.anilist:hover { background-color: ${SITES.anilist.hover}; }
  .action.mal { background-color: ${SITES.myanimelist.color}; }
  .action.mal:hover { background-color: ${SITES.myanimelist.hover}; }

  @keyframes infoPopoverIn {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: translateY(0); }
  }
  @keyframes infoPulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.4; }
  }
`;

  /** Pastille « libellé valeur » du bandeau de la fiche. */
  function metaChip(label, value, className) {
    const chip = el("div", className ? `chip ${className}` : "chip");
    chip.append(el("span", "chip-label", label), el("span", "chip-value", value));
    return chip;
  }

  /**
   * Crée et affiche la fiche AniList ancrée au-dessus du bouton info
   */
  function createInfoPopover(anchorElement, animeData) {
    destroyInfoPopover();
    infoPopoverOpen = true;

    const { host, root } = createShadowHost("info-popover", INFO_POPOVER_CSS);
    infoPopoverElement = host;

    const panel = el("div", "panel");
    panel.style.setProperty("--accent", safeColor(animeData.coverImage?.color, BRAND.gold));
    root.appendChild(panel);

    // Flèche en bas
    const arrow = el("div", "arrow");
    arrow.style.left = `${anchorElement.getBoundingClientRect().left - 12 + 22}px`;
    panel.appendChild(arrow);

    // ─── Bannière + cover ───
    // Si pas de bannière, on réutilise la cover en mode crop
    const bannerSrc = animeData.bannerImage
      || animeData.coverImage?.extraLarge
      || animeData.coverImage?.large
      || null;

    const banner = el("div", animeData.bannerImage ? "banner" : "banner from-cover");
    if (bannerSrc) banner.style.backgroundImage = `url(${JSON.stringify(String(bannerSrc))})`;
    banner.appendChild(el("div", "banner-shade"));

    // Bouton close en haut à droite
    const closeBtn = el("button", "close");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Fermer");
    closeBtn.appendChild(icon("close"));
    closeBtn.addEventListener("click", destroyInfoPopover);
    banner.appendChild(closeBtn);

    panel.appendChild(banner);

    // ─── Section header (cover + titre) ───
    const header = el("div", "header");

    const cover = el("img", "cover");
    cover.src = animeData.coverImage?.extraLarge || animeData.coverImage?.large || "";
    cover.alt = animeData.title?.romaji || "";
    header.appendChild(cover);

    const titles = el("div", "titles");
    titles.appendChild(el("div", "title", animeData.title?.romaji || animeData.title?.english || "Sans titre"));

    if (animeData.title?.english && animeData.title.english !== animeData.title.romaji) {
      const subTitle = el("div", "subtitle", animeData.title.english);
      subTitle.title = animeData.title.english;
      titles.appendChild(subTitle);
    }

    header.appendChild(titles);
    panel.appendChild(header);

    // ─── Body scrollable ───
    const body = el("div", "body");

    // ─── Bandeau meta (format / épisodes / année / score) ───
    const metaRow = el("div", "meta");

    if (animeData.format) metaRow.appendChild(metaChip("Type", animeData.format));
    if (animeData.episodes) metaRow.appendChild(metaChip("Eps", animeData.episodes));
    if (animeData.duration) metaRow.appendChild(metaChip("Durée", `${animeData.duration}${NBSP}min`));
    if (animeData.seasonYear) metaRow.appendChild(metaChip("Année", animeData.seasonYear));

    const score = animeData.averageScore || animeData.meanScore;
    if (score) metaRow.appendChild(metaChip("Score", `${score}${NBSP}%`, "score"));

    // Statut
    if (animeData.status) {
      const statusChip = el("div", "chip status");
      statusChip.style.setProperty("--status", statusColor(animeData.status));
      const dot = el("span", animeData.status === "RELEASING" ? "dot live" : "dot");
      statusChip.append(dot, document.createTextNode(formatStatus(animeData.status)));
      metaRow.appendChild(statusChip);
    }

    body.appendChild(metaRow);

    // ─── Prochaine sortie ───
    if (animeData.nextAiringEpisode) {
      const next = animeData.nextAiringEpisode;
      // Recalcule depuis airingAt (timestamp absolu) pour rester juste même si la fiche
      // vient du cache persistant ; fallback sur timeUntilAiring (relatif, figé au fetch).
      const secondsLeft = next.airingAt
        ? next.airingAt - Math.floor(Date.now() / 1000)
        : next.timeUntilAiring;
      const timeLeft = formatTimeUntil(secondsLeft);
      if (timeLeft) {
        const nextBox = el("div", "next");
        const text = el("div", "next-text");
        text.append(
          el("div", "next-episode", `Épisode ${next.episode}`),
          el("div", "next-time", `dans ${timeLeft}`),
        );
        nextBox.append(icon("clock"), text);
        body.appendChild(nextBox);
      }
    }

    // ─── Genres ───
    if (animeData.genres && animeData.genres.length) {
      const genresWrap = el("div", "genres");
      for (const g of animeData.genres) genresWrap.appendChild(el("span", "genre", g));
      body.appendChild(genresWrap);
    }

    // ─── Studio(s) ───
    const studios = animeData.studios?.nodes || [];
    if (studios.length) {
      const studioEl = el("div", "studio");
      studioEl.append(
        el("span", "studio-label", "Studio"),
        el("span", "studio-names", studios.map((s) => s.name).join(", ")),
      );
      body.appendChild(studioEl);
    }

    // ─── Description ───
    if (animeData.description) {
      // AniList renvoie du HTML léger (<br>, <i>) : on n'en garde que le texte.
      const cleanDesc = animeData.description.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").trim();
      const desc = el("div", "description", cleanDesc);
      desc.addEventListener("click", () => desc.classList.toggle("expanded"));
      body.appendChild(desc);
    }

    // ─── Boutons d'action ───
    const actions = el("div", "actions");

    const makeAction = (label, href, className) => {
      const a = el("a", `action ${className}`, label);
      a.href = href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openLinkInNewTab(href);
      });
      return a;
    };

    const aniHref = animeData.siteUrl || animeData.anilistUrl;
    const malHref = animeData.siteMalUrl || animeData.malUrl;
    if (aniHref) actions.appendChild(makeAction("Voir sur AniList", aniHref, "anilist"));
    if (malHref) actions.appendChild(makeAction("Voir sur MAL", malHref, "mal"));
    if (actions.children.length) body.appendChild(actions);

    panel.appendChild(body);
    document.body.appendChild(host);

    setTimeout(() => {
      document.addEventListener("click", handleInfoOutsideClick);
    }, 0);
    document.addEventListener("keydown", handleInfoEscapeKey);
  }

  /**
   * Active le mode édition sur les boutons existants (quand anime trouvé mais on veut corriger)
   */
  function enableEditModeOnButtons(animeName, onAnimeSelected) {
    // Cacher le bouton info pendant l'édition (il occupe le même slot que le bouton X)
    if (infoButtonElement) {
      infoButtonElement.remove();
      infoButtonElement = null;
    }
    destroyInfoPopover();
    ensurePageStyle();

    const buttons = document.querySelectorAll('.custom-button');
    buttons.forEach(btn => {
      // Cloner pour supprimer les anciens listeners
      const newBtn = btn.cloneNode(true);
      btn.parentNode.replaceChild(newBtn, btn);

      // Retirer la classe animée, passer en classe édition (sans animation,
      // badge visible hors du bouton : voir .custom-button-edit)
      newBtn.classList.remove("custom-button");
      newBtn.classList.add("custom-button-edit");

      // Ajouter le badge d'édition
      const badge = editBadge();
      badge.classList.add("edit-mode-badge");
      newBtn.appendChild(badge);

      newBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        e.preventDefault();
        togglePopover(newBtn, animeName, onAnimeSelected);
      });
    });

    // Ajouter le bouton quitter édition
    addExitEditButton();
  }

  /**
   * Désactive le mode édition
   */
  function disableEditMode() {
    document.querySelectorAll('.edit-mode-badge').forEach(badge => badge.remove());
    destroyPopover();
  }

  // ─── Popover de recherche ───────────────────────────────────────────────

  const SEARCH_POPOVER_CSS = `
  :host { all: initial; }
  .panel {
    position: fixed;
    bottom: 80px;
    left: 12px;
    z-index: 999999;
    width: 380px;
    max-height: 480px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 12px;
    background-color: ${BRAND.surface};
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.05);
    color: ${BRAND.text};
    font-family: ${BRAND.font};
  }
  .arrow {
    position: absolute;
    bottom: -8px;
    z-index: -1;
    width: 16px;
    height: 16px;
    background-color: ${BRAND.surface};
    transform: rotate(45deg);
    box-shadow: 4px 4px 8px rgba(0, 0, 0, 0.2);
  }

  .header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 12px 16px 8px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  }
  .title { font-size: 14px; font-weight: 600; color: ${BRAND.text}; }
  .close {
    padding: 0 0 0 8px;
    border: none;
    background: none;
    color: ${BRAND.faint};
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
  }
  .close:hover { color: ${BRAND.text}; }

  .query {
    padding: 0 16px 8px;
    font-size: 12px;
    font-style: italic;
    color: ${BRAND.faint};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .input-wrap { padding: 0 12px 8px; }

  .results {
    flex: 1;
    overflow-y: auto;
    min-height: 60px;
    max-height: 340px;
    padding: 4px 12px 12px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  ${SCROLLBAR_CSS(".results", "5px")}
  .message { padding: 16px; text-align: center; font-size: 12px; color: ${BRAND.faint}; }

  .result {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px;
    border: 1px solid transparent;
    border-radius: 6px;
    background-color: transparent;
    cursor: pointer;
    transition: background-color 0.15s;
  }
  .result:hover { background-color: ${BRAND.surface2}; border-color: ${BRAND.gold}; }
  .result img {
    flex-shrink: 0;
    width: 36px;
    height: 52px;
    border-radius: 4px;
    object-fit: cover;
  }
  .result-text { flex: 1; min-width: 0; overflow: hidden; }
  .result-title,
  .result-subtitle { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .result-title { font-size: 13px; font-weight: 600; color: ${BRAND.text}; }
  .result-subtitle { margin-top: 1px; font-size: 11px; color: ${BRAND.muted}; }
  .result-meta { margin-top: 2px; font-size: 10px; color: ${BRAND.faint}; }
`;

  /**
   * Toggle le popover ancré au-dessus du bouton cliqué
   */
  function togglePopover(anchorElement, animeName, onAnimeSelected) {
    if (popoverOpen) {
      destroyPopover();
      return;
    }
    createPopover(anchorElement, animeName, onAnimeSelected);
  }

  /**
   * Crée et affiche le popover ancré au-dessus des boutons
   */
  function createPopover(anchorElement, animeName, onAnimeSelected) {
    destroyPopover();

    popoverOpen = true;

    const { host, root } = createShadowHost("search-popover", SEARCH_POPOVER_CSS);
    popoverElement = host;

    const panel = el("div", "panel");
    root.appendChild(panel);

    // Flèche en bas du popover
    const arrow = el("div", "arrow");
    arrow.style.left = `${anchorElement.getBoundingClientRect().left - 12 + 25}px`;
    panel.appendChild(arrow);

    // Header
    const header = el("div", "header");
    const closeBtn = el("button", "close", "×");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Fermer");
    closeBtn.addEventListener("click", destroyPopover);
    header.append(el("div", "title", "Associer un anime"), closeBtn);

    // Info
    const info = el("div", "query", `«${NBSP}${animeName}${NBSP}»`);
    info.title = String(animeName);

    // Search input : il reste dans le DOM de la page, projeté dans la fiche par
    // un <slot>. Ainsi event.target vaut bien l'<input> pour les raccourcis
    // clavier (le site, player-companion.js) qui ignorent la frappe dans un champ ;
    // dans un Shadow DOM, ils verraient l'hôte et réagiraient à chaque lettre.
    const inputWrap = el("div", "input-wrap");
    const slot = document.createElement("slot");
    slot.name = "input";
    inputWrap.appendChild(slot);

    const input = el("input", "search-popover-input");
    input.slot = "input";
    input.type = "text";
    input.placeholder = "Rechercher sur AniList…";
    input.value = animeName;
    host.appendChild(input);

    // Results list
    const resultsList = el("div", "results");
    const loading = el("div", "message", "Recherche en cours…");
    resultsList.appendChild(loading);

    panel.append(header, info, inputWrap, resultsList);
    document.body.appendChild(host);

    // Fermer au clic en dehors
    setTimeout(() => {
      document.addEventListener("click", handleOutsideClick);
    }, 0);

    // Fermer sur Escape
    document.addEventListener("keydown", handleEscapeKey);

    // Debounced search
    let searchTimeout = null;
    input.addEventListener("input", () => {
      clearTimeout(searchTimeout);
      const query = input.value.trim();
      if (query.length < 2) {
        loading.textContent = "Tapez au moins 2 caractères…";
        resultsList.replaceChildren(loading);
        return;
      }
      loading.textContent = "Recherche en cours…";
      resultsList.replaceChildren(loading);

      searchTimeout = setTimeout(() => {
        searchAnilist(query, resultsList, loading, animeName, onAnimeSelected);
      }, 400);
    });

    input.focus();
    input.select();

    // Recherche initiale
    if (animeName && animeName.length >= 2) {
      searchTimeout = setTimeout(() => {
        searchAnilist(animeName, resultsList, loading, animeName, onAnimeSelected);
      }, 200);
    }
  }

  function handleOutsideClick(e) {
    if (popoverElement && !popoverElement.contains(e.target) && !e.target.closest('.custom-button-edit') && !e.target.closest('.edit-mode-badge')) {
      destroyPopover();
    }
  }

  function handleEscapeKey(e) {
    if (e.key === "Escape") {
      destroyPopover();
    }
  }

  /**
   * Détruit complètement le popover
   */
  function destroyPopover() {
    if (popoverElement) {
      popoverElement.remove();
      popoverElement = null;
    }
    popoverOpen = false;
    document.removeEventListener("click", handleOutsideClick);
    document.removeEventListener("keydown", handleEscapeKey);
  }

  // ─── Recherche AniList ──────────────────────────────────────────────────

  /**
   * Recherche sur l'API AniList et affiche les résultats
   */
  async function searchAnilist(query, resultsList, loading, animeName, onAnimeSelected) {
    const graphqlQuery = `
    query ($search: String) {
      Page(page: 1, perPage: 10) {
        media(search: $search, type: ANIME, sort: SEARCH_MATCH) {
          id
          idMal
          title {
            romaji
            english
            native
          }
          coverImage {
            medium
          }
          format
          episodes
          status
          seasonYear
          siteUrl
        }
      }
    }
  `;

    try {
      const response = await fetch("https://graphql.anilist.co", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ query: graphqlQuery, variables: { search: query } }),
      });

      const data = await response.json();
      const results = data?.data?.Page?.media || [];

      if (results.length === 0) {
        loading.textContent = "Aucun résultat trouvé";
        resultsList.replaceChildren(loading);
        return;
      }

      resultsList.replaceChildren(
        ...results.map((anime) => createResultItem(anime, animeName, onAnimeSelected)),
      );
    } catch (error) {
      console.error("Erreur recherche AniList:", error);
      loading.textContent = "Erreur lors de la recherche";
      resultsList.replaceChildren(loading);
    }
  }

  /**
   * Crée un élément de résultat de recherche
   */
  function createResultItem(anime, animeName, onAnimeSelected) {
    const item = el("div", "result");

    // Cover image
    const img = document.createElement("img");
    img.src = anime.coverImage?.medium || "";
    img.alt = anime.title?.romaji || "";

    // Info
    const infoDiv = el("div", "result-text");

    const title = anime.title?.romaji || anime.title?.english || "???";
    const titleEl = el("div", "result-title", title);
    titleEl.title = title;
    infoDiv.appendChild(titleEl);

    if (anime.title?.english && anime.title.english !== anime.title.romaji) {
      const subtitleEl = el("div", "result-subtitle", anime.title.english);
      subtitleEl.title = anime.title.english;
      infoDiv.appendChild(subtitleEl);
    }

    const metaParts = [];
    if (anime.format) metaParts.push(anime.format);
    if (anime.episodes) metaParts.push(`${anime.episodes} eps`);
    if (anime.seasonYear) metaParts.push(anime.seasonYear);
    infoDiv.appendChild(el("div", "result-meta", metaParts.join(" • ")));

    item.append(img, infoDiv);

    // Click handler
    item.addEventListener("click", (e) => {
      e.stopPropagation();
      const malUrl = anime.idMal ? `https://myanimelist.net/anime/${anime.idMal}` : null;
      onAnimeSelected({
        anilistId: anime.id,
        anilistUrl: anime.siteUrl,
        malUrl: malUrl,
        title: anime.title?.romaji || anime.title?.english || "",
        animeName: animeName,
      });
      destroyPopover();
    });

    return item;
  }

  // ─── Animation & Reset ──────────────────────────────────────────────────

  function injectCSSAnimation(animationCSS) {
    if (style && style.parentNode) style.parentNode.removeChild(style);
    style = ns.brand.createStyle(animationCSS);
    style.id = "anime-switcher-animation";

    document.head.appendChild(style);
  }

  // Source unique pour gérer l'animation CSS sur toutes les plateformes :
  // lit le storage, injecte le bon CSS, et réécoute les changements en live.
  let animationStorageListenerInstalled = false;
  function setupAnimationCSS() {
    chrome.storage.sync.get({ disableAnimeSwitcherAnimations: false }, items => {
      injectCSSAnimation(animationCSS(items.disableAnimeSwitcherAnimations));
    });
    if (animationStorageListenerInstalled) return;
    animationStorageListenerInstalled = true;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "sync") return;
      if (!changes.disableAnimeSwitcherAnimations) return;
      injectCSSAnimation(animationCSS(!!changes.disableAnimeSwitcherAnimations.newValue));
    });
  }

  const listAnimations = [
    `@keyframes buttonLinkAnimation {
      0% {
        transform: scale(1);
      }

      50% {
        transform: scale(1.1);
      }

      100% {
        transform: scale(1);
      }
    }`,
    `@keyframes buttonLinkAnimation {
      0% {
        animation-timing-function: ease-in;
        opacity: 0;
        transform: translateY(-45px);
      }

      16% {
        opacity: .4;
      }

      24% {
        opacity: 1;
      }

      40% {
        animation-timing-function: ease-in;
        transform: translateY(-24px);
      }

      65% {
        animation-timing-function: ease-in;
        transform: translateY(-12px);
      }

      82% {
        animation-timing-function: ease-in;
        transform: translateY(-6px);
      }

      93% {
        animation-timing-function: ease-in;
        transform: translateY(-4px);
      }

      25%,
      55%,
      75%,
      87% {
        animation-timing-function: ease-out;
        transform: translateY(0px);
      }

      100% {
        animation-timing-function: ease-out;
        opacity: 1;
        transform: translateY(0px);
      }
    }`,
    `@keyframes buttonLinkAnimation {
      0%,
      100% {
        transform: rotate(0deg);
        transform-origin: 50% 50%;
      }

      10% {
        transform: rotate(8deg);
      }

      20%,
      40%,
      60% {
        transform: rotate(-10deg);
      }

      30%,
      50%,
      70% {
        transform: rotate(10deg);
      }

      80% {
        transform: rotate(-8deg);
      }

      90% {
        transform: rotate(8deg);
      }
    }`,
  ];

  const animationCSS = (disable = false) => {
    if (disable) {
      return `
    .custom-button {
      animation: none !important;
    }
    .custom-button-edit {
      animation: none !important;
    }
`;
    }
    return listAnimations[Math.floor(Math.random() * listAnimations.length)] + `
    .custom-button {
      animation: buttonLinkAnimation 2s ease infinite;
    }
    .custom-button:hover {
      animation: none;
    }
    .custom-button-edit {
      animation: none !important;
    }
`;
  };

  // ─── Bouton « Marquer l'épisode comme vu » ──────────────────────────────
  //
  // Quatrième bouton de la rangée. Au clic, une fiche montre ce qui va être
  // écrit (couverture et titre de la fiche visée, numéro d'épisode retenu,
  // progression de chaque compte) ; rien n'est écrit avant « Marquer comme vu ».

  let progressButtonElement = null;
  let progressPanelElement = null;

  const LIST_STATUS = {
    CURRENT: "En cours", PLANNING: "À voir", COMPLETED: "Terminé", DROPPED: "Abandonné", PAUSED: "En pause", REPEATING: "Revisionnage",
    watching: "En cours", plan_to_watch: "À voir", completed: "Terminé", dropped: "Abandonné", on_hold: "En pause",
  };
  const SERVICE_LABEL = { anilist: "AniList", mal: "MyAnimeList" };

  // Repart de la feuille de la fiche d'information (panneau, fermeture, boutons d'action).
  const PROGRESS_PANEL_CSS = INFO_POPOVER_CSS + `
  .panel { width: 380px; max-width: calc(100vw - 24px); max-height: calc(100vh - 100px); --accent: ${BRAND.gold}; }
  .head { display: flex; gap: 12px; padding: 16px 44px 0 16px; }
  .head .cover { width: 64px; height: 92px; border-width: 1px; }
  .head-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
  .head .title { text-shadow: none; }
  .head .subtitle { white-space: normal; }
  .head .close { background-color: ${BRAND.surface2}; }
  .episode { font-size: 13px; font-weight: 600; color: ${BRAND.gold}; }
  .note {
    padding: 8px 10px;
    border-radius: 7px;
    background-color: color-mix(in srgb, ${BRAND.info} 12%, transparent);
    color: ${BRAND.textSoft};
    font-size: 12px;
    line-height: 1.45;
  }
  .note.warn { background-color: color-mix(in srgb, ${BRAND.danger} 14%, transparent); }
  .accounts { display: flex; flex-direction: column; gap: 8px; }
  .account { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: 7px; background-color: rgba(255, 255, 255, 0.05); }
  .account-name, .account-date { font-size: 11px; color: ${BRAND.muted}; overflow-wrap: anywhere; }
  .account-state { font-size: 13px; font-weight: 600; color: ${BRAND.text}; }
  .account-state.ok { color: ${BRAND.ok}; }
  .account-state.err { color: ${BRAND.danger}; }
  .account .note { margin-top: 4px; }
  .action { border: none; cursor: pointer; font-family: inherit; }
  .action.primary { background-color: ${BRAND.gold}; color: ${BRAND.onGold}; }
  .action.primary:hover { background-color: ${BRAND.goldHover}; }
  .action.primary:disabled { opacity: 0.5; cursor: default; }
  .action.secondary { background-color: ${BRAND.surface2}; color: ${BRAND.text}; }
  .action.secondary:hover { background-color: ${BRAND.surface3}; }
  .loading { padding: 18px 16px; font-size: 13px; color: ${BRAND.muted}; }
`;

  function listStatusLabel(status) {
    return LIST_STATUS[status] || status || "";
  }

  /**
   * « 0 → 3, passe en « En cours » », « déjà à 3 », un revisionnage lancé ou
   * terminé, ou l'erreur du compte. MyAnimeList garde « completed » pendant un
   * revisionnage : c'est `rewatching` qui le signale.
   */
  function describeAccountChange(state, done) {
    if (state.error) return { text: state.error, tone: "err" };
    const statusLabel = state.rewatching ? LIST_STATUS.REPEATING : listStatusLabel(state.status);
    if (!state.change) return { text: `Déjà à ${state.to}${statusLabel ? ` (${statusLabel})` : ""}`, tone: "" };
    const mark = done ? " ✓" : "";
    const tone = done ? "ok" : "";
    if (state.rewatchStart) return { text: `Revisionnage lancé, épisode ${state.to}${mark}`, tone };
    if (state.rewatchEnd || state.rewatchCount) {
      const count = state.rewatchCount ? ` (n°${NBSP}${state.rewatchCount})` : "";
      return { text: `${state.from} → ${state.to}, revisionnage terminé${count}${mark}`, tone };
    }
    const status = state.nextStatus || state.status;
    const statusText = status && status !== state.status ? `, passe en «${NBSP}${listStatusLabel(status)}${NBSP}»` : "";
    return { text: `${state.from} → ${state.to}${statusText}${mark}`, tone };
  }

  /**
   * Dates de visionnage posées par un marquage (`startDate`, `finishDate`, en
   * AAAA-MM-JJ), en une ligne : « Date de début : 4 décembre 2026 », ou null.
   * Les deux, quand il y en a deux, sont la date du jour.
   */
  function describeListDates(state) {
    if (!state || state.error) return null;
    const iso = state.startDate || state.finishDate;
    if (!iso) return null;
    const [year, month, day] = iso.split("-").map(Number);
    const date = new Date(year, month - 1, day).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
    let label = "Date de début";
    if (state.startDate && state.finishDate) label = "Dates de début et de fin";
    else if (state.finishDate) label = "Date de fin";
    return `${label}${NBSP}: ${date}`;
  }

  function destroyProgressPanel() {
    progressPanelElement?.remove();
    progressPanelElement = null;
    document.removeEventListener("click", handleProgressOutsideClick);
    document.removeEventListener("keydown", handleProgressEscapeKey);
  }

  function handleProgressOutsideClick(e) {
    if (progressPanelElement && !progressPanelElement.contains(e.target) && !e.target.closest(".custom-button-progress")) {
      destroyProgressPanel();
    }
  }

  function handleProgressEscapeKey(e) {
    if (e.key === "Escape") destroyProgressPanel();
  }

  /**
   * Remplit la fiche : en-tête de la fiche visée, numéro, comptes, actions.
   * `result` (après écriture) remplace les états prévus par les états écrits.
   */
  function renderProgressPanel(root, plan, { onConfirm, result }) {
    const panel = root.querySelector(".panel");
    panel.replaceChildren();

    const close = el("button", "close");
    close.type = "button";
    close.setAttribute("aria-label", "Fermer");
    close.appendChild(icon("close"));
    close.addEventListener("click", destroyProgressPanel);

    const media = plan.media;
    if (media) {
      panel.style.setProperty("--accent", safeColor(media.color, BRAND.gold));
      const head = el("div", "head");
      if (media.cover) {
        const cover = el("img", "cover");
        cover.src = media.cover;
        cover.alt = "";
        head.appendChild(cover);
      }
      const headText = el("div", "head-text");
      const title = el("div", "title", media.title);
      title.title = media.title;
      headText.appendChild(title);
      const details = [media.format, media.seasonYear, media.episodes ? `${media.episodes}${NBSP}épisodes` : null].filter(Boolean).join(" · ");
      if (media.titleEnglish && media.titleEnglish !== media.title) headText.appendChild(el("div", "subtitle", media.titleEnglish));
      if (details) headText.appendChild(el("div", "subtitle", details));
      if (plan.episode) headText.appendChild(el("div", "episode", `Épisode ${plan.episode}${media.episodes ? ` sur ${media.episodes}` : ""}`));
      head.appendChild(headText);
      head.appendChild(close);
      panel.appendChild(head);
    } else {
      panel.appendChild(close);
    }

    const body = el("div", "body");
    if (plan.error) {
      body.appendChild(el("div", "note warn", plan.error));
    } else {
      if (plan.numbering?.note) body.appendChild(el("div", "note", plan.numbering.note));
      if (!result && Object.values(plan.services || {}).some((s) => s.rewatchStart && !s.error)) {
        body.appendChild(el("div", "note", `Anime déjà terminé${NBSP}: le marquer lance un revisionnage, la progression repart à l’épisode ${plan.episode}.`));
      }

      const accounts = el("div", "accounts");
      for (const service of ["anilist", "mal"]) {
        const planned = plan.services?.[service];
        if (!planned) continue;
        const written = result?.results?.[service];
        const state = written ? { ...planned, ...written } : planned;
        const { text, tone } = describeAccountChange(state, Boolean(written?.change));
        const account = el("div", "account");
        account.appendChild(el("div", "account-name", planned.user ? `${SERVICE_LABEL[service]} · ${planned.user}` : SERVICE_LABEL[service]));
        account.appendChild(el("div", tone ? `account-state ${tone}` : "account-state", text));
        const dates = describeListDates(state);
        if (dates) account.appendChild(el("div", "account-date", dates));
        if (planned.note) account.appendChild(el("div", "note", planned.note));
        accounts.appendChild(account);
      }
      body.appendChild(accounts);
    }

    const actions = el("div", "actions");
    if (media?.siteUrl) {
      const view = el("button", "action secondary", "Voir la fiche");
      view.type = "button";
      view.addEventListener("click", () => openLinkInNewTab(media.siteUrl));
      actions.appendChild(view);
    }
    if (!plan.error && !result) {
      const hasChange = Object.values(plan.services || {}).some((s) => s.change && !s.error);
      const confirm = el("button", "action primary", hasChange ? "Marquer comme vu" : "Déjà à jour");
      confirm.type = "button";
      confirm.disabled = !hasChange;
      confirm.addEventListener("click", async () => {
        confirm.disabled = true;
        confirm.textContent = "Enregistrement…";
        await onConfirm();
      });
      actions.appendChild(confirm);
    }
    body.appendChild(actions);
    panel.appendChild(body);
  }

  /**
   * Pose le bouton. `load()` rend le plan (voir planEpisode de list-sync.js),
   * `apply()` l'écrit et rend { results } ou { error }.
   */
  function addProgressButton({ episode, load, apply }) {
    progressButtonElement?.remove();
    ensurePageStyle();

    const button = el("div", "custom-button-progress sidhm-btn sidhm-btn--ink sidhm-slot-4");
    button.title = `Marquer l’épisode ${episode} comme vu`;
    button.setAttribute("role", "button");
    button.setAttribute("aria-label", button.title);
    button.appendChild(icon("check"));
    const badge = el("div", "sidhm-badge sidhm-badge--count", episode);
    button.appendChild(badge);

    button.addEventListener("click", async (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (progressPanelElement) {
        destroyProgressPanel();
        return;
      }
      destroyInfoPopover();

      const { host, root } = createShadowHost("progress-panel", PROGRESS_PANEL_CSS);
      const panel = el("div", "panel");
      panel.appendChild(el("div", "loading", "Vérification de la fiche et des listes…"));
      root.appendChild(panel);
      document.body.appendChild(host);
      progressPanelElement = host;
      setTimeout(() => document.addEventListener("click", handleProgressOutsideClick), 0);
      document.addEventListener("keydown", handleProgressEscapeKey);

      const plan = await load().catch((error) => ({ error: error.message || String(error) }));
      if (progressPanelElement !== host) return;
      const onConfirm = async () => {
        const result = await apply().catch((error) => ({ error: error.message || String(error) }));
        if (progressPanelElement !== host) return;
        if (result?.error) renderProgressPanel(root, { ...plan, error: result.error }, { onConfirm });
        else {
          renderProgressPanel(root, result, { onConfirm, result });
          button.classList.add("is-done");
        }
      };
      renderProgressPanel(root, plan || { error: "Pas de réponse du service worker" }, { onConfirm });
    });

    document.body.appendChild(button);
    progressButtonElement = button;
    return button;
  }

  function removeProgressButton() {
    destroyProgressPanel();
    progressButtonElement?.remove();
    progressButtonElement = null;
  }

  function resetButton() {
    // Safety net : nettoyer aussi par sélecteur CSS au cas où les références module
    // seraient perdues (ex: script injecté 2 fois, Promise orpheline qui a créé
    // un bouton après qu'on ait remis les refs à null)
    document.querySelectorAll('.custom-button').forEach(el => el.remove());
    document.querySelectorAll('.custom-button-info').forEach(el => el.remove());

    if (linkElement) {
      linkElement.remove();
      linkElement = null;
    }

    if (secondLinkElement) {
      secondLinkElement.remove();
      secondLinkElement = null;
    }

    if (infoButtonElement) {
      infoButtonElement.remove();
      infoButtonElement = null;
    }
    destroyInfoPopover();
    removeProgressButton();

    if (style) {
      style.remove();
    }

    removeEditButtons();

    setupAnimationCSS();
  }

  ns.utils = { openLinkInNewTab, addCustomButton, addEditButtons, removeEditButtons, addExitEditButton, addInfoButton, addProgressButton, removeProgressButton, describeListDates, enableEditModeOnButtons, disableEditMode, injectCSSAnimation, setupAnimationCSS, animationCSS, resetButton };
})();
