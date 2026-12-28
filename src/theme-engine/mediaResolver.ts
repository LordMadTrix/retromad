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

import { MenuDef, ThemeElement, parseModeFlags } from './model';
import { EngineItem, ResolvedMedia } from './runtime';
import { collectionFolderCandidates } from './aliases';

/** Contexte de résolution, fourni par la vue à chaque appel. */
export interface ResolverContext {
  /** Base URL du thème, terminée par `/`. */
  themeBaseUrl: string;
  /**
   * Base URL du dossier de layout actif (thème ou surcharge de
   * collection), terminée par `/`. Défaut : `themeBaseUrl`.
   */
  layoutBaseUrl?: string;
  /**
   * Base URL de la racine des données de l'application, terminée par `/`
   * (pour les modes `common` sans layout). Défaut : déduite de
   * `themeBaseUrl` en remontant au-dessus de `themes/`.
   */
  dataBaseUrl?: string;
  /** Nom de la collection courante (ex. `Main`, nom du système…). */
  collectionName: string;
  /**
   * Nom de collection utilisé dans les chemins côté thème
   * (`collections/<nom>/…`). Défaut : `collectionName`.
   */
  collectionPathName?: string;
  /** Nom de la playlist courante (`all`, `favorites`, ou nom libre). */
  playlistName: string;
  collectionSize: number;
  /** Index de sélection 0-based dans la collection. */
  collectionIndex: number;
  /** Surcharges `media.<type>` (settings.conf) : type → dossier relatif à la racine des données. */
  mediaOverrides?: Record<string, string>;
  /** Item de la collection parente (pour `mode="system"` sur les textes). */
  parentItem?: EngineItem | null;
  /** Textes lus depuis des fichiers par la vue, indexés par type (ex. `story`). */
  fileTexts?: Record<string, string>;
  /** URL ayant échoué au chargement pour cet élément : à exclure des candidates. */
  failedUrls?: string[];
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
  'joyWays',
  'numberPlayers',
  'numberJoyWays',
  'firstLetter',
  'playCount',
  'isFavorite',
  'isLastPlayed',
  'lastPlayed',
  'timeSpent',
  'duration',
  'time',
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

/** Forme canonique d'un type de texte (les thèmes varient la casse). */
export function canonicalTextType(type: string): string | null {
  const lc = type.toLowerCase();
  for (const t of TEXT_TYPES) {
    if (t.toLowerCase() === lc) return t;
  }
  return null;
}

export class ThemeMediaResolver {
  /** URL en échec pendant la résolution en cours (fournies par la vue via le runtime). */
  private failedUrlsNow: string[] = [];

  constructor(private getContext: () => ResolverContext) {}

  /** Contexte effectif (avec les URL en échec de l'élément résolu). */
  private ctx(): ResolverContext {
    const base = this.getContext();
    return this.failedUrlsNow.length > 0 ? { ...base, failedUrls: this.failedUrlsNow } : base;
  }

  /** Vrai si l'URL n'a pas déjà échoué au chargement pour cet élément. */
  private urlOk(url: string): boolean {
    return !this.ctx().failedUrls?.includes(url);
  }

  /** Base du layout actif (assets `src`, sons, polices : relatifs au dossier du layout). */
  private layoutBase(): string {
    const ctx = this.ctx();
    return ctx.layoutBaseUrl || ctx.themeBaseUrl;
  }

  /** Racine des données de l'application (modes `common` hors thème). */
  private dataBase(): string {
    const ctx = this.ctx();
    if (ctx.dataBaseUrl) return ctx.dataBaseUrl;
    const marker = '/themes/';
    const idx = ctx.themeBaseUrl.indexOf(marker);
    return idx >= 0 ? ctx.themeBaseUrl.slice(0, idx + 1) : ctx.themeBaseUrl;
  }

  /** Nom de collection pour les chemins côté thème. */
  private collectionPath(): string {
    const ctx = this.ctx();
    return ctx.collectionPathName ?? ctx.collectionName;
  }

  /** URL d'un asset du thème (image, vidéo, son, police) depuis son chemin relatif. */
  themeAssetUrl(rel: string): string {
    return this.layoutBase() + encodePath(rel.replace(/^\//, ''));
  }

  /** URL d'un asset depuis le dossier du thème (repli des layouts surchargés). */
  themeBaseAssetUrl(rel: string): string {
    return this.ctx().themeBaseUrl + encodePath(rel.replace(/^\//, ''));
  }

  /** URL d'un artwork générique du thème : medium_artwork/<type>/<valeur>.png. */
  private commonArtworkUrl(type: string, value: string): string {
    const ctx = this.ctx();
    // Les '/' des valeurs deviennent '_' (noms de fichiers du format).
    const safe = value.replace(/\//g, '_');
    return (
      ctx.themeBaseUrl +
      `collections/_common/medium_artwork/${encodeURIComponent(type)}/${encodeURIComponent(safe)}.png`
    );
  }

  /** Valeur de nommage d'un artwork générique pour un type donné. */
  private genericValue(type: string, item: EngineItem | null): string | null {
    const ctx = this.ctx();
    const lc = type.toLowerCase();
    if (lc === 'playlist' || /^playlist\d*$/.test(lc)) {
      return ctx.playlistName === 'all' ? ctx.collectionName : ctx.playlistName;
    }
    if (!item) return null;
    switch (lc) {
      case 'isfavorite':
        // Le format nomme ces artworks yes.png / no.png.
        return item.metadata.isFavorite ?? 'no';
      case 'islastplayed':
        return item.metadata.isLastPlayed ?? 'no';
      case 'developer':
        // Repli du format : developer absent → manufacturer.
        return item.metadata.developer ?? item.metadata.manufacturer ?? null;
      case 'playcount':
        return item.metadata.playCount ?? '0';
      case 'firstletter':
        return item.metadata.firstLetter ?? null;
      case 'year':
        return item.metadata.year ?? null;
      case 'manufacturer':
        return item.metadata.manufacturer ?? null;
      default:
        return item.metadata[type] ?? item.metadata[canonicalTextType(type) ?? ''] ?? null;
    }
  }

  /** Texte d'un type nommé (pour `reloadableText` et les valeurs génériques). */
  textFor(type: string, item: EngineItem | null): string {
    const ctx = this.ctx();
    switch (canonicalTextType(type) ?? type) {
      case 'collectionName':
        return ctx.collectionName;
      case 'collectionSize':
        return String(ctx.collectionSize);
      case 'collectionIndex':
        return String(ctx.collectionIndex + 1);
      case 'collectionIndexSize':
        return `${ctx.collectionIndex + 1}/${ctx.collectionSize}`;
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

  /**
   * Applique les mises en forme du format à un texte rechargeable :
   * `timeFormat` (jetons %H %M %S %I %p) pour le type `time`, `textFormat`
   * (le `%s` est remplacé par la valeur), et préfixes/postfixes
   * singulier/pluriel selon que la valeur numérique vaut 1 ou non.
   */
  private formatText(type: string, raw: string, props: Record<string, string>): string {
    let value = raw;
    // La valeur numérique se lit sur la valeur BRUTE : après substitution
    // de textFormat (ex. "(%s)"), elle ne serait plus lisible.
    const rawNumber = Number.parseFloat(raw);
    if (type === 'time' && props.timeFormat) {
      const d = new Date();
      const h24 = d.getHours();
      const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
      value = props.timeFormat
        .replace(/%H/g, String(h24).padStart(2, '0'))
        .replace(/%M/g, String(d.getMinutes()).padStart(2, '0'))
        .replace(/%S/g, String(d.getSeconds()).padStart(2, '0'))
        .replace(/%I/g, String(h12).padStart(2, '0'))
        .replace(/%p/g, h24 < 12 ? 'AM' : 'PM');
    }
    // La valeur BRUTE sert aux comparaisons d'affixes : après
    // substitution de textFormat (ex. « (%s) »), elle ne serait plus
    // lisible — les affixes entourent la valeur substituée.
    const rawText = value;
    if (props.textFormat && props.textFormat.includes('%s')) {
      value = props.textFormat.replace(/%s/g, value);
    }
    const hasAffixes =
      props.singlePrefix !== undefined ||
      props.singlePostfix !== undefined ||
      props.pluralPrefix !== undefined ||
      props.pluralPostfix !== undefined;
    if (hasAffixes) {
      // Sémantique ReloadableText de RetroFE : les affixes s'appliquent
      // à TOUT texte non vide, numérique ou non. Cas particuliers :
      // « 0 » prend singlePrefix + pluralPostfix ; « 1 » prend les deux
      // affixes singuliers ; collectionIndex(IndexSize) tranche sur
      // l'index 0-based (0 → singlePrefix + pluralPostfix, 1 → les
      // deux singuliers, sinon pluriel).
      const sp = props.singlePrefix ?? '';
      const sx = props.singlePostfix ?? '';
      const pp = props.pluralPrefix ?? '';
      const px = props.pluralPostfix ?? '';
      void rawNumber;
      if (type === 'collectionIndex' || type === 'collectionIndexSize') {
        const idx = this.ctx().collectionIndex;
        value = idx === 0 ? `${sp}${value}${px}` : idx === 1 ? `${sp}${value}${sx}` : `${pp}${value}${px}`;
      } else if (rawText === '0') {
        value = `${sp}${value}${px}`;
      } else if (rawText === '1') {
        value = `${sp}${value}${sx}`;
      } else if (rawText !== '') {
        value = `${pp}${value}${px}`;
      }
    }
    // textFormat du format : transformation de casse, appliquée après
    // les affixes (ReloadableText transforme la chaîne composée).
    if (props.textFormat === 'uppercase') value = value.toUpperCase();
    if (props.textFormat === 'lowercase') value = value.toLowerCase();
    return value;
  }

  /** Résout un élément rechargeable pour l'item courant. */
  resolveReloadable(
    el: ThemeElement,
    item: EngineItem | null,
    opts?: { failedUrls?: string[] }
  ): ResolvedMedia | null {
    this.failedUrlsNow = opts?.failedUrls ?? [];
    try {
      return this.resolveReloadableInner(el, item);
    } finally {
      this.failedUrlsNow = [];
    }
  }

  private resolveReloadableInner(el: ThemeElement, item: EngineItem | null): ResolvedMedia | null {
    const type = el.props.type ?? '';
    const ctx = this.ctx();
    if (el.kind === 'reloadableHiscores') {
      // Table des meilleurs scores de l'item (une ligne par entrée).
      // RetroMad n'a aujourd'hui aucune source de hiscores (ni fichiers
      // .hi MAME ni équivalent console) : la métadonnée reste absente
      // et l'élément répond un texte vide — il ne casse pas le thème.
      return { kind: 'text', text: item?.metadata.hiscores ?? '' };
    }
    if (el.kind === 'reloadableText' || el.kind === 'reloadableScrollingText') {
      // Type `file` et types-fichiers (story…) : texte lu depuis un
      // fichier par la vue (ctx.fileTexts), absent sinon.
      if (type === 'file') return { kind: 'text', text: ctx.fileTexts?.['file'] ?? '' };
      const canonical = canonicalTextType(type);
      if (!canonical) {
        return { kind: 'text', text: ctx.fileTexts?.[type] ?? '' };
      }
      // mode="system" : les métadonnées viennent de la collection
      // parente plutôt que du jeu sélectionné.
      const flags = parseModeFlags(el.props.mode);
      const srcItem = flags.system ? ctx.parentItem ?? item : item;
      return { kind: 'text', text: this.formatText(canonical, this.textFor(canonical, srcItem), el.props) };
    }
    if (el.kind === 'reloadableVideo' || el.kind === 'reloadableAudio') {
      return this.resolveReloadableMedia(el, item);
    }
    // reloadableImage
    if (!item && !type.toLowerCase().startsWith('playlist') && type !== 'isFavorite') {
      // Sans item, seuls les indicateurs de playlist ont un sens.
      if (type.toLowerCase() !== 'playlist') return null;
    }
    return this.resolveImageChain(el, item, type, true);
  }

  /**
   * Chaîne de résolution d'une image pour un type donné : artwork côté
   * thème (mode), surcharge `media.<type>`, média de l'item, puis
   * artwork générique. Si le média principal a échoué au chargement
   * (primaryFailed), seuls les replis sont tentés, avec `default.png`
   * en dernier recours.
   */
  private resolveImageChain(
    el: ThemeElement,
    item: EngineItem | null,
    type: string,
    includeTextFallback: boolean
  ): ResolvedMedia | null {
    const ctx = this.ctx();
    const themed = this.resolveThemedMedia(el.props.mode, item, type, 'image');
    if (themed && themed.kind !== 'text' && this.urlOk(themed.url)) return themed;
    const override = ctx.mediaOverrides?.[type];
    if (override && item?.metadata.fileBase) {
      const url = `${this.dataBase()}${encodePath(override)}/${encodeURIComponent(item.metadata.fileBase)}.png`;
      if (this.urlOk(url)) return { kind: 'image', url };
    }
    if (EXTENDED_VIDEO_TYPES.has(type)) {
      for (const candidate of [item?.media[type], item?.media.video]) {
        if (candidate && this.urlOk(candidate)) return { kind: 'video', url: candidate };
      }
    }
    if (MEDIA_TYPES.has(type) && item) {
      const url = item.media[type];
      if (url && this.urlOk(url)) return { kind: type.startsWith('video') ? 'video' : 'image', url };
    }
    if (includeTextFallback && el.props.textFallback === 'true' && item) {
      return { kind: 'text', text: item.name };
    }
    const value = this.genericValue(type, item);
    if (value) {
      const url = this.commonArtworkUrl(type, value);
      if (this.urlOk(url)) return { kind: 'image', url };
    }
    // Dernier recours du format : default.png (si des échecs ont eu lieu).
    if ((ctx.failedUrls?.length ?? 0) > 0) {
      const def = this.defaultArtworkUrl(el.props.mode, type);
      if (def && this.urlOk(def)) return { kind: 'image', url: def };
    }
    return null;
  }

  /** URL du `default.png` du format pour un type et un mode donnés. */
  private defaultArtworkUrl(mode: string | undefined, type: string): string | null {
    const flags = parseModeFlags(mode);
    const ctx = this.ctx();
    const root = flags.layout ? ctx.themeBaseUrl : this.dataBase();
    const seg = flags.menu
      ? 'menu'
      : flags.common
        ? '_common'
        : encodePath(this.collectionPath());
    if (flags.system) return `${root}collections/${seg}/system_artwork/default.png`;
    return `${root}collections/${seg}/medium_artwork/${encodeURIComponent(type)}/default.png`;
  }

  /**
   * Résout un `reloadableVideo` / `reloadableAudio` : média de l'item
   * (vidéo du jeu), avec repli `imageType` quand la vidéo est absente
   * (comportement du format). Les résolutions côté thème (attribut
   * `mode`) sont traitées par `resolveThemedMedia`.
   */
  private resolveReloadableMedia(el: ThemeElement, item: EngineItem | null): ResolvedMedia | null {
    const isVideo = el.kind === 'reloadableVideo';
    const kind: 'video' | 'audio' = isVideo ? 'video' : 'audio';
    // Le format utilise "video" comme type par défaut des deux balises.
    const type = el.props.type ?? 'video';
    const ctx = this.ctx();
    const themed = this.resolveThemedMedia(el.props.mode, item, type, kind);
    if (themed && themed.kind !== 'text' && this.urlOk(themed.url)) return themed;
    // Surcharge media.<type> du settings.conf.
    const override = ctx.mediaOverrides?.[type];
    if (override && item?.metadata.fileBase) {
      const url = `${this.dataBase()}${encodePath(override)}/${encodeURIComponent(item.metadata.fileBase)}.${isVideo ? 'mp4' : 'mp3'}`;
      if (this.urlOk(url)) return { kind, url };
    }
    if (item) {
      if (isVideo) {
        // Types vidéo étendus CoinOPS (V3) : le média du type exact
        // d'abord (videoFULL…), puis repli ordonné vers `video`.
        const videoType = EXTENDED_VIDEO_TYPES.has(type) ? 'video' : type;
        // Chaque candidat est vérifié séparément : un média exact en
        // échec (404 connu) ne doit pas bloquer le repli vers `video`.
        for (const candidate of [item.media[type], item.media[videoType], item.media.video]) {
          if (candidate && this.urlOk(candidate)) return { kind: 'video', url: candidate };
        }
      } else {
        const url = item.media[type];
        if (url && this.urlOk(url)) return { kind: 'audio', url };
      }
    }
    // Repli imageType : chaîne image complète (thème, surcharge,
    // métadonnées, média de l'item) — avant tout repli texte.
    const imageType = el.props.imageType;
    if (imageType && item) {
      const im = this.resolveImageChain(el, item, imageType, false);
      if (im) return im;
    }
    if (el.props.textFallback === 'true' && item) {
      return { kind: 'text', text: item.name };
    }
    const value = this.genericValue(type, item);
    if (value) {
      const url = this.commonArtworkUrl(type, value);
      if (this.urlOk(url)) return { kind: 'image', url };
    }
    return null;
  }

  /**
   * Résolution côté thème selon l'attribut `mode` (voir `parseModeFlags`) :
   * - layout + common : `collections/_common/medium_artwork/<type>/<base>`
   *   dans le dossier du thème ;
   * - layout seul : `collections/<collection>/medium_artwork/<type>/<base>`
   *   dans le dossier du thème (ou `system_artwork/<type>` si system) ;
   *   pour un item-collection (système, fabricant), repli sur
   *   `collections/<nom de l'item>/system_artwork/<type>` (le dossier
   *   propre du système — cas des thèmes communautaires, ex. Ergo Proxy) ;
   * - common seul : mêmes chemins à la racine des données de l'application.
   * Sans drapeau (défaut du format) : `collections/<collection>/
   * medium_artwork/<type>/<base>` à la racine des données — l'arbre
   * des collections est la source primaire chez RetroFE. Exception
   * RetroMad : pour les types média connus de l'item (logo, boxart,
   * video…), le média scrapé du jeu reste prioritaire sans `mode`
   * (comportement V1 prouvé) ; l'arbre sert les types libres et les
   * types génériques (year, manufacturer…).
   */
  private resolveThemedMedia(
    mode: string | undefined,
    item: EngineItem | null,
    type: string,
    mediaKind: 'image' | 'video' | 'audio'
  ): ResolvedMedia | null {
    const flags = parseModeFlags(mode);
    if (!flags.layout && !flags.common && !flags.system && !flags.menu) {
      if (MEDIA_TYPES.has(type) || EXTENDED_VIDEO_TYPES.has(type)) return null;
    }
    if (!item) return null;
    const ctx = this.ctx();
    const root = flags.layout ? ctx.themeBaseUrl : this.dataBase();
    // Noms de dossiers de collection candidats (V3) : le nom exact,
    // puis les alias RetroFE / CoinOPS du même système (ex. « Super
    // Nintendo » → « Super Nintendo Entertainment System »). La
    // cascade d'échecs écarte les dossiers absents un à un.
    const collectionParts = flags.menu
      ? ['menu']
      : flags.common
        ? ['_common']
        : collectionFolderCandidates(this.collectionPath()).map(encodePath);
    // Extension canonique unique par type de média. RetroFE, qui lit
    // le disque local, essaie plusieurs extensions (avi/mkv/jpg…) ;
    // RetroMad résout par HTTP : multiplier les candidates produirait
    // une cascade de requêtes en échec et des clignotements à chaque
    // artwork. Divergence assumée et documentée (passe de finition).
    const exts = [mediaKind === 'video' ? 'mp4' : mediaKind === 'audio' ? 'mp3' : 'png'];
    // Repli ordonné des types vidéo étendus CoinOPS (V3) : le type
    // exact d'abord, puis le type standard `video` dans la même
    // arborescence, avant tout repli sur le média de l'item.
    const typeChain =
      mediaKind === 'video' && EXTENDED_VIDEO_TYPES.has(type) ? [type, 'video'] : [type];
    // Cascade fidèle à ReloadableMedia::getComponent : chaque candidat
    // est tenté dans l'ordre, les URL déjà en échec sont sautées. Pour
    // un item qui est lui-même une collection (système, fabricant),
    // RetroFE retombe sur l'artwork « système » du dossier propre à
    // l'item : `collections/<nom de l'item>/system_artwork/<type>`.
    const candidates: string[] = [];
    for (const t of typeChain) {
      for (const part of collectionParts) {
        for (const ext of exts) {
          if (flags.system) {
            candidates.push(
              `${root}collections/${part}/system_artwork/${encodeURIComponent(t)}.${ext}`
            );
          } else {
            const basename = this.basenameFor(t, item);
            if (!basename) continue;
            candidates.push(
              `${root}collections/${part}/medium_artwork/${encodeURIComponent(t)}/${encodeURIComponent(basename)}.${ext}`
            );
          }
        }
      }
      if (item.isCollection && !flags.menu) {
        const ownParts = flags.common
          ? ['_common']
          : collectionFolderCandidates(item.name).map(encodePath);
        for (const part of ownParts) {
          for (const ext of exts) {
            const url = `${root}collections/${part}/system_artwork/${encodeURIComponent(t)}.${ext}`;
            if (!candidates.includes(url)) candidates.push(url);
          }
        }
      }
    }
    for (const url of candidates) {
      if (this.urlOk(url)) return { kind: mediaKind, url };
    }
    return null;
  }

  /**
   * Nom de fichier de base pour un artwork côté thème : la valeur de
   * métadonnée pour les types nommés (avec repli developer → manufacturer
   * du format), sinon le nom de fichier du jeu sans extension.
   */
  private basenameFor(type: string, item: EngineItem): string | null {
    const named = this.genericValue(type, item);
    if (named) return named.replace(/\//g, '_');
    return item.metadata.fileBase ?? item.name;
  }

  /** Résout le média d'un item de menu selon imageType / videoType du menu. */
  resolveMenuItemMedia(
    menu: MenuDef,
    item: EngineItem,
    opts?: { failedUrls?: string[] }
  ): ResolvedMedia | null {
    this.failedUrlsNow = opts?.failedUrls ?? [];
    try {
      return this.resolveMenuItemMediaInner(menu, item);
    } finally {
      this.failedUrlsNow = [];
    }
  }

  private resolveMenuItemMediaInner(menu: MenuDef, item: EngineItem): ResolvedMedia | null {
    // Mode du menu (layout/common…) : les médias d'items viennent du thème.
    // Sur les menus, le format n'honore pas le drapeau system.
    const flags = parseModeFlags(menu.mode);
    const effectiveMode = menu.mode === 'systemlayout' ? 'layout' : menu.mode;
    if (flags.layout || flags.common) {
      if (menu.videoType) {
        const v = this.resolveThemedMedia(effectiveMode, item, menu.videoType, 'video');
        if (v && v.kind !== 'text' && this.urlOk(v.url)) return v;
      }
      if (menu.imageType) {
        const im = this.resolveThemedMedia(effectiveMode, item, menu.imageType, 'image');
        if (im && im.kind !== 'text' && this.urlOk(im.url)) return im;
      }
      return null;
    }
    const ctx = this.ctx();
    const videoType = menu.videoType;
    if (videoType) {
      const ov = ctx.mediaOverrides?.[videoType];
      if (ov && item.metadata.fileBase) {
        const url = `${this.dataBase()}${encodePath(ov)}/${encodeURIComponent(item.metadata.fileBase)}.mp4`;
        if (this.urlOk(url)) return { kind: 'video', url };
      }
      const v = item.media[videoType] ?? (videoType !== 'video' ? item.media.video : undefined);
      if (v && this.urlOk(v)) return { kind: 'video', url: v };
    }
    const imageType = menu.imageType;
    if (imageType && imageType !== 'video') {
      const ov = ctx.mediaOverrides?.[imageType];
      if (ov && item.metadata.fileBase) {
        const url = `${this.dataBase()}${encodePath(ov)}/${encodeURIComponent(item.metadata.fileBase)}.png`;
        if (this.urlOk(url)) return { kind: 'image', url };
      }
      const url = item.media[imageType];
      if (url && this.urlOk(url)) return { kind: 'image', url };
    }
    // Chaîne de repli V1 (documentée) : premier artwork disponible.
    for (const t of ['logo', 'artwork_front', 'boxart', 'screenshot', 'fanart', 'screentitle', 'medium_front']) {
      const url = item.media[t];
      if (url && this.urlOk(url)) return { kind: 'image', url };
    }
    return null;
  }
}
