/**
 * Runtime d'animation du moteur de thèmes RetroFE — réimplémentation propre
 * du comportement du format (aucun code RetroFE repris).
 *
 * Responsabilités :
 * - résoudre les propriétés de base des éléments depuis leurs attributs XML ;
 * - jouer les blocs `<onÉvénement>` : `<set>` séquentiels, `<animate>`
 *   simultanés interpolés par les easings, boucles `onIdle` ;
 * - animer les menus `custom` : plusieurs menus synchronisés sur une même
 *   sélection, interpolation des positions d'items pendant le défilement
 *   (le tween de défilement remplace les animations de position des items,
 *   comme dans le moteur d'origine) ;
 * - gérer les événements d'idle (`onMenuIdle`), d'attract, de playlist et
 *   de lancement de jeu ;
 * - produire un instantané (`RenderNode[]`) que la vue React dessine en DOM.
 */

import {
  AnimBlock,
  AnimSet,
  MenuDef,
  ResolvedProps,
  ThemeElement,
  ThemeLayout,
  matchMenuIndexFilter,
  parseLayoutValue,
  parseNumber,
} from './model';
import { EasingFn, resolveEasing } from './easings';

/** Un item de collection vu par le moteur (jeu, système ou firme). */
export interface EngineItem {
  id: string;
  /** Nom d'affichage / nom de fichier de base. */
  name: string;
  /**
   * Vrai si l'item est lui-même une collection (fabricant, système) :
   * ses artwork « système » vivent dans son propre dossier
   * (`collections/<nom>/system_artwork/`), comme chez RetroFE.
   */
  isCollection?: boolean;
  /** Métadonnées textuelles par type RetroFE (title, year, genre…). */
  metadata: Record<string, string | undefined>;
  /** URLs de médias par type RetroFE (logo, screenshot, video…). */
  media: Partial<Record<string, string | undefined>>;
}

/** Média résolu pour un élément rechargeable ou un item de menu. */
export type ResolvedMedia =
  | { kind: 'image'; url: string }
  | { kind: 'video'; url: string }
  | { kind: 'audio'; url: string }
  | { kind: 'text'; text: string };

/** Services fournis par l'hôte (vue + résolveur de médias). */
export interface RuntimeHost {
  /** Résout le média d'un élément rechargeable pour l'item courant. */
  resolveReloadable(
    el: ThemeElement,
    item: EngineItem | null,
    opts?: { failedUrls?: string[] }
  ): ResolvedMedia | null;
  /** Résout le média d'un item de menu (imageType / videoType du menu). */
  resolveMenuItemMedia(
    menu: MenuDef,
    item: EngineItem,
    failedUrls?: string[]
  ): ResolvedMedia | null;
  /** Joue un son d'interface (`load`, `highlight`, `select`, `unload`). */
  playSound(type: string): void;
  /** Texte d'état du moteur pour les éléments `statusText` (optionnel). */
  getStatusText?(): string;
  /** Attract : bascule de playlist demandée par le mode attract. */
  onAttractCyclePlaylist?(): void;
  /** Attract : bascule de collection demandée par le mode attract. */
  onAttractCycleCollection?(): void;
  /** Attract : lancement du jeu courant demandé par le mode attract. */
  onAttractLaunch?(): void;
}

/**
 * Configuration du mode attract (réglages `attractMode*` du format) :
 * - `time` : inactivité (s) avant l'entrée en attract (0 = désactivé) ;
 * - `nextTime` : pause (s) entre deux phases de défilement ;
 * - `playlistTime` / `collectionTime` : délai (s) avant bascule
 *   automatique de playlist / de collection (0 = verrouillé) ;
 * - `minScrollTime` / `maxScrollTime` : durée (s) d'une phase de
 *   défilement, tirée au hasard dans l'intervalle ;
 * - `fast` : saut à un point aléatoire plutôt que défilement ;
 * - `launch` + `launchMin/MaxScrolls` : lancement automatique d'un jeu
 *   après un nombre de phases de défilement tiré dans l'intervalle.
 */
export interface AttractConfig {
  time: number;
  nextTime: number;
  playlistTime: number;
  collectionTime: number;
  minScrollTime: number;
  maxScrollTime: number;
  fast: boolean;
  launch: boolean;
  launchMinScrolls: number;
  launchMaxScrolls: number;
}

/** Défauts du format (GlobalOpts d'origine). */
export const DEFAULT_ATTRACT_CONFIG: AttractConfig = {
  time: 19,
  nextTime: 19,
  playlistTime: 300,
  collectionTime: 300,
  minScrollTime: 0.1,
  maxScrollTime: 1.6,
  fast: false,
  launch: false,
  launchMinScrolls: 3,
  launchMaxScrolls: 5,
};

/** Nœud prêt à dessiner, produit par `getSnapshot()`. */
export interface RenderNode {
  key: string;
  kind: ThemeElement['kind'] | 'menuItem';
  props: ResolvedProps;
  media?: ResolvedMedia | null;
  /** Texte pour les éléments `text` (valeur fixe). */
  text?: string;
  font?: string;
  fontColor?: string;
  /** Incrémenté quand une animation `restart` doit relancer la vidéo. */
  restartToken: number;
  numLoops?: number;
  selected?: boolean;
  itemId?: string;
  /** Nom de l'item de menu (repli texte quand aucun média n'est disponible). */
  itemName?: string;
}

interface StepState {
  prop: string;
  from: number;
  to: number;
  easing: EasingFn;
}

interface BlockState {
  block: AnimBlock;
  setIndex: number;
  elapsed: number;
  steps: StepState[];
  loop: boolean;
  /** menuIndex du porteur (menu propriétaire pour un item, -1 sinon). */
  ownerMenuIndex: number;
  /** Vrai si le porteur est un item du menu actif à la profondeur courante. */
  ownerActive: boolean;
  /** Marqué quand le bloc a été remplacé par un événement plus récent. */
  dead: boolean;
}

interface ElementState {
  def: ThemeElement;
  base: ResolvedProps;
  current: ResolvedProps;
  blocks: BlockState[];
  media?: ResolvedMedia | null;
  restartToken: number;
  /** État du défilement pour `reloadableScrollingText`. */
  scroll: {
    /** Largeur mesurée du texte (px du layout), rapportée par la vue. */
    textWidth: number;
    /** Hauteur mesurée du texte (défilement vertical), rapportée par la vue. */
    textHeight: number;
    phase: 'waitStart' | 'scrolling' | 'waitEnd';
    phaseTime: number;
  };
}

interface MenuItemState {
  relativeIndex: number;
  base: ResolvedProps;
  current: ResolvedProps;
  blocks: BlockState[];
  restartToken: number;
}

interface MenuState {
  def: ThemeElement;
  menu: MenuDef;
  /** Rang du menu dans le layout (clé de rendu unique). */
  ordinal: number;
  slots: MenuItemState[];
  displayIndex: number;
  scrollAnim: { from: number; to: number; elapsed: number; duration: number } | null;
  /**
   * Collection liée à ce menu : celle de SA profondeur (menuIndex),
   * posée quand cette profondeur devient active et conservée tant que
   * la navigation reste à cette profondeur ou en dessous (chez
   * RetroFE, Page::draw dessine tous les groupes de menus, chacun
   * avec les items de sa propre profondeur). Quand on revient au-
   * dessus de sa profondeur, la liaison est libérée (`null`) : la
   * collection n'est plus sur le chemin, le menu ne dessine rien.
   */
  boundItems: EngineItem[] | null;
}

const ANIMATABLE_NUMERIC = new Set([
  'x',
  'y',
  'xOffset',
  'yOffset',
  'xOrigin',
  'yOrigin',
  'width',
  'height',
  'maxWidth',
  'maxHeight',
  'minWidth',
  'minHeight',
  'alpha',
  'angle',
  'volume',
  'layer',
  'fontSize',
  'backgroundAlpha',
  'containerX',
  'containerY',
  'containerWidth',
  'containerHeight',
]);

/** Résout les propriétés de base d'un élément depuis ses attributs XML. */
export function resolveBaseProps(
  props: Record<string, string>,
  layout: ThemeLayout
): ResolvedProps {
  const w = layout.width;
  const h = layout.height;
  const num = (raw: string | undefined, basis: number, fallback?: number): number | undefined => {
    const v = parseLayoutValue(raw, basis);
    return v !== undefined ? v : fallback;
  };
  return {
    x: num(props.x, w, 0) ?? 0,
    y: num(props.y, h, 0) ?? 0,
    xOffset: num(props.xOffset, w, 0) ?? 0,
    yOffset: num(props.yOffset, h, 0) ?? 0,
    xOrigin: num(props.xOrigin, 1, 0) ?? 0,
    yOrigin: num(props.yOrigin, 1, 0) ?? 0,
    width: num(props.width, w),
    height: num(props.height, h),
    maxWidth: num(props.maxWidth, w),
    maxHeight: num(props.maxHeight, h),
    minWidth: num(props.minWidth, w),
    minHeight: num(props.minHeight, h),
    alpha: parseNumber(props.alpha, 1),
    angle: parseNumber(props.angle, 0),
    layer: Math.round(parseNumber(props.layer, 0)),
    volume: parseNumber(props.volume, 1),
    fontSize: props.fontSize ? parseNumber(props.fontSize, layout.loadFontSize ?? 32) : undefined,
    backgroundColor: props.backgroundColor,
    backgroundAlpha: props.backgroundAlpha ? parseNumber(props.backgroundAlpha, 1) : undefined,
    containerX: num(props.containerX, w, 0) ?? 0,
    containerY: num(props.containerY, h, 0) ?? 0,
    containerWidth: num(props.containerWidth, w, -1) ?? -1,
    containerHeight: num(props.containerHeight, h, -1) ?? -1,
    reflection: props.reflection ?? '',
    reflectionDistance: parseNumber(props.reflectionDistance, 0),
    reflectionScale: parseNumber(props.reflectionScale, 0.25),
    reflectionAlpha: parseNumber(props.reflectionAlpha, 1),
    scrollOffset: 0,
  };
}

function cloneProps(p: ResolvedProps): ResolvedProps {
  return { ...p };
}

export class ThemeRuntime {
  readonly layout: ThemeLayout;
  private host: RuntimeHost;
  private elements: ElementState[] = [];
  private menus: MenuState[] = [];

  collection: EngineItem[] = [];
  collectionName = 'Main';
  playlistName = 'all';
  selectedIndex = 0;
  /** Profondeur courante dans la hiérarchie de collections (0 = Main). */
  menuDepth = 0;
  /** Configuration du mode attract (réglages `attractMode*`). */
  attractConfig: AttractConfig = { ...DEFAULT_ATTRACT_CONFIG };
  attractActive = false;
  gameActive = false;

  private clock = 0;
  private lastInteractionAt = 0;
  private menuIdleArmed = true;
  private entered = false;

  // État interne du mode attract (machine à états).
  private attractPhase: 'off' | 'scroll' | 'rest' | 'cooldown' = 'off';
  private attractPhaseTime = 0;
  private attractBurstDuration = 0;
  private attractStepAcc = 0;
  private attractCycles = 0;
  private attractTargetCycles = 0;
  private attractPlaylistTimer = 0;
  private attractCollectionTimer = 0;
  private attractSuppressTouch = false;
  /** Temps depuis l'entrée en attract ou la dernière bascule (garde de lancement). */
  private attractStateTime = 0;

  // Médias rechargeables en échec de chargement (signalés par la vue).
  private failedMedia = new Map<string, string[]>();
  private lastMediaIdentity = '';
  // Horloge des éléments texte type="time" : rafraîchissement périodique.
  private hasTimeReloadable = false;
  private timeRefreshAcc = 0;

  /**
   * @param monitor Écran visé (attribut `monitor` du format) : avec un
   * index explicite (0 = principal, 1 = second écran), seuls les
   * éléments dont le `monitor` vaut cet index sont montés (un élément
   * sans attribut appartient à l'écran 0) — c'est le routage
   * multi-écrans de RetroFE (V3 : second écran). Sans option, aucun
   * filtre : tous les éléments sont montés (comportement V1/V2 de
   * l'écran principal, prouvé en réel).
   */
  constructor(layout: ThemeLayout, host: RuntimeHost, opts?: { monitor?: number }) {
    this.layout = layout;
    this.host = host;
    const monitor = opts?.monitor ?? -1;
    let menuOrdinal = 0;
    for (const def of layout.elements) {
      if (monitor >= 0 && parseNumber(def.props.monitor, 0) !== monitor) continue;
      if (def.kind === 'menu' && def.menu) {
        const slots: MenuItemState[] = def.menu.items.map((item) => {
          const merged = { ...def.menu!.itemDefaults, ...item.props };
          const base = resolveBaseProps(merged, layout);
          return {
            relativeIndex: item.relativeIndex,
            base,
            current: cloneProps(base),
            blocks: [],
            restartToken: 0,
          };
        });
        this.menus.push({
          def,
          menu: def.menu,
          ordinal: menuOrdinal++,
          slots,
          displayIndex: 0,
          scrollAnim: null,
          boundItems: null,
        });
      } else {
        this.elements.push({
          def,
          base: resolveBaseProps(def.props, layout),
          current: resolveBaseProps(def.props, layout),
          blocks: [],
          restartToken: 0,
          scroll: { textWidth: 0, textHeight: 0, phase: 'waitStart', phaseTime: 0 },
        });
      }
    }
    this.refreshReloadables();
  }

  // ------------------------------------------------------------- collection

  currentItem(): EngineItem | null {
    if (this.collection.length === 0) return null;
    const idx = ((this.selectedIndex % this.collection.length) + this.collection.length) % this.collection.length;
    return this.collection[idx];
  }

  /**
   * Change la collection affichée (changement de niveau ou de playlist).
   * La collection est liée aux menus du groupe actif (celui de la
   * profondeur courante) ; les menus des groupes moins profonds
   * conservent la collection de leur propre profondeur, comme chez
   * RetroFE ; ceux des groupes PLUS profonds sont déliés : leur
   * collection appartenait au chemin que l'on vient de quitter en
   * revenant en arrière, ils ne doivent plus rien dessiner.
   */
  setCollection(items: EngineItem[], name: string, opts?: { keepSelection?: boolean }): void {
    this.collection = items;
    this.collectionName = name;
    const group = this.activeMenuGroup();
    if (!opts?.keepSelection) {
      this.selectedIndex = 0;
      for (const m of this.menus) {
        if (m.menu.menuIndex !== group) continue;
        m.displayIndex = 0;
        m.scrollAnim = null;
      }
    }
    for (const m of this.menus) {
      if (m.menu.menuIndex === group) {
        m.boundItems = items;
      } else if (m.menu.menuIndex > group) {
        m.boundItems = null;
        m.displayIndex = 0;
        m.scrollAnim = null;
      }
    }
    this.refreshReloadables();
    this.touch();
  }

  setPlaylist(name: string): void {
    this.playlistName = name;
    this.touch();
  }

  /** Applique (partiellement) la configuration attract du thème. */
  configureAttract(partial: Partial<AttractConfig>): void {
    this.attractConfig = { ...this.attractConfig, ...partial };
  }

  // ------------------------------------------------------------- événements

  /** À appeler quand la scène devient visible. */
  enter(): void {
    this.entered = true;
    this.lastInteractionAt = this.clock;
    this.dispatch('onEnter');
    this.dispatchHighlight('onHighlightEnter');
    this.startIdleLoops();
  }

  /**
   * Groupe de menus actif à la profondeur courante : le plus grand
   * menuIndex défini inférieur ou égal à la profondeur (au-delà du
   * dernier groupe, RetroFE clone le précédent : le groupe reste donc
   * le dernier défini).
   */
  activeMenuGroup(): number {
    if (this.menus.length === 0) return 0;
    let best: number | undefined;
    for (const m of this.menus) {
      if (m.menu.menuIndex <= this.menuDepth && (best === undefined || m.menu.menuIndex > best)) {
        best = m.menu.menuIndex;
      }
    }
    return best ?? this.menus[0].menu.menuIndex;
  }

  /**
   * Déclenche un événement « highlight » comme `Page::triggerEventOnAllMenus`
   * de RetroFE : tous les éléments de la page et tous les emplacements
   * de tous les menus le reçoivent ; les filtres `menuIndex` tranchent
   * (clé « i » pour le groupe actif, profondeur pour les autres).
   */
  private dispatchHighlight(event: string): void {
    for (const el of this.elements) {
      this.startBlocks(el, el.def.animations, event, -1);
    }
    for (const m of this.menus) {
      m.menu.items.forEach((_itemDef, i) => {
        this.startBlocks(m.slots[i], this.slotAnimations(m, i), event, m.menu.menuIndex);
      });
    }
  }

  /** À appeler avant démontage de la scène. */
  exit(): void {
    this.dispatch('onExit');
    this.entered = false;
  }

  /** Animations d'un emplacement de menu : défauts du menu puis ceux de l'item. */
  private slotAnimations(m: MenuState, idx: number): AnimBlock[] {
    return [...m.menu.itemDefaultsAnimations, ...m.menu.items[idx].animations];
  }

  /**
   * Déclenche un événement sur tous les éléments et tous les
   * emplacements de tous les menus (modèle `triggerEventOnAllMenus`
   * de RetroFE : chaque porteur filtre par `menuIndex`, le groupe
   * actif recevant la clé spéciale « i »).
   */
  dispatch(event: string): void {
    for (const el of this.elements) {
      this.startBlocks(el, el.def.animations, event, -1);
    }
    for (const m of this.menus) {
      m.menu.items.forEach((_itemDef, i) => {
        this.startBlocks(m.slots[i], this.slotAnimations(m, i), event, m.menu.menuIndex);
      });
    }
  }

  /**
   * Déclenche `onMenuIdle` : chez RetroFE, c'est l'animation de repos
   * d'un composant, jouée seulement si son animation `onIdle` est vide.
   * On l'approche par un déclenchement par période de repos, en
   * sautant les porteurs qui ont des blocs `onIdle`.
   */
  private dispatchMenuIdle(): void {
    for (const el of this.elements) {
      if (el.def.animations.some((a) => a.event === 'onIdle')) continue;
      this.startBlocks(el, el.def.animations, 'onMenuIdle', -1);
    }
    for (const m of this.menus) {
      m.menu.items.forEach((_itemDef, i) => {
        const anims = this.slotAnimations(m, i);
        if (anims.some((a) => a.event === 'onIdle')) return;
        this.startBlocks(m.slots[i], anims, 'onMenuIdle', m.menu.menuIndex);
      });
    }
  }

  private startBlocks(
    target: { blocks: BlockState[]; current: ResolvedProps },
    animations: AnimBlock[],
    event: string,
    ownerMenuIndex: number
  ): void {
    // Sémantique RetroFE (PageBuilder/Component) : les filtres menuIndex
    // sont évalués contre la PAGE courante du thème — chez RetroMad,
    // le groupe de menus actif à cette profondeur (la couche
    // « fabricants » de RetroMad ne doit pas décaler la numérotation
    // des pages du thème : un thème à deux groupes voit ses pages 0
    // et 1, la seconde couvrant systèmes et jeux). Le filtre spécial
    // « i » désigne le menu actif et, s'il existe pour cet événement,
    // il ÉCLIPSE les blocs indexés par page (recherche par clé :
    // MENU_INDEX_HIGH d'abord, repli sur la page).
    const ownerActive = ownerMenuIndex >= 0 && ownerMenuIndex === this.activeMenuGroup();
    const eventBlocks = animations.filter((b) => b.event === event);
    const hasI =
      ownerActive &&
      eventBlocks.some((b) => (b.menuIndexFilter ?? '').trim().toLowerCase() === 'i');
    for (const block of eventBlocks) {
      const f = (block.menuIndexFilter ?? '').trim().toLowerCase();
      if (f === 'i') {
        if (!hasI) continue;
      } else {
        if (hasI) continue;
        if (!matchMenuIndexFilter(block.menuIndexFilter, this.activeMenuGroup(), ownerMenuIndex)) continue;
      }
      if (block.playlistFilter && !block.playlistFilter.includes(this.playlistName.toLowerCase())) {
        continue;
      }
      if (block.sets.length === 0) continue;
      // Un nouvel événement remplace les blocs du même événement en cours.
      for (const b of target.blocks) {
        if (b.block.event === event) b.dead = true;
        // Un événement « actif » interrompt le repos menuIdle du
        // porteur (chez RetroFE, l'animation courante est remplacée) ;
        // le repos se réarme ensuite via le tick.
        if (event !== 'onMenuIdle' && event !== 'onIdle' && b.block.event === 'onMenuIdle') {
          b.dead = true;
        }
      }
      const state: BlockState = {
        block,
        setIndex: 0,
        elapsed: 0,
        steps: [],
        // Chez RetroFE, idle / menuIdle / attract sont les animations
        // de repos du composant : elles bouclent tant que l'état dure.
        loop: event === 'onIdle' || event === 'onMenuIdle' || event === 'onAttract',
        ownerMenuIndex,
        ownerActive,
        dead: false,
      };
      this.beginSet(target, state);
      target.blocks.push(state);
    }
  }

  private startIdleLoops(): void {
    for (const el of this.elements) {
      this.startBlocks(el, el.def.animations, 'onIdle', -1);
    }
    for (const m of this.menus) {
      m.menu.items.forEach((_itemDef, i) => {
        // Priorité du format : onIdle tourne s'il existe ; onMenuIdle
        // n'est que le repli quand onIdle est vide (voir tick).
        this.startBlocks(m.slots[i], this.slotAnimations(m, i), 'onIdle', m.menu.menuIndex);
      });
    }
  }

  private beginSet(target: { current: ResolvedProps }, state: BlockState): void {
    const set: AnimSet | undefined = state.block.sets[state.setIndex];
    state.elapsed = 0;
    state.steps = [];
    if (!set) return;
    for (const step of set.steps) {
      if (step.playlistFilter && !step.playlistFilter.includes(this.playlistName.toLowerCase())) {
        continue;
      }
      const prop = step.type;
      if (prop === 'restart' || prop === 'nop') {
        if (prop === 'restart') this.applyRestart(target);
        continue;
      }
      if (!ANIMATABLE_NUMERIC.has(prop)) continue;
      if (step.menuIndexFilter) {
        const sf = step.menuIndexFilter.trim().toLowerCase();
        if (sf === 'i') {
          if (!state.ownerActive) continue;
        } else if (!matchMenuIndexFilter(step.menuIndexFilter, this.activeMenuGroup(), state.ownerMenuIndex)) {
          continue;
        }
      }
      const currentValue = this.readProp(target.current, prop);
      const basis =
        prop === 'x' || prop === 'xOffset' || prop === 'width' || prop === 'maxWidth' || prop === 'minWidth' ||
        prop === 'containerX' || prop === 'containerWidth'
          ? this.layout.width
          : prop === 'y' || prop === 'yOffset' || prop === 'height' || prop === 'maxHeight' || prop === 'minHeight' ||
              prop === 'containerY' || prop === 'containerHeight'
            ? this.layout.height
            : 1;
      const from =
        step.from !== undefined ? (parseLayoutValue(step.from, basis) ?? currentValue) : currentValue;
      const to = step.to !== undefined ? (parseLayoutValue(step.to, basis) ?? currentValue) : currentValue;
      state.steps.push({ prop, from, to, easing: resolveEasing(step.algorithm) });
    }
    // Applique immédiatement les valeurs symboliques et les sets de durée 0.
    this.applySetProgress(target, state, 0);
  }

  private applyRestart(target: { current: ResolvedProps }): void {
    const el = this.elements.find((e) => e.current === target.current);
    if (el) el.restartToken++;
    for (const m of this.menus) {
      const slot = m.slots.find((s) => s.current === target.current);
      if (slot) slot.restartToken++;
    }
  }

  private readProp(p: ResolvedProps, prop: string): number {
    switch (prop) {
      case 'x': return p.x;
      case 'y': return p.y;
      case 'xOffset': return p.xOffset;
      case 'yOffset': return p.yOffset;
      case 'xOrigin': return p.xOrigin;
      case 'yOrigin': return p.yOrigin;
      case 'width': return p.width ?? 0;
      case 'height': return p.height ?? 0;
      case 'maxWidth': return p.maxWidth ?? 0;
      case 'maxHeight': return p.maxHeight ?? 0;
      case 'minWidth': return p.minWidth ?? 0;
      case 'minHeight': return p.minHeight ?? 0;
      case 'alpha': return p.alpha;
      case 'angle': return p.angle;
      case 'volume': return p.volume;
      case 'layer': return p.layer;
      case 'fontSize': return p.fontSize ?? this.layout.loadFontSize ?? 32;
      case 'backgroundAlpha': return p.backgroundAlpha ?? 1;
      case 'containerX': return p.containerX;
      case 'containerY': return p.containerY;
      case 'containerWidth': return p.containerWidth;
      case 'containerHeight': return p.containerHeight;
      default: return 0;
    }
  }

  private writeProp(p: ResolvedProps, prop: string, value: number): void {
    switch (prop) {
      case 'x': p.x = value; break;
      case 'y': p.y = value; break;
      case 'xOffset': p.xOffset = value; break;
      case 'yOffset': p.yOffset = value; break;
      case 'xOrigin': p.xOrigin = Math.max(0, Math.min(1, value)); break;
      case 'yOrigin': p.yOrigin = Math.max(0, Math.min(1, value)); break;
      case 'width': p.width = value; break;
      case 'height': p.height = value; break;
      case 'maxWidth': p.maxWidth = value; break;
      case 'maxHeight': p.maxHeight = value; break;
      case 'minWidth': p.minWidth = value; break;
      case 'minHeight': p.minHeight = value; break;
      case 'alpha': p.alpha = Math.max(0, Math.min(1, value)); break;
      case 'angle': p.angle = value; break;
      case 'volume': p.volume = Math.max(0, Math.min(1, value)); break;
      case 'layer': p.layer = Math.round(value); break;
      case 'fontSize': p.fontSize = value; break;
      case 'backgroundAlpha': p.backgroundAlpha = value; break;
      case 'containerX': p.containerX = value; break;
      case 'containerY': p.containerY = value; break;
      case 'containerWidth': p.containerWidth = value; break;
      case 'containerHeight': p.containerHeight = value; break;
    }
  }

  private applySetProgress(
    target: { current: ResolvedProps },
    state: BlockState,
    t: number
  ): void {
    for (const step of state.steps) {
      const v = step.from + (step.to - step.from) * step.easing(t);
      this.writeProp(target.current, step.prop, v);
    }
  }

  private advanceBlocks(target: { blocks: BlockState[]; current: ResolvedProps }, dt: number): void {
    for (const state of target.blocks) {
      if (state.dead) continue;
      let remaining = dt;
      // Un set peut se terminer et le suivant démarrer dans la même frame.
      for (let guard = 0; guard < 64; guard++) {
        const set = state.block.sets[state.setIndex];
        if (!set) break;
        const duration = Math.max(0, set.duration);
        const timeLeft = duration - state.elapsed;
        if (remaining < timeLeft) {
          state.elapsed += remaining;
          this.applySetProgress(target, state, duration === 0 ? 1 : state.elapsed / duration);
          remaining = 0;
          break;
        }
        // Fin du set courant.
        this.applySetProgress(target, state, 1);
        remaining -= timeLeft;
        state.setIndex++;
        if (state.setIndex >= state.block.sets.length) {
          if (state.loop) {
            state.setIndex = 0;
            this.beginSet(target, state);
          } else {
            state.dead = true;
          }
          break;
        }
        this.beginSet(target, state);
        if (remaining <= 0) break;
      }
    }
    target.blocks = target.blocks.filter((b) => !b.dead);
  }

  // ------------------------------------------------------------- navigation

  /** Signale une interaction utilisateur (coupe le mode attract). */
  noteInteraction(): void {
    this.touch();
  }

  /** Force la résolution des médias rechargeables (textes de fichiers…). */
  refreshMedia(): void {
    this.refreshReloadables();
  }

  private touch(): void {
    this.lastInteractionAt = this.clock;
    this.menuIdleArmed = true;
    if (this.attractActive && !this.attractSuppressTouch) {
      this.exitAttract();
    }
  }

  /**
   * Exécute un changement d'état piloté par le mode attract (bascule de
   * playlist/collection) sans le couper : les `touch()` internes ne
   * déclenchent pas la sortie d'attract.
   */
  attractDriven(fn: () => void): void {
    this.attractSuppressTouch = true;
    try {
      fn();
    } finally {
      this.attractSuppressTouch = false;
    }
  }

  /** Démarre l'animation de défilement des menus du groupe actif pour un déplacement relatif. */
  private startMenuScroll(delta: number): void {
    const group = this.activeMenuGroup();
    for (const m of this.menus) {
      if (m.menu.menuIndex !== group) continue;
      const perStep = Math.max(
        m.menu.minScrollTime,
        m.menu.scrollTime - m.menu.scrollAcceleration * (Math.abs(delta) - 1)
      );
      m.scrollAnim = {
        from: m.displayIndex,
        to: m.displayIndex + delta,
        elapsed: 0,
        duration: Math.max(0.01, perStep * Math.abs(delta)),
      };
    }
  }

  /** Déplace la sélection (défilement), avec son et événements. */
  moveSelection(delta: number): void {
    if (this.collection.length === 0 || delta === 0) return;
    const len = this.collection.length;
    const old = this.selectedIndex;
    const next = ((old + delta) % len + len) % len;
    // Toute interaction coupe le mode attract, même sans déplacement
    // effectif (collection à un seul élément).
    this.touch();
    if (next === old) return;
    this.selectedIndex = next;
    this.startMenuScroll(delta);
    this.dispatch('onMenuScroll');
    this.dispatchHighlight('onHighlightExit');
    this.dispatchHighlight('onHighlightEnter');
    this.host.playSound('highlight');
    this.refreshReloadables();
  }

  /** Saute directement à un index (saut par lettre, changement de niveau…). */
  jumpTo(index: number, event = 'onMenuJumpEnter'): void {
    if (this.collection.length === 0) return;
    this.touch();
    this.jumpSelection(index, event);
  }

  /** Saut sans interaction (usage interne, mode attract). */
  private jumpSelection(index: number, event: string): void {
    const len = this.collection.length;
    if (len === 0) return;
    // Paire du format : onMenuJumpExit (état quitté) puis
    // onMenuJumpEnter (état atteint).
    if (event === 'onMenuJumpEnter') this.dispatch('onMenuJumpExit');
    this.selectedIndex = ((index % len) + len) % len;
    const group = this.activeMenuGroup();
    for (const m of this.menus) {
      if (m.menu.menuIndex !== group) continue;
      m.displayIndex = this.selectedIndex;
      m.scrollAnim = null;
    }
    this.dispatch(event);
    this.refreshReloadables();
  }

  /**
   * Saute au prochain item dont la métadonnée `key` change (saut par
   * lettre, par genre, par année… selon le tri de la collection).
   * Retourne `true` si un saut a eu lieu.
   */
  jumpByMetadata(key: string, dir: 1 | -1): boolean {
    const len = this.collection.length;
    if (len === 0) return false;
    const current = this.collection[this.selectedIndex]?.metadata[key];
    for (let step = 1; step <= len; step++) {
      const idx = (((this.selectedIndex + dir * step) % len) + len) % len;
      if (this.collection[idx].metadata[key] !== current) {
        this.jumpTo(idx);
        return true;
      }
    }
    return false;
  }

  /** Sélection validée (lancement d'un jeu ou entrée dans une collection). */
  confirmSelection(): void {
    // Interaction utilisateur : coupe le mode attract (le lancement
    // piloté par l'attract passe par gameEnter, pas par ici).
    this.touch();
    this.host.playSound('select');
  }

  /** Début de la transition de lancement de jeu. */
  gameEnter(): void {
    this.gameActive = true;
    this.dispatch('onGameEnter');
  }

  /** Retour de jeu. */
  gameExit(): void {
    this.gameActive = false;
    this.dispatch('onGameExit');
    this.touch();
  }

  /** Changement de playlist (exit de l'ancienne, enter de la nouvelle). */
  changePlaylist(name: string, dir: 1 | -1 = 1): void {
    this.dispatch('onPlaylistExit');
    this.dispatch(dir === 1 ? 'onPlaylistNextExit' : 'onPlaylistPrevExit');
    this.playlistName = name;
    this.dispatch('onPlaylistEnter');
    this.dispatch(dir === 1 ? 'onPlaylistNextEnter' : 'onPlaylistPrevEnter');
    this.refreshReloadables();
    this.touch();
  }

  // ------------------------------------------------------------- horloge

  tick(dt: number): void {
    this.clock += dt;
    for (const el of this.elements) this.advanceBlocks(el, dt);
    this.advanceScrollingTexts(dt);
    for (const m of this.menus) {
      for (const slot of m.slots) this.advanceBlocks(slot, dt);
      if (m.scrollAnim) {
        const a = m.scrollAnim;
        a.elapsed += dt;
        const t = Math.min(1, a.elapsed / a.duration);
        m.displayIndex = a.from + (a.to - a.from) * t;
        if (t >= 1) {
          // Normalise l'index d'affichage dans [0, len) en gardant la sélection.
          const len = Math.max(1, m.boundItems?.length ?? this.collection.length);
          const target =
            m.menu.menuIndex === this.activeMenuGroup() ? this.selectedIndex : Math.round(a.to);
          m.displayIndex = ((target % len) + len) % len;
          m.scrollAnim = null;
        }
      }
    }
    // onMenuIdle : menu au repos depuis un court délai, une fois par repos.
    const idleFor = this.clock - this.lastInteractionAt;
    const anyScrolling = this.menus.some((m) => m.scrollAnim !== null);
    if (this.entered && this.menuIdleArmed && !anyScrolling && idleFor > 0.6) {
      this.menuIdleArmed = false;
      this.dispatchMenuIdle();
    }
    // Mode attract : machine à états du format.
    if (this.entered && !this.gameActive) {
      this.updateAttract(dt, idleFor);
    }
    // Horloge des textes type="time" : résolution rafraîchie chaque seconde.
    if (this.hasTimeReloadable) {
      this.timeRefreshAcc += dt;
      while (this.timeRefreshAcc >= 1) {
        this.timeRefreshAcc -= 1;
        this.refreshReloadables();
      }
    }
  }

  // ------------------------------------------------------------- attract

  private attractRandomBurst(): number {
    const { minScrollTime, maxScrollTime } = this.attractConfig;
    const lo = Math.min(minScrollTime, maxScrollTime);
    const hi = Math.max(minScrollTime, maxScrollTime);
    return lo + Math.random() * Math.max(0, hi - lo);
  }

  private attractRandomTarget(): number {
    const lo = Math.min(this.attractConfig.launchMinScrolls, this.attractConfig.launchMaxScrolls);
    const hi = Math.max(this.attractConfig.launchMinScrolls, this.attractConfig.launchMaxScrolls);
    return lo + Math.floor(Math.random() * (hi - lo + 1));
  }

  private enterAttract(): void {
    this.attractActive = true;
    this.attractPhase = 'scroll';
    this.attractPhaseTime = 0;
    this.attractStepAcc = 0;
    this.attractCycles = 0;
    this.attractTargetCycles = this.attractRandomTarget();
    this.attractBurstDuration = this.attractRandomBurst();
    this.attractPlaylistTimer = 0;
    this.attractCollectionTimer = 0;
    this.attractStateTime = 0;
    this.dispatch('onAttractEnter');
    this.dispatch('onAttract');
  }

  private exitAttract(): void {
    if (!this.attractActive) return;
    this.attractActive = false;
    this.attractPhase = 'off';
    this.dispatch('onAttractExit');
  }

  /**
   * Transfère l'état du mode attract depuis un autre runtime (échange
   * de layout à chaud lors d'une surcharge par collection) pour que
   * l'attract ne soit pas coupé par le changement de layout.
   */
  transferAttractFrom(other: ThemeRuntime): void {
    this.attractActive = other.attractActive;
    this.attractPhase = other.attractPhase;
    this.attractPhaseTime = other.attractPhaseTime;
    this.attractBurstDuration = other.attractBurstDuration;
    this.attractStepAcc = other.attractStepAcc;
    this.attractCycles = other.attractCycles;
    this.attractTargetCycles = other.attractTargetCycles;
    this.attractPlaylistTimer = other.attractPlaylistTimer;
    this.attractCollectionTimer = other.attractCollectionTimer;
    this.attractStateTime = other.attractStateTime;
    this.lastInteractionAt = this.clock - (other.clock - other.lastInteractionAt);
  }

  /** Un pas de défilement piloté par l'attract (ni son, ni interaction). */
  private attractScrollStep(): void {
    const len = this.collection.length;
    if (len === 0) return;
    const next = (this.selectedIndex + 1) % len;
    if (next === this.selectedIndex) return;
    this.selectedIndex = next;
    this.startMenuScroll(1);
    // Mode fast : la période de défilement du menu est accélérée.
    if (this.attractConfig.fast) {
      for (const m of this.menus) {
        if (m.scrollAnim) m.scrollAnim.duration = Math.max(0.02, m.scrollAnim.duration / 4);
      }
    }
    this.dispatch('onMenuScroll');
    this.dispatchHighlight('onHighlightExit');
    this.dispatchHighlight('onHighlightEnter');
    this.refreshReloadables();
  }

  private updateAttract(dt: number, idleFor: number): void {
    const cfg = this.attractConfig;
    if (this.attractPhase === 'off') {
      if (cfg.time > 0 && idleFor >= cfg.time) this.enterAttract();
      return;
    }
    this.attractStateTime += dt;
    // Bascules playlist/collection : uniquement hors salve de
    // défilement (le format les conditionne à l'état au repos).
    if (this.attractPhase === 'rest') {
      this.attractPlaylistTimer += dt;
      this.attractCollectionTimer += dt;
      if (cfg.playlistTime > 0 && this.attractPlaylistTimer >= cfg.playlistTime) {
        this.attractPlaylistTimer = 0;
        this.attractPhaseTime = 0;
        this.attractStateTime = 0;
        this.host.onAttractCyclePlaylist?.();
        return;
      }
      if (cfg.collectionTime > 0 && this.attractCollectionTimer >= cfg.collectionTime) {
        this.attractPlaylistTimer = 0;
        this.attractCollectionTimer = 0;
        this.attractPhaseTime = 0;
        this.attractStateTime = 0;
        this.host.onAttractCycleCollection?.();
        return;
      }
    }
    this.attractPhaseTime += dt;
    switch (this.attractPhase) {
      case 'scroll': {
        // Cadence du format (AttractMode::update) : dès que le menu
        // redevient au repos, le pas suivant part immédiatement — la
        // salve est bornée par sa durée, pas par un espacement ajouté.
        const menuBusy = this.menus.some((m) => m.scrollAnim !== null);
        if (!menuBusy) {
          this.attractScrollStep();
        }
        if (this.attractPhaseTime >= this.attractBurstDuration) {
          this.attractCycles++;
          // Garde du format : pas de lancement dans les 5 s qui
          // suivent l'entrée en attract ou une bascule.
          const canLaunch =
            cfg.launch && this.attractCycles >= this.attractTargetCycles && this.attractStateTime >= 5;
          this.attractPhase = canLaunch ? 'cooldown' : 'rest';
          this.attractPhaseTime = 0;
        }
        break;
      }
      case 'rest': {
        // nextTime à 0 : le format replie sur le délai d'entrée.
        const restDuration = cfg.nextTime > 0 ? cfg.nextTime : cfg.time;
        if (this.attractPhaseTime >= restDuration) {
          this.attractPhase = 'scroll';
          this.attractPhaseTime = 0;
          this.attractStepAcc = 0;
          this.attractBurstDuration = this.attractRandomBurst();
        }
        break;
      }
      case 'cooldown':
        // Fenêtre de transition du format (2 s) avant le lancement.
        if (this.attractPhaseTime >= 2) {
          const launch = this.host.onAttractLaunch;
          this.exitAttract();
          launch?.();
        }
        break;
      default:
        break;
    }
  }

  // ------------------------------------------------------------- médias

  /** Item visé par un élément rechargeable (attribut `selectedOffset` du format). */
  private itemForElement(def: ThemeElement): EngineItem | null {
    const len = this.collection.length;
    if (len === 0) return null;
    const offset = Math.round(parseNumber(def.props.selectedOffset, 0));
    const idx = (((this.selectedIndex + offset) % len) + len) % len;
    return this.collection[idx];
  }

  private refreshReloadables(): void {
    // Les échecs de chargement sont oubliés quand l'item visé change.
    const first = this.collection[0];
    const last = this.collection[this.collection.length - 1];
    const identity = `${this.playlistName}|${this.selectedIndex}|${this.collection.length}|${first?.name ?? ''}|${last?.name ?? ''}`;
    if (identity !== this.lastMediaIdentity) {
      this.failedMedia.clear();
      this.lastMediaIdentity = identity;
    }
    this.hasTimeReloadable = false;
    this.elements.forEach((el, idx) => {
      switch (el.def.kind) {
        case 'reloadableImage':
        case 'reloadableText':
        case 'reloadableVideo':
        case 'reloadableAudio':
        case 'reloadableHiscores':
        case 'reloadableScrollingText': {
          if (
            (el.def.kind === 'reloadableText' || el.def.kind === 'reloadableScrollingText') &&
            (el.def.props.type ?? '').toLowerCase() === 'time'
          ) {
            this.hasTimeReloadable = true;
          }
          const before = el.media;
          el.media = this.host.resolveReloadable(el.def, this.itemForElement(el.def), {
            failedUrls: this.failedMedia.get(`el-${idx}`),
          });
          // Nouveau contenu : le défilement repart de son point de départ.
          if (
            el.def.kind === 'reloadableScrollingText' &&
            el.media?.kind === 'text' &&
            (before?.kind !== 'text' || before.text !== el.media.text)
          ) {
            el.scroll.phase = 'waitStart';
            el.scroll.phaseTime = 0;
            el.current.scrollOffset = parseNumber(el.def.props.startPosition, 0);
          }
          break;
        }
        default:
          break;
      }
    });
  }

  /**
   * La vue signale l'échec de chargement d'une URL pour un élément
   * rechargeable (clé du snapshot) : la résolution repasse par les
   * replis du format (imageType, artwork générique, default.png).
   */
  reportMediaError(key: string, url: string): void {
    const list = this.failedMedia.get(key) ?? [];
    if (list.includes(url)) return;
    list.push(url);
    this.failedMedia.set(key, list);
    this.refreshReloadables();
  }

  /**
   * La vue rapporte la largeur mesurée du texte d'un élément défilant
   * (clé `el-<n>` du snapshot) pour que le runtime calcule le défilement.
   */
  reportTextWidth(key: string, width: number): void {
    const m = /^el-(\d+)$/.exec(key);
    if (!m) return;
    const el = this.elements[Number.parseInt(m[1], 10)];
    if (el && el.def.kind === 'reloadableScrollingText' && width > 0) {
      el.scroll.textWidth = width;
    }
  }

  /** La vue rapporte la hauteur mesurée du texte (défilement vertical). */
  reportTextHeight(key: string, height: number): void {
    const m = /^el-(\d+)$/.exec(key);
    if (!m) return;
    const el = this.elements[Number.parseInt(m[1], 10)];
    if (el && el.def.kind === 'reloadableScrollingText' && height > 0) {
      el.scroll.textHeight = height;
    }
  }

  /** Avance le défilement des `reloadableScrollingText` d'un pas d'horloge. */
  private advanceScrollingTexts(dt: number): void {
    for (const el of this.elements) {
      if (el.def.kind !== 'reloadableScrollingText') continue;
      // Direction verticale : le texte défile sur sa hauteur dans la
      // boîte (hauteur de l'élément, ou une ligne par défaut). La boîte
      // est bornée par maxWidth/maxHeight quand ils sont définis
      // (ReloadableScrollingText borne par min(Width, MaxWidth)).
      const vertical = (el.def.props.direction ?? 'horizontal').toLowerCase() === 'vertical';
      const boxSize = vertical
        ? Math.min(
            el.current.height ?? (el.current.fontSize ?? 16) * 1.5,
            el.current.maxHeight ?? Number.POSITIVE_INFINITY
          )
        : el.current.width === undefined
          ? el.current.maxWidth
          : Math.min(el.current.width, el.current.maxWidth ?? Number.POSITIVE_INFINITY);
      const textSize = vertical ? el.scroll.textHeight : el.scroll.textWidth;
      if (boxSize === undefined || textSize <= boxSize) {
        el.current.scrollOffset = parseNumber(el.def.props.startPosition, 0);
        el.scroll.phase = 'waitStart';
        el.scroll.phaseTime = 0;
        continue;
      }
      const startTime = parseNumber(el.def.props.startTime, 0);
      const endTime = parseNumber(el.def.props.endTime, 0);
      // scrollingSpeed est exprimé en pixels par seconde (documentation
      // du format).
      const speed = parseNumber(el.def.props.scrollingSpeed, 1);
      const startPosition = parseNumber(el.def.props.startPosition, 0);
      el.scroll.phaseTime += dt;
      switch (el.scroll.phase) {
        case 'waitStart':
          el.current.scrollOffset = startPosition;
          if (el.scroll.phaseTime >= startTime) {
            el.scroll.phase = 'scrolling';
            el.scroll.phaseTime = 0;
          }
          break;
        case 'scrolling': {
          // Le texte défile jusqu'à sa sortie COMPLÈTE de la boîte
          // (décalage = -taille du texte), puis reste masqué pendant
          // l'attente de fin (waitEndTime du format).
          const next = el.current.scrollOffset - speed * dt;
          if (next <= -textSize) {
            el.current.scrollOffset = -textSize;
            el.scroll.phase = 'waitEnd';
            el.scroll.phaseTime = 0;
          } else {
            el.current.scrollOffset = next;
          }
          break;
        }
        case 'waitEnd':
          if (el.scroll.phaseTime >= endTime) {
            el.scroll.phase = 'waitStart';
            el.scroll.phaseTime = 0;
            el.current.scrollOffset = startPosition;
          }
          break;
      }
    }
  }

  // ------------------------------------------------------------- snapshot

  private slotPropsFor(m: MenuState, relativeIndex: number): ResolvedProps {
    const slot = m.slots.find((s) => s.relativeIndex === relativeIndex);
    if (slot) return slot.current;
    // Extrapolation linéaire à partir des deux définitions les plus proches.
    const sorted = [...m.slots].sort((a, b) => a.relativeIndex - b.relativeIndex);
    if (sorted.length === 0) return resolveBaseProps({}, this.layout);
    const ref = relativeIndex < sorted[0].relativeIndex ? sorted[0] : sorted[sorted.length - 1];
    const neighbor =
      relativeIndex < sorted[0].relativeIndex
        ? sorted[1] ?? sorted[0]
        : sorted[sorted.length - 2] ?? sorted[0];
    const span = ref.relativeIndex - neighbor.relativeIndex;
    const stepScale = span !== 0 ? (relativeIndex - ref.relativeIndex) / span : 0;
    const out = cloneProps(ref.current);
    if (span !== 0) {
      out.x = ref.current.x + (ref.current.x - neighbor.current.x) * stepScale;
      out.y = ref.current.y + (ref.current.y - neighbor.current.y) * stepScale;
      out.xOffset = ref.current.xOffset + (ref.current.xOffset - neighbor.current.xOffset) * stepScale;
      out.yOffset = ref.current.yOffset + (ref.current.yOffset - neighbor.current.yOffset) * stepScale;
    }
    out.alpha = 0;
    return out;
  }

  private interpolatedSlotProps(m: MenuState, relFloat: number): ResolvedProps {
    const lo = Math.floor(relFloat);
    const hi = Math.ceil(relFloat);
    if (lo === hi) return this.slotPropsFor(m, lo);
    const a = this.slotPropsFor(m, lo);
    const b = this.slotPropsFor(m, hi);
    const t = relFloat - lo;
    const mix = (x?: number, y?: number): number | undefined =>
      x === undefined && y === undefined ? undefined : (x ?? 0) + ((y ?? 0) - (x ?? 0)) * t;
    return {
      x: mix(a.x, b.x) ?? 0,
      y: mix(a.y, b.y) ?? 0,
      xOffset: mix(a.xOffset, b.xOffset) ?? 0,
      yOffset: mix(a.yOffset, b.yOffset) ?? 0,
      xOrigin: a.xOrigin + (b.xOrigin - a.xOrigin) * t,
      yOrigin: a.yOrigin + (b.yOrigin - a.yOrigin) * t,
      width: mix(a.width, b.width),
      height: mix(a.height, b.height),
      maxWidth: mix(a.maxWidth, b.maxWidth),
      maxHeight: mix(a.maxHeight, b.maxHeight),
      minWidth: mix(a.minWidth, b.minWidth),
      minHeight: mix(a.minHeight, b.minHeight),
      alpha: a.alpha + (b.alpha - a.alpha) * t,
      angle: a.angle + (b.angle - a.angle) * t,
      layer: Math.round(a.layer + (b.layer - a.layer) * t),
      volume: a.volume + (b.volume - a.volume) * t,
      fontSize: mix(a.fontSize, b.fontSize),
      backgroundColor: t < 0.5 ? a.backgroundColor : b.backgroundColor,
      backgroundAlpha: mix(a.backgroundAlpha, b.backgroundAlpha),
      containerX: mix(a.containerX, b.containerX) ?? 0,
      containerY: mix(a.containerY, b.containerY) ?? 0,
      containerWidth: mix(a.containerWidth, b.containerWidth) ?? -1,
      containerHeight: mix(a.containerHeight, b.containerHeight) ?? -1,
      reflection: a.reflection,
      reflectionDistance: mix(a.reflectionDistance, b.reflectionDistance) ?? 0,
      reflectionScale: mix(a.reflectionScale, b.reflectionScale) ?? 0.25,
      reflectionAlpha: mix(a.reflectionAlpha, b.reflectionAlpha) ?? 1,
      scrollOffset: 0,
    };
  }

  getSnapshot(): RenderNode[] {
    const nodes: RenderNode[] = [];
    this.elements.forEach((el, idx) => {
      const node: RenderNode = {
        key: `el-${idx}`,
        kind: el.def.kind,
        props: el.current,
        media: el.media,
        restartToken: el.restartToken,
        numLoops: el.def.props.numLoops ? parseNumber(el.def.props.numLoops, 1) : undefined,
        font: el.def.props.font ?? this.layout.font,
        fontColor: el.def.props.fontColor ?? this.layout.fontColor,
      };
      if (el.def.kind === 'text') node.text = el.def.props.value ?? el.def.textContent ?? '';
      if (el.def.kind === 'statusText') {
        // Texte d'état fourni par l'hôte (le moteur d'origine le laisse
        // vide tant qu'aucun état n'est publié).
        node.media = { kind: 'text', text: this.host.getStatusText?.() ?? '' };
      }
      if (el.def.kind === 'image' || el.def.kind === 'video') {
        node.media = el.def.props.src
          ? { kind: el.def.kind === 'video' ? 'video' : 'image', url: el.def.props.src }
          : null;
      }
      nodes.push(node);
    });
    // Items de menu : un nœud par emplacement défini et par voisin
    // extrapolé proche, pour TOUS les menus — chacun dessine les items
    // de la collection liée à sa profondeur (Page::draw de RetroFE
    // parcourt tous les groupes ; un groupe jamais lié ne dessine rien).
    // La clé suit l'item (stable au défilement : le DOM et les
    // dimensions naturelles survivent au changement de position
    // relative) ; un suffixe ne distingue que les doublons d'un même
    // item dans une toute petite collection.
    const usedKeys = new Set<string>();
    for (const m of this.menus) {
      const items = m.boundItems;
      if (!items || items.length === 0) continue;
      const len = items.length;
      const rels = new Set<number>();
      for (const s of m.slots) rels.add(s.relativeIndex);
      // Voisins immédiats hors définitions, pour la continuité du défilement.
      const minRel = Math.min(...rels);
      const maxRel = Math.max(...rels);
      rels.add(minRel - 1);
      rels.add(maxRel + 1);
      for (const rel of rels) {
        const itemIndex = Math.round(m.displayIndex) + rel;
        const wrapped = ((itemIndex % len) + len) % len;
        const item = items[wrapped];
        const exactFloat = itemIndex - m.displayIndex;
        const props = m.scrollAnim
          ? this.interpolatedSlotProps(m, exactFloat)
          : this.slotPropsFor(m, rel);
        let nodeKey = `menu-${m.ordinal}-${item.id}`;
        if (usedKeys.has(nodeKey)) nodeKey = `${nodeKey}-${rel}`;
        usedKeys.add(nodeKey);
        let media = this.host.resolveMenuItemMedia(m.menu, item, this.failedMedia.get(nodeKey));
        // Repli texte du format : seulement si le <menu> déclare
        // textFallback ; le texte est le titre de l'item.
        if (!media && m.menu.textFallback) {
          media = { kind: 'text', text: item.metadata.title ?? item.name };
        }
        const slot = m.slots.find((s) => s.relativeIndex === rel);
        nodes.push({
          key: nodeKey,
          kind: 'menuItem',
          props,
          media,
          restartToken: slot?.restartToken ?? 0,
          selected: rel === 0,
          itemId: item.id,
          itemName: item.name,
          font: m.menu.itemDefaults.font ?? this.layout.font,
          fontColor: m.menu.itemDefaults.fontColor ?? this.layout.fontColor,
        });
      }
    }
    nodes.sort((a, b) => a.props.layer - b.props.layer);
    return nodes;
  }
}
