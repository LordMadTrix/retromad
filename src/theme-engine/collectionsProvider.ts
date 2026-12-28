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

export type PlaylistName = 'all' | 'favorites';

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
      rating: md.rating !== undefined ? String(md.rating) : undefined,
      firstLetter: firstLetterOf(game.cleanTitle || game.title),
      playCount: String(game.playCount ?? 0),
      isFavorite: game.favorite ? 'true' : 'false',
      isLastPlayed: game.lastPlayed ? 'true' : 'false',
      lastPlayed: game.lastPlayed,
      timeSpent: game.playTimeMinutes !== undefined ? String(game.playTimeMinutes) : undefined,
      story: md.synopsis,
      file: game.filename,
    },
    media: {
      logo: mediaUrl(game.media?.wheel),
      screenshot: mediaUrl(game.media?.snap),
      screentitle: mediaUrl(game.media?.titleScreen),
      boxart: mediaUrl(game.media?.boxart2d),
      artwork_front: mediaUrl(game.media?.boxart2d),
      medium_front: mediaUrl(game.media?.boxart3d),
      fanart: mediaUrl(game.media?.fanart),
      video: mediaUrl(game.media?.video),
    },
  };
}

export function systemToEngineItem(system: System, gameCount: number): EngineItem {
  return {
    id: `system:${system.id}`,
    name: system.name,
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

/** Niveau 2 : jeux d'un système, triés par titre, playlist complète ou favoris. */
export function buildGameItems(
  data: LibraryData,
  systemId: string,
  playlist: PlaylistName
): EngineItem[] {
  const system = data.systems.find((s) => s.id === systemId);
  return data.games
    .filter((g) => g.systemId === systemId && (playlist === 'all' || g.favorite))
    .sort((a, b) => (a.cleanTitle || a.title).localeCompare(b.cleanTitle || b.title))
    .map((g) => gameToEngineItem(g, system));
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
