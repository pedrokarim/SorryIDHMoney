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

  const { BRAND, BRAND_SYMBOL_PATH, createStyle } = ns.brand;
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

  function makeContext(url) {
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
  async function readChapter(report, signal, url, entry) {
    const info = await site.extract({
      ...makeContext(url),
      entry,
      signal,
      onProgress: (text) => report({ state: "busy", text, cancellable: true }),
    });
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
      referer: info.noReferrer ? null : (info.referer && absoluteHttp(info.referer)) || url.href,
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

  async function runExport(report, signal, entry) {
    const url = entry?.url ?? new URL(location.href);
    signal.throwIfAborted();
    report({ state: "busy", text: "Lecture du chapitre…", cancellable: true });
    const chapter = await readChapter(report, signal, url, entry);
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

    signal.throwIfAborted();
    let cover;
    if (chapter.coverUrl) {
      report({ state: "busy", text: "Couverture…", progress: 1, cancellable: true });
      try {
        const image = await downloadImage(chapter.coverUrl, chapter.referer);
        cover = { name: `cover.${image.extension}`, bytes: image.bytes };
      } catch (error) {
        log("Couverture ignorée :", error.message);
      }
    }

    signal.throwIfAborted();
    const manifest = {
      format: FORMAT,
      version: FORMAT_VERSION,
      exportedAt: new Date().toISOString(),
      exporter: { name: "SorryIDHMoney", version: chrome.runtime.getManifest().version, module: MODULE_ID },
      source: { id: site.id, name: site.name, url: url.href },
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
    const suffix = entry ? `${entry.label} [${entry.language}]` : `Chapitre ${chapter.chapterNumber ?? "1"}`;
    const series = (chapter.series ?? site.name).slice(0, Math.max(1, 117 - suffix.length));
    const fileName = exporter.safeFileName(series + " - " + suffix) + ".sxm.zip";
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
    max-height: calc(100dvh - 32px); overflow: auto;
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
  .box:has(.picker:not([hidden])) { width: min(390px, calc(100vw - 32px)); }
  .picker, .choices { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; min-height: 0; }
  .choices { max-height: 42dvh; overflow: auto; overscroll-behavior: contain; }
  .picker label { display: flex; align-items: center; gap: 6px; cursor: pointer; overflow-wrap: anywhere; }
  .picker input { accent-color: ${BRAND.gold}; flex-shrink: 0; }
  .picker select { width: 100%; min-width: 0; background: ${BRAND.surface2}; color: ${BRAND.text}; font: inherit;
    border: 1px solid ${BRAND.borderStrongHover}; border-radius: 6px; padding: 6px; }
  .choice { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 6px; align-items: center; padding: 4px 0; }
  .choice span { color: ${BRAND.textSoft}; overflow-wrap: anywhere; }
  button:disabled { opacity: .6; cursor: default; }
  button {
    flex: none; cursor: pointer; border: 0; border-radius: 8px; padding: 7px 12px;
    font: 600 13px/1.2 ${BRAND.font}; background: ${BRAND.gold}; color: ${BRAND.onGold};
  }
  button:hover { background: ${BRAND.goldHover}; }
  button.ghost { background: transparent; color: ${BRAND.textSoft}; border: 1px solid ${BRAND.borderStrong}; }
  button.ghost:hover { border-color: ${BRAND.borderStrongHover}; }
  button.close { padding: 2px 5px; font-size: 18px; line-height: 1.4; border-color: transparent; }
  button:focus-visible { outline: 2px solid ${BRAND.gold}; outline-offset: 2px; }
  .bar { height: 4px; border-radius: 2px; background: ${BRAND.surface3}; overflow: hidden; }
  .bar > span { display: block; height: 100%; width: 0; background: ${BRAND.gold}; transition: width .2s; }
  [hidden] { display: none !important; }
  `;

  let host = null;
  let parts = null;
  let controller = null;

  function element(tag, className = "", text = "") {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    if (tag === "button") node.type = "button";
    return node;
  }

  function buildUi() {
    host = document.createElement("div");
    host.id = "sorryidhmoney-sharex-exporter";
    const root = host.attachShadow({ mode: "closed" });
    const style = createStyle(STYLE);
    const box = document.createElement("div");
    box.className = "box";
    const head = element("div", "head");
    const mark = element("span", "mark");
    const symbol = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    symbol.setAttribute("viewBox", "0 0 256 256");
    symbol.setAttribute("width", "18");
    symbol.setAttribute("height", "18");
    symbol.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(symbol.namespaceURI, "path");
    path.setAttribute("d", BRAND_SYMBOL_PATH);
    path.setAttribute("fill", BRAND.gold);
    symbol.append(path);
    mark.append(symbol);
    const lines = element("div", "lines");
    lines.append(element("span", "title"), element("span", "detail"));
    const close = element("button", "ghost close", "×");
    close.title = "Masquer";
    close.setAttribute("aria-label", close.title);
    head.append(mark, lines, close);
    const bar = element("div", "bar");
    bar.append(element("span"));
    const actions = element("div", "actions");
    actions.append(element("button", "ghost cancel", "Annuler"), element("button", "main", "Exporter"));
    box.append(head, bar, element("div", "picker"), actions);
    root.append(style, box);
    parts = {
      picker: box.querySelector(".picker"),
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
    parts.picker.hidden = state !== "choose";
    parts.main.disabled = false;
    parts.main.textContent = action ?? "Exporter";
    parts.cancel.hidden = !(state === "busy" && cancellable);
    parts.actions.hidden = parts.main.hidden && parts.cancel.hidden;
    parts.close.hidden = state === "busy";
    parts.bar.hidden = progress == null;
    parts.fill.style.width = `${Math.round((progress ?? 0) * 100)}%`;
  }

  let listUrl = null;
  let picker = null;

  function createPicker(entries) {
    if (!entries.length) throw new Error("Aucun chapitre téléchargeable sur cette fiche.");
    const { picker: panel, main } = parts;
    const language = element("select");
    language.setAttribute("aria-label", "Langue des chapitres");
    language.add(new Option("Choisir une langue", ""));
    const toggle = element("label");
    const all = element("input");
    all.type = "checkbox";
    toggle.append(all, "Tout sélectionner");
    const choices = element("div", "choices");
    panel.replaceChildren(language, toggle, choices);
    const languages = new Map();
    for (const entry of entries) {
      if (!languages.has(entry.language)) languages.set(entry.language, new Map());
      const chapters = languages.get(entry.language);
      if (!chapters.has(entry.key)) chapters.set(entry.key, []);
      chapters.get(entry.key).push(entry);
    }
    const names = new Intl.DisplayNames("fr", { type: "language" });
    for (const [code, chapters] of languages) {
      let name = code;
      try {
        name = names.of(code) ?? code;
      } catch {
        // Certains codes de MangaDex ne sont pas des balises de langue reconnues.
      }
      language.add(new Option(`${name} (${code}) · ${chapters.size}`, code));
    }
    const rows = [];
    function update() {
      const count = rows.filter((row) => row.check.checked).length;
      all.parentElement.hidden = !rows.length;
      all.checked = count === rows.length;
      all.indeterminate = count > 0 && count < rows.length;
      main.disabled = !count;
      main.textContent = count ? `Exporter ${count} chapitre${count > 1 ? "s" : ""}` : "Exporter";
    }
    language.addEventListener("change", () => {
      choices.replaceChildren();
      rows.length = 0;
      for (const versions of languages.get(language.value)?.values() ?? []) {
        versions.sort((a, b) => String(b.date).localeCompare(String(a.date)));
        const row = element("div", "choice");
        const label = document.createElement("label");
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = true;
        label.append(check, versions[0].label);
        const team = document.createElement(versions.length > 1 ? "select" : "span");
        if (versions.length > 1) {
          team.setAttribute("aria-label", "Version du chapitre " + versions[0].label);
          for (const item of versions) team.add(new Option(item.version + " · " + (item.date ?? "").slice(0, 10)));
          team.title = team.value;
          team.onchange = () => { team.title = team.value; };
        } else {
          team.textContent = versions[0].version;
        }
        row.append(label, team);
        choices.append(row);
        rows.push({ check, entry: () => versions[team.selectedIndex ?? 0] });
      }
      choices.scrollTop = 0;
    });
    all.addEventListener("change", () => {
      for (const row of rows) row.check.checked = all.checked;
    });
    panel.onchange = update;
    return {
      selected: () => rows.filter((row) => row.check.checked),
      show(detail = "Un fichier .sxm.zip par chapitre. Autorisez les téléchargements multiples si le navigateur le demande.") {
        render({ state: "choose", title: "Chapitres " + site.name, detail, wrap: true });
        update();
      },
    };
  }

  async function runBatch(signal) {
    if (!picker) {
      render({ state: "busy", text: "Lecture de la liste…", cancellable: true });
      const entries = await site.listChapters(listUrl, signal);
      signal.throwIfAborted();
      picker = createPicker(entries);
      picker.show();
      return;
    }
    const rows = picker.selected();
    let completed = 0;
    for (const row of rows) {
      const entry = row.entry();
      const detail = `${completed + 1} / ${rows.length} · ${entry.label} [${entry.language}]`;
      try {
        await runExport((state) => render({ ...state, detail }), signal, entry);
      } catch (error) {
        const reason = signal.aborted ? "Export annulé." : entry.label + " – " + error.message;
        picker.show(`${reason} ${completed} sur ${rows.length} envoyés au navigateur. Les chapitres restants sont cochés.`);
        return;
      }
      row.check.checked = false;
      completed++;
    }
    picker.show(`${completed} téléchargement${completed > 1 ? "s" : ""} lancé${completed > 1 ? "s" : ""}. Vérifiez les fichiers dans le navigateur.`);
  }

  async function start() {
    if (controller) return;
    controller = new AbortController();
    try {
      if (listUrl) return await runBatch(controller.signal);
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
      refresh();
    }
  }

  // ─── Suivi de la page (SPA comprises) ────────────────────────────

  let lastHref = null;
  let dismissedFor = null;

  function refresh() {
    if (location.href === lastHref || controller) return;
    lastHref = location.href;
    picker = null;
    const url = new URL(lastHref);
    listUrl = site.isChapterList?.(url) ? url : null;
    let chapter = false;
    try {
      chapter = site.isChapter(url) === true;
    } catch (error) {
      console.error(TAG, error);
    }
    if ((!chapter && !listUrl) || dismissedFor === location.href) {
      if (host && !controller) {
        host.remove();
        host = null;
      }
      return;
    }
    if (!host) buildUi();
    render({ state: "idle", title: "Exporter vers ShareX Manager",
      detail: listUrl ? "Chapitres " + site.name : `Chapitre ${site.name}, en .sxm.zip`,
      action: listUrl ? "Choisir les chapitres" : "Exporter" });
  }

  refresh();
  // Le monde isolé ne voit pas les pushState de la page : on surveille l'adresse.
  setInterval(refresh, 1000);
  addEventListener("popstate", refresh);
})();
