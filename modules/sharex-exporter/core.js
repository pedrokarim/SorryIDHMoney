/*
 * Cœur du module « ShareX exporter », côté page (script classique).
 *
 * Chargé après `content/shared/brand.js` et avant le script du site, puis
 * `content.js`. Il donne au script du site `registerSite`, et à `content.js`
 * l'écriture de l'archive ZIP.
 */
(() => {
  const ns = (globalThis.SorryIDHMoney ??= {});
  // Déjà chargé dans cette page (script injecté deux fois) : on garde le premier.
  if (ns.sharexExporter) return;

  let site = null;

  /** Inscrit le site de cette page. Un seul site par page : le second est ignoré. */
  function registerSite(definition) {
    const { id, name, isChapter, extract } = definition ?? {};
    if (typeof id !== "string" || typeof name !== "string" || typeof isChapter !== "function" || typeof extract !== "function") {
      console.error("[ShareX exporter] Site mal déclaré : id, name, isChapter et extract sont attendus.", definition);
      return;
    }
    if (site) {
      console.warn(`[ShareX exporter] Le site « ${site.id} » est déjà inscrit sur cette page, « ${id} » est ignoré.`);
      return;
    }
    site = definition;
  }

  // ─── ZIP (méthode STORE : les images sont déjà compressées) ───────

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  /** Date et heure au format MS-DOS, heure locale. */
  function dosDateTime(date) {
    const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
    const day = ((Math.max(date.getFullYear(), 1980) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    return { time, day };
  }

  /**
   * Une archive ZIP à partir de `[{ name, bytes: Uint8Array }]`, dans cet
   * ordre. Noms en UTF-8 (bit 11). Sans ZIP64 : moins de 4 Gio et de 65 535
   * fichiers, bien au-delà d'un chapitre.
   */
  function buildZip(files, date = new Date()) {
    const encoder = new TextEncoder();
    const { time, day } = dosDateTime(date);
    const parts = [];
    const central = [];
    let offset = 0;

    for (const file of files) {
      const name = encoder.encode(file.name);
      const crc = crc32(file.bytes);
      const size = file.bytes.length;

      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);
      local.setUint16(8, 0, true);
      local.setUint16(10, time, true);
      local.setUint16(12, day, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, size, true);
      local.setUint32(22, size, true);
      local.setUint16(26, name.length, true);
      local.setUint16(28, 0, true);
      parts.push(local, name, file.bytes);

      const entry = new DataView(new ArrayBuffer(46));
      entry.setUint32(0, 0x02014b50, true);
      entry.setUint16(4, 20, true);
      entry.setUint16(6, 20, true);
      entry.setUint16(8, 0x0800, true);
      entry.setUint16(10, 0, true);
      entry.setUint16(12, time, true);
      entry.setUint16(14, day, true);
      entry.setUint32(16, crc, true);
      entry.setUint32(20, size, true);
      entry.setUint32(24, size, true);
      entry.setUint16(28, name.length, true);
      entry.setUint32(42, offset, true);
      central.push(entry, name);

      offset += 30 + name.length + size;
    }

    const centralSize = central.reduce((sum, part) => sum + part.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);

    return new Blob([...parts, ...central, end], { type: "application/zip" });
  }

  // ─── Images ──────────────────────────────────────────────────────

  /** L'extension d'une image d'après ses premiers octets, sinon d'après son type annoncé. */
  function imageExtension(bytes, mime) {
    const at = (i, ...values) => values.every((value, k) => bytes[i + k] === value);
    if (at(0, 0xff, 0xd8, 0xff)) return "jpg";
    if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "png";
    if (at(0, 0x47, 0x49, 0x46, 0x38)) return "gif";
    if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
    if (at(4, 0x66, 0x74, 0x79, 0x70) && (at(8, 0x61, 0x76, 0x69, 0x66) || at(8, 0x61, 0x76, 0x69, 0x73))) return "avif";
    const byMime = { "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif" };
    return byMime[(mime ?? "").split(";")[0].trim().toLowerCase()] ?? null;
  }

  /** Un nom de fichier acceptable sous Windows, 120 caractères au plus. */
  function safeFileName(text) {
    const cleaned = String(text)
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[. ]+$/, "");
    return (cleaned || "chapitre").slice(0, 120);
  }

  // ─── Outils de lecture communs aux scripts de site ───────────────

  /** Attributs où l'adresse d'une image se trouve, du plus sûr au moins sûr (images chargées tard comprises). */
  const IMAGE_ATTRIBUTES = ["data-src", "data-lazy-src", "data-original", "data-cfsrc", "src"];

  /** Un texte sur une ligne, borné ; rien s'il est vide. */
  function clean(value, max = 200) {
    const text = String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max).trim();
    return text || undefined;
  }

  const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /** L'adresse absolue (URL) d'une image, d'après le premier attribut qui en donne une. */
  function imageUrl(img, base) {
    for (const name of IMAGE_ATTRIBUTES) {
      const raw = img.getAttribute(name)?.trim();
      if (!raw || raw.startsWith("data:")) continue;
      try {
        const url = new URL(raw, base);
        if (url.protocol === "https:" || url.protocol === "http:") return url;
      } catch {
        // Adresse illisible : attribut suivant.
      }
    }
    return undefined;
  }

  /** Comme `imageUrl`, en texte. */
  const imageAddress = (img, base) => imageUrl(img, base)?.href;

  /** « jinsei-recycle » devient « Jinsei Recycle ». */
  function humanizeSlug(slug) {
    let decoded = slug;
    try {
      decoded = decodeURIComponent(slug);
    } catch {
      // Un « % » isolé : le texte reste tel quel.
    }
    return clean(decoded.replace(/[-_+]+/g, " "))
      ?.split(" ")
      .map((word) => word[0].toUpperCase() + word.slice(1))
      .join(" ");
  }

  /** La langue courte d'un document (« fr » pour « fr-FR »), sinon `fallback`. */
  function pageLanguage(doc, fallback) {
    const lang = (doc.documentElement.lang ?? "").trim().toLowerCase();
    return /^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})*$/.test(lang) ? lang.split(/[-_]/)[0] : fallback;
  }

  ns.sharexExporter = {
    registerSite,
    helpers: { clean, escapeRegExp, sleep, imageUrl, imageAddress, humanizeSlug, pageLanguage },
    get site() {
      return site;
    },
    buildZip,
    crc32,
    imageExtension,
    safeFileName,
  };
})();
