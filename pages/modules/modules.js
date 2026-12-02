/*
 * Page « Modules » : une carte par module de modules/registry.js, avec son
 * interrupteur maître et les réglages qu'il déclare (switch, hosts, note).
 * Le service worker (modules/host.js) écoute l'interrupteur maître ; chaque
 * module écoute ses propres réglages.
 */
import { MODULES } from "../../modules/registry.js";
import { enabledDefaults, enabledKey, parseHosts } from "../../modules/settings.js";

const { el, icon } = window.UI;
const root = document.getElementById("modules");

// Espace insécable de la typographie française, dans les textes affichés.
const NBSP = " ";

const HOSTS_SAVE_DELAY_MS = 700;

let fieldCount = 0;
function nextFieldId() {
  fieldCount += 1;
  return `module-field-${fieldCount}`;
}

function switchControl(input) {
  input.type = "checkbox";
  const control = el("span", "switch");
  control.append(input, el("span", "track"));
  return control;
}

function rowText(label, desc) {
  const text = el("span", "row-text");
  text.append(el("span", "row-label wrap", label));
  if (desc) text.append(el("span", "row-desc", desc));
  return text;
}

/* ── Réglages, un rendu par type ───────────────────────────────────────── */

/** Chaque rendu rend { row, setDisabled, update? } ; update reçoit la valeur stockée. */
const RENDERERS = {
  switch(setting, value) {
    const input = document.createElement("input");
    input.checked = value;
    input.addEventListener("change", () => {
      chrome.storage[setting.area].set({ [setting.key]: input.checked });
    });
    const row = el("label", "row");
    row.append(rowText(setting.label, setting.desc), switchControl(input));
    return {
      row,
      setDisabled(disabled) {
        input.disabled = disabled;
      },
      update(next) {
        input.checked = next ?? setting.default ?? false;
      },
    };
  },

  hosts(setting, value) {
    const id = nextFieldId();
    const textarea = el("textarea", "input input-list");
    textarea.id = id;
    textarea.rows = 4;
    textarea.spellcheck = false;
    textarea.autocomplete = "off";
    if (setting.placeholder) textarea.placeholder = setting.placeholder;
    textarea.value = (Array.isArray(value) ? value : []).join("\n");

    const error = el("span", "field-error");
    error.id = `${id}-error`;
    error.setAttribute("aria-live", "polite");
    error.hidden = true;
    textarea.setAttribute("aria-describedby", error.id);

    const text = el("label", "row-text");
    text.htmlFor = id;
    text.append(el("span", "row-label wrap", setting.label));
    if (setting.desc) text.append(el("span", "row-desc", setting.desc));

    const row = el("div", "row stack");
    row.append(text, textarea, error);

    function showInvalid(invalid) {
      textarea.classList.toggle("invalid", invalid.length > 0);
      textarea.setAttribute("aria-invalid", String(invalid.length > 0));
      error.hidden = invalid.length === 0;
      error.textContent = invalid.length === 0 ? "" : describeInvalid(invalid);
    }

    // Les lignes refusées restent dans le champ, à corriger ; seules les
    // valides sont enregistrées.
    function save({ report }) {
      const { hosts, invalid } = parseHosts(textarea.value);
      chrome.storage[setting.area].set({ [setting.key]: hosts });
      // Pendant la frappe, une ligne inachevée n'est pas encore une erreur :
      // on n'efface que les erreurs déjà corrigées.
      if (report || invalid.length === 0) showInvalid(invalid);
    }

    let timer = null;
    textarea.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => save({ report: false }), HOSTS_SAVE_DELAY_MS);
    });
    textarea.addEventListener("change", () => {
      clearTimeout(timer);
      save({ report: true });
    });

    return {
      row,
      setDisabled(disabled) {
        textarea.disabled = disabled;
      },
      update(next) {
        // Pas pendant la saisie : on écraserait ce qui est en cours.
        if (document.activeElement === textarea) return;
        textarea.value = (Array.isArray(next) ? next : []).join("\n");
        showInvalid([]);
      },
    };
  },

  note(setting) {
    return { row: el("p", "row note", setting.text), setDisabled() {} };
  },
};

function describeInvalid(invalid) {
  const quote = (value) => `«${NBSP}${value}${NBSP}»`;
  const hint = "Écrire seulement le domaine, comme exemple.org.";
  if (invalid.length === 1) {
    const [{ line, value }] = invalid;
    return `La ligne ${line} (${quote(value)}) n’est pas un domaine, elle n’est pas enregistrée. ${hint}`;
  }
  const lines = invalid.map(({ line, value }) => `${line} (${quote(value)})`).join(", ");
  return `Ces lignes ne sont pas des domaines et ne sont pas enregistrées${NBSP}: ${lines}. ${hint}`;
}

/* ── Une carte par module ──────────────────────────────────────────────── */

function renderModule(module, enabled, values) {
  const card = el("section", "card rows");
  card.dataset.module = module.id;

  const master = document.createElement("input");
  master.checked = enabled;
  master.setAttribute("aria-label", `Activer ${module.name}`);
  const head = el("label", "row");
  const badge = el("span", "row-icon");
  badge.append(icon(module.icon || "sliders"));
  const text = el("span", "row-text");
  text.append(el("span", "row-label", module.name));
  if (module.description) text.append(el("span", "row-desc", module.description));
  head.append(badge, text, switchControl(master));
  card.append(head);

  const fields = [];
  for (const setting of module.settings ?? []) {
    const render = RENDERERS[setting.type];
    if (!render) {
      console.warn(`[Modules] ${module.name}${NBSP}: réglage de type inconnu`, setting);
      continue;
    }
    const field = render(setting, values[setting.area]?.[setting.key]);
    field.setting = setting;
    fields.push(field);
    card.append(field.row);
  }

  function reflect(on) {
    for (const field of fields) {
      field.row.classList.toggle("is-disabled", !on);
      field.setDisabled(!on);
    }
  }
  reflect(enabled);

  master.addEventListener("change", () => {
    chrome.storage.sync.set({ [enabledKey(module.id)]: master.checked });
    reflect(master.checked);
  });

  return {
    card,
    applyChanges(changes, area) {
      const key = enabledKey(module.id);
      if (area === "sync" && key in changes) {
        master.checked = changes[key].newValue ?? module.enabledByDefault !== false;
        reflect(master.checked);
      }
      for (const field of fields) {
        const { area: fieldArea, key: fieldKey } = field.setting;
        if (field.update && fieldArea === area && fieldKey in changes) field.update(changes[fieldKey].newValue);
      }
    },
  };
}

/** Valeurs stockées des réglages de tous les modules, par zone (sync, local). */
async function readValues() {
  const defaults = { sync: {}, local: {} };
  for (const module of MODULES) {
    for (const setting of module.settings ?? []) {
      if (setting.type === "switch") defaults[setting.area][setting.key] = setting.default ?? false;
      if (setting.type === "hosts") defaults[setting.area][setting.key] = [];
    }
  }
  const [sync, local] = await Promise.all([
    chrome.storage.sync.get({ ...defaults.sync, ...enabledDefaults(MODULES) }),
    chrome.storage.local.get(defaults.local),
  ]);
  return { sync, local };
}

async function render() {
  if (MODULES.length === 0) {
    const empty = el("div", "card empty");
    empty.append(el("strong", null, "Aucun module"), el("span", null, "Les modules s’ajoutent dans le dossier modules/ de l’extension."));
    root.append(empty);
    return;
  }

  const values = await readValues();
  const views = MODULES.map((module) => renderModule(module, values.sync[enabledKey(module.id)], values));
  root.append(...views.map((view) => view.card));

  // Un réglage changé ailleurs (autre onglet, popup) se reflète ici.
  chrome.storage.onChanged.addListener((changes, area) => {
    for (const view of views) view.applyChanges(changes, area);
  });
}

render();
