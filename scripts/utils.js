// Les éléments posés sur les sites reprennent les couleurs de scripts/brand.js
// (encre et or) ; seuls les boutons MyAnimeList et AniList gardent les leurs.

(() => {
  const ns = (globalThis.SorryIDHMoney ??= {});
  // Déjà chargé dans cette page (script injecté deux fois) : on garde le premier.
  if (ns.utils) return;

  let linkElement = null;
  let secondLinkElement = null;
  let infoButtonElement = null;
  let infoPopoverElement = null;
  let infoPopoverOpen = false;
  let style = null;
  let popoverElement = null;
  let popoverOpen = false;
  let popoverAnchorSite = null;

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

    const element = document.createElement("a");
    element.classList.add("custom-button");
    element.href = link;
    element.target = openInNewTab ? "_blank" : "_self";

    const baseColor = site === "anilist" ? "#19212d" : "#2e51a2";
    const hoverColor = site === "anilist" ? "#2c3a4f" : "#4169cc";

    Object.assign(element.style, {
      backgroundColor: baseColor,
      color: "#ffffff",
      width: "50px",
      height: "50px",
      borderRadius: "12px",
      fontSize: "14px",
      border: "none",
      cursor: "pointer",
      position: "fixed",
      bottom: "20px",
      left: "20px",
      boxShadow: "0 4px 14px rgba(0, 0, 0, 0.28), 0 1px 3px rgba(0, 0, 0, 0.2)",
      overflow: "hidden",
      transition: 'background-color 0.2s',
      zIndex: '99999',
      ...styles,
    });

    element.addEventListener('mouseenter', () => {
      element.style.backgroundColor = hoverColor;
    });

    element.addEventListener('mouseleave', () => {
      element.style.backgroundColor = baseColor;
    });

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
      element.innerHTML = `<img src="https://myanimelist.net/img/common/pwa/launcher-icon-3x.png" style="width:100%;height:100%;" alt='MyAnimeList Logo' />`;
      linkElement = element;
    } else if (site === "anilist") {
      element.innerHTML = `<img src="https://anilist.co/img/icons/icon.svg" style="width:100%;height:100%;" alt="AniList Logo" />`;
      secondLinkElement = element;
    }

    return element;
  }

  /**
   * Crée les deux boutons en mode édition (non animés, avec badge)
   * Au clic, ouvre le popover de recherche AniList
   */
  function addEditButtons(animeName, onAnimeSelected) {
    const buttons = [];

    const sites = [
      { site: "myanimelist", baseColor: "#2e51a2", hoverColor: "#4169cc", left: "20px", imgSrc: "https://myanimelist.net/img/common/pwa/launcher-icon-3x.png", alt: "MyAnimeList Logo" },
      { site: "anilist", baseColor: "#19212d", hoverColor: "#2c3a4f", left: `${20 * 2 + 50}px`, imgSrc: "https://anilist.co/img/icons/icon.svg", alt: "AniList Logo" },
    ];

    for (const { site, baseColor, hoverColor, left, imgSrc, alt } of sites) {
      const element = document.createElement("div");
      element.classList.add("custom-button-edit");
      element.setAttribute("data-site", site);

      Object.assign(element.style, {
        backgroundColor: baseColor,
        color: "#ffffff",
        width: "50px",
        height: "50px",
        borderRadius: "12px",
        fontSize: "14px",
        border: "none",
        cursor: "pointer",
        position: "fixed",
        bottom: "20px",
        left: left,
        boxShadow: "0 4px 14px rgba(0, 0, 0, 0.28), 0 1px 3px rgba(0, 0, 0, 0.2)",
        overflow: "visible",
        transition: 'background-color 0.2s',
        zIndex: '99999',
        opacity: '0.7',
      });
      element.style.setProperty('animation', 'none', 'important');

      element.innerHTML = `<img src="${imgSrc}" style="width:100%;height:100%;border-radius:8px;" alt="${alt}" />`;

      // Badge d'édition en haut à droite
      const badge = document.createElement("div");
      Object.assign(badge.style, {
        position: "absolute",
        top: "-5px",
        right: "-5px",
        width: "18px",
        height: "18px",
        borderRadius: "50%",
        backgroundColor: "#ffc233",
        border: "2px solid #17131f",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: "10px",
        color: "#17131f",
        fontWeight: "bold",
        boxShadow: "0 1px 3px rgba(0,0,0,0.3)",
      });
      badge.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`;
      element.appendChild(badge);

      element.addEventListener('mouseenter', () => {
        element.style.backgroundColor = hoverColor;
        element.style.opacity = '1';
      });

      element.addEventListener('mouseleave', () => {
        element.style.backgroundColor = baseColor;
        element.style.opacity = '0.7';
      });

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

    const btn = document.createElement("div");
    btn.classList.add("custom-button-exit-edit");

    Object.assign(btn.style, {
      width: "50px",
      height: "50px",
      borderRadius: "12px",
      border: "none",
      cursor: "pointer",
      position: "fixed",
      bottom: "20px",
      left: `${20 * 3 + 50 * 2}px`,
      boxShadow: "0 4px 14px rgba(0, 0, 0, 0.28), 0 1px 3px rgba(0, 0, 0, 0.2)",
      overflow: "hidden",
      transition: 'background-color 0.2s',
      zIndex: '99999',
      backgroundColor: "#17131f",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      animation: "none",
    });

    btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#f5f1e8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;

    btn.addEventListener("mouseenter", () => {
      btn.style.backgroundColor = "#2e2938";
    });

    btn.addEventListener("mouseleave", () => {
      btn.style.backgroundColor = "#17131f";
    });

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

    const element = document.createElement("div");
    element.classList.add("custom-button-info");

    Object.assign(element.style, {
      width: "50px",
      height: "50px",
      borderRadius: "12px",
      border: "none",
      cursor: "pointer",
      position: "fixed",
      bottom: "20px",
      left: `${20 * 3 + 50 * 2}px`,
      boxShadow: "0 4px 14px rgba(0, 0, 0, 0.28), 0 1px 3px rgba(0, 0, 0, 0.2)",
      overflow: "hidden",
      transition: "background-color 0.2s, transform 0.2s",
      zIndex: "99999",
      background: "#17131f",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      animation: "none",
    });

    element.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#ffc233" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="10"/>
      <line x1="12" y1="16" x2="12" y2="12"/>
      <line x1="12" y1="8" x2="12.01" y2="8"/>
    </svg>
  `;

    element.addEventListener("mouseenter", () => {
      element.style.transform = "scale(1.05)";
    });
    element.addEventListener("mouseleave", () => {
      element.style.transform = "scale(1)";
    });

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
    switch (status) {
      case "RELEASING": return "En cours";
      case "FINISHED": return "Terminé";
      case "NOT_YET_RELEASED": return "À venir";
      case "CANCELLED": return "Annulé";
      case "HIATUS": return "En pause";
      default: return status || "?";
    }
  }

  function statusColor(status) {
    switch (status) {
      case "RELEASING": return "#4fd18b";
      case "FINISHED": return "#8ab0ff";
      case "NOT_YET_RELEASED": return "#ffc233";
      case "CANCELLED": return "#ff7a85";
      case "HIATUS": return "#ff9f5a";
      default: return "#8c8597";
    }
  }

  /**
   * Crée et affiche la fiche AniList ancrée au-dessus du bouton info
   */
  function createInfoPopover(anchorElement, animeData) {
    destroyInfoPopover();
    infoPopoverOpen = true;

    // ─── Container ───
    infoPopoverElement = document.createElement("div");
    infoPopoverElement.classList.add("info-popover");
    Object.assign(infoPopoverElement.style, {
      position: "fixed",
      bottom: "80px",
      left: "12px",
      width: "420px",
      maxHeight: "560px",
      backgroundColor: "#1a1720",
      borderRadius: "14px",
      boxShadow: "0 12px 40px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.05)",
      display: "flex",
      flexDirection: "column",
      zIndex: "999999",
      color: "#f5f1e8",
      fontFamily: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
      overflow: "hidden",
      animation: "infoPopoverIn 0.18s ease-out",
    });

    // Flèche en bas
    const arrow = document.createElement("div");
    const anchorRect = anchorElement.getBoundingClientRect();
    Object.assign(arrow.style, {
      position: "absolute",
      bottom: "-7px",
      left: `${anchorRect.left - 12 + 22}px`,
      width: "14px",
      height: "14px",
      backgroundColor: "#1a1720",
      transform: "rotate(45deg)",
      boxShadow: "3px 3px 6px rgba(0,0,0,0.25)",
      zIndex: "-1",
    });
    infoPopoverElement.appendChild(arrow);

    const accent = animeData.coverImage?.color || "#ffc233";

    // ─── Bannière + cover ───
    // Si pas de bannière, on réutilise la cover en mode crop
    const bannerSrc = animeData.bannerImage
      || animeData.coverImage?.extraLarge
      || animeData.coverImage?.large
      || null;

    const bannerWrap = document.createElement("div");
    Object.assign(bannerWrap.style, {
      position: "relative",
      width: "100%",
      height: "120px",
      backgroundColor: "#231f2b",
      backgroundImage: bannerSrc ? `url("${bannerSrc}")` : "none",
      backgroundSize: "cover",
      backgroundPosition: animeData.bannerImage ? "center" : "center 20%",
      flexShrink: "0",
    });

    // Dégradé sur la bannière
    const bannerOverlay = document.createElement("div");
    Object.assign(bannerOverlay.style, {
      position: "absolute",
      inset: "0",
      background: `linear-gradient(180deg, rgba(26,23,32,0.35) 0%, rgba(26,23,32,0.72) 60%, #1a1720 100%)`,
    });
    bannerWrap.appendChild(bannerOverlay);

    // Bouton close en haut à droite
    const closeBtn = document.createElement("button");
    closeBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
    Object.assign(closeBtn.style, {
      position: "absolute",
      top: "8px",
      right: "8px",
      width: "26px",
      height: "26px",
      borderRadius: "50%",
      border: "none",
      backgroundColor: "rgba(0,0,0,0.55)",
      cursor: "pointer",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: "0",
      transition: "background-color 0.15s",
      zIndex: "2",
    });
    closeBtn.addEventListener("mouseenter", () => closeBtn.style.backgroundColor = "rgba(0,0,0,0.8)");
    closeBtn.addEventListener("mouseleave", () => closeBtn.style.backgroundColor = "rgba(0,0,0,0.55)");
    closeBtn.addEventListener("click", destroyInfoPopover);
    bannerWrap.appendChild(closeBtn);

    infoPopoverElement.appendChild(bannerWrap);

    // ─── Section header (cover + titre) ───
    const headerWrap = document.createElement("div");
    Object.assign(headerWrap.style, {
      display: "flex",
      gap: "12px",
      padding: "0 16px",
      marginTop: "-50px",
      position: "relative",
      zIndex: "1",
      flexShrink: "0",
    });

    const cover = document.createElement("img");
    cover.src = animeData.coverImage?.extraLarge || animeData.coverImage?.large || "";
    cover.alt = animeData.title?.romaji || "";
    Object.assign(cover.style, {
      width: "78px",
      height: "112px",
      borderRadius: "8px",
      objectFit: "cover",
      flexShrink: "0",
      boxShadow: "0 6px 18px rgba(0,0,0,0.5)",
      border: `2px solid ${accent}`,
    });
    headerWrap.appendChild(cover);

    const titleBlock = document.createElement("div");
    Object.assign(titleBlock.style, {
      flex: "1",
      minWidth: "0",
      paddingTop: "52px",
    });

    const titleEl = document.createElement("div");
    titleEl.textContent = animeData.title?.romaji || animeData.title?.english || "Sans titre";
    Object.assign(titleEl.style, {
      fontSize: "16px",
      fontWeight: "700",
      color: "#fff",
      lineHeight: "1.25",
      textShadow: "0 2px 6px rgba(0,0,0,0.7)",
      overflow: "hidden",
      display: "-webkit-box",
      WebkitLineClamp: "2",
      WebkitBoxOrient: "vertical",
    });
    titleBlock.appendChild(titleEl);

    if (animeData.title?.english && animeData.title.english !== animeData.title.romaji) {
      const subTitle = document.createElement("div");
      subTitle.textContent = animeData.title.english;
      Object.assign(subTitle.style, {
        fontSize: "11px",
        color: "#a9a2b4",
        marginTop: "3px",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      });
      titleBlock.appendChild(subTitle);
    }

    headerWrap.appendChild(titleBlock);
    infoPopoverElement.appendChild(headerWrap);

    // ─── Body scrollable ───
    const body = document.createElement("div");
    body.classList.add("info-popover-body");
    Object.assign(body.style, {
      flex: "1",
      overflowY: "auto",
      padding: "12px 16px 14px",
      display: "flex",
      flexDirection: "column",
      gap: "12px",
    });

    // ─── Bandeau meta (format / épisodes / année / score) ───
    const metaRow = document.createElement("div");
    Object.assign(metaRow.style, {
      display: "flex",
      flexWrap: "wrap",
      gap: "6px",
      marginTop: "4px",
    });

    const metaChip = (label, value, bg = "rgba(255,255,255,0.06)", color = "#f5f1e8") => {
      const chip = document.createElement("div");
      chip.innerHTML = `<span style="opacity:0.6;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;margin-right:4px;">${label}</span><span style="font-weight:600;">${value}</span>`;
      Object.assign(chip.style, {
        padding: "5px 9px",
        borderRadius: "6px",
        backgroundColor: bg,
        color,
        fontSize: "12px",
        display: "flex",
        alignItems: "center",
      });
      return chip;
    };

    if (animeData.format) metaRow.appendChild(metaChip("Type", animeData.format));
    if (animeData.episodes) metaRow.appendChild(metaChip("Eps", animeData.episodes));
    if (animeData.duration) metaRow.appendChild(metaChip("Durée", `${animeData.duration} min`));
    if (animeData.seasonYear) metaRow.appendChild(metaChip("Année", animeData.seasonYear));

    const score = animeData.averageScore || animeData.meanScore;
    if (score) {
      const scoreChip = metaChip("Score", `${score}%`, "rgba(255,194,51,0.16)", "#ffc233");
      metaRow.appendChild(scoreChip);
    }

    // Statut
    if (animeData.status) {
      const sColor = statusColor(animeData.status);
      const statusChip = document.createElement("div");
      statusChip.innerHTML = `<span style="width:7px;height:7px;border-radius:50%;background:${sColor};margin-right:6px;display:inline-block;${animeData.status === "RELEASING" ? "box-shadow:0 0 6px " + sColor + ";animation:infoPulse 1.6s ease-in-out infinite;" : ""}"></span>${formatStatus(animeData.status)}`;
      Object.assign(statusChip.style, {
        padding: "5px 9px",
        borderRadius: "6px",
        backgroundColor: `${sColor}22`,
        color: sColor,
        fontSize: "12px",
        fontWeight: "600",
        display: "flex",
        alignItems: "center",
      });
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
        const nextBox = document.createElement("div");
        Object.assign(nextBox.style, {
          display: "flex",
          alignItems: "center",
          gap: "10px",
          padding: "10px 12px",
          borderRadius: "8px",
          background: `linear-gradient(135deg, ${accent}22 0%, ${accent}10 100%)`,
          border: `1px solid ${accent}44`,
        });
        nextBox.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${accent}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        <div style="flex:1;min-width:0;">
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.6px;color:#a9a2b4;">Épisode ${next.episode}</div>
          <div style="font-size:13px;font-weight:600;color:#fff;margin-top:2px;">dans ${timeLeft}</div>
        </div>
      `;
        body.appendChild(nextBox);
      }
    }

    // ─── Genres ───
    if (animeData.genres && animeData.genres.length) {
      const genresWrap = document.createElement("div");
      Object.assign(genresWrap.style, { display: "flex", flexWrap: "wrap", gap: "5px" });
      for (const g of animeData.genres) {
        const tag = document.createElement("span");
        tag.textContent = g;
        Object.assign(tag.style, {
          padding: "3px 8px",
          borderRadius: "999px",
          backgroundColor: `${accent}22`,
          color: accent,
          fontSize: "11px",
          fontWeight: "600",
          border: `1px solid ${accent}44`,
        });
        genresWrap.appendChild(tag);
      }
      body.appendChild(genresWrap);
    }

    // ─── Studio(s) ───
    const studios = animeData.studios?.nodes || [];
    if (studios.length) {
      const studioEl = document.createElement("div");
      studioEl.innerHTML = `<span style="opacity:0.55;font-size:10px;text-transform:uppercase;letter-spacing:0.6px;margin-right:6px;">Studio</span><span style="font-size:12px;color:#f5f1e8;font-weight:500;">${studios.map((s) => s.name).join(", ")}</span>`;
      body.appendChild(studioEl);
    }

    // ─── Description ───
    if (animeData.description) {
      const desc = document.createElement("div");
      const cleanDesc = animeData.description.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").trim();
      Object.assign(desc.style, {
        fontSize: "12px",
        lineHeight: "1.55",
        color: "#d9d3e2",
        whiteSpace: "pre-wrap",
        overflow: "hidden",
        display: "-webkit-box",
        WebkitLineClamp: "5",
        WebkitBoxOrient: "vertical",
        cursor: "pointer",
        transition: "all 0.2s",
      });
      desc.textContent = cleanDesc;

      let expanded = false;
      desc.addEventListener("click", () => {
        expanded = !expanded;
        desc.style.webkitLineClamp = expanded ? "unset" : "5";
        desc.style.display = expanded ? "block" : "-webkit-box";
      });
      body.appendChild(desc);
    }

    // ─── Boutons d'action ───
    const actions = document.createElement("div");
    Object.assign(actions.style, {
      display: "flex",
      gap: "8px",
      marginTop: "4px",
    });

    const makeAction = (label, href, bg, hoverBg) => {
      const a = document.createElement("a");
      a.href = href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = label;
      Object.assign(a.style, {
        flex: "1",
        textAlign: "center",
        padding: "9px 10px",
        borderRadius: "7px",
        backgroundColor: bg,
        color: "#fff",
        fontSize: "12px",
        fontWeight: "600",
        textDecoration: "none",
        transition: "background-color 0.15s",
      });
      a.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openLinkInNewTab(href);
      });
      a.addEventListener("mouseenter", () => a.style.backgroundColor = hoverBg);
      a.addEventListener("mouseleave", () => a.style.backgroundColor = bg);
      return a;
    };

    const aniHref = animeData.siteUrl || animeData.anilistUrl;
    const malHref = animeData.siteMalUrl || animeData.malUrl;
    if (aniHref) actions.appendChild(makeAction("Voir sur AniList", aniHref, "#19212d", "#2c3a4f"));
    if (malHref) actions.appendChild(makeAction("Voir sur MAL", malHref, "#2e51a2", "#4169cc"));
    if (actions.children.length) body.appendChild(actions);

    // ─── Scrollbar + animations ───
    const sStyle = document.createElement("style");
    sStyle.textContent = `
    .info-popover-body::-webkit-scrollbar { width: 6px; }
    .info-popover-body::-webkit-scrollbar-track { background: transparent; }
    .info-popover-body::-webkit-scrollbar-thumb { background: #3d3749; border-radius: 3px; }
    .info-popover-body::-webkit-scrollbar-thumb:hover { background: #4d465a; }
    @keyframes infoPopoverIn {
      from { opacity: 0; transform: translateY(8px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes infoPulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.4; }
    }
  `;
    infoPopoverElement.appendChild(sStyle);

    infoPopoverElement.appendChild(body);
    document.body.appendChild(infoPopoverElement);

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

    const buttons = document.querySelectorAll('.custom-button');
    buttons.forEach(btn => {
      // Cloner pour supprimer les anciens listeners
      const newBtn = btn.cloneNode(true);
      btn.parentNode.replaceChild(newBtn, btn);

      // Retirer la classe animée, passer en classe édition
      newBtn.classList.remove("custom-button");
      newBtn.classList.add("custom-button-edit");
      newBtn.style.setProperty('animation', 'none', 'important');
      newBtn.style.overflow = "visible";

      // Ajouter le badge d'édition
      const badge = document.createElement("div");
      badge.classList.add("edit-mode-badge");
      Object.assign(badge.style, {
        position: "absolute",
        top: "-5px",
        right: "-5px",
        width: "18px",
        height: "18px",
        borderRadius: "50%",
        backgroundColor: "#ffc233",
        border: "2px solid #17131f",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: "10px",
        color: "#17131f",
        fontWeight: "bold",
        boxShadow: "0 1px 3px rgba(0,0,0,0.3)",
        zIndex: "100000",
      });
      badge.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`;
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

    // Container du popover
    popoverElement = document.createElement("div");
    popoverElement.classList.add("search-popover");
    Object.assign(popoverElement.style, {
      position: "fixed",
      bottom: "80px",
      left: "12px",
      width: "380px",
      maxHeight: "480px",
      backgroundColor: "#1a1720",
      borderRadius: "12px",
      boxShadow: "0 8px 32px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,255,255,0.05)",
      display: "flex",
      flexDirection: "column",
      zIndex: "999999",
      color: "#f5f1e8",
      fontFamily: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
      overflow: "hidden",
    });

    // Flèche en bas du popover
    const arrow = document.createElement("div");
    Object.assign(arrow.style, {
      position: "absolute",
      bottom: "-8px",
      left: `${anchorElement.getBoundingClientRect().left - 12 + 25}px`,
      width: "16px",
      height: "16px",
      backgroundColor: "#1a1720",
      transform: "rotate(45deg)",
      boxShadow: "4px 4px 8px rgba(0,0,0,0.2)",
      zIndex: "-1",
    });
    popoverElement.appendChild(arrow);

    // Header
    const header = document.createElement("div");
    Object.assign(header.style, {
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      padding: "12px 16px 8px",
      borderBottom: "1px solid rgba(255,255,255,0.06)",
    });

    const title = document.createElement("div");
    title.textContent = "Associer un anime";
    Object.assign(title.style, { fontSize: "14px", fontWeight: "600", color: "#f5f1e8" });

    const closeBtn = document.createElement("button");
    closeBtn.textContent = "\u00d7";
    Object.assign(closeBtn.style, {
      background: "none", border: "none", color: "#8c8597", fontSize: "18px",
      cursor: "pointer", padding: "0 0 0 8px", lineHeight: "1",
    });
    closeBtn.addEventListener("click", destroyPopover);
    closeBtn.addEventListener("mouseenter", () => closeBtn.style.color = "#f5f1e8");
    closeBtn.addEventListener("mouseleave", () => closeBtn.style.color = "#8c8597");

    header.appendChild(title);
    header.appendChild(closeBtn);

    // Info
    const info = document.createElement("div");
    info.textContent = `"${animeName}"`;
    Object.assign(info.style, {
      padding: "0 16px 8px",
      fontSize: "12px",
      color: "#8c8597",
      fontStyle: "italic",
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis",
    });

    // Search input
    const inputWrap = document.createElement("div");
    Object.assign(inputWrap.style, { padding: "0 12px 8px" });

    const input = document.createElement("input");
    input.classList.add("search-popover-input");
    input.type = "text";
    input.placeholder = "Rechercher sur AniList...";
    input.value = animeName;
    Object.assign(input.style, {
      width: "100%",
      padding: "8px 12px",
      border: "1px solid #3d3749",
      borderRadius: "6px",
      backgroundColor: "#231f2b",
      color: "#f5f1e8",
      fontSize: "13px",
      outline: "none",
      boxSizing: "border-box",
      transition: "border-color 0.2s",
    });
    input.addEventListener("focus", () => input.style.borderColor = "#ffc233");
    input.addEventListener("blur", () => input.style.borderColor = "#3d3749");
    inputWrap.appendChild(input);

    // Results list
    const resultsList = document.createElement("div");
    resultsList.classList.add("search-popover-results");
    Object.assign(resultsList.style, {
      flex: "1",
      overflowY: "auto",
      padding: "4px 12px 12px",
      display: "flex",
      flexDirection: "column",
      gap: "6px",
      minHeight: "60px",
      maxHeight: "340px",
    });

    // Scrollbar styling
    const scrollStyle = document.createElement("style");
    scrollStyle.textContent = `
    .search-popover-results::-webkit-scrollbar { width: 5px; }
    .search-popover-results::-webkit-scrollbar-track { background: transparent; }
    .search-popover-results::-webkit-scrollbar-thumb { background: #3d3749; border-radius: 3px; }
    .search-popover-results::-webkit-scrollbar-thumb:hover { background: #4d465a; }
    .custom-button-edit { animation: none !important; }
  `;

    const loading = document.createElement("div");
    loading.textContent = "Recherche en cours...";
    Object.assign(loading.style, { textAlign: "center", padding: "16px", color: "#8c8597", fontSize: "12px" });
    resultsList.appendChild(loading);

    popoverElement.appendChild(header);
    popoverElement.appendChild(info);
    popoverElement.appendChild(inputWrap);
    popoverElement.appendChild(scrollStyle);
    popoverElement.appendChild(resultsList);
    document.body.appendChild(popoverElement);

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
        resultsList.innerHTML = '';
        loading.textContent = "Tapez au moins 2 caractères...";
        resultsList.appendChild(loading);
        return;
      }
      loading.textContent = "Recherche en cours...";
      resultsList.innerHTML = '';
      resultsList.appendChild(loading);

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

      resultsList.innerHTML = '';

      if (results.length === 0) {
        loading.textContent = "Aucun résultat trouvé";
        resultsList.appendChild(loading);
        return;
      }

      for (const anime of results) {
        const item = createResultItem(anime, animeName, onAnimeSelected);
        resultsList.appendChild(item);
      }
    } catch (error) {
      console.error("Erreur recherche AniList:", error);
      resultsList.innerHTML = '';
      loading.textContent = "Erreur lors de la recherche";
      resultsList.appendChild(loading);
    }
  }

  /**
   * Crée un élément de résultat de recherche
   */
  function createResultItem(anime, animeName, onAnimeSelected) {
    const item = document.createElement("div");
    Object.assign(item.style, {
      display: "flex",
      gap: "10px",
      padding: "8px",
      borderRadius: "6px",
      backgroundColor: "transparent",
      cursor: "pointer",
      transition: "background-color 0.15s",
      alignItems: "center",
      border: "1px solid transparent",
    });

    item.addEventListener("mouseenter", () => {
      item.style.backgroundColor = "#231f2b";
      item.style.borderColor = "#ffc233";
    });
    item.addEventListener("mouseleave", () => {
      item.style.backgroundColor = "transparent";
      item.style.borderColor = "transparent";
    });

    // Cover image
    const img = document.createElement("img");
    img.src = anime.coverImage?.medium || "";
    img.alt = anime.title?.romaji || "";
    Object.assign(img.style, {
      width: "36px", height: "52px", borderRadius: "4px",
      objectFit: "cover", flexShrink: "0",
    });

    // Info
    const infoDiv = document.createElement("div");
    Object.assign(infoDiv.style, { flex: "1", overflow: "hidden", minWidth: "0" });

    const titleEl = document.createElement("div");
    titleEl.textContent = anime.title?.romaji || anime.title?.english || "???";
    Object.assign(titleEl.style, {
      fontSize: "13px", fontWeight: "600", color: "#f5f1e8",
      whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
    });

    const subtitleEl = document.createElement("div");
    if (anime.title?.english && anime.title.english !== anime.title.romaji) {
      subtitleEl.textContent = anime.title.english;
    }
    Object.assign(subtitleEl.style, {
      fontSize: "11px", color: "#a9a2b4", marginTop: "1px",
      whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
    });

    const metaEl = document.createElement("div");
    const metaParts = [];
    if (anime.format) metaParts.push(anime.format);
    if (anime.episodes) metaParts.push(`${anime.episodes} eps`);
    if (anime.seasonYear) metaParts.push(anime.seasonYear);
    metaEl.textContent = metaParts.join(" \u2022 ");
    Object.assign(metaEl.style, { fontSize: "10px", color: "#8c8597", marginTop: "2px" });

    infoDiv.appendChild(titleEl);
    if (subtitleEl.textContent) infoDiv.appendChild(subtitleEl);
    infoDiv.appendChild(metaEl);

    item.appendChild(img);
    item.appendChild(infoDiv);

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
    style = document.createElement("style");
    style.type = "text/css";
    style.id = "anime-switcher-animation";
    style.appendChild(document.createTextNode(animationCSS));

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

    if (style) {
      style.remove();
    }

    removeEditButtons();

    setupAnimationCSS();
  }

  ns.utils = { openLinkInNewTab, addCustomButton, addEditButtons, removeEditButtons, addExitEditButton, addInfoButton, enableEditModeOnButtons, disableEditMode, injectCSSAnimation, setupAnimationCSS, animationCSS, resetButton };
})();
