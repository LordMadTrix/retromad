/**
 * Modèle de scène du moteur de thèmes RetroFE — réimplémentation propre du
 * format (structure XML et sémantique), sans reprise de code RetroFE (GPL v3).
 *
 * Le modèle conserve les attributs XML sous forme de chaînes brutes : leur
 * interprétation (nombres, pourcentages, mots-clés `center` / `stretch`)
 * dépend de la taille de la scène et se fait dans le runtime.
 */

export type ElementKind =
  | 'image'
  | 'video'
  | 'text'
  | 'reloadableImage'
  | 'reloadableText'
  | 'reloadableVideo'
  | 'reloadableAudio'
  | 'reloadableScrollingText'
  | 'reloadableHiscores'
  | 'statusText'
  | 'container'
  | 'menu';

/** Un pas d'animation : une propriété interpolée dans un `<set>`. */
export interface AnimStep {
  /** Propriété animée (x, y, alpha, width, volume, layer, nop…). */
  type: string;
  /** Valeur de départ brute ; absente = valeur courante au démarrage du set. */
  from?: string;
  /** Valeur d'arrivée brute (nombre, %, mot-clé symbolique). */
  to?: string;
  /** Nom d'algorithme d'easing (défaut : linear). */
  algorithm?: string;
  /** Filtre playlist porté par l'`<animate>` (vu dans le thème Arcades). */
  playlistFilter?: string[];
  /** Filtre `menuIndex` porté par l'`<animate>`. */
  menuIndexFilter?: string;
}

/** Un `<set>` : des pas simultanés pendant `duration` secondes. */
export interface AnimSet {
  duration: number;
  steps: AnimStep[];
}

/** Un bloc `<onÉvénement>` : des sets séquentiels, avec filtres éventuels. */
export interface AnimBlock {
  /** Nom d'événement, ex. `onEnter`, `onMenuIdle`, `onGameEnter`. */
  event: string;
  sets: AnimSet[];
  /** Filtre `menuIndex` brut (`0`, `!0`, `<1`, `>0`, `i`). */
  menuIndexFilter?: string;
  /** Filtre `playlist` porté par le bloc (liste de noms). */
  playlistFilter?: string[];
}

/** Un `<item>` de menu : position relative à l'item sélectionné (0). */
export interface MenuItemDef {
  relativeIndex: number;
  selected: boolean;
  props: Record<string, string>;
  animations: AnimBlock[];
}

/** Définition d'un `<menu>`. */
export interface MenuDef {
  menuIndex: number;
  /**
   * Attribut `textFallback` du `<menu>` : si vrai, un item sans média
   * résolu est dessiné en texte (son titre). Sinon, rien n'est dessiné.
   */
  textFallback: boolean;
  /** `custom` (V1) ou `vertical` (V2). */
  type: string;
  orientation: 'horizontal' | 'vertical';
  imageType?: string;
  videoType?: string;
  mode?: string;
  scrollTime: number;
  scrollAcceleration: number;
  minScrollTime: number;
  itemDefaults: Record<string, string>;
  /** Animations définies dans `<itemDefaults>` : appliquées à chaque item. */
  itemDefaultsAnimations: AnimBlock[];
  items: MenuItemDef[];
}

/** Un élément de scène. */
export interface ThemeElement {
  kind: ElementKind;
  /** Attributs XML bruts, casse d'origine respectée. */
  props: Record<string, string>;
  animations: AnimBlock[];
  /** Contenu texte (pour `<text>` sans attribut `value`). */
  textContent?: string;
  /** Présent si kind === 'menu'. */
  menu?: MenuDef;
}

/** Un layout complet (layout.xml ou splash.xml). */
export interface ThemeLayout {
  width: number;
  height: number;
  font?: string;
  loadFontSize?: number;
  fontColor?: string;
  elements: ThemeElement[];
  /** Sons d'interface : type (`load`, `highlight`, `select`, `unload`) → src relatif. */
  sounds: Record<string, string>;
  /** Avertissements de parsing (éléments ignorés, balises réparées…). */
  warnings: string[];
}

/** Propriétés numériques résolues d'un élément à un instant donné. */
export interface ResolvedProps {
  x: number;
  y: number;
  xOffset: number;
  yOffset: number;
  /** Origines normalisées : 0 = left/top, 0.5 = center, 1 = right/bottom (animables). */
  xOrigin: number;
  yOrigin: number;
  width?: number;
  height?: number;
  maxWidth?: number;
  maxHeight?: number;
  minWidth?: number;
  minHeight?: number;
  alpha: number;
  angle: number;
  layer: number;
  volume: number;
  fontSize?: number;
  backgroundColor?: string;
  backgroundAlpha?: number;
  /** Conteneur de rognage (coordonnées du layout) ; largeur/hauteur ≤ 0 = pas de rognage. */
  containerX: number;
  containerY: number;
  containerWidth: number;
  containerHeight: number;
  /** Reflet : chaîne contenant `top`/`bottom`/`left`/`right` (vide = aucun). */
  reflection: string;
  reflectionDistance: number;
  /** Hauteur/largeur du reflet en fraction de l'original (défaut format : 0,25). */
  reflectionScale: number;
  reflectionAlpha: number;
  /** Décalage courant du texte défilant (px du layout, ≤ 0). */
  scrollOffset: number;
}

/**
 * Interprète une valeur brute du format :
 * - nombre (`"285"`, `".24"`, `"-1330"`) → tel quel ;
 * - pourcentage (`"50%"`) → fraction de `basis` ;
 * - `stretch` → `basis` ;
 * - `center` → `basis / 2` ; `left`/`top` → 0 ; `right`/`bottom` → `basis` ;
 * - vide/absent/non numérique → `undefined`.
 */
export function parseLayoutValue(raw: string | undefined, basis: number): number | undefined {
  if (raw === undefined) return undefined;
  const v = raw.trim();
  if (v === '') return undefined;
  const lower = v.toLowerCase();
  if (lower === 'stretch') return basis;
  if (lower === 'center') return basis / 2;
  if (lower === 'left' || lower === 'top') return 0;
  if (lower === 'right' || lower === 'bottom') return basis;
  // Nombre strict (optionnellement suivi de %) : tout suffixe parasite
  // rend la valeur invalide, comme le parseur d'origine.
  const m = /^(-?(?:\d+\.?\d*|\.\d+))(%)?$/.exec(lower);
  if (!m) return undefined;
  const n = Number.parseFloat(m[1]);
  if (!Number.isFinite(n)) return undefined;
  return m[2] === '%' ? (n / 100) * basis : n;
}

/** Lit un nombre brut avec repli (durées, layer, menuIndex…). */
export function parseNumber(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

/** Drapeaux déduits de l'attribut `mode` d'un élément rechargeable ou d'un menu. */
export interface ModeFlags {
  system: boolean;
  layout: boolean;
  common: boolean;
  menu: boolean;
}

/**
 * Analyse l'attribut `mode` selon les règles du format (vérifiées dans le
 * parseur d'origine) :
 * - `system` → system ; `layout` → layout ; `common` → common ;
 * - `systemlayout` → system + layout ; `commonlayout` → common + layout ;
 * - `menu` → menu (présent dans le format, sans effet de résolution).
 * Absent ou inconnu : aucun drapeau (résolution par défaut).
 */
export function parseModeFlags(mode: string | undefined): ModeFlags {
  switch ((mode ?? '').trim().toLowerCase()) {
    case 'system':
      return { system: true, layout: false, common: false, menu: false };
    case 'layout':
      return { system: false, layout: true, common: false, menu: false };
    case 'common':
      return { system: false, layout: false, common: true, menu: false };
    case 'systemlayout':
      return { system: true, layout: true, common: false, menu: false };
    case 'commonlayout':
      return { system: false, layout: true, common: true, menu: false };
    case 'menu':
      return { system: false, layout: false, common: false, menu: true };
    default:
      return { system: false, layout: false, common: false, menu: false };
  }
}

/** Découpe un filtre playlist (`"a,b, c"`) en noms normalisés. */
export function parsePlaylistFilter(raw: string | undefined): string[] | undefined {
  if (!raw) return undefined;
  const names = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 0);
  return names.length > 0 ? names : undefined;
}

/**
 * Évalue un filtre `menuIndex` : `[op]opérande` où op ∈ `!`, `<`, `>`, `<=`,
 * `>=` ou absent (égalité), et l'opérande est un nombre ou `i`, qui désigne
 * le `menuIndex` propre de l'élément/menu porteur du bloc. Sans opérande
 * lisible, le filtre est toléré (vrai).
 */
export function matchMenuIndexFilter(
  filter: string | undefined,
  currentMenuIndex: number,
  ownMenuIndex = 0
): boolean {
  if (!filter) return true;
  const f = filter.trim();
  if (f === '') return true;
  const m = /^(!|<=|>=|<|>)?\s*(i|-?\d+)$/.exec(f);
  if (!m) return true;
  const op = m[1] ?? '';
  const operand = m[2] === 'i' ? ownMenuIndex : Number.parseInt(m[2], 10);
  switch (op) {
    case '':
      return currentMenuIndex === operand;
    case '!':
      return currentMenuIndex !== operand;
    case '<':
      return currentMenuIndex < operand;
    case '>':
      return currentMenuIndex > operand;
    case '<=':
      return currentMenuIndex <= operand;
    case '>=':
      return currentMenuIndex >= operand;
    default:
      return true;
  }
}
