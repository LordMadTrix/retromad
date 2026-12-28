/**
 * Résolveur de médias du moteur de thèmes RetroFE — réimplémentation propre.
 *
 * Traduit les demandes du format (`reloadableImage`, `reloadableText`,
 * médias d'items de menu) en URLs affichables ou en textes, à partir des
 * données RetroMad (voir la correspondance de la spécification §4.3) et des
 * artwork génériques du thème (`collections/_common/medium_artwork/`).
 *
 * Replis :
 * - média de jeu absent → artwork générique du thème si une valeur de
 *   métadonnée permet de le nommer → sinon `null` (élément invisible,
 *   équivalent fonctionnel du `default.png` absent) ;
 * - types vidéo étendus CoinOPS (`videoFULL`, `videoCAB`…) → repli sur
 *   la vidéo standard du jeu ;
 * - items de menu : si le type demandé est absent, chaîne de repli
 *   logo → jaquette → capture → fanart (écart V1 documenté : sans cela,
 *   une ludothèque sans wheels ni vidéos afficherait des menus vides).
 */

import { MenuDef, ThemeElement } from './model';
import { EngineItem, ResolvedMedia } from './runtime';

/** Contexte de résolution, fourni par la vue à chaque appel. */
export interface ResolverContext {
  /** Base URL du thème, terminée par `/`. */
  themeBaseUrl: string;
  /** Nom de la collection courante (ex. `Main`, nom du système…). */
  collectionName: string;
  /** Nom de la playlist courante (`all`, `favorites`, ou nom libre). */
  playlistName: string;
  collectionSize: number;
  /** Index de sélection 0-based dans la collection. */
  collectionIndex: number;
}

/** Types servis comme texte de métadonnée par `reloadableText`. */
const TEXT_TYPES = new Set([
  'title',
  'year',
  'manufacturer',
  'developer',
  'genre',
  'rating',
  'score',
  'ctrlType',
  'numberButtons',
  'numberPlayers',
  'numberJoyWays',
  'firstLetter',
  'playCount',
  'isFavorite',
  'isLastPlayed',
  'lastPlayed',
  'timeSpent',
  'duration',
  'story',
  'playlist',
  'collectionName',
  'collectionSize',
  'collectionIndex',
  'collectionIndexSize',
]);

/** Types d'artwork résolus depuis les médias du jeu / du système. */
const MEDIA_TYPES = new Set([
  'logo',
  'screenshot',
  'screentitle',
  'boxart',
  'artwork_front',
  'artwork_back',
  'medium_front',
  'medium_back',
  'fanart',
  'marquee',
  'bezel',
  'video',
  'videoPlayer',
  'videoSD',
]);

/** Types vidéo étendus (CoinOPS) : repli sur `video`. */
const EXTENDED_VIDEO_TYPES = new Set([
  'videoFULL',
  'videoCAB',
  'videoATTRACT',
  'videoDELUXE',
  'videoANGLED',
]);

function encodePath(path: string): string {
  return path
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export class ThemeMediaResolver {
  constructor(private getContext: () => ResolverContext) {}

  /** URL d'un asset du thème (image, vidéo, son, police) depuis son chemin relatif. */
  themeAssetUrl(rel: string): string {
    const ctx = this.getContext();
    return ctx.themeBaseUrl + encodePath(rel.replace(/^\//, ''));
  }

  /** URL d'un artwork générique du thème : medium_artwork/<type>/<valeur>.png. */
  private commonArtworkUrl(type: string, value: string): string {
    return this.themeAssetUrl(`collections/_common/medium_artwork/${type}/${value}.png`);
  }

  /** Valeur de nommage d'un artwork générique pour un type donné. */
  private genericValue(type: string, item: EngineItem | null): string | null {
    const ctx = this.getContext();
    if (type === 'playlist' || /^playlist\d+$/.test(type)) {
      return ctx.playlistName === 'all' ? ctx.collectionName : ctx.playlistName;
    }
    if (!item) return null;
    switch (type) {
      case 'isFavorite':
        return item.metadata.isFavorite ?? 'false';
      case 'isLastPlayed':
        return item.metadata.isLastPlayed ?? 'false';
      case 'playcount':
        return item.metadata.playCount ?? '0';
      case 'firstLetter':
        return item.metadata.firstLetter ?? null;
      case 'year':
        return item.metadata.year ?? null;
      case 'manufacturer':
        return item.metadata.manufacturer ?? null;
      default:
        return item.metadata[type] ?? null;
    }
  }

  /** Texte d'un type nommé (pour `reloadableText` et les valeurs génériques). */
  textFor(type: string, item: EngineItem | null): string {
    const ctx = this.getContext();
    switch (type) {
      case 'collectionName':
        return ctx.collectionName;
      case 'collectionSize':
        return String(ctx.collectionSize);
      case 'collectionIndex':
        return String(ctx.collectionIndex + 1);
      case 'collectionIndexSize':
        return `${ctx.collectionIndex + 1} / ${ctx.collectionSize}`;
      case 'playlist':
        return ctx.playlistName === 'all' ? ctx.collectionName : ctx.playlistName;
      case 'time': {
        const d = new Date();
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      }
      default:
        return item?.metadata[type] ?? '';
    }
  }

  /** Résout un élément rechargeable pour l'item courant. */
  resolveReloadable(el: ThemeElement, item: EngineItem | null): ResolvedMedia | null {
    const type = el.props.type ?? '';
    if (el.kind === 'reloadableText') {
      if (!TEXT_TYPES.has(type) && type !== 'file') return { kind: 'text', text: '' };
      return { kind: 'text', text: this.textFor(type, item) };
    }
    // reloadableImage
    if (!item && !type.startsWith('playlist') && type !== 'isFavorite') {
      // Sans item, seuls les indicateurs de playlist ont un sens.
      if (type !== 'playlist') return null;
    }
    if (EXTENDED_VIDEO_TYPES.has(type)) {
      const v = item?.media.video;
      return v ? { kind: 'video', url: v } : null;
    }
    if (MEDIA_TYPES.has(type) && item) {
      const url = item.media[type];
      if (url) return { kind: type.startsWith('video') ? 'video' : 'image', url };
      // Média absent : tenter l'artwork générique si le type s'y prête.
    }
    const value = this.genericValue(type, item);
    if (value) return { kind: 'image', url: this.commonArtworkUrl(type, value) };
    return null;
  }

  /** Résout le média d'un item de menu selon imageType / videoType du menu. */
  resolveMenuItemMedia(menu: MenuDef, item: EngineItem): ResolvedMedia | null {
    const videoType = menu.videoType;
    if (videoType) {
      const v = item.media[videoType] ?? (videoType !== 'video' ? item.media.video : undefined);
      if (v) return { kind: 'video', url: v };
    }
    const imageType = menu.imageType;
    if (imageType && imageType !== 'video') {
      const url = item.media[imageType];
      if (url) return { kind: 'image', url };
    }
    // Chaîne de repli V1 (documentée) : premier artwork disponible.
    for (const t of ['logo', 'artwork_front', 'boxart', 'screenshot', 'fanart', 'screentitle', 'medium_front']) {
      const url = item.media[t];
      if (url) return { kind: 'image', url };
    }
    return null;
  }
}
