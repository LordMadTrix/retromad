/**
 * Réglages et fichiers d'un thème RetroFE — réimplémentation propre.
 *
 * Adaptation RetroMad : le `settings.conf` global de RetroFE (à la racine
 * de l'environnement) est lu, quand il existe, dans le dossier du thème
 * (`themes/<nom>/settings.conf`). On y honore les clés qui concernent le
 * moteur de thèmes : `media.<type>` (dossier imposé pour un type
 * d'artwork), `fixedResLayouts`, `cyclePlaylist` et la famille
 * `attractMode*`. Format : une clé par ligne, `clé = valeur`, commentaires
 * `#` ou `;`.
 */

import { AttractConfig } from './runtime';

/** Parse un settings.conf (`clé = valeur`) sans jamais échouer. */
export function parseSettingsConf(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#') || line.startsWith(';')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (key) out[key] = value;
  }
  return out;
}

function confBool(conf: Record<string, string>, key: string): boolean | undefined {
  const v = conf[key];
  if (v === undefined) return undefined;
  return v.trim().toLowerCase() === 'true' || v.trim() === '1';
}

function confInt(conf: Record<string, string>, key: string): number | undefined {
  const v = conf[key];
  if (v === undefined) return undefined;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : undefined;
}

/** Configuration attract déduite du settings.conf (clés présentes seulement). */
export function attractConfigFromConf(conf: Record<string, string>): Partial<AttractConfig> {
  const out: Partial<AttractConfig> = {};
  const time = confInt(conf, 'attractModeTime');
  if (time !== undefined) out.time = time;
  const nextTime = confInt(conf, 'attractModeNextTime');
  if (nextTime !== undefined) out.nextTime = nextTime;
  const playlistTime = confInt(conf, 'attractModePlaylistTime');
  if (playlistTime !== undefined) out.playlistTime = playlistTime;
  const collectionTime = confInt(conf, 'attractModeCollectionTime');
  if (collectionTime !== undefined) out.collectionTime = collectionTime;
  const minMs = confInt(conf, 'attractModeMinTime');
  if (minMs !== undefined) out.minScrollTime = minMs / 1000;
  const maxMs = confInt(conf, 'attractModeMaxTime');
  if (maxMs !== undefined) out.maxScrollTime = maxMs / 1000;
  const fast = confBool(conf, 'attractModeFast');
  if (fast !== undefined) out.fast = fast;
  const launch = confBool(conf, 'attractModeLaunch');
  if (launch !== undefined) out.launch = launch;
  const mm = conf['attractModeLaunchMinMaxScrolls'];
  if (mm) {
    const parts = mm.split(',').map((s) => Number.parseInt(s.trim(), 10));
    if (parts.length >= 2 && parts.every(Number.isFinite)) {
      out.launchMinScrolls = Math.min(parts[0], parts[1]);
      out.launchMaxScrolls = Math.max(parts[0], parts[1]);
    }
  }
  return out;
}

/**
 * Configuration attract tenant compte de l'option « Mode démo (attract) »
 * de l'application : l'option prime sur le thème. Option éteinte (le
 * défaut) : `time` est forcé à 0, donc le runtime ne démarre jamais
 * l'attract, quels que soient les `attractMode*` du settings.conf — et
 * même sans settings.conf, le délai par défaut du format ne s'applique
 * pas. Option allumée : la configuration du thème s'applique telle
 * quelle.
 */
export function attractConfigSelonOption(
  conf: Record<string, string>,
  optionActive: boolean
): Partial<AttractConfig> {
  const cfg = attractConfigFromConf(conf);
  if (!optionActive) cfg.time = 0;
  return cfg;
}

/** Liste `cyclePlaylist` (noms séparés par des virgules), ou undefined. */
/**
 * `attractModeCyclePlaylist` (défaut false chez RetroFE) : si vrai, le
 * mode attract ne parcourt que les playlists de la liste
 * `cyclePlaylist` ; si faux, il parcourt toutes les playlists.
 */
export function attractCyclePlaylistOnlyFromConf(conf: Record<string, string>): boolean {
  return confBool(conf, 'attractModeCyclePlaylist') ?? false;
}

export function cyclePlaylistsFromConf(conf: Record<string, string>): string[] | undefined {
  const v = conf['cyclePlaylist'];
  if (!v) return undefined;
  const names = v
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return names.length > 0 ? names : undefined;
}

/** Listes d'exclusion attract (`attractModeSkipPlaylist` / `…Collection`). */
export function skipListFromConf(conf: Record<string, string>, key: string): string[] {
  const v = conf[key];
  if (!v) return [];
  return v
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 0);
}

/** Surcharges `media.<type>` : type → chemin relatif à la racine des données. */
export function mediaOverridesFromConf(conf: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(conf)) {
    if (key.startsWith('media.') && value) out[key.slice('media.'.length)] = value;
  }
  return out;
}

/** Le thème demande-t-il les layouts à résolution fixe (`<ratio>layout.xml`) ? */
/**
 * Tri de collection du format (`list.menuSort` dans settings.conf) :
 * `year` trie par année, toute autre valeur présente trie par titre.
 * Absent : le tri par défaut de l'hôte (titre) s'applique.
 */
export function menuSortFromConf(conf: Record<string, string>): 'title' | 'year' | undefined {
  const v = conf['list.menuSort'] ?? conf['list.menusort'];
  if (v === undefined) return undefined;
  return v.trim().toLowerCase() === 'year' ? 'year' : 'title';
}

export function fixedResLayoutsFromConf(conf: Record<string, string>): boolean {
  return confBool(conf, 'fixedResLayouts') === true;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** Ratio réduit d'un écran, au format du format : `16x9`, `4x3`, `21x9`… */
export function aspectRatioString(width: number, height: number): string {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const d = gcd(w, h);
  return `${w / d}x${h / d}`;
}

/**
 * Fichiers layout candidats pour l'écran principal, par ordre de
 * préférence : la variante de ratio d'abord, `layout.xml` en repli.
 * Les fichiers « - 0 » (écran 0) ne sont que des replis : chez RetroFE
 * ce sont des sur-layouts ADDITIFS au layout principal (badges,
 * rideaux — aucun menu), jamais des remplacements ; les choisir en
 * premier casserait les thèmes qui en fournissent un (Arcades).
 * `fixedResLayouts` ajoute la forme `<ratio>layout.xml` en tête — le
 * moteur d'origine échoue si elle manque, RetroMad replie.
 */
export function layoutFileCandidates(ratio: string, fixedRes: boolean): string[] {
  const out: string[] = [];
  if (fixedRes) out.push(`${ratio}layout.xml`);
  out.push(`layout ${ratio}.xml`, 'layout.xml', `layout ${ratio} - 0.xml`, 'layout - 0.xml');
  return out;
}

/**
 * Sur-layouts d'écran (additifs) pour l'écran 0 : RetroFE les charge
 * EN PLUS du layout principal. À fusionner via `mergeLayouts`, en
 * excluant le fichier déjà choisi comme layout principal.
 */
export function monitorLayoutCandidates(ratio: string): string[] {
  return [`layout ${ratio} - 0.xml`, 'layout - 0.xml'];
}
