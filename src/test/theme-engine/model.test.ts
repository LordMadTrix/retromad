import { describe, it, expect } from 'vitest';
import { matchMenuIndexFilter, parseLayoutValue } from '../../theme-engine/model';

describe('model — parseLayoutValue strict', () => {
  it('nombres, pourcentages et mots-clés', () => {
    expect(parseLayoutValue('285', 1920)).toBe(285);
    expect(parseLayoutValue('.24', 100)).toBeCloseTo(0.24);
    expect(parseLayoutValue('-1330', 1920)).toBe(-1330);
    expect(parseLayoutValue('50%', 1920)).toBe(960);
    expect(parseLayoutValue('center', 1920)).toBe(960);
    expect(parseLayoutValue('stretch', 1080)).toBe(1080);
    expect(parseLayoutValue('left', 1920)).toBe(0);
    expect(parseLayoutValue('right', 1920)).toBe(1920);
  });

  it('suffixes parasites rejetés (audit E7)', () => {
    expect(parseLayoutValue('12abc', 1920)).toBeUndefined();
    expect(parseLayoutValue('50%abc', 1920)).toBeUndefined();
    expect(parseLayoutValue('abc', 1920)).toBeUndefined();
    expect(parseLayoutValue('', 1920)).toBeUndefined();
    expect(parseLayoutValue(undefined, 1920)).toBeUndefined();
  });
});

describe('model — matchMenuIndexFilter', () => {
  it('opérateurs de comparaison', () => {
    expect(matchMenuIndexFilter('0', 0)).toBe(true);
    expect(matchMenuIndexFilter('0', 1)).toBe(false);
    expect(matchMenuIndexFilter('!0', 1)).toBe(true);
    expect(matchMenuIndexFilter('<2', 1)).toBe(true);
    expect(matchMenuIndexFilter('>2', 1)).toBe(false);
    expect(matchMenuIndexFilter('<=1', 5)).toBe(false);
    expect(matchMenuIndexFilter('<=1', 1)).toBe(true);
    expect(matchMenuIndexFilter('>=2', 0)).toBe(false);
    expect(matchMenuIndexFilter('>=2', 3)).toBe(true);
  });

  it('opérande i = menuIndex propre du porteur (audit E5)', () => {
    expect(matchMenuIndexFilter('i', 2, 2)).toBe(true);
    expect(matchMenuIndexFilter('i', 1, 2)).toBe(false);
    expect(matchMenuIndexFilter('!i', 2, 2)).toBe(false);
    expect(matchMenuIndexFilter('!i', 1, 2)).toBe(true);
    expect(matchMenuIndexFilter('<i', 1, 2)).toBe(true);
    expect(matchMenuIndexFilter('>i', 1, 2)).toBe(false);
  });

  it('filtre absent ou illisible toléré', () => {
    expect(matchMenuIndexFilter(undefined, 3)).toBe(true);
    expect(matchMenuIndexFilter('', 3)).toBe(true);
    expect(matchMenuIndexFilter('nimporte', 3)).toBe(true);
  });
});
