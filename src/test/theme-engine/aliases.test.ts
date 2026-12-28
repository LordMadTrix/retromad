import { describe, it, expect } from 'vitest';
import {
  collectionFolderCandidates,
  matchByCollectionName,
  normalizeCollectionKey,
} from '../../theme-engine/aliases';

/**
 * Alias de collections (V3) : les thèmes RetroFE nomment leurs
 * dossiers à leur façon (« Super Nintendo », « Nintendo Game Boy »…)
 * alors que les données RetroMad portent d'autres noms
 * (« Super Nintendo Entertainment System », « Game Boy »…). La
 * résolution essaie le nom exact, puis les alias connus, puis des
 * variantes dérivées, avec une correspondance normalisée
 * (casse/accents/ponctuation ignorés).
 */
describe('aliases de collections', () => {
  it('normalise casse, accents et ponctuation', () => {
    expect(normalizeCollectionKey('Super Nintendo Entertainment System')).toBe(
      'supernintendoentertainmentsystem'
    );
    expect(normalizeCollectionKey('Pokémon Édition Spéciale')).toBe('pokemoneditionspeciale');
    expect(normalizeCollectionKey('PC-Engine / TurboGrafx-16')).toBe('pcengineturbografx16');
    expect(normalizeCollectionKey('  Atari 2600 (VCS) ')).toBe('atari2600vcs');
  });

  it('le nom exact est toujours le premier candidat', () => {
    const c = collectionFolderCandidates('Super Nintendo');
    expect(c[0]).toBe('Super Nintendo');
  });

  it('« Super Nintendo » (thème) trouve le nom des données et inversement', () => {
    expect(collectionFolderCandidates('Super Nintendo')).toContain(
      'Super Nintendo Entertainment System'
    );
    expect(collectionFolderCandidates('Super Nintendo Entertainment System')).toContain(
      'Super Nintendo'
    );
  });

  it('« Game Boy » (données) trouve « Nintendo Game Boy » (thème Ergo Proxy)', () => {
    expect(collectionFolderCandidates('Game Boy')).toContain('Nintendo Game Boy');
    expect(collectionFolderCandidates('Nintendo Game Boy')).toContain('Game Boy');
  });

  it('variantes dérivées : parenthèses et segments de « / »', () => {
    const c = collectionFolderCandidates('Sega Mega Drive / Genesis');
    expect(c).toContain('Sega Mega Drive');
    expect(c).toContain('Genesis');
    expect(collectionFolderCandidates('Atari 2600 (VCS)')).toContain('Atari 2600');
  });

  it('variante tiret : le dossier écrit par l’export Musée est candidat', () => {
    // L'export écrit « Sega Mega Drive - Genesis » (« / » interdit dans
    // un nom de dossier Windows) : le moteur doit pouvoir le relire.
    expect(collectionFolderCandidates('Sega Mega Drive / Genesis')).toContain(
      'Sega Mega Drive - Genesis'
    );
    expect(collectionFolderCandidates('PC-Engine / TurboGrafx-16')).toContain(
      'PC-Engine - TurboGrafx-16'
    );
  });

  it('aucun doublon dans les candidats', () => {
    const c = collectionFolderCandidates('Super Nintendo');
    expect(new Set(c).size).toBe(c.length);
  });

  it('matchByCollectionName résout dans les deux sens', () => {
    const dataNames = [
      { name: 'Main' },
      { name: 'Super Nintendo Entertainment System' },
      { name: 'Game Boy' },
      { name: 'Sony PlayStation' },
    ];
    expect(matchByCollectionName('Super Nintendo', dataNames)?.name).toBe(
      'Super Nintendo Entertainment System'
    );
    expect(matchByCollectionName('Nintendo Game Boy', dataNames)?.name).toBe('Game Boy');
    expect(matchByCollectionName('Sony PlayStation', dataNames)?.name).toBe('Sony PlayStation');
    expect(matchByCollectionName('Vectrex', dataNames)).toBeUndefined();
  });
});
