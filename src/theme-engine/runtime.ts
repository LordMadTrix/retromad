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
  /** Métadonnées textuelles par type RetroFE (title, year, genre…). */
  metadata: Record<string, string | undefined>;
  /** URLs de médias par type RetroFE (logo, screenshot, video…). */
  media: Partial<Record<string, string | undefined>>;
}

/** Média résolu pour un élément rechargeable ou un item de menu. */
export type ResolvedMedia =
  | { kind: 'image'; url: string }
  | { kind: 'video'; url: string }
  | { kind: 'text'; text: string };

/** Services fournis par l'hôte (vue + résolveur de médias). */
export interface RuntimeHost {
  /** Résout le média d'un élément rechargeable pour l'item courant. */
  resolveReloadable(el: ThemeElement, item: EngineItem | null): ResolvedMedia | null;
  /** Résout le média d'un item de menu (imageType / videoType du menu). */
  resolveMenuItemMedia(menu: MenuDef, item: EngineItem): ResolvedMedia | null;
  /** Joue un son d'interface (`load`, `highlight`, `select`, `unload`). */
  playSound(type: string): void;
}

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
  /** menuIndex du porteur (menu propriétaire pour un item, 0 sinon). */
  ownerMenuIndex: number;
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
  /** Délai d'inactivité (secondes) avant l'attract mode. */
  attractDelay = 25;
  attractActive = false;
  gameActive = false;

  private clock = 0;
  private lastInteractionAt = 0;
  private menuIdleArmed = true;
  private entered = false;

  constructor(layout: ThemeLayout, host: RuntimeHost) {
    this.layout = layout;
    this.host = host;
    let menuOrdinal = 0;
    for (const def of layout.elements) {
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
        });
      } else {
        this.elements.push({
          def,
          base: resolveBaseProps(def.props, layout),
          current: resolveBaseProps(def.props, layout),
          blocks: [],
          restartToken: 0,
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

  /** Change la collection affichée (changement de niveau ou de playlist). */
  setCollection(items: EngineItem[], name: string, opts?: { keepSelection?: boolean }): void {
    this.collection = items;
    this.collectionName = name;
    if (!opts?.keepSelection) {
      this.selectedIndex = 0;
      for (const m of this.menus) {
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

  // ------------------------------------------------------------- événements

  /** À appeler quand la scène devient visible. */
  enter(): void {
    this.entered = true;
    this.lastInteractionAt = this.clock;
    this.dispatch('onEnter');
    this.dispatchToSelectedSlots('onHighlightEnter');
    this.startIdleLoops();
  }

  /** Déclenche un événement uniquement sur l'emplacement sélectionné (relatif 0) de chaque menu. */
  private dispatchToSelectedSlots(event: string): void {
    for (const m of this.menus) {
      const idx = m.menu.items.findIndex((i) => i.relativeIndex === 0);
      if (idx >= 0) this.startBlocks(m.slots[idx], this.slotAnimations(m, idx), event, m.menu.menuIndex);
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

  /** Déclenche un événement sur tous les éléments et items de menu. */
  dispatch(event: string): void {
    for (const el of this.elements) {
      this.startBlocks(el, el.def.animations, event, 0);
    }
    for (const m of this.menus) {
      m.menu.items.forEach((_itemDef, i) => {
        this.startBlocks(m.slots[i], this.slotAnimations(m, i), event, m.menu.menuIndex);
      });
    }
  }

  private startBlocks(
    target: { blocks: BlockState[]; current: ResolvedProps },
    animations: AnimBlock[],
    event: string,
    ownerMenuIndex: number
  ): void {
    for (const block of animations) {
      if (block.event !== event) continue;
      if (!matchMenuIndexFilter(block.menuIndexFilter, ownerMenuIndex, ownerMenuIndex)) continue;
      if (block.playlistFilter && !block.playlistFilter.includes(this.playlistName.toLowerCase())) {
        continue;
      }
      if (block.sets.length === 0) continue;
      // Un nouvel événement remplace les blocs du même événement en cours.
      for (const b of target.blocks) {
        if (b.block.event === event) b.dead = true;
      }
      const state: BlockState = {
        block,
        setIndex: 0,
        elapsed: 0,
        steps: [],
        loop: event === 'onIdle',
        ownerMenuIndex,
        dead: false,
      };
      this.beginSet(target, state);
      target.blocks.push(state);
    }
  }

  private startIdleLoops(): void {
    for (const el of this.elements) {
      this.startBlocks(el, el.def.animations, 'onIdle', 0);
    }
    for (const m of this.menus) {
      m.menu.items.forEach((_itemDef, i) => {
        const anims = this.slotAnimations(m, i);
        const hasIdle = anims.some((a) => a.event === 'onIdle');
        const hasMenuIdle = anims.some((a) => a.event === 'onMenuIdle');
        // Fidélité format : onMenuIdle ne joue que si onIdle est vide.
        if (hasIdle && !hasMenuIdle) this.startBlocks(m.slots[i], anims, 'onIdle', m.menu.menuIndex);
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
      if (
        step.menuIndexFilter &&
        !matchMenuIndexFilter(step.menuIndexFilter, state.ownerMenuIndex, state.ownerMenuIndex)
      ) {
        continue;
      }
      const currentValue = this.readProp(target.current, prop);
      const basis =
        prop === 'x' || prop === 'xOffset' || prop === 'width' || prop === 'maxWidth' || prop === 'minWidth'
          ? this.layout.width
          : prop === 'y' || prop === 'yOffset' || prop === 'height' || prop === 'maxHeight' || prop === 'minHeight'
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

  private touch(): void {
    this.lastInteractionAt = this.clock;
    this.menuIdleArmed = true;
    if (this.attractActive) {
      this.attractActive = false;
      this.dispatch('onAttractExit');
    }
  }

  /** Déplace la sélection (défilement), avec son et événements. */
  moveSelection(delta: number): void {
    if (this.collection.length === 0 || delta === 0) return;
    const len = this.collection.length;
    const old = this.selectedIndex;
    this.selectedIndex = ((old + delta) % len + len) % len;
    if (this.selectedIndex === old) return;
    this.touch();
    for (const m of this.menus) {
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
    this.dispatch('onMenuScroll');
    this.dispatchToSelectedSlots('onHighlightExit');
    this.dispatchToSelectedSlots('onHighlightEnter');
    this.host.playSound('highlight');
    this.refreshReloadables();
  }

  /** Saute directement à un index (saut par lettre, changement de niveau…). */
  jumpTo(index: number, event = 'onMenuJumpEnter'): void {
    if (this.collection.length === 0) return;
    const len = this.collection.length;
    this.selectedIndex = ((index % len) + len) % len;
    for (const m of this.menus) {
      m.displayIndex = this.selectedIndex;
      m.scrollAnim = null;
    }
    this.touch();
    this.dispatch(event);
    this.refreshReloadables();
  }

  /** Sélection validée (lancement d'un jeu ou entrée dans une collection). */
  confirmSelection(): void {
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
  changePlaylist(name: string): void {
    this.dispatch('onPlaylistExit');
    this.playlistName = name;
    this.dispatch('onPlaylistEnter');
    this.refreshReloadables();
    this.touch();
  }

  // ------------------------------------------------------------- horloge

  tick(dt: number): void {
    this.clock += dt;
    for (const el of this.elements) this.advanceBlocks(el, dt);
    for (const m of this.menus) {
      for (const slot of m.slots) this.advanceBlocks(slot, dt);
      if (m.scrollAnim) {
        const a = m.scrollAnim;
        a.elapsed += dt;
        const t = Math.min(1, a.elapsed / a.duration);
        m.displayIndex = a.from + (a.to - a.from) * t;
        if (t >= 1) {
          // Normalise l'index d'affichage dans [0, len) en gardant la sélection.
          const len = Math.max(1, this.collection.length);
          m.displayIndex = ((this.selectedIndex % len) + len) % len;
          m.scrollAnim = null;
        }
      }
    }
    // onMenuIdle : menu au repos depuis un court délai, une fois par repos.
    const idleFor = this.clock - this.lastInteractionAt;
    const anyScrolling = this.menus.some((m) => m.scrollAnim !== null);
    if (this.entered && this.menuIdleArmed && !anyScrolling && idleFor > 0.6) {
      this.menuIdleArmed = false;
      this.dispatch('onMenuIdle');
    }
    // Attract mode après inactivité prolongée.
    if (this.entered && !this.attractActive && !this.gameActive && idleFor > this.attractDelay) {
      this.attractActive = true;
      this.dispatch('onAttractEnter');
      this.dispatch('onAttract');
    }
  }

  // ------------------------------------------------------------- médias

  private refreshReloadables(): void {
    const item = this.currentItem();
    for (const el of this.elements) {
      if (el.def.kind === 'reloadableImage' || el.def.kind === 'reloadableText') {
        el.media = this.host.resolveReloadable(el.def, item);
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
      if (el.def.kind === 'image' || el.def.kind === 'video') {
        node.media = el.def.props.src
          ? { kind: el.def.kind === 'video' ? 'video' : 'image', url: el.def.props.src }
          : null;
      }
      nodes.push(node);
    });
    // Items de menu : un nœud par emplacement défini et par voisin extrapolé proche.
    for (const m of this.menus) {
      const len = this.collection.length;
      if (len === 0) continue;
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
        const item = this.collection[wrapped];
        const exactFloat = itemIndex - m.displayIndex;
        const props = m.scrollAnim
          ? this.interpolatedSlotProps(m, exactFloat)
          : this.slotPropsFor(m, rel);
        const media = this.host.resolveMenuItemMedia(m.menu, item);
        const slot = m.slots.find((s) => s.relativeIndex === rel);
        nodes.push({
          key: `menu-${m.ordinal}-${rel}-${item.id}`,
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
