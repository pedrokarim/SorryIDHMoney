/*
 * Module « bilibili en français », côté page (*.bilibili.com, toutes les frames).
 *
 * Remplace les libellés d'interface connus par leur traduction (dictionary.js)
 * et, si le réglage est actif, réécrit compteurs et dates : « 22.4万 » devient
 * « 224 k », « 3天前 » « il y a 3 j », « 12月10日 » « 10 déc. ».
 *
 * Seul un texte entier qui correspond à une entrée change : le contenu des
 * utilisateurs (titres, pseudos, commentaires) n'en contient presque jamais,
 * et les zones qui ne portent que du contenu (danmaku, texte riche des
 * commentaires et des publications, suggestions de recherche, champs de
 * saisie) sont écartées d'office.
 *
 * Les pages sont des applications Vue qui réécrivent leurs textes : un
 * MutationObserver retraduit à chaque changement. Une traduction ne contient
 * plus de caractère chinois, elle ne déclenche donc pas de nouveau passage.
 * Les commentaires vivent dans des shadow roots ouverts (bili-comments) : on
 * les parcourt et on les observe aussi.
 */
(() => {
  const ns = globalThis.SorryIDHMoney;
  if (!ns?.bilibiliDictionary || ns.bilibiliTranslate) return;
  ns.bilibiliTranslate = true;

  const { TERMS, CONTEXT, MONTHS, NBSP } = ns.bilibiliDictionary;
  const FORMATS_KEY = "bilibiliTranslate.formats";

  const HAN = /[㐀-鿿]/;
  const ATTRIBUTES = ["placeholder", "data-placeholder", "title", "aria-label"];
  /** Les textes indicatifs des champs se traduisent même dans une zone de saisie. */
  const HINTS = new Set(["placeholder", "data-placeholder"]);
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "CODE", "PRE"]);
  /** Zones de contenu pur, jamais traduites. */
  const SKIP_ZONES = [
    ".bili-danmaku-x-dm",
    ".bpx-player-row-dm-wrap",
    ".bili-rich-text",
    "bili-rich-text",
    ".opus-module-content",
    ".suggest-item",
    ".search-panel",
    "[contenteditable]",
    "#user-name",
  ].join(", ");
  /** Hôtes des commentaires : leurs shadow roots apparaissent après coup. */
  const SHADOW_HOSTS = "bili-comments";
  const SHADOW_RESCAN_MS = 2000;

  /**
   * Les libellés chinois tiennent en deux caractères ; leur traduction est plus
   * longue. Ces règles donnent de la place aux endroits où la mise en page
   * était taillée au plus juste.
   */
  const LAYOUT_CSS = `
    .right-entry .right-entry__item { padding: 0 3px; }
    .right-entry .trigger-text,
    .left-entry .default-entry span { white-space: nowrap; }
    .search-input-wrap .search-button { width: auto !important; min-width: 100px; flex-shrink: 0; padding: 0 18px !important; }
    [placeholder]::before, [data-placeholder]::before { letter-spacing: normal !important; }
    .channel-items__left .channel-link,
    .channel-items__left .channel-link *,
    .channel-items__right .channel-link__right,
    .channel-items__right .channel-link__right * { letter-spacing: 0 !important; font-size: 13px !important; }
  `;

  /**
   * Police des lettres latines. bilibili déclare partout la même pile,
   * « -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial,
   * "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei" » : sous Windows le
   * français tombe sur Arial, le chinois sur Microsoft YaHei, et les deux ne
   * se ressemblent pas. On redéclare « Helvetica Neue » sur Segoe UI, dont
   * YaHei reprend les lettres latines, pour les seuls caractères latins : le
   * chinois continue jusqu'à YaHei et les polices d'icônes ne changent pas.
   * Les seuils de graisse suivent ceux de YaHei (Light, Regular, Bold).
   */
  const LATIN_FAMILY = "Helvetica Neue";
  const LATIN_RANGE =
    "U+0000-00FF, U+0131, U+0152-0153, U+02C6, U+02DA, U+02DC, U+0300-0301, U+2000-206F, U+20AC, U+2122, U+2212";
  const LATIN_FACES = [
    { weight: "100 399", style: "normal", sources: ["Segoe UI Semilight"] },
    { weight: "400 500", style: "normal", sources: ["Segoe UI"] },
    { weight: "501 1000", style: "normal", sources: ["Segoe UI Bold"] },
    { weight: "100 500", style: "italic", sources: ["Segoe UI Italic"] },
    { weight: "501 1000", style: "italic", sources: ["Segoe UI Bold Italic"] },
  ];
  /** Sans Segoe UI (macOS), la vraie Helvetica Neue reprend sa place. */
  const LATIN_FALLBACK = ["Helvetica Neue", "HelveticaNeue"];

  const FONT_CSS = LATIN_FACES.map(
    ({ weight, style, sources }) => `
    @font-face {
      font-family: "${LATIN_FAMILY}";
      src: ${[...sources, ...LATIN_FALLBACK].map((name) => `local("${name}")`).join(", ")};
      font-weight: ${weight};
      font-style: ${style};
      unicode-range: ${LATIN_RANGE};
    }`,
  ).join("");

  /** Au-delà, l'espacement des lettres sert le chinois et étire le français. */
  const MAX_LETTER_SPACING_PX = 0.5;

  /**
   * Pastilles de largeur fixe dans les shadow roots des commentaires, que la
   * feuille de style de la page n'atteint pas : on élargit l'élément lui-même.
   */
  const FIXED_WIDTH = "i#top";

  let formats = true;
  const observed = new WeakSet();

  // ─── Compteurs et dates ───────────────────────────────────────────

  const decimal = (value, digits) => value.toFixed(digits).replace(/\.0+$|(\.\d*?)0+$/, "$1").replace(".", ",");

  /** « 22.4 » + « 万 » → « 224 k » ; « 1.3 » + « 亿 » → « 130 M ». */
  function formatCount(number, unit) {
    const value = Number(number) * ({ 千: 1e3, 万: 1e4, 亿: 1e8 }[unit] ?? 1);
    if (!Number.isFinite(value)) return null;
    if (value >= 1e9) return `${decimal(value / 1e9, 1)}${NBSP}Md`;
    if (value >= 1e6) return `${decimal(value / 1e6, value >= 1e7 ? 1 : 2)}${NBSP}M`;
    if (value >= 1e4) return `${Math.round(value / 1e3)}${NBSP}k`;
    return String(Math.round(value));
  }

  const AGO_UNITS = { 秒: "s", 分钟: "min", 小时: "h", 天: "j" };
  const RELATIVE_DAYS = { 刚刚: "à l’instant", 昨天: "hier", 前天: "avant-hier" };

  /** Les motifs : [expression, fabrique de la traduction]. */
  const PATTERNS = [
    [/^(\d+(?:\.\d+)?)(万|亿)$/, (m) => formatCount(m[1], m[2])],
    [/^(\d+(?:\.\d+)?)(千|万|亿)?点赞$/, (m) => `${formatCount(m[1], m[2])} j’aime`],
    [/^(\d+(?:\.\d+)?)(万|亿)?(?:播放|观看)$/, (m) => `${formatCount(m[1], m[2])} vues`],
    [/^(\d+(?:\.\d+)?)(万|亿)?人正在看$/, (m) => `${formatCount(m[1], m[2])} personnes regardent`],
    [/^已关注 (\d+(?:\.\d+)?)(万|亿)?$/, (m) => `Abonné · ${formatCount(m[1], m[2])}`],
    [/^(· )?(\d+)(秒|分钟|小时|天)前$/, (m) => `${m[1] ?? ""}il y a ${m[2]}${NBSP}${AGO_UNITS[m[3]]}`],
    [/^(· )?(刚刚|昨天|前天)$/, (m) => `${m[1] ?? ""}${RELATIVE_DAYS[m[2]]}`],
    [/^(· )?(昨天|前天) (\d{1,2}:\d{2})$/, (m) => `${m[1] ?? ""}${RELATIVE_DAYS[m[2]]} à ${m[3]}`],
    [
      /^(· )?(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日$/,
      (m) => `${m[1] ?? ""}${Number(m[4])}${NBSP}${MONTHS[Number(m[3]) - 1]}${m[2] ? `${NBSP}${m[2]}` : ""}`,
    ],
    [/^评论 ?[(（](\d+(?:\.\d+)?)(万|亿)?条[)）]$/, (m) => `Commentaires (${formatCount(m[1], m[2])})`],
    [/^共(\d+)条回复$/, (m) => `${m[1]}${NBSP}réponse${m[1] === "1" ? "" : "s"}`],
    [/^全站排行榜最高第(\d+)名$/, (m) => `Meilleur classement${NBSP}: n°${NBSP}${m[1]}`],
    [/^游戏新游榜第(\d+)名$/, (m) => `N°${NBSP}${m[1]} des nouveaux jeux`],
    [/^第 ?(\d+) ?页$/, (m) => `Page ${m[1]}`],
    [/^第 ?(\d+) ?页，当前页$/, (m) => `Page ${m[1]} (actuelle)`],
    [/^(\d+(?:\.\d+)?)分$/, (m) => `${m[1].replace(".", ",")}/10`],
  ];

  // ─── Traduction ───────────────────────────────────────────────────

  /** La traduction d'un texte entier, ou null s'il ne correspond à rien. */
  function translateText(raw, element) {
    if (!raw || !HAN.test(raw)) return null;
    const core = raw.trim();
    if (!core) return null;
    let result = null;
    for (const { selector, terms } of CONTEXT) {
      if (terms[core] && element?.closest?.(selector)) {
        result = terms[core];
        break;
      }
    }
    if (result === null && Object.hasOwn(TERMS, core)) result = TERMS[core];
    if (result === null && formats) {
      for (const [pattern, build] of PATTERNS) {
        const match = core.match(pattern);
        if (match) {
          result = build(match);
          break;
        }
      }
    }
    if (result === null) return null;
    const start = raw.length - raw.trimStart().length;
    const end = raw.trimEnd().length;
    return raw.slice(0, start) + result + raw.slice(end);
  }

  function skipped(element) {
    if (!element) return true;
    if (SKIP_TAGS.has(element.tagName)) return true;
    return Boolean(element.closest(SKIP_ZONES));
  }

  /**
   * Ponctuation chinoise laissée seule dans un nœud, à côté d'un libellé
   * traduit (« 100 réponses » puis « ， » puis « Voir »).
   */
  const LONE_PUNCTUATION = { "，": ", ", "：": `${NBSP}: `, "。": ". " };

  function translateLonePunctuation(node, parent) {
    const next = LONE_PUNCTUATION[node.nodeValue];
    if (!next || skipped(parent)) return;
    const sibling = node.previousSibling;
    if (sibling?.nodeType === Node.TEXT_NODE && /[a-zé]/i.test(sibling.nodeValue) && !HAN.test(sibling.nodeValue)) {
      node.nodeValue = next;
    }
  }

  function translateTextNode(node) {
    const parent = node.parentElement;
    if (!parent) return;
    if (Object.hasOwn(LONE_PUNCTUATION, node.nodeValue)) {
      translateLonePunctuation(node, parent);
      return;
    }
    if (!HAN.test(node.nodeValue) || skipped(parent)) return;
    const next = translateText(node.nodeValue, parent);
    if (next === null || next === node.nodeValue) return;
    node.nodeValue = next;
    if (parseFloat(getComputedStyle(parent).letterSpacing) > MAX_LETTER_SPACING_PX) {
      parent.style.letterSpacing = "normal";
    }
    if (parent.matches(FIXED_WIDTH)) {
      parent.style.width = "auto";
      parent.style.padding = "0 4px";
    }
  }

  function translateAttributes(element) {
    for (const name of ATTRIBUTES) {
      const value = element.getAttribute(name);
      if (!value || !HAN.test(value)) continue;
      if (!HINTS.has(name) && skipped(element)) continue;
      const next = translateText(value, element);
      if (next !== null && next !== value) element.setAttribute(name, next);
    }
  }

  /** Traduit tout ce qui est sous `root`, shadow roots ouverts compris. */
  function translateTree(root) {
    if (root.nodeType === Node.TEXT_NODE) {
      translateTextNode(root);
      return;
    }
    if (root.nodeType === Node.ELEMENT_NODE) translateElement(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === Node.TEXT_NODE) translateTextNode(node);
      else translateElement(node);
    }
  }

  function translateElement(element) {
    if (element.attributes.length > 0) translateAttributes(element);
    if (element.shadowRoot) watch(element.shadowRoot);
  }

  // ─── Observation ──────────────────────────────────────────────────

  function onMutations(mutations) {
    for (const mutation of mutations) {
      if (mutation.type === "characterData") translateTextNode(mutation.target);
      else if (mutation.type === "attributes") translateAttributes(mutation.target);
      else for (const node of mutation.addedNodes) translateTree(node);
    }
  }

  const observer = new MutationObserver(onMutations);

  function watch(root) {
    if (observed.has(root)) return;
    observed.add(root);
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRIBUTES,
    });
    translateTree(root);
  }

  /** Les shadow roots créés après notre passage, sous les hôtes des commentaires. */
  function rescanShadows(root) {
    for (const element of root.querySelectorAll("*")) {
      if (!element.shadowRoot) continue;
      watch(element.shadowRoot);
      rescanShadows(element.shadowRoot);
    }
  }

  async function start() {
    try {
      const stored = await chrome.storage.sync.get({ [FORMATS_KEY]: true });
      formats = stored[FORMATS_KEY] !== false;
    } catch {
      formats = true;
    }
    const style = document.createElement("style");
    style.dataset.sorryidhmoney = "bilibili-translate";
    style.textContent = FONT_CSS + LAYOUT_CSS;
    (document.head ?? document.documentElement).append(style);
    watch(document.documentElement);
    setInterval(() => {
      for (const host of document.querySelectorAll(SHADOW_HOSTS)) {
        if (!host.shadowRoot) continue;
        watch(host.shadowRoot);
        rescanShadows(host.shadowRoot);
      }
    }, SHADOW_RESCAN_MS);
  }

  start();
})();
