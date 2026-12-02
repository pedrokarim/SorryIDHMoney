#!/usr/bin/env node
/*
 * sync-skills.js – Rend les skills du dépôt visibles par Claude Code et Codex.
 *
 * Les skills du projet sont des skills tiers, listés dans `skills-lock.json` et
 * installés en local dans `.agents/skills/<nom>/` (`npx skills
 * experimental_install`) : c'est là que Codex les lit. Claude Code, lui, lit
 * `.claude/skills/` ; ce script y pose un lien (jonction sous Windows) vers
 * chaque skill de `.agents/skills`. Les skills maison viennent du dépôt
 * custom-skills, installé pour toute la machine.
 *
 * Usage : node tools/sync-skills.js
 *
 * Le script ne supprime jamais un dossier qui contient un vrai skill : s'il
 * trouve à la place d'un lien une copie différente de celle du dépôt, il le
 * signale et n'y touche pas.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.join(ROOT, '.agents', 'skills');
const PROJECT_CLAUDE = path.join(ROOT, '.claude', 'skills');

function readThirdParty() {
  try {
    const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'skills-lock.json'), 'utf8'));
    return new Set(Object.keys(lock.skills || {}));
  } catch {
    return new Set();
  }
}

function listSkills() {
  if (!fs.existsSync(SOURCE)) return [];
  return fs.readdirSync(SOURCE, { withFileTypes: true })
    .filter((entry) => fs.existsSync(path.join(SOURCE, entry.name, 'SKILL.md')))
    .map((entry) => entry.name)
    .sort();
}

/** Cible réelle d'un lien, ou null si ce n'est pas un lien. */
function linkTarget(where) {
  try {
    if (!fs.lstatSync(where).isSymbolicLink()) return null;
    return path.resolve(path.dirname(where), fs.readlinkSync(where));
  } catch {
    return null;
  }
}

function sameFile(a, b) {
  try {
    return fs.readFileSync(a).equals(fs.readFileSync(b));
  } catch {
    return false;
  }
}

/** Pose `where` → `target`. Rend un court compte rendu. */
function ensureLink(where, target) {
  fs.mkdirSync(path.dirname(where), { recursive: true });

  if (fs.existsSync(where) || linkTarget(where)) {
    const current = linkTarget(where);
    if (current && path.resolve(current) === path.resolve(target)) return 'déjà lié';
    if (current) {
      fs.unlinkSync(where);
    } else {
      // Un vrai dossier : on ne le remplace que s'il est identique au dépôt.
      if (!sameFile(path.join(where, 'SKILL.md'), path.join(target, 'SKILL.md'))) {
        return 'IGNORÉ : copie locale différente du dépôt, à comparer à la main';
      }
      fs.rmSync(where, { recursive: true });
    }
  }

  // « junction » : pas de droits administrateur nécessaires sous Windows ;
  // ignoré ailleurs, où c'est un lien symbolique ordinaire.
  fs.symlinkSync(target, where, 'junction');
  return 'lié';
}

/** Retire les liens du projet qui pointent vers un skill disparu. */
function pruneDangling(dir) {
  if (!fs.existsSync(dir)) return [];
  const removed = [];
  for (const name of fs.readdirSync(dir)) {
    const where = path.join(dir, name);
    const target = linkTarget(where);
    if (target && target.startsWith(SOURCE) && !fs.existsSync(target)) {
      fs.unlinkSync(where);
      removed.push(name);
    }
  }
  return removed;
}

const thirdParty = readThirdParty();
const skills = listSkills();

console.log(`Skills dans .agents/skills : ${skills.length}`);
for (const name of skills) {
  const kind = thirdParty.has(name) ? 'tiers' : 'hors de skills-lock.json';
  const status = ensureLink(path.join(PROJECT_CLAUDE, name), path.join(SOURCE, name));
  console.log(`- ${name} (${kind}) : ${status}`);
}

for (const name of pruneDangling(PROJECT_CLAUDE)) console.log(`- lien mort retiré : .claude/skills/${name}`);

const missing = [...thirdParty].filter((name) => !skills.includes(name));
if (missing.length) {
  console.log(`\nSkills tiers absents (${missing.join(', ')}) : npx skills experimental_install`);
}
