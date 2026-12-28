import { describe, it, expect } from 'vitest';
import { effectiveMediaSize } from '../../theme-engine/sizing';
import { ResolvedProps } from '../../theme-engine/model';

function props(partial: Partial<ResolvedProps>): ResolvedProps {
  return {
    x: 0, y: 0, xOffset: 0, yOffset: 0, alpha: 1, angle: 0, layer: 0,
    xOrigin: 0, yOrigin: 0, volume: 100, font: '', fontSize: 0, fontColor: '',
    alignment: 'left', containerWidth: 0, containerHeight: 0,
    reflection: '', reflectionScale: 0.5, reflectionDistance: 0,
    width: undefined, height: undefined,
    minWidth: undefined, maxWidth: undefined, minHeight: undefined, maxHeight: undefined,
    ...partial,
  } as ResolvedProps;
}

describe('sizing — sémantique ViewInfo de RetroFE (D4)', () => {
  it('une seule dimension imposée : l’autre suit le ratio naturel', () => {
    expect(effectiveMediaSize(props({ width: 400 }), { w: 800, h: 600 })).toEqual({ w: 400, h: 300 });
    expect(effectiveMediaSize(props({ height: 150 }), { w: 800, h: 600 })).toEqual({ w: 200, h: 150 });
  });

  it('deux dimensions imposées : boîte exacte, pas de ratio', () => {
    expect(effectiveMediaSize(props({ width: 400, height: 200 }), { w: 800, h: 600 })).toEqual({ w: 400, h: 200 });
    expect(effectiveMediaSize(props({ width: 400, height: 200 }), undefined)).toEqual({ w: 400, h: 200 });
  });

  it('maxWidth seul : réduction proportionnelle', () => {
    expect(effectiveMediaSize(props({ maxWidth: 400 }), { w: 800, h: 600 })).toEqual({ w: 400, h: 300 });
  });

  it('maxWidth et maxHeight : la borne la plus contraignante gagne', () => {
    expect(effectiveMediaSize(props({ maxWidth: 400, maxHeight: 150 }), { w: 800, h: 600 })).toEqual({ w: 200, h: 150 });
  });

  it('minWidth seul : agrandissement proportionnel', () => {
    expect(effectiveMediaSize(props({ minWidth: 200 }), { w: 100, h: 50 })).toEqual({ w: 200, h: 100 });
  });

  it('les deux dimensions sous le minimum : bornées indépendamment (distorsion du format)', () => {
    expect(effectiveMediaSize(props({ minWidth: 200, minHeight: 200 }), { w: 100, h: 50 })).toEqual({ w: 200, h: 200 });
  });

  it('aucune contrainte : dimensions naturelles', () => {
    expect(effectiveMediaSize(props({}), { w: 800, h: 600 })).toEqual({ w: 800, h: 600 });
  });

  it('sans dimensions naturelles ni boîte exacte : indéterminé', () => {
    expect(effectiveMediaSize(props({ width: 400 }), undefined)).toBeUndefined();
    expect(effectiveMediaSize(props({}), undefined)).toBeUndefined();
  });

  it('dimension imposée + borne max : la borne s’applique après le ratio', () => {
    // width=800 imposé -> 800x600 par ratio, puis maxHeight=300 -> 400x300.
    expect(effectiveMediaSize(props({ width: 800, maxHeight: 300 }), { w: 800, h: 600 })).toEqual({ w: 400, h: 300 });
  });
});
