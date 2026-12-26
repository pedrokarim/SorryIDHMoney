#!/usr/bin/env node
// Le ZIP provient d’un seul commit, même si le dossier de travail contient des essais.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trimEnd();
const commit = git('rev-parse', 'HEAD');
const manifest = JSON.parse(git('show', commit + ':manifest.json'));
const version = manifest.version;
if (version.startsWith('0.') && manifest.version_name !== version + ' bêta') {
  throw new Error('Le nom de la bêta doit reprendre la version du manifeste.');
}
const parts = version.split('.');
if (parts.length !== 3 || parts.every((n) => n === '0') ||
    parts.some((n) => !/^(0|[1-9]\d{0,4})$/.test(n) || Number(n) > 65535)) {
  throw new Error('Version de manifeste invalide : ' + version);
}
const tag = process.argv[2];
if (tag !== undefined && tag !== 'extension-v' + version) {
  throw new Error('Le tag attendu est extension-v' + version);
}

const files = ['manifest.json'];
for (const line of git('ls-tree', '-r', '-z', commit).split('\0')) {
  const [mode, path] = line.split('\t');
  if (!path || path.startsWith('content/local/')) continue;
  const runtime = /^(age-gate|background|content|modules|pages)\/.+\.(js|css|html)$/.test(path);
  const asset = /^icons\/.+\.(svg|png|ico|webp)$/.test(path) ||
    /^fonts\/[^/]+\.(woff2|txt)$/.test(path);
  if (!runtime && !asset) continue;
  if (!mode.startsWith('100')) throw new Error('Lien interdit dans l’archive : ' + path);
  files.push(path);
}
const required = [
  manifest.background.service_worker, manifest.action.default_popup, manifest.options_page,
  ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon),
  ...manifest.content_scripts.flatMap(({ js = [], css = [] }) => [...js, ...css]),
];
for (const path of required) {
  if (!files.includes(path)) throw new Error('Fichier absent de l’archive : ' + path);
}
mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
const output = 'dist/SorryIDHMoney-' + version + '.zip';
git('archive', '--format=zip', '--output=' + output, commit, '--', ...files);
console.log(output + ' (' + files.length + ' fichiers, commit ' + commit.slice(0, 8) + ')');
