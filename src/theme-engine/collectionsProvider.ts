/**
 * Fournisseur de collections du moteur de thèmes RetroFE.
 *
 * Adapte les données RetroMad (firmes, systèmes, jeux) au modèle
 * « collections / items / playlists » du moteur :
 *   niveau 0 « Main »   → les firmes qui ont des jeux ;
 *   niveau 1 (firme)    → ses systèmes qui ont des jeux ;
 *   niveau 2 (système)  → ses jeux, playlist complète ou favoris.
 *
 * Les identifiants d'items sont préfixés (`company:…`, `system:…`, `game:…`)
 * pour que la vue retrouve l'objet source. Les médias des jeux sont traduits
 * vers les types RetroFE selon la correspondance de la spécification §4.3
 * (wheel → logo, snap → screenshot, boxart2d → artwork_front…).
 */

import { Company, Game, System } from '../types/core';
import { resolveMediaUrl } from '../utils/media';
import { EngineItem } from './runtime';
import { matchByCollectionName } from './aliases';

/**
 * Identifiant de playlist : `all`, `favorites`, `lastplayed` ou
 * `genre:<genre>`. Le `name` d'une définition est le nom au sens du
 * format (celui que les filtres `playlist="…"` des thèmes comparent).
 */
export type PlaylistName = string;

export interface PlaylistDef {
  id: PlaylistName;
  name: string;
}

/** Tris de collection supportés (équivalents `list.menuSort` du format). */
export type GameSort = 'title' | 'year';

function firstLetterOf(title: string): string {
  const m = title.trim().match(/[A-Za-z0-9]/);
  return m ? m[0].toUpperCase() : '#';
}

function yearOf(releaseDate?: string): string | undefined {
  if (!releaseDate) return undefined;
  const m = releaseDate.match(/\d{4}/);
  return m ? m[0] : undefined;
}

function mediaUrl(path?: string): string | undefined {
  if (!path || path.trim() === '') return undefined;
  return resolveMediaUrl(path);
}

export function gameToEngineItem(game: Game, system?: System): EngineItem {
  const md = game.metadata ?? {};
  return {
    id: `game:${game.id}`,
    name: game.cleanTitle || game.title,
    metadata: {
      title: game.cleanTitle || game.title,
      year: yearOf(md.releaseDate),
      manufacturer: md.publisher ?? system?.manufacturer,
      developer: md.developer,
      genre: md.genres && md.genres.length > 0 ? md.genres.join(', ') : undefined,
      numberPlayers: md.players,
      // Métadonnées de contrôles (V3) : ScreenScraper ne les fournit
      // pas (vérifié dans la doc de l'API jeuInfos) — ces champs
      // restent vides tant qu'aucune source ne les alimente, et les
      // types nommés du moteur répondent alors vide proprement.
      ctrlType: md.ctrlType,
      numberButtons: md.numberButtons,
      joyWays: md.joyWays,
      numberJoyWays: md.joyWays,
      rating: md.rating !== undefined ? String(md.rating) : undefined,
      firstLetter: firstLetterOf(game.cleanTitle || game.title),
      playCount: String(game.playCount ?? 0),
      isFavorite: game.favorite ? 'yes' : 'no',
      isLastPlayed: game.lastPlayed ? 'yes' : 'no',
      lastPlayed: game.lastPlayed,
      timeSpent: game.playTimeMinutes !== undefined ? String(game.playTimeMinutes) : undefined,
      story: md.synopsis,
      file: game.filename,
      fileBase: game.filename.replace(/\.[^.]*$/, ''),
    },
    media: {
      logo: mediaUrl(game.media?.wheel),
      screenshot: mediaUrl(game.media?.snap),
      screentitle: mediaUrl(game.media?.titleScreen),
      boxart: mediaUrl(game.media?.boxart2d),
      artwork_front: mediaUrl(game.media?.boxart2d),
      medium_front: mediaUrl(game.media?.boxart3d),
      fanart: mediaUrl(game.media?.fanart),
      marquee: mediaUrl(game.media?.marquee),
      video: mediaUrl(game.media?.video),
    },
  };
}

export function systemToEngineItem(system: System, gameCount: number): EngineItem {
  return {
    id: `system:${system.id}`,
    name: system.name,
    isCollection: true,
    metadata: {
      title: system.name,
      year: String(system.releaseYear),
      manufacturer: system.manufacturer,
      genre: system.generation,
      collectionSize: String(gameCount),
      firstLetter: firstLetterOf(system.name),
    },
    media: {
      logo: mediaUrl(system.logoUrl),
    },
  };
}

export function companyToEngineItem(company: Company, _systemCount: number, gameCount: number): EngineItem {
  void _systemCount;
  return {
    id: `company:${company.id}`,
    name: company.name,
    isCollection: true,
    metadata: {
      title: company.name,
      year: String(company.founded),
      manufacturer: company.name,
      collectionSize: String(gameCount),
      firstLetter: firstLetterOf(company.name),
    },
    media: {},
  };
}

export interface LibraryData {
  companies: Company[];
  systems: System[];
  games: Game[];
  hiddenCompanyIds?: string[];
  hiddenSystemIds?: string[];
  companyOrder?: string[];
}

/** Niveau 0 : firmes ayant au moins un jeu (ordre et masquages du kiosque respectés). */
export function buildMainItems(data: LibraryData): EngineItem[] {
  const gamesBySystem = new Map<string, number>();
  for (const g of data.games) gamesBySystem.set(g.systemId, (gamesBySystem.get(g.systemId) ?? 0) + 1);
  const hiddenSystems = new Set(data.hiddenSystemIds ?? []);
  const hiddenCompanies = new Set(data.hiddenCompanyIds ?? []);
  const systemsByCompany = new Map<string, System[]>();
  for (const s of data.systems) {
    if (hiddenSystems.has(s.id)) continue;
    if ((gamesBySystem.get(s.id) ?? 0) === 0) continue;
    const arr = systemsByCompany.get(s.companyId) ?? [];
    arr.push(s);
    systemsByCompany.set(s.companyId, arr);
  }
  const order = data.companyOrder ?? [];
  const sorted = [...data.companies].sort((a, b) => {
    const ia = order.indexOf(a.id);
    const ib = order.indexOf(b.id);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    return a.name.localeCompare(b.name);
  });
  const items: EngineItem[] = [];
  for (const company of sorted) {
    if (hiddenCompanies.has(company.id)) continue;
    const systems = systemsByCompany.get(company.id) ?? [];
    if (systems.length === 0) continue;
    const gameCount = systems.reduce((sum, s) => sum + (gamesBySystem.get(s.id) ?? 0), 0);
    items.push(companyToEngineItem(company, systems.length, gameCount));
  }
  return items;
}

/** Niveau 1 : systèmes d'une firme ayant au moins un jeu. */
export function buildCompanyItems(data: LibraryData, companyId: string): EngineItem[] {
  const hiddenSystems = new Set(data.hiddenSystemIds ?? []);
  const counts = new Map<string, number>();
  for (const g of data.games) counts.set(g.systemId, (counts.get(g.systemId) ?? 0) + 1);
  return data.systems
    .filter((s) => s.companyId === companyId && !hiddenSystems.has(s.id) && (counts.get(s.id) ?? 0) > 0)
    .sort((a, b) => a.releaseYear - b.releaseYear || a.name.localeCompare(b.name))
    .map((s) => systemToEngineItem(s, counts.get(s.id) ?? 0));
}

/**
 * Playlists disponibles pour un système : complète, favoris, dernièrement
 * joués (si l'historique existe) et une playlist par genre présent —
 * les playlists par métadonnée du format.
 */
export function buildPlaylistDefs(data: LibraryData, systemId: string): PlaylistDef[] {
  const games = data.games.filter((g) => g.systemId === systemId);
  const defs: PlaylistDef[] = [{ id: 'all', name: 'all' }];
  // Favoris seulement si au moins un jeu est favori (évite un menu vide,
  // comme pour lastplayed conditionné à l'historique).
  if (games.some((g) => g.favorite)) defs.push({ id: 'favorites', name: 'favorites' });
  if (games.some((g) => g.lastPlayed)) defs.push({ id: 'lastplayed', name: 'lastplayed' });
  const genres = new Set<string>();
  for (const g of games) {
    for (const genre of g.metadata?.genres ?? []) {
      if (genre.trim()) genres.add(genre.trim());
    }
  }
  for (const genre of [...genres].sort((a, b) => a.localeCompare(b))) {
    defs.push({ id: `genre:${genre}`, name: genre });
  }
  return defs;
}

/** Niveau 2 : jeux d'un système pour une playlist donnée. */
export function buildGameItems(
  data: LibraryData,
  systemId: string,
  playlist: PlaylistName,
  sort: GameSort = 'title'
): EngineItem[] {
  const system = data.systems.find((s) => s.id === systemId);
  let games = data.games.filter((g) => g.systemId === systemId);
  if (playlist === 'favorites') {
    games = games.filter((g) => g.favorite);
  } else if (playlist === 'lastplayed') {
    games = games
      .filter((g) => g.lastPlayed)
      .sort((a, b) => String(b.lastPlayed).localeCompare(String(a.lastPlayed)));
    return games.map((g) => gameToEngineItem(g, system));
  } else if (playlist.startsWith('genre:')) {
    const genre = playlist.slice('genre:'.length);
    games = games.filter((g) => (g.metadata?.genres ?? []).some((x) => x.trim() === genre));
  }
  const byTitle = (a: Game, b: Game) => (a.cleanTitle || a.title).localeCompare(b.cleanTitle || b.title);
  if (sort === 'year') {
    games.sort(
      (a, b) =>
        String(a.metadata?.releaseDate ?? '9999').localeCompare(String(b.metadata?.releaseDate ?? '9999')) ||
        byTitle(a, b)
    );
  } else {
    games.sort(byTitle);
  }
  return games.map((g) => gameToEngineItem(g, system));
}

/**
 * Playlists nommées libres du format (V3) : fichiers
 * `collections/<collection>/playlists/<nom>.txt`, une référence de jeu
 * par ligne (nom de fichier sans extension). Références croisées :
 * `_<Collection>:<jeu>` pioche dans une autre collection, `*` inclut
 * toute la collection visée. Les noms de collections des fichiers se
 * rapprochent des systèmes RetroMad par alias (voir aliases.ts).
 */
export interface FilePlaylistDef extends PlaylistDef {
  /** Lignes utiles du fichier (références de jeux). */
  lines: string[];
}

/** Découpe un fichier de playlist / .sub en références utiles. */
export function parseNameListFile(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith(';'));
}

function fileBaseOf(game: Game): string {
  return game.filename.replace(/\.[^.]*$/, '');
}

function findGameByFileBase(games: Game[], fileBase: string): Game | undefined {
  const key = fileBase.toLowerCase();
  return games.find((g) => fileBaseOf(g).toLowerCase() === key);
}

/**
 * Résout les références d'un fichier de liste (playlist ou .sub)
 * contre la bibliothèque : références locales au système propriétaire,
 * références croisées `_<Collection>:<jeu>`, et `*` (toute la
 * collection). Dédupliqué, trié par titre.
 */
export function resolveNameListRefs(
  data: LibraryData,
  ownSystemId: string,
  lines: string[],
  preserveOrder = false
): EngineItem[] {
  const byId = new Map<string, Game>();
  const addGame = (g: Game | undefined) => {
    if (g && !byId.has(g.id)) byId.set(g.id, g);
  };
  const addWholeSystem = (systemId: string) => {
    for (const g of data.games) if (g.systemId === systemId) addGame(g);
  };
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('_')) {
      const sep = line.indexOf(':');
      if (sep <= 1) continue;
      const system = matchByCollectionName(line.slice(1, sep), data.systems);
      if (!system) continue;
      const ref = line.slice(sep + 1).trim();
      if (ref === '*') addWholeSystem(system.id);
      else addGame(findGameByFileBase(data.games.filter((g) => g.systemId === system.id), ref));
    } else if (line === '*') {
      addWholeSystem(ownSystemId);
    } else {
      addGame(findGameByFileBase(data.games.filter((g) => g.systemId === ownSystemId), line));
    }
  }
  const ordered = [...byId.values()];
  // Par défaut (sous-collections .sub) : tri par titre, comme les
  // collections RetroFE. Pour une playlist fichier, l'ordre du fichier
  // fait foi (preserveOrder) : l'ordre d'insertion de la Map le conserve.
  if (!preserveOrder) {
    ordered.sort((a, b) => (a.cleanTitle || a.title).localeCompare(b.cleanTitle || b.title));
  }
  const systemOf = (g: Game) => data.systems.find((s) => s.id === g.systemId);
  return ordered.map((g) => gameToEngineItem(g, systemOf(g)));
}

/** Items d'une playlist nommée libre : l'ordre du fichier est conservé. */
export function buildFilePlaylistItems(
  data: LibraryData,
  ownSystemId: string,
  def: FilePlaylistDef
): EngineItem[] {
  return resolveNameListRefs(data, ownSystemId, def.lines, true);
}

/**
 * Sous-collections `.sub` du format (V3) : un dossier
 * `collections/<Nom>/` contenant des fichiers `<Collection>.sub`
 * définit une collection virtuelle dont les jeux sont piochés dans
 * les collections nommées par les fichiers (fichier vide = toute la
 * collection). Elle apparaît comme un item de la collection Main.
 */
export interface SubCollectionDef {
  /** Nom du dossier (nom de la sous-collection). */
  name: string;
  /** Fichiers .sub : nom de collection référencée + lignes utiles. */
  files: { collectionName: string; lines: string[] }[];
}

/** Item de Main représentant une sous-collection .sub. */
export function subCollectionToEngineItem(def: SubCollectionDef, gameCount: number): EngineItem {
  return {
    id: `sub:${def.name}`,
    name: def.name,
    isCollection: true,
    metadata: {
      title: def.name,
      collectionSize: String(gameCount),
      firstLetter: firstLetterOf(def.name),
    },
    media: {},
  };
}

/** Jeux d'une sous-collection .sub (fusion des collections référencées). */
export function buildSubCollectionItems(data: LibraryData, def: SubCollectionDef): EngineItem[] {
  const byId = new Map<string, Game>();
  for (const file of def.files) {
    const system = matchByCollectionName(file.collectionName, data.systems);
    if (!system) continue;
    if (file.lines.length === 0) {
      // Fichier .sub vide : toute la collection, selon ses règles.
      for (const g of data.games) if (g.systemId === system.id) byId.set(g.id, g);
    } else {
      for (const item of resolveNameListRefs(data, system.id, file.lines)) {
        const g = gameOfItem(data, item);
        if (g) byId.set(g.id, g);
      }
    }
  }
  const games = [...byId.values()].sort((a, b) =>
    (a.cleanTitle || a.title).localeCompare(b.cleanTitle || b.title)
  );
  return games.map((g) => gameToEngineItem(g, data.systems.find((s) => s.id === g.systemId)));
}

/** Retrouve le jeu source d'un item (ou undefined). */
export function gameOfItem(data: LibraryData, item: EngineItem): Game | undefined {
  if (!item.id.startsWith('game:')) return undefined;
  const id = item.id.slice('game:'.length);
  return data.games.find((g) => g.id === id);
}

/** Retrouve le système source d'un item (ou undefined). */
export function systemOfItem(data: LibraryData, item: EngineItem): System | undefined {
  if (!item.id.startsWith('system:')) return undefined;
  const id = item.id.slice('system:'.length);
  return data.systems.find((s) => s.id === id);
}

/** Retrouve la firme source d'un item (ou undefined). */
export function companyOfItem(data: LibraryData, item: EngineItem): Company | undefined {
  if (!item.id.startsWith('company:')) return undefined;
  const id = item.id.slice('company:'.length);
  return data.companies.find((c) => c.id === id);
}
