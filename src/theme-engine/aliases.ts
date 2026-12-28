/**
 * Alias de noms de collections du moteur de thèmes RetroFE (V3).
 *
 * Les thèmes communautaires nomment leurs dossiers de collections à la
 * manière RetroFE / CoinOPS (« Super Nintendo Entertainment System »,
 * « Nintendo Game Boy »…), alors que le catalogue RetroMad utilise ses
 * propres noms (« Super Nintendo », « Game Boy »…). Sans correspondance,
 * l'artwork système d'un thème (ex. Ergo Proxy) ne se lie pas aux
 * systèmes de RetroMad.
 *
 * Ce module fournit, pour un nom de collection RetroMad, la liste
 * ordonnée des noms de dossiers à tenter dans l'arborescence d'un
 * thème : le nom exact d'abord, puis les alias connus, puis des
 * variantes dérivées (sans parenthèses, parties autour de « / »). Le
 * résolveur de médias essaie chaque candidat dans l'ordre et sa
 * cascade d'échecs (URL en erreur écartée, candidat suivant) fait le
 * reste — aucun renommage de dossier n'est nécessaire.
 */

/**
 * Clé de comparaison d'un nom de collection : minuscules, accents
 * retirés, tout caractère non alphanumérique supprimé. Deux noms qui
 * ne diffèrent que par la casse, les accents ou la ponctuation ont la
 * même clé.
 */
export function normalizeCollectionKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // marques diacritiques combinantes U+0300–U+036F
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

/**
 * Groupes d'alias raisonnés : pour un même système, le nom RetroMad
 * et les noms de dossiers usuels des thèmes RetroFE / CoinOPS. La
 * correspondance est BIDIRECTIONNELLE : quel que soit le nom de
 * départ (données ou thème), tout le groupe est candidat. Seuls les
 * systèmes dont les noms diffèrent entre les deux mondes y figurent ;
 * les autres se résolvent par le nom exact et les variantes dérivées.
 */
const ALIAS_GROUPS: string[][] = [
  ['Super Nintendo', 'Super Nintendo Entertainment System', 'SNES'],
  ['Nintendo Entertainment System', 'NES'],
  ['Game Boy', 'Nintendo Game Boy', 'GB'],
  ['Game Boy Color', 'Nintendo Game Boy Color', 'GBC'],
  ['Game Boy Advance', 'Nintendo Game Boy Advance', 'GBA'],
  ['Nintendo 64', 'N64'],
  ['Nintendo GameCube', 'GameCube'],
  ['Nintendo DS', 'DS'],
  ['Nintendo 3DS', '3DS'],
  ['Sony PlayStation', 'PlayStation', 'PSX', 'PS1'],
  ['Sony PlayStation 2', 'PlayStation 2', 'PS2'],
  ['Sony PlayStation 3', 'PlayStation 3', 'PS3'],
  ['Sony PlayStation 4', 'PlayStation 4', 'PS4'],
  ['Sony PlayStation Vita', 'PlayStation Vita', 'PS Vita'],
  ['PlayStation Portable', 'Sony PlayStation Portable', 'PSP'],
  ['Sega Mega Drive / Genesis', 'Sega Genesis', 'Sega Mega Drive', 'Genesis', 'Mega Drive'],
  ['Sega Master System', 'Master System'],
  ['Sega Game Gear', 'Game Gear'],
  ['Sega Saturn', 'Saturn'],
  ['Sega Dreamcast', 'Dreamcast'],
  ['Sega 32X (Super 32X)', 'Sega 32X', '32X'],
  ['PC-Engine / TurboGrafx-16', 'NEC TurboGrafx-16', 'TurboGrafx-16', 'PC Engine', 'PC-Engine'],
  ['Atari 2600 (VCS)', 'Atari 2600'],
  ['Atari 7800 ProSystem', 'Atari 7800'],
  ['SNK Neo-Geo MVS/AES', 'SNK Neo Geo', 'Neo Geo', 'Neo-Geo'],
  ['SNK Neo Geo Pocket Color', 'Neo Geo Pocket Color'],
  ['Commodore Amiga 500', 'Commodore Amiga', 'Amiga'],
  ['Microsoft Xbox', 'Xbox'],
  ['Microsoft Xbox 360', 'Xbox 360'],
  ['Arcade MAME / FinalBurn Neo', 'Arcade', 'MAME'],
];

/** Index normalisé : clé d'un nom → son groupe d'alias complet. */
const ALIAS_INDEX = new Map<string, string[]>();
for (const group of ALIAS_GROUPS) {
  for (const name of group) ALIAS_INDEX.set(normalizeCollectionKey(name), group);
}

/**
 * Noms de dossiers candidats pour une collection, par ordre de
 * préférence : nom exact, alias connus, variantes dérivées (nom sans
 * parenthèses, chaque partie autour de « / »). Liste dédupliquée.
 */
export function collectionFolderCandidates(name: string): string[] {
  const out: string[] = [];
  const push = (v?: string) => {
    const t = (v ?? '').trim();
    if (t && !out.includes(t)) out.push(t);
  };
  push(name);
  for (const alias of ALIAS_INDEX.get(normalizeCollectionKey(name)) ?? []) push(alias);
  push(name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' '));
  for (const part of name.split('/')) push(part);
  // Variante « tiret » : l'export Musée (et les dossiers Windows qui ne
  // peuvent pas contenir « / ») écrivent « Sega Mega Drive - Genesis ».
  if (name.includes('/')) {
    push(name.replace(/\s*\/\s*/g, ' - '));
    push(name.replace(/\s*\/\s*/g, '-'));
  }
  return out;
}

/**
 * Retrouve l'élément dont le nom correspond à un nom de collection
 * venu d'un thème ou d'un fichier du format (`.sub`, référence de
 * playlist croisée…) : égalité normalisée d'abord, puis alias.
 */
export function matchByCollectionName<T extends { name: string }>(
  candidate: string,
  items: readonly T[]
): T | undefined {
  const key = normalizeCollectionKey(candidate);
  if (!key) return undefined;
  const direct = items.find((i) => normalizeCollectionKey(i.name) === key);
  if (direct) return direct;
  return items.find((i) =>
    collectionFolderCandidates(i.name).some((a) => normalizeCollectionKey(a) === key)
  );
}
