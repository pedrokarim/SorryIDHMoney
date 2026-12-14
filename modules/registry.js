/*
 * Liste des modules de l'extension. Ajouter un module : son dossier dans
 * modules/, puis une ligne d'import et son nom dans MODULES (voir README.md).
 *
 * Ce fichier est importé par le service worker et par la page « Modules » :
 * un module.js ne fait rien à l'import, tout son travail passe par start().
 */
import sharexExporter from "./sharex-exporter/module.js";
import bilibiliTranslate from "./bilibili-translate/module.js";

export const MODULES = [sharexExporter, bilibiliTranslate];
