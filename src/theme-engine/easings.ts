/**
 * Fonctions d'easing du moteur de thèmes RetroFE — réimplémentation propre.
 *
 * Les 22 algorithmes du format : `linear` + easeIn / easeOut / easeInOut
 * appliqués à quadratic, cubic, quartic, quintic, sine, exponential, circular.
 * Ce sont les courbes mathématiques standard (mêmes définitions que les
 * fonctions d'easing publiques de référence) : aucune ligne de code RetroFE
 * n'est reprise, seul le comportement du format est reproduit.
 *
 * Les noms sont résolus de façon tolérante : casse ignorée, suffixes
 * « quad »/« quadratic », « expo »/« exponential », « circ »/« circular »
 * acceptés indifféremment. Un nom inconnu retombe sur `linear`.
 */

export type EasingFn = (t: number) => number;

const clamp01 = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);

export const EASINGS: Record<string, EasingFn> = {
  linear: (t) => clamp01(t),

  easeInQuadratic: (t) => {
    t = clamp01(t);
    return t * t;
  },
  easeOutQuadratic: (t) => {
    t = clamp01(t);
    return 1 - (1 - t) * (1 - t);
  },
  easeInOutQuadratic: (t) => {
    t = clamp01(t);
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  },

  easeInCubic: (t) => {
    t = clamp01(t);
    return t * t * t;
  },
  easeOutCubic: (t) => {
    t = clamp01(t);
    return 1 - Math.pow(1 - t, 3);
  },
  easeInOutCubic: (t) => {
    t = clamp01(t);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  },

  easeInQuartic: (t) => {
    t = clamp01(t);
    return t * t * t * t;
  },
  easeOutQuartic: (t) => {
    t = clamp01(t);
    return 1 - Math.pow(1 - t, 4);
  },
  easeInOutQuartic: (t) => {
    t = clamp01(t);
    return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
  },

  easeInQuintic: (t) => {
    t = clamp01(t);
    return t * t * t * t * t;
  },
  easeOutQuintic: (t) => {
    t = clamp01(t);
    return 1 - Math.pow(1 - t, 5);
  },
  easeInOutQuintic: (t) => {
    t = clamp01(t);
    return t < 0.5 ? 16 * t * t * t * t * t : 1 - Math.pow(-2 * t + 2, 5) / 2;
  },

  easeInSine: (t) => {
    t = clamp01(t);
    return 1 - Math.cos((t * Math.PI) / 2);
  },
  easeOutSine: (t) => {
    t = clamp01(t);
    return Math.sin((t * Math.PI) / 2);
  },
  easeInOutSine: (t) => {
    t = clamp01(t);
    return -(Math.cos(Math.PI * t) - 1) / 2;
  },

  easeInExponential: (t) => {
    t = clamp01(t);
    return t === 0 ? 0 : Math.pow(2, 10 * t - 10);
  },
  easeOutExponential: (t) => {
    t = clamp01(t);
    return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
  },
  easeInOutExponential: (t) => {
    t = clamp01(t);
    if (t === 0) return 0;
    if (t === 1) return 1;
    return t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2;
  },

  easeInCircular: (t) => {
    t = clamp01(t);
    return 1 - Math.sqrt(1 - t * t);
  },
  easeOutCircular: (t) => {
    t = clamp01(t);
    return Math.sqrt(1 - Math.pow(t - 1, 2));
  },
  easeInOutCircular: (t) => {
    t = clamp01(t);
    return t < 0.5
      ? (1 - Math.sqrt(1 - Math.pow(2 * t, 2))) / 2
      : (Math.sqrt(1 - Math.pow(-2 * t + 2, 2)) + 1) / 2;
  },
};

/** Noms normalisés (minuscules, lettres seules) vers la clé canonique. */
const NORMALIZED: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  const families: Record<string, string[]> = {
    Quadratic: ['quadratic', 'quad'],
    Cubic: ['cubic'],
    Quartic: ['quartic', 'quart'],
    Quintic: ['quintic', 'quint'],
    Sine: ['sine'],
    Exponential: ['exponential', 'expo'],
    Circular: ['circular', 'circ'],
  };
  map['linear'] = 'linear';
  for (const [family, aliases] of Object.entries(families)) {
    for (const alias of aliases) {
      map[`easein${alias}`] = `easeIn${family}`;
      map[`easeout${alias}`] = `easeOut${family}`;
      map[`easeinout${alias}`] = `easeInOut${family}`;
    }
  }
  return map;
})();

/** Résout un nom d'algorithme du thème vers sa fonction (repli : linéaire). */
export function resolveEasing(name?: string): EasingFn {
  if (!name) return EASINGS.linear;
  const normalized = name.toLowerCase().replace(/[^a-z]/g, '');
  const key = NORMALIZED[normalized];
  return (key && EASINGS[key]) || EASINGS.linear;
}

/** Les 22 noms canoniques supportés. */
export const EASING_NAMES = Object.keys(EASINGS);
