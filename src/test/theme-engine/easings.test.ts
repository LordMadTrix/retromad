import { describe, it, expect } from 'vitest';
import { EASINGS, EASING_NAMES, resolveEasing } from '../../theme-engine/easings';

describe('easings RetroFE', () => {
  it('expose exactement 22 algorithmes', () => {
    expect(EASING_NAMES).toHaveLength(22);
    expect(Object.keys(EASINGS)).toHaveLength(22);
  });

  it('tous les easings valent 0 en t=0 et 1 en t=1 (bornes)', () => {
    for (const [name, fn] of Object.entries(EASINGS)) {
      expect(fn(0), name).toBeCloseTo(0, 6);
      expect(fn(1), name).toBeCloseTo(1, 6);
    }
  });

  it('valeurs de référence connues', () => {
    expect(EASINGS.linear(0.37)).toBeCloseTo(0.37);
    expect(EASINGS.easeInQuadratic(0.5)).toBeCloseTo(0.25);
    expect(EASINGS.easeOutQuadratic(0.5)).toBeCloseTo(0.75);
    expect(EASINGS.easeInCubic(0.5)).toBeCloseTo(0.125);
    expect(EASINGS.easeInOutSine(0.5)).toBeCloseTo(0.5);
    expect(EASINGS.easeInExponential(0)).toBe(0);
    expect(EASINGS.easeOutExponential(1)).toBe(1);
    expect(EASINGS.easeInCircular(1)).toBeCloseTo(1);
  });

  it('résolution tolérante des noms du format', () => {
    expect(resolveEasing('easeinquadratic')).toBe(EASINGS.easeInQuadratic);
    expect(resolveEasing('easeInQuadratic')).toBe(EASINGS.easeInQuadratic);
    expect(resolveEasing('easeoutexpo')).toBe(EASINGS.easeOutExponential);
    expect(resolveEasing('easeinoutcirc')).toBe(EASINGS.easeInOutCircular);
    expect(resolveEasing('easeinoutquintic')).toBe(EASINGS.easeInOutQuintic);
    expect(resolveEasing(undefined)).toBe(EASINGS.linear);
    expect(resolveEasing('nimportequoi')).toBe(EASINGS.linear);
  });

  it('clamp les entrées hors [0,1]', () => {
    expect(EASINGS.easeInCubic(-1)).toBeCloseTo(0);
    expect(EASINGS.easeInCubic(2)).toBeCloseTo(1);
  });
});
