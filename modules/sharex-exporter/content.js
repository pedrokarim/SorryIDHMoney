/*
 * Module « ShareX exporter », côté page (script classique, chargé en dernier).
 *
 * Sur une page de chapitre du site inscrit par `sites/<id>.js`, pose un bouton.
 * Au clic : lecture du chapitre (`extract`), images téléchargées une à une par
 * le service worker, ZIP au format attendu par ShareX Manager, téléchargement.
 * L'avancement et les erreurs s'affichent dans le bouton même.
 */
(() => {
  const ns = globalThis.SorryIDHMoney;
  const exporter = ns?.sharexExporter;
  const site = exporter?.site;
  if (!site || ns.sharexExporterUi) return;
  ns.sharexExporterUi = true;

  const { BRAND, brandSymbolSvg } = ns.brand;
  const TAG = `[ShareX exporter · ${site.name}]`;
  const MODULE_ID = "sharex-exporter";
  const FORMAT = "sharex-manager/chapter-export";
  const FORMAT_VERSION = 1;
  /** Écart minimal entre deux images, pour ne pas marteler le site. */
  const IMAGE_GAP_MS = 300;
  const MAX_PAGES = 1000;

  const log = (...args) => console.log(TAG, ...args);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /** Un appel au module dans le service worker ; lève l'erreur qu'il renvoie. */
  async function callModule(type, payload) {
    let reply;
    try {
      reply = await chrome.runtime.sendMessage({ action: "module", module: MODULE_ID, type, ...payload });
    } catch {
      throw new Error("L’extension a été rechargée : rechargez cette page.");
    }
    if (!reply) throw new Error("Le module ne répond pas : est-il activé dans l’espace Modules ?");
    if (!reply.ok) throw new Error(reply.error || "Erreur du module.");
    return reply.result;
  }

  function fromBase64(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  // ─── Lecture du chapitre ─────────────────────────────────────────

  function makeContext() {
    const url = new URL(location.href);
    return {
      document,
      url,
      log,
      /** GET depuis la page, même origine seulement (cookies du site compris). */
      async fetchText(raw) {
        const target = new URL(raw, location.href);
        if (target.origin !== location.origin) throw new Error(`fetchText ne lit que ${location.origin}.`);
        const response = await fetch(target.href, { credentials: "include" });
        if (!response.ok) throw new Error(`${target.pathname} répond ${response.status}.`);
        return response.text();
      },
      /** GET par le service worker (API publiques). */
      fetchJson: (raw) => callModule("fetchJson", { url: new URL(raw, location.href).href }),
    };
  }

  function absoluteHttp(raw) {
    try {
      const url = new URL(raw, location.href);
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
    } catch {
      return null;
    }
  }

  const optionalText = (value, max) => {
    const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
    return text ? text.slice(0, max) : undefined;
  };

  /** La fiche rendue par le site, vérifiée et nettoyée. */
  async function readChapter() {
    const info = await site.extract(makeContext());
    const pages = (info?.pages ?? []).map((page) => absoluteHttp(typeof page === "string" ? page : page?.url)).filter(Boolean);
    const unique = [...new Set(pages)];
    if (unique.length === 0) throw new Error("Aucune page trouvée dans ce chapitre.");
    if (unique.length > MAX_PAGES) throw new Error(`${unique.length} pages : c’est plus que les ${MAX_PAGES} qu’un export accepte.`);
    return {
      series: optionalText(info.series, 200),
      chapterNumber: optionalText(info.chapterNumber, 20),
      chapterTitle: optionalText(info.chapterTitle, 200),
      language: optionalText(info.language, 12),
      credit: optionalText(info.credit, 200),
      coverUrl: info.coverUrl ? absoluteHttp(info.coverUrl) : null,
      referer: (info.referer && absoluteHttp(info.referer)) || location.href,
      pages: unique,
    };
  }

  // ─── Export ──────────────────────────────────────────────────────

  async function downloadImage(url, referer) {
    let lastError;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) await sleep(1500);
      try {
        const { base64, mime } = await callModule("fetchImage", { url, referer });
        const bytes = fromBase64(base64);
        const extension = exporter.imageExtension(bytes, mime);
        if (!extension) throw new Error("Ce fichier n’est pas une image connue (JPEG, PNG, WebP, GIF, AVIF).");
        return { bytes, extension };
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  }

  function saveBlob(blob, fileName) {
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = fileName;
    link.style.display = "none";
    document.documentElement.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  }

  async function runExport(report, signal) {
    report({ state: "busy", text: "Lecture du chapitre…" });
    const chapter = await readChapter();
    log("Chapitre lu :", chapter.series, chapter.chapterNumber, `${chapter.pages.length} pages`);

    const digits = Math.max(3, String(chapter.pages.length).length);
    const files = [];
    for (let i = 0; i < chapter.pages.length; i++) {
      if (signal.aborted) throw new DOMException("Export annulé.", "AbortError");
      report({ state: "busy", text: `Page ${i + 1} sur ${chapter.pages.length}`, progress: i / chapter.pages.length, cancellable: true });
      const started = Date.now();
      let image;
      try {
        image = await downloadImage(chapter.pages[i], chapter.referer);
      } catch (error) {
        throw new Error(`Page ${i + 1} : ${error.message}`);
      }
      files.push({ name: `${String(i + 1).padStart(digits, "0")}.${image.extension}`, bytes: image.bytes });
      const wait = IMAGE_GAP_MS - (Date.now() - started);
      if (wait > 0 && i < chapter.pages.length - 1) await sleep(wait);
    }

    let cover;
    if (chapter.coverUrl) {
      report({ state: "busy", text: "Couverture…", progress: 1 });
      try {
        const image = await downloadImage(chapter.coverUrl, chapter.referer);
        cover = { name: `cover.${image.extension}`, bytes: image.bytes };
      } catch (error) {
        log("Couverture ignorée :", error.message);
      }
    }

    const manifest = {
      format: FORMAT,
      version: FORMAT_VERSION,
      exportedAt: new Date().toISOString(),
      exporter: { name: "SorryIDHMoney", version: chrome.runtime.getManifest().version, module: MODULE_ID },
      source: { id: site.id, name: site.name, url: location.href },
      series: chapter.series,
      chapterNumber: chapter.chapterNumber,
      chapterTitle: chapter.chapterTitle,
      language: chapter.language,
      credit: chapter.credit,
      cover: cover?.name,
      pages: files.map((file) => file.name),
    };

    report({ state: "busy", text: "Création du fichier…", progress: 1 });
    const entries = [{ name: "sharex-export.json", bytes: new TextEncoder().encode(JSON.stringify(manifest, null, 2)) }, ...files];
    if (cover) entries.push(cover);
    const fileName = `${exporter.safeFileName(`${chapter.series ?? site.name} - Chapitre ${chapter.chapterNumber ?? "1"}`)}.sxm.zip`;
    saveBlob(exporter.buildZip(entries), fileName);
    return { pages: files.length, fileName };
  }

  // ─── Bouton ──────────────────────────────────────────────────────

  const STYLE = `
  :host { all: initial; }
  .box {
    position: fixed; right: 16px; bottom: 16px; z-index: 2147483645;
    box-sizing: border-box; display: flex; flex-direction: column; gap: 10px;
    width: min(320px, calc(100vw - 32px)); padding: 12px; border-radius: ${BRAND.radius};
    background: ${BRAND.surface}; color: ${BRAND.text}; border: 1px solid ${BRAND.border};
    box-shadow: ${BRAND.shadow}; font: 13px/1.4 ${BRAND.font};
  }
  .head { display: flex; align-items: flex-start; gap: 10px; min-width: 0; }
  .mark { flex: none; display: flex; padding-top: 1px; }
  .lines { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .title { font-weight: 600; color: ${BRAND.textBright}; overflow-wrap: anywhere; }
  .title.done { color: ${BRAND.ok}; }
  .title.error { color: ${BRAND.danger}; }
  .detail { color: ${BRAND.muted}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .detail.wrap { white-space: normal; overflow-wrap: anywhere; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; }
  button {
    flex: none; cursor: pointer; border: 0; border-radius: 8px; padding: 7px 12px;
    font: 600 13px/1.2 ${BRAND.font}; background: ${BRAND.gold}; color: ${BRAND.onGold};
  }
  button:hover { background: ${BRAND.goldHover}; }
  button.ghost { background: transparent; color: ${BRAND.textSoft}; border: 1px solid ${BRAND.borderStrong}; }
  button.ghost:hover { border-color: ${BRAND.borderStrongHover}; }
  button.close { display: flex; padding: 5px; margin: -3px -3px 0 0; border-color: transparent; }
  button:focus-visible { outline: 2px solid ${BRAND.gold}; outline-offset: 2px; }
  .bar { height: 4px; border-radius: 2px; background: ${BRAND.surface3}; overflow: hidden; }
  .bar > span { display: block; height: 100%; width: 0; background: ${BRAND.gold}; transition: width .2s; }
  [hidden] { display: none !important; }
  `;

  let host = null;
  let parts = null;
  let controller = null;

  function buildUi() {
    host = document.createElement("div");
    host.id = "sorryidhmoney-sharex-exporter";
    const root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = STYLE;
    const box = document.createElement("div");
    box.className = "box";
    box.innerHTML = `
      <div class="head">
        <span class="mark">${brandSymbolSvg(18)}</span>
        <div class="lines">
          <span class="title"></span>
          <span class="detail" hidden></span>
        </div>
        <button type="button" class="ghost close" title="Masquer" aria-label="Masquer"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg></button>
      </div>
      <div class="bar" hidden><span></span></div>
      <div class="actions">
        <button type="button" class="ghost cancel" hidden>Annuler</button>
        <button type="button" class="main">Exporter</button>
      </div>`;
    root.append(style, box);
    parts = {
      title: box.querySelector(".title"),
      detail: box.querySelector(".detail"),
      actions: box.querySelector(".actions"),
      main: box.querySelector(".main"),
      cancel: box.querySelector(".cancel"),
      close: box.querySelector(".close"),
      bar: box.querySelector(".bar"),
      fill: box.querySelector(".bar > span"),
    };
    parts.main.addEventListener("click", start);
    parts.cancel.addEventListener("click", () => controller?.abort());
    parts.close.addEventListener("click", () => {
      controller?.abort();
      host.remove();
      host = null;
      dismissedFor = location.href;
    });
    document.documentElement.appendChild(host);
  }

  /**
   * L'état de la carte. `text` (avancement envoyé par `runExport`) vaut
   * `title` ; `detail` se met sur une ligne, en entier dans l'infobulle,
   * sauf `wrap` (message d'erreur, lu en entier).
   */
  function render({ state, title, text, detail, wrap = false, progress, cancellable, action }) {
    if (!parts) return;
    const heading = title ?? text ?? "";
    parts.title.textContent = heading;
    parts.title.className = `title${state === "error" ? " error" : state === "done" ? " done" : ""}`;
    parts.detail.hidden = !detail;
    parts.detail.textContent = detail ?? "";
    parts.detail.title = detail ?? "";
    parts.detail.className = `detail${wrap ? " wrap" : ""}`;
    parts.main.hidden = state === "busy";
    parts.main.textContent = action ?? "Exporter";
    parts.cancel.hidden = !(state === "busy" && cancellable);
    parts.actions.hidden = parts.main.hidden && parts.cancel.hidden;
    parts.close.hidden = state === "busy";
    parts.bar.hidden = progress == null;
    parts.fill.style.width = `${Math.round((progress ?? 0) * 100)}%`;
  }

  const idle = () => render({ state: "idle", title: "Exporter vers ShareX Manager", detail: `Chapitre ${site.name}, en .sxm.zip` });

  async function start() {
    if (controller) return;
    controller = new AbortController();
    try {
      const { pages, fileName } = await runExport(render, controller.signal);
      render({ state: "done", title: `${pages} pages exportées`, detail: fileName, action: "Exporter à nouveau" });
    } catch (error) {
      const aborted = error?.name === "AbortError";
      if (!aborted) console.error(TAG, error);
      render({
        state: "error",
        title: aborted ? "Export annulé" : "Export interrompu",
        detail: aborted ? undefined : error?.message || String(error),
        wrap: true,
        action: "Réessayer",
      });
    } finally {
      controller = null;
    }
  }

  // ─── Suivi de la page (SPA comprises) ────────────────────────────

  let lastHref = null;
  let dismissedFor = null;

  function refresh() {
    if (location.href === lastHref) return;
    lastHref = location.href;
    let chapter = false;
    try {
      chapter = site.isChapter(new URL(location.href)) === true;
    } catch (error) {
      console.error(TAG, error);
    }
    if (!chapter || dismissedFor === location.href) {
      if (host && !controller) {
        host.remove();
        host = null;
      }
      return;
    }
    if (!host) buildUi();
    if (!controller) idle();
  }

  refresh();
  // Le monde isolé ne voit pas les pushState de la page : on surveille l'adresse.
  setInterval(refresh, 1000);
  addEventListener("popstate", refresh);
})();
