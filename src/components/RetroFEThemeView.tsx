/**
 * Vue « moteur de thèmes RetroFE » — couche 3 (borne arcade) de RetroMad.
 *
 * Charge un thème au format RetroFE (layout.xml + splash.xml) depuis le
 * dossier `themes/<nom>` des données de l'application (servi par le
 * protocole média maison), le fait vivre via le moteur `src/theme-engine/`
 * et le dessine en DOM absolu dans le repère virtuel du thème.
 *
 * Navigation : Firmes (Main) → Systèmes → Jeux ; clavier et manette ;
 * lancement de jeu par la chaîne existante de RetroMad ; playlist
 * complète / favoris au niveau jeux.
 *
 * Depuis la fusion « la borne = le thème », cette vue EST l'écran du
 * mode borne. Les fonctions de la borne (crédits, widgets, projecteur,
 * administration, sortie) vivent dans le panneau en surcouche géré par
 * App (KioskSidebar) ; la vue signale ses échecs de chargement via
 * onLoadError et App assure le repli (thème « Brandir », puis vue
 * kiosque classique) — jamais d'écran mort.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Company, Game, System } from '../types';
import { formatTauriMediaUrl } from '../services/tauriApi';
import { onGameSessionEnded } from '../utils/gameSession';
import { mergeLayouts, parseLayout } from '../theme-engine/parser';
import { ThemeLayout } from '../theme-engine/model';
import { EngineItem, RenderNode, RuntimeHost, ThemeRuntime } from '../theme-engine/runtime';
import { ThemeMediaResolver, canonicalTextType } from '../theme-engine/mediaResolver';
import {
  aspectRatioString,
  attractConfigSelonOption,
  attractCyclePlaylistOnlyFromConf,
  cyclePlaylistsFromConf,
  fixedResLayoutsFromConf,
  layoutFileCandidates,
  monitorLayoutCandidates,
  mediaOverridesFromConf,
  menuSortFromConf,
  parseSettingsConf,
  skipListFromConf,
} from '../theme-engine/settings';
import {
  FilePlaylistDef,
  LibraryData,
  PlaylistName,
  SubCollectionDef,
  buildCompanyItems,
  buildFilePlaylistItems,
  buildGameItems,
  buildMainItems,
  buildPlaylistDefs,
  buildSubCollectionItems,
  companyOfItem,
  gameOfItem,
  parseNameListFile,
  subCollectionToEngineItem,
  systemOfItem,
} from '../theme-engine/collectionsProvider';
import { collectionFolderCandidates } from '../theme-engine/aliases';
import { effectiveMediaSize } from '../theme-engine/sizing';

interface RetroFEThemeViewProps {
  games: Game[];
  systems: System[];
  companies: Company[];
  themeName: string;
  onLaunchGame: (game: Game) => void;
  onToggleFavorite: (gameId: string) => void;
  onUnlockAdmin: () => void;
  /** Signalé quand le thème n'a pas pu être chargé : le parent décide du
   * repli (autre thème, puis vue kiosque classique). */
  onLoadError?: (themeName: string, message: string) => void;
  /** L3 manette : basculer le panneau de fonctions en surcouche (parent). */
  onToggleOverlay?: () => void;
  /** Demande de sortie de la borne (Échap ou B à la racine des menus,
   * Start manette) : le parent ouvre la modale PIN de sortie. À défaut,
   * la racine retombe sur onUnlockAdmin (comportement historique). */
  onRequestExit?: () => void;
  soundEnabled?: boolean;
  soundVolume?: number;
  /** Option « Mode démo (attract) » de l'application : elle prime sur le
   * thème. Absente ou false (défaut) : aucun attract ne démarre jamais,
   * quel que soit le settings.conf du thème. True : le délai du thème
   * (attractModeTime) s'applique. */
  attractEnabled?: boolean;
  hiddenCompanyIds?: string[];
  hiddenSystemIds?: string[];
  companyOrder?: string[];
}

interface NavState {
  level: 0 | 1 | 2;
  companyId: string | null;
  systemId: string | null;
  systemName: string;
  /** Sous-collection `.sub` ouverte (niveau 2 sans système, V3). */
  subName: string | null;
  playlist: PlaylistName;
  selectionStack: number[];
}

function fontFamilyFor(fontPath: string): string {
  return `retrofe-${fontPath.replace(/[^a-zA-Z0-9]/g, '-')}`;
}

function parseThemeColor(raw?: string): string | undefined {
  if (!raw) return undefined;
  const v = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(v)) return `#${v}`;
  if (/^[0-9a-fA-F]{8}$/.test(v)) {
    const a = parseInt(v.slice(0, 2), 16) / 255;
    const r = parseInt(v.slice(2, 4), 16);
    const g = parseInt(v.slice(4, 6), 16);
    const b = parseInt(v.slice(6, 8), 16);
    return `rgba(${r},${g},${b},${a.toFixed(3)})`;
  }
  return undefined;
}

export const RetroFEThemeView: React.FC<RetroFEThemeViewProps> = (props) => {
  const { themeName } = props;
  const [phase, setPhase] = useState<'loading' | 'splash' | 'main' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [nodes, setNodes] = useState<RenderNode[]>([]);
  const [layout, setLayout] = useState<ThemeLayout | null>(null);
  const [viewport, setViewport] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [hud, setHud] = useState({ name: 'Main', index: 0, size: 0, playlist: 'all' as PlaylistName, level: 0 });

  const dataRef = useRef<LibraryData>({
    companies: props.companies,
    systems: props.systems,
    games: props.games,
    hiddenCompanyIds: props.hiddenCompanyIds,
    hiddenSystemIds: props.hiddenSystemIds,
    companyOrder: props.companyOrder,
  });
  const navRef = useRef<NavState>({
    level: 0,
    companyId: null,
    systemId: null,
    systemName: '',
    subName: null,
    playlist: 'all',
    selectionStack: [],
  });
  const runtimeRef = useRef<ThemeRuntime | null>(null);
  const splashRuntimeRef = useRef<ThemeRuntime | null>(null);
  const resolverRef = useRef<ThemeMediaResolver | null>(null);
  const layoutRef = useRef<ThemeLayout | null>(null);
  // V2 : settings.conf du thème, layout actif (thème ou surcharge de
  // collection), hôte du runtime et texte d'état (statusText).
  const settingsRef = useRef<Record<string, string>>({});
  const layoutBaseRef = useRef<string>('');
  const mainLayoutRef = useRef<ThemeLayout | null>(null);
  const layoutCacheRef = useRef(new Map<string, ThemeLayout>());
  const fetchLayoutRef = useRef<((base: string) => Promise<ThemeLayout | null>) | null>(null);
  const hostRef = useRef<RuntimeHost | null>(null);
  const statusRef = useRef('');
  const installedFontBasesRef = useRef(new Set<string>());
  const swappingRef = useRef(false);
  // Dernières versions des actions pilotées par le mode attract.
  const cyclePlaylistRef = useRef<() => void>(() => {});
  const ensureCollectionLayoutRef = useRef<() => Promise<void>>(async () => {});
  const cycleCollectionRef = useRef<() => void>(() => {});
  const attractLaunchRef = useRef<() => void>(() => {});
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const propsRef = useRef(props);
  propsRef.current = props;
  const launchedRef = useRef(false);

  // Option « Mode démo (attract) » de l'application : elle prime sur le
  // thème. Changement à chaud : la configuration du runtime courant est
  // réappliquée ; option éteinte, un attract en cours est coupé aussitôt
  // et aucun nouveau ne démarrera (délai forcé à 0).
  const attractOptionActive = props.attractEnabled ?? false;
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    rt.configureAttract(attractConfigSelonOption(settingsRef.current, attractOptionActive));
    if (!attractOptionActive) rt.noteInteraction();
  }, [attractOptionActive]);
  const loadStartedRef = useRef(false);
  const videoTokensRef = useRef(new Map<string, number>());
  // Nombre de lectures terminées par vidéo fixe (numLoops du format).
  const videoPlaysRef = useRef(new Map<string, number>());
  // Largeurs de texte déjà rapportées au runtime (textes défilants).
  const textWidthsRef = useRef(new Map<string, number>());
  // Textes lus depuis des fichiers (types story…), indexés par type.
  const fileTextsRef = useRef<Record<string, string>>({});
  const fileTextCacheRef = useRef(new Map<string, string | null>());
  // Demande de revérification de layout pendant un échange en cours.
  const pendingLayoutRecheckRef = useRef(false);
  // V3 : playlists nommées libres du système courant (fichiers
  // playlists/*.txt), chargées à l'entrée dans le système.
  const filePlaylistsRef = useRef<{ systemId: string; defs: FilePlaylistDef[] }>({
    systemId: '',
    defs: [],
  });
  const [, setFilePlaylistTick] = useState(0);
  // V3 : sous-collections .sub découvertes dans collections/, et le
  // layout venu d'une autre collection (cache par collection).
  const subCollectionsRef = useRef<SubCollectionDef[]>([]);
  const [, setSubTick] = useState(0);
  const otherLayoutCacheRef = useRef(new Map<string, { base: string; layout: ThemeLayout } | null>());
  const resolveOtherLayoutRef = useRef<
    (
      pathName: string,
      fetchLayout: (base: string) => Promise<ThemeLayout | null>
    ) => Promise<{ base: string; layout: ThemeLayout } | null>
  >(async () => null);
  // V3 : fenêtre du second écran (marquee) ouverte ou non.
  const secondScreenOpenRef = useRef(false);
  // Publication de l'état de navigation vers le second écran (assignée plus bas).
  const publishSecondScreenRef = useRef<() => void>(() => {});
  // Dimensions naturelles des médias (pour reflet/container sans taille explicite).
  const [naturalDims, setNaturalDims] = useState<Record<string, { w: number; h: number }>>({});

  const themeBase = formatTauriMediaUrl(`themes/${themeName}/`);

  const playSound = useCallback(
    (type: string) => {
      const p = propsRef.current;
      if (!p.soundEnabled) return;
      const src = layoutRef.current?.sounds[type];
      const resolver = resolverRef.current;
      if (!src || !resolver) return;
      const volume = Math.max(0, Math.min(1, p.soundVolume ?? 0.8));
      const audio = new Audio(resolver.themeAssetUrl(src));
      audio.volume = volume;
      // Repli du format : un son absent du dossier de layout surchargé
      // est cherché dans le dossier du thème.
      audio.addEventListener(
        'error',
        () => {
          if (layoutBaseRef.current === themeBase) return;
          const fallback = new Audio(resolver.themeBaseAssetUrl(src));
          fallback.volume = volume;
          void fallback.play().catch(() => undefined);
        },
        { once: true }
      );
      void audio.play().catch(() => undefined);
    },
    [themeBase]
  );

  /** Racine des données (au-dessus de `themes/`), pour les fichiers des collections. */
  const dataBaseUrl = useCallback((): string => {
    const idx = themeBase.indexOf('/themes/');
    return idx >= 0 ? themeBase.slice(0, idx + 1) : themeBase;
  }, [themeBase]);

  /** Toutes les définitions de playlists du système courant (générées + fichiers .txt, V3). */
  const allPlaylistDefs = useCallback((): Array<{ id: string; name: string }> => {
    const nav = navRef.current;
    if (nav.level !== 2 || !nav.systemId) return [];
    const base = buildPlaylistDefs(dataRef.current, nav.systemId);
    const files = filePlaylistsRef.current.systemId === nav.systemId ? filePlaylistsRef.current.defs : [];
    return [...base, ...files];
  }, []);

  const currentItems = useCallback((): { items: EngineItem[]; name: string } => {
    const nav = navRef.current;
    const data = dataRef.current;
    if (nav.level === 0) {
      const items = buildMainItems(data);
      // Sous-collections .sub (V3) : items supplémentaires de Main.
      for (const def of subCollectionsRef.current) {
        const games = buildSubCollectionItems(data, def);
        if (games.length > 0) items.push(subCollectionToEngineItem(def, games.length));
      }
      return { items, name: 'Main' };
    }
    if (nav.level === 1 && nav.companyId) {
      const company = data.companies.find((c) => c.id === nav.companyId);
      return { items: buildCompanyItems(data, nav.companyId), name: company?.name ?? 'Systèmes' };
    }
    if (nav.level === 2 && nav.subName) {
      const def = subCollectionsRef.current.find((d) => d.name === nav.subName);
      return { items: def ? buildSubCollectionItems(data, def) : [], name: nav.subName };
    }
    if (nav.level === 2 && nav.systemId) {
      if (nav.playlist.startsWith('file:')) {
        const def = filePlaylistsRef.current.defs.find((d) => d.id === nav.playlist);
        if (def && filePlaylistsRef.current.systemId === nav.systemId) {
          return { items: buildFilePlaylistItems(data, nav.systemId, def), name: nav.systemName };
        }
      }
      const sort = menuSortFromConf(settingsRef.current);
      return { items: buildGameItems(data, nav.systemId, nav.playlist, sort), name: nav.systemName };
    }
    return { items: [], name: 'Main' };
  }, []);

  /** Item de la collection parente (pour les textes `mode="system"`). */
  const parentItem = useCallback((): EngineItem | null => {
    const nav = navRef.current;
    const data = dataRef.current;
    if (nav.level === 2 && nav.companyId && nav.systemId) {
      return buildCompanyItems(data, nav.companyId).find((i) => i.id === `system:${nav.systemId}`) ?? null;
    }
    if (nav.level === 1 && nav.companyId) {
      return buildMainItems(data).find((i) => i.id === `company:${nav.companyId}`) ?? null;
    }
    return null;
  }, []);

  /** Nom de playlist au sens du format (filtres des thèmes) pour l'id courant. */
  const playlistDisplayName = useCallback((): string => {
    const nav = navRef.current;
    if (nav.level !== 2 || !nav.systemId) return 'all';
    const def = allPlaylistDefs().find((d) => d.id === nav.playlist);
    return def?.name ?? 'all';
  }, [allPlaylistDefs]);

  const syncHud = useCallback(() => {
    const rt = runtimeRef.current;
    const nav = navRef.current;
    if (!rt) return;
    setHud({
      name: rt.collectionName,
      index: rt.selectedIndex,
      size: rt.collection.length,
      playlist: playlistDisplayName(),
      level: nav.level,
    });
    publishSecondScreenRef.current();
  }, [playlistDisplayName]);

  const applyCollection = useCallback(
    (keepSelection = false) => {
      const rt = runtimeRef.current;
      if (!rt) return;
      const { items, name } = currentItems();
      // La profondeur doit être à jour AVANT la liaison : setCollection
      // lie la collection au groupe de menus de la profondeur courante.
      rt.menuDepth = navRef.current.level;
      rt.setCollection(items, name, { keepSelection });
      syncHud();
    },
    [currentItems, syncHud]
  );

  /** Nom de la collection courante au sens des chemins du format (`collections/<nom>/…`). */
  const collectionPathName = useCallback((): string => {
    const nav = navRef.current;
    const data = dataRef.current;
    if (nav.level === 1 && nav.companyId) {
      return data.companies.find((c) => c.id === nav.companyId)?.name ?? 'Main';
    }
    if (nav.level === 2 && nav.subName) return nav.subName;
    if (nav.level === 2 && nav.systemId) return nav.systemName;
    return 'Main';
  }, []);

  /**
   * Publie l'état de navigation vers la fenêtre du second écran
   * (événement Tauri `retrofe-second-screen`, fenêtre `marquee`) :
   * la collection courante et l'item sélectionné, dont le layout
   * `monitor="1"` du thème affiche les artwork (marquee…).
   */
  const publishSecondScreen = useCallback(() => {
    if (!secondScreenOpenRef.current) return;
    const rt = runtimeRef.current;
    if (!rt) return;
    const ev = (
      window as unknown as {
        __TAURI__?: {
          event?: {
            emitTo?: (target: string, event: string, payload: unknown) => Promise<void>;
            emit?: (event: string, payload: unknown) => Promise<void>;
          };
        };
      }
    ).__TAURI__?.event;
    if (!ev) return;
    const payload = {
      themeName,
      collectionName: rt.collectionName,
      collectionPathName: collectionPathName(),
      playlistName: playlistDisplayName(),
      collectionSize: rt.collection.length,
      collectionIndex: rt.selectedIndex,
      item: rt.currentItem(),
    };
    if (ev.emitTo) void ev.emitTo('marquee', 'retrofe-second-screen', payload).catch(() => undefined);
    else if (ev.emit) void ev.emit('retrofe-second-screen', payload).catch(() => undefined);
  }, [themeName, collectionPathName, playlistDisplayName]);
  publishSecondScreenRef.current = publishSecondScreen;

  /** Ouvre/ferme la fenêtre du second écran (touche F9). */
  const toggleSecondScreen = useCallback(() => {
    const api = window.api;
    if (!api?.openSecondScreen || !api?.closeSecondScreen) return;
    if (secondScreenOpenRef.current) {
      secondScreenOpenRef.current = false;
      void api.closeSecondScreen().catch(() => undefined);
      statusRef.current = 'Second écran fermé';
    } else {
      secondScreenOpenRef.current = true;
      void api
        .openSecondScreen(themeName)
        .then(async () => {
          // Laisser la fenêtre charger, puis publier l'état courant
          // (deux publications : le démarrage WebView2 à froid peut
          // dépasser la première).
          window.setTimeout(() => publishSecondScreenRef.current(), 900);
          window.setTimeout(() => publishSecondScreenRef.current(), 2600);
          // Fermeture manuelle de la fenêtre (croix, Alt+F4) : resync.
          try {
            const w = (window as unknown as {
              __TAURI__?: {
                window?: {
                  WebviewWindow: { getByLabel(l: string): Promise<{ listen(e: string, cb: () => void): Promise<unknown> } | null> };
                };
              };
            }).__TAURI__?.window;
            const win = w ? await w.WebviewWindow.getByLabel('marquee') : null;
            if (win) {
              await win.listen('tauri://destroyed', () => {
                secondScreenOpenRef.current = false;
                statusRef.current = 'Second écran fermé';
              });
            }
          } catch {
            /* resync best-effort */
          }
        })
        .catch(() => {
          secondScreenOpenRef.current = false;
        });
      statusRef.current = 'Second écran ouvert (F9 pour fermer)';
    }
  }, [themeName]);

  /**
   * `layoutFromAnotherCollection` (V3) : résout le layout d'une
   * collection quand elle déclare le prendre dans un autre thème —
   * clé `collections.<nom>.layout` du settings.conf du thème actif,
   * ou clé `layout` du settings.conf de la collection elle-même
   * (arborescence des collections). Résultat mis en cache.
   */
  const resolveOtherLayout = useCallback(
    async (
      pathName: string,
      fetchLayout: (base: string) => Promise<ThemeLayout | null>
    ): Promise<{ base: string; layout: ThemeLayout } | null> => {
      const cached = otherLayoutCacheRef.current.get(pathName);
      if (cached !== undefined) return cached;
      let result: { base: string; layout: ThemeLayout } | null = null;
      let otherName = settingsRef.current[`collections.${pathName}.layout`];
      if (!otherName) {
        for (const cand of collectionFolderCandidates(pathName)) {
          try {
            const resp = await fetch(
              `${dataBaseUrl()}collections/${cand.split('/').map(encodeURIComponent).join('/')}/settings.conf`
            );
            if (!resp.ok) continue;
            const conf = parseSettingsConf(await resp.text());
            if (conf.layout) {
              otherName = conf.layout;
              break;
            }
          } catch {
            /* candidat suivant */
          }
        }
      }
      if (otherName && otherName !== themeName) {
        const base = `${dataBaseUrl()}themes/${otherName.split('/').map(encodeURIComponent).join('/')}/`;
        const other = await fetchLayout(base);
        if (other) result = { base, layout: other };
      }
      otherLayoutCacheRef.current.set(pathName, result);
      return result;
    },
    [dataBaseUrl, themeName]
  );
  resolveOtherLayoutRef.current = resolveOtherLayout;

  /**
   * Charge les playlists nommées libres d'un système (fichiers
   * `collections/<système>/playlists/*.txt`, V3). Les fichiers
   * `favorites.txt` / `lastplayed.txt` sont écartés : RetroMad gère
   * ces deux playlists par ses propres données (favoris du store,
   * historique), déjà exposées comme playlists générées.
   */
  const loadFilePlaylists = useCallback(
    async (systemId: string, systemName: string) => {
      const api = window.api;
      if (!api?.listDataFiles) return;
      if (filePlaylistsRef.current.systemId === systemId) return;
      filePlaylistsRef.current = { systemId, defs: [] };
      try {
        // Les dossiers de playlists peuvent porter un nom d'alias du
        // système (pack RetroFE) : on tente chaque candidat.
        let files: string[] = [];
        let folderName = systemName;
        for (const cand of collectionFolderCandidates(systemName)) {
          files = await api.listDataFiles(`collections/${cand}/playlists`);
          if (files.length > 0) {
            folderName = cand;
            break;
          }
        }
        const defs: FilePlaylistDef[] = [];
        const seg = folderName.split('/').map(encodeURIComponent).join('/');
        for (const file of files) {
          if (!file.toLowerCase().endsWith('.txt')) continue;
          const name = file.slice(0, -4);
          const lower = name.toLowerCase();
          if (lower === 'favorites' || lower === 'lastplayed') continue;
          try {
            const resp = await fetch(
              `${dataBaseUrl()}collections/${seg}/playlists/${encodeURIComponent(file)}`
            );
            if (!resp.ok) continue;
            defs.push({ id: `file:${name}`, name, lines: parseNameListFile(await resp.text()) });
          } catch {
            /* fichier illisible : ignoré */
          }
        }
        if (filePlaylistsRef.current.systemId === systemId) {
          filePlaylistsRef.current = { systemId, defs };
          setFilePlaylistTick((t) => t + 1);
        }
      } catch {
        /* aucune playlist fichier pour ce système */
      }
    },
    [dataBaseUrl]
  );

  /** Installe les polices du layout actif en @font-face (une fois par dossier de layout). */
  const installFonts = useCallback(
    (layout: ThemeLayout) => {
      const resolver = resolverRef.current;
      if (!resolver) return;
      const base = layoutBaseRef.current;
      if (installedFontBasesRef.current.has(base)) return;
      installedFontBasesRef.current.add(base);
      const fontPaths = new Set<string>();
      if (layout.font) fontPaths.add(layout.font);
      for (const el of layout.elements) if (el.props.font) fontPaths.add(el.props.font);
      if (fontPaths.size === 0) return;
      const css = [...fontPaths]
        .map(
          (f) =>
            `@font-face { font-family: '${fontFamilyFor(f)}'; src: url('${resolver.themeAssetUrl(f)}'); }`
        )
        .join('\n');
      const styleEl = document.createElement('style');
      styleEl.dataset.retrofeTheme = themeName;
      styleEl.textContent = css;
      document.head.appendChild(styleEl);
      // Repli du format : une police absente du dossier de layout
      // surchargé est cherchée dans le dossier du thème.
      if (base !== themeBase) {
        for (const f of fontPaths) {
          const family = fontFamilyFor(f);
          const face = new FontFace(family, `url('${resolver.themeAssetUrl(f)}')`);
          face
            .load()
            .then((loaded) => document.fonts.add(loaded))
            .catch(() => {
              const fallback = new FontFace(family, `url('${resolver.themeBaseAssetUrl(f)}')`);
              fallback
                .load()
                .then((loaded) => document.fonts.add(loaded))
                .catch(() => undefined);
            });
        }
      }
    },
    [themeName, themeBase]
  );

  /**
   * Surcharge de layout par collection : si le thème fournit
   * `collections/<collection>/layout/`, son layout remplace celui du
   * thème pour cette collection (repli par fichier sur le layout du
   * thème, comme le moteur d'origine). Échange le runtime à chaud.
   */
  const ensureCollectionLayout = useCallback(async () => {
    const fetchLayout = fetchLayoutRef.current;
    if (!fetchLayout || phaseRef.current !== 'main') return;
    if (swappingRef.current) {
      // Un échange est en cours : revérifier à son terme avec l'état frais.
      pendingLayoutRecheckRef.current = true;
      return;
    }
    const pathName = collectionPathName();
    // Cible : la surcharge de la collection si elle existe, sinon le
    // layout du thème (restauration en quittant une collection surchargée).
    let desiredBase = themeBase;
    let layout: ThemeLayout | undefined = mainLayoutRef.current ?? undefined;
    if (pathName) {
      // 1) Surcharge interne au thème : dossier `collections/<nom>/
      // layout/` du thème, en essayant les alias du nom (V3).
      for (const cand of collectionFolderCandidates(pathName)) {
        const overrideBase = `${themeBase}collections/${cand.split('/').map(encodeURIComponent).join('/')}/layout/`;
        let override = layoutCacheRef.current.get(overrideBase);
        if (!override) {
          override = (await fetchLayout(overrideBase)) ?? undefined;
          if (override) layoutCacheRef.current.set(overrideBase, override);
        }
        if (override) {
          desiredBase = overrideBase;
          layout = override;
          break;
        }
      }
      // 2) layoutFromAnotherCollection (V3, extension CoinOPS du
      // format) : la collection déclare que son layout vit dans un
      // autre thème — on charge celui-là pour cette collection.
      if (desiredBase === themeBase) {
        const other = await resolveOtherLayoutRef.current(pathName, fetchLayout);
        if (other) {
          desiredBase = other.base;
          layout = other.layout;
        }
      }
    }
    if (desiredBase === layoutBaseRef.current) return;
    swappingRef.current = true;
    try {
      if (!layout || !hostRef.current) return;
      const old = runtimeRef.current;
      layoutBaseRef.current = desiredBase;
      installFonts(layout);
      const rt = new ThemeRuntime(layout, hostRef.current, { monitor: 0 });
      rt.configureAttract(
        attractConfigSelonOption(settingsRef.current, propsRef.current.attractEnabled ?? false)
      );
      if (old) {
        rt.setCollection(old.collection, old.collectionName, { keepSelection: true });
        rt.selectedIndex = Math.min(old.selectedIndex, Math.max(0, old.collection.length - 1));
        rt.setPlaylist(old.playlistName);
        rt.menuDepth = old.menuDepth;
        // L'échange de layout ne doit pas couper le mode attract
        // (seulement si l'option démo de l'application est allumée).
        if (propsRef.current.attractEnabled) rt.transferAttractFrom(old);
      }
      runtimeRef.current = rt;
      layoutRef.current = layout;
      setLayout(layout);
      rt.enter();
    } finally {
      swappingRef.current = false;
      if (pendingLayoutRecheckRef.current) {
        pendingLayoutRecheckRef.current = false;
        void ensureCollectionLayoutRef.current();
      }
    }
  }, [themeBase, collectionPathName, installFonts]);

  // V3 : découverte des sous-collections .sub dans l'arborescence
  // `collections/` (dossiers contenant au moins un fichier .sub).
  // Une fois connues, la collection Main est reconstruite pour les
  // inclure comme items supplémentaires.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const api = window.api;
      if (!api?.listDataDirs || !api?.listDataFiles) return;
      try {
        const folders = await api.listDataDirs('collections');
        const defs: SubCollectionDef[] = [];
        for (const folder of folders) {
          if (folder === '_common') continue;
          const files = await api.listDataFiles(`collections/${folder}`);
          const subs = files.filter((f) => f.toLowerCase().endsWith('.sub'));
          if (subs.length === 0) continue;
          const fileDefs: SubCollectionDef['files'] = [];
          for (const sub of subs) {
            let lines: string[] = [];
            try {
              const resp = await fetch(
                `${dataBaseUrl()}collections/${encodeURIComponent(folder)}/${encodeURIComponent(sub)}`
              );
              if (resp.ok) lines = parseNameListFile(await resp.text());
            } catch {
              /* fichier illisible : liste vide = collection entière */
            }
            fileDefs.push({ collectionName: sub.slice(0, -4), lines });
          }
          defs.push({ name: folder, files: fileDefs });
        }
        if (!cancelled) {
          subCollectionsRef.current = defs;
          setSubTick((t) => t + 1);
          if (phaseRef.current === 'main') applyCollection(true);
        }
      } catch {
        /* aucune sous-collection */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dataBaseUrl, applyCollection]);

  // ------------------------------------------------------------ chargement
  useEffect(() => {
    if (loadStartedRef.current) return;
    loadStartedRef.current = true;
    let cancelled = false;
    (async () => {
      layoutBaseRef.current = themeBase;
      const resolver = new ThemeMediaResolver(() => ({
        themeBaseUrl: themeBase,
        layoutBaseUrl: layoutBaseRef.current,
        collectionName: runtimeRef.current?.collectionName ?? 'Main',
        collectionPathName: collectionPathName(),
        playlistName: playlistDisplayName(),
        mediaOverrides: mediaOverridesFromConf(settingsRef.current),
        collectionSize: runtimeRef.current?.collection.length ?? 0,
        collectionIndex: runtimeRef.current?.selectedIndex ?? 0,
        parentItem: parentItem(),
        fileTexts: fileTextsRef.current,
      }));
      resolverRef.current = resolver;
      try {
        // settings.conf optionnel du thème (media.*, attractMode*, cyclePlaylist…).
        let conf: Record<string, string> = {};
        try {
          const sresp = await fetch(`${themeBase}settings.conf`);
          if (sresp.ok) conf = parseSettingsConf(await sresp.text());
        } catch {
          conf = {};
        }
        settingsRef.current = conf;

        // Choix du fichier layout : variante de ratio d'abord (format),
        // puis layout.xml. Les fichiers « - 0 » sont des sur-layouts
        // ADDITIFS (badges, rideaux) : fusionnés après coup, jamais
        // choisis comme layout principal.
        const ratio = aspectRatioString(window.innerWidth, window.innerHeight);
        const candidates = layoutFileCandidates(ratio, fixedResLayoutsFromConf(conf));
        const monitorCandidates = monitorLayoutCandidates(ratio);
        const fetchOne = async (base: string, file: string): Promise<ThemeLayout | null> => {
          try {
            const resp = await fetch(base + file.split('/').map(encodeURIComponent).join('/'));
            if (!resp.ok) return null;
            const parsed = parseLayout(await resp.text());
            return parsed.elements.length > 0 ? parsed : null;
          } catch {
            return null;
          }
        };
        const fetchLayout = async (base: string): Promise<ThemeLayout | null> => {
          for (const cand of candidates) {
            const parsed = await fetchOne(base, cand);
            if (!parsed) continue;
            // Sur-layout d'écran 0 (additif chez RetroFE) : fusionné
            // quand il existe et diffère du fichier principal choisi.
            for (const mon of monitorCandidates) {
              if (mon === cand) continue;
              const extra = await fetchOne(base, mon);
              if (extra) return mergeLayouts(parsed, extra);
            }
            return parsed;
          }
          return null;
        };
        fetchLayoutRef.current = fetchLayout;

        const mainLayout = await fetchLayout(themeBase);
        if (!mainLayout) {
          throw new Error('aucun layout lisible (layout.xml ni variante de ratio).');
        }
        if (cancelled) return;
        layoutRef.current = mainLayout;
        mainLayoutRef.current = mainLayout;
        layoutCacheRef.current.set(themeBase, mainLayout);
        setLayout(mainLayout);
        installFonts(mainLayout);

        const host: RuntimeHost = {
          resolveReloadable: (
            el: Parameters<ThemeMediaResolver['resolveReloadable']>[0],
            item: EngineItem | null,
            opts?: { failedUrls?: string[] }
          ) => resolver.resolveReloadable(el, item, opts),
          resolveMenuItemMedia: (
            menu: Parameters<ThemeMediaResolver['resolveMenuItemMedia']>[0],
            item: EngineItem,
            failedUrls?: string[]
          ) => resolver.resolveMenuItemMedia(menu, item, { failedUrls }),
          playSound,
          getStatusText: () => statusRef.current,
          onAttractCyclePlaylist: () => {
            runtimeRef.current?.attractDriven(() => cyclePlaylistRef.current());
          },
          onAttractCycleCollection: () => {
            runtimeRef.current?.attractDriven(() => cycleCollectionRef.current());
          },
          onAttractLaunch: () => {
            attractLaunchRef.current();
          },
        };
        hostRef.current = host;
        const rt = new ThemeRuntime(mainLayout, host, { monitor: 0 });
        rt.configureAttract(attractConfigSelonOption(conf, props.attractEnabled ?? false));
        runtimeRef.current = rt;
        const { items, name } = currentItems();
        rt.setCollection(items, name);
        syncHud();

        // Splash éventuel.
        let splashLayout: ThemeLayout | null = null;
        try {
          const sresp = await fetch(`${themeBase}splash.xml`);
          if (sresp.ok) {
            const parsed = parseLayout(await sresp.text());
            if (parsed.elements.length > 0) splashLayout = parsed;
          }
        } catch {
          splashLayout = null;
        }
        if (cancelled) return;
        if (splashLayout) {
          const srt = new ThemeRuntime(splashLayout, host, { monitor: 0 });
          splashRuntimeRef.current = srt;
          setPhase('splash');
          srt.enter();
          window.setTimeout(() => endSplash(), 14000);
        } else {
          setPhase('main');
          rt.enter();
          playSound('load');
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            `Thème « ${themeName} » illisible : ${err instanceof Error ? err.message : String(err)}. ` +
              `Vérifiez le dossier themes/${themeName}/ des données de l'application.`
          );
          setPhase('error');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeName]);

  const endSplash = useCallback(() => {
    if (phaseRef.current !== 'splash') return;
    splashRuntimeRef.current?.exit();
    setPhase('main');
    runtimeRef.current?.enter();
    playSound('load');
  }, [playSound]);

  // ------------------------------------------------------------ boucle rAF
  useEffect(() => {
    if (phase !== 'splash' && phase !== 'main') return;
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const rt = phaseRef.current === 'splash' ? splashRuntimeRef.current : runtimeRef.current;
      if (rt) {
        rt.tick(dt);
        setNodes(rt.getSnapshot());
      }
      pollGamepad();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Échec de chargement : prévenir le parent (qui décide du repli),
  // une seule fois par erreur distincte.
  const loadErrorSentRef = useRef('');
  useEffect(() => {
    if (phase !== 'error') return;
    const key = `${themeName}|${errorMsg}`;
    if (loadErrorSentRef.current === key) return;
    loadErrorSentRef.current = key;
    propsRef.current.onLoadError?.(themeName, errorMsg);
  }, [phase, errorMsg, themeName]);

  // ------------------------------------------------------------ navigation
  /** Lance le jeu courant (chaîne de lancement existante de RetroMad). */
  const launchCurrentGame = useCallback(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    const item = rt.currentItem();
    if (!item) return;
    const game = gameOfItem(dataRef.current, item);
    if (!game) return;
    rt.confirmSelection();
    rt.gameEnter();
    statusRef.current = `Lancement : ${game.cleanTitle || game.title}`;
    launchedRef.current = true;
    window.setTimeout(() => propsRef.current.onLaunchGame(game), 700);
  }, []);

  const descend = useCallback(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    const item = rt.currentItem();
    if (!item) return;
    const nav = navRef.current;
    if (nav.level === 0 && item.id.startsWith('sub:')) {
      // Sous-collection .sub (V3) : on entre directement dans ses jeux.
      rt.dispatch('onMenuExit');
      nav.selectionStack.push(rt.selectedIndex);
      nav.level = 2;
      nav.subName = item.name;
      nav.playlist = 'all';
      rt.setPlaylist('all');
      applyCollection();
      rt.dispatch('onMenuEnter');
      rt.dispatch('onPlaylistEnter');
      rt.confirmSelection();
      statusRef.current = item.name;
      syncHud();
      void ensureCollectionLayout();
      return;
    }
    if (nav.level === 0) {
      const company = companyOfItem(dataRef.current, item);
      if (!company) return;
      rt.dispatch('onMenuExit');
      nav.selectionStack.push(rt.selectedIndex);
      nav.level = 1;
      nav.companyId = company.id;
      applyCollection();
      rt.dispatch('onMenuEnter');
      rt.dispatch('onPlaylistEnter');
      rt.confirmSelection();
      statusRef.current = company.name;
      syncHud();
      void ensureCollectionLayout();
    } else if (nav.level === 1) {
      const system = systemOfItem(dataRef.current, item);
      if (!system) return;
      rt.dispatch('onMenuExit');
      nav.selectionStack.push(rt.selectedIndex);
      nav.level = 2;
      nav.systemId = system.id;
      nav.systemName = system.name;
      nav.playlist = 'all';
      rt.setPlaylist('all');
      applyCollection();
      rt.dispatch('onMenuEnter');
      rt.dispatch('onPlaylistEnter');
      rt.confirmSelection();
      statusRef.current = system.name;
      syncHud();
      void ensureCollectionLayout();
      void loadFilePlaylists(system.id, system.name);
    } else {
      launchCurrentGame();
    }
  }, [applyCollection, syncHud, ensureCollectionLayout, launchCurrentGame, loadFilePlaylists]);

  const ascend = useCallback(() => {
    const rt = runtimeRef.current;
    const nav = navRef.current;
    if (!rt) return;
    if (nav.level === 0) {
      // Racine des menus : Échap / B = demande de sortie de la borne.
      // Le parent ouvre la modale PIN ; à défaut de ce branchement,
      // repli historique (ouverture de l'Administration).
      const p = propsRef.current;
      if (p.onRequestExit) p.onRequestExit();
      else p.onUnlockAdmin();
      return;
    }
    rt.dispatch('onMenuExit');
    if (nav.level === 2 && nav.subName) {
      // Retour d'une sous-collection .sub : directement à Main.
      nav.level = 0;
      nav.subName = null;
      nav.playlist = 'all';
      rt.setPlaylist('all');
    } else if (nav.level === 2) {
      nav.level = 1;
      nav.systemId = null;
      nav.playlist = 'all';
      rt.setPlaylist('all');
    } else {
      nav.level = 0;
      nav.companyId = null;
    }
    const restore = nav.selectionStack.pop() ?? 0;
    applyCollection();
    rt.jumpTo(restore, 'onMenuEnter');
    statusRef.current = rt.collectionName;
    syncHud();
    void ensureCollectionLayout();
  }, [applyCollection, syncHud, ensureCollectionLayout]);

  /**
   * Bascule de playlist : parcourt les playlists du système (complète,
   * favoris, dernièrement joués, par genre). Si le settings.conf du thème
   * définit `cyclePlaylist`, seules les playlists nommées sont parcourues.
   * `forAttract` applique en plus la liste d'exclusion de l'attract.
   */
  const cyclePlaylist = useCallback(
    (forAttract = false, dir: 1 | -1 = 1) => {
      const rt = runtimeRef.current;
      const nav = navRef.current;
      if (!rt || nav.level !== 2 || !nav.systemId) return;
      let defs = allPlaylistDefs();
      // La restriction à la liste cyclePlaylist s'applique au parcours
      // manuel ; pour l'attract, seulement si attractModeCyclePlaylist
      // est vrai (défaut false : l'attract parcourt toutes les playlists).
      const cycleNames =
        !forAttract || attractCyclePlaylistOnlyFromConf(settingsRef.current)
          ? cyclePlaylistsFromConf(settingsRef.current)
          : undefined;
      if (cycleNames) {
        // L'ordre de parcours est celui déclaré par cyclePlaylist.
        const ordered: typeof defs = [];
        for (const name of cycleNames) {
          const d = defs.find((x) => x.name.toLowerCase() === name.toLowerCase());
          if (d && !ordered.includes(d)) ordered.push(d);
        }
        if (ordered.length > 0) defs = ordered;
      }
      if (forAttract) {
        const skip = skipListFromConf(settingsRef.current, 'attractModeSkipPlaylist');
        const filtered = defs.filter((d) => !skip.includes(d.name.toLowerCase()));
        if (filtered.length > 0) defs = filtered;
      }
      if (defs.length <= 1) return;
      const idx = defs.findIndex((d) => d.id === nav.playlist);
      const next = defs[(((idx + dir) % defs.length) + defs.length) % defs.length];
      nav.playlist = next.id;
      rt.changePlaylist(next.name, dir);
      statusRef.current = `Playlist : ${next.name === 'all' ? 'tous les jeux' : next.name}`;
      applyCollection();
      syncHud();
    },
    [applyCollection, syncHud, allPlaylistDefs]
  );

  /**
   * Bascule de collection pilotée par l'attract : système suivant de la
   * même firme (niveau jeux), firme suivante (niveau systèmes), ou
   * entrée dans la firme suivante (niveau Main).
   */
  const cycleCollection = useCallback(() => {
    const rt = runtimeRef.current;
    const nav = navRef.current;
    const data = dataRef.current;
    if (!rt) return;
    const skip = skipListFromConf(settingsRef.current, 'attractModeSkipCollection');
    const notSkipped = (name: string) => !skip.includes(name.toLowerCase());
    if (nav.level === 2 && nav.companyId && nav.systemId) {
      const systems = buildCompanyItems(data, nav.companyId).filter((i) => notSkipped(i.name));
      if (systems.length <= 1) return;
      const idx = systems.findIndex((i) => i.id === `system:${nav.systemId}`);
      const nextItem = systems[(idx + 1) % systems.length];
      const system = systemOfItem(data, nextItem);
      if (!system) return;
      rt.dispatch('onMenuExit');
      nav.systemId = system.id;
      nav.systemName = system.name;
      // La playlist repart sur la complète (celle du système précédent
      // peut ne pas exister ici et viderait le menu).
      nav.playlist = 'all';
      rt.setPlaylist('all');
      applyCollection();
      rt.dispatch('onMenuEnter');
      statusRef.current = system.name;
      syncHud();
      void ensureCollectionLayout();
      void loadFilePlaylists(system.id, system.name);
    } else if (nav.level === 1 && nav.companyId) {
      const mains = buildMainItems(data).filter((i) => notSkipped(i.name));
      if (mains.length <= 1) return;
      const idx = mains.findIndex((i) => i.id === `company:${nav.companyId}`);
      const nextItem = mains[(idx + 1) % mains.length];
      const company = companyOfItem(data, nextItem);
      if (!company) return;
      rt.dispatch('onMenuExit');
      nav.companyId = company.id;
      applyCollection();
      rt.dispatch('onMenuEnter');
      statusRef.current = company.name;
      syncHud();
      void ensureCollectionLayout();
    } else if (nav.level === 0) {
      const mains = buildMainItems(data).filter((i) => notSkipped(i.name));
      if (mains.length === 0) return;
      rt.jumpTo((rt.selectedIndex + 1) % mains.length);
      const item = rt.currentItem();
      const company = item ? companyOfItem(data, item) : undefined;
      if (!company) return;
      rt.dispatch('onMenuExit');
      nav.selectionStack.push(rt.selectedIndex);
      nav.level = 1;
      nav.companyId = company.id;
      applyCollection();
      rt.dispatch('onMenuEnter');
      rt.dispatch('onPlaylistEnter');
      statusRef.current = company.name;
      syncHud();
      void ensureCollectionLayout();
    }
  }, [applyCollection, syncHud, ensureCollectionLayout, loadFilePlaylists]);

  // Publication des actions pour les rappels de l'attract (hôte du runtime).
  ensureCollectionLayoutRef.current = ensureCollectionLayout;
  cyclePlaylistRef.current = () => cyclePlaylist(true);
  cycleCollectionRef.current = cycleCollection;
  attractLaunchRef.current = () => {
    if (navRef.current.level === 2) launchCurrentGame();
    else descend();
  };

  const toggleFavorite = useCallback(() => {
    const rt = runtimeRef.current;
    const nav = navRef.current;
    if (!rt || nav.level !== 2) return;
    const item = rt.currentItem();
    if (!item) return;
    const game = gameOfItem(dataRef.current, item);
    if (game) propsRef.current.onToggleFavorite(game.id);
  }, []);

  /** Saut par métadonnée : lettre (PageUp/PageDown = genre). */
  const letterJump = useCallback(
    (dir: 1 | -1, key = 'firstLetter') => {
      const rt = runtimeRef.current;
      if (!rt) return;
      if (rt.jumpByMetadata(key, dir)) syncHud();
    },
    [syncHud]
  );

  const handleMove = useCallback(
    (delta: number) => {
      const rt = runtimeRef.current;
      if (!rt) return;
      rt.moveSelection(delta);
      syncHud();
    },
    [syncHud]
  );

  // Orientation du menu principal : en vertical, Haut/Bas défilent et
  // Gauche/Droite portent les sauts par lettre (convention du format).
  const primaryOrientation =
    layout?.elements.find((e) => e.kind === 'menu')?.menu?.orientation ?? 'horizontal';

  // ------------------------------------------------------------ clavier
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (phaseRef.current === 'splash') {
        endSplash();
        return;
      }
      if (phaseRef.current !== 'main') return;
      // Toute touche est une interaction : elle coupe le mode attract.
      runtimeRef.current?.noteInteraction();
      const vertical = primaryOrientation === 'vertical';
      switch (e.code) {
        case 'ArrowLeft':
          e.preventDefault();
          if (vertical) letterJump(-1);
          else handleMove(-1);
          break;
        case 'ArrowRight':
          e.preventDefault();
          if (vertical) letterJump(1);
          else handleMove(1);
          break;
        case 'ArrowUp':
          e.preventDefault();
          if (vertical) handleMove(-1);
          else letterJump(-1);
          break;
        case 'ArrowDown':
          e.preventDefault();
          if (vertical) handleMove(1);
          else letterJump(1);
          break;
        case 'PageUp':
          e.preventDefault();
          letterJump(-1, 'genre');
          break;
        case 'PageDown':
          e.preventDefault();
          letterJump(1, 'genre');
          break;
        case 'Enter':
        case 'NumpadEnter':
          e.preventDefault();
          descend();
          break;
        case 'Escape':
          e.preventDefault();
          ascend();
          break;
        case 'F12':
          e.preventDefault();
          propsRef.current.onUnlockAdmin();
          break;
        case 'F9':
          e.preventDefault();
          toggleSecondScreen();
          break;
        case 'KeyF':
          toggleFavorite();
          break;
        case 'Tab':
          e.preventDefault();
          cyclePlaylist(false, e.shiftKey ? -1 : 1);
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ascend, cyclePlaylist, descend, endSplash, handleMove, letterJump, toggleFavorite, toggleSecondScreen, primaryOrientation]);

  // ------------------------------------------------------------ manette
  const padRef = useRef<{ buttons: boolean[]; axisAt: number; axisDir: number }>({
    buttons: [],
    axisAt: 0,
    axisDir: 0,
  });
  const pollGamepad = useCallback(() => {
    if (phaseRef.current === 'loading' || phaseRef.current === 'error') return;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = Array.from(pads).find((g) => g && g.connected);
    if (!gp) return;
    const now = performance.now();
    const pressed = gp.buttons.map((b) => b.pressed);
    const prev = padRef.current.buttons;
    const edge = (i: number) => pressed[i] && !prev[i];
    if (phaseRef.current === 'splash') {
      if (pressed.some(Boolean)) endSplash();
      padRef.current.buttons = pressed;
      return;
    }
    const vertical = primaryOrientation === 'vertical';
    // Tout bouton fraîchement pressé coupe le mode attract.
    if (pressed.some((p, i) => p && !prev[i])) runtimeRef.current?.noteInteraction();
    if (edge(14)) vertical ? letterJump(-1) : handleMove(-1);
    if (edge(15)) vertical ? letterJump(1) : handleMove(1);
    if (edge(12)) vertical ? handleMove(-1) : letterJump(-1);
    if (edge(13)) vertical ? handleMove(1) : letterJump(1);
    if (edge(4)) letterJump(-1, 'genre');
    if (edge(5)) letterJump(1, 'genre');
    if (edge(0)) descend();
    if (edge(1)) ascend();
    if (edge(3)) toggleFavorite();
    if (edge(2)) cyclePlaylist();
    // Start (9) : sortie de la borne (modale PIN, gérée par le parent).
    if (edge(9)) propsRef.current.onRequestExit?.();
    // L3 (10) : panneau de fonctions en surcouche (géré par le parent).
    if (edge(10)) propsRef.current.onToggleOverlay?.();
    // Répétition du stick horizontal.
    const axis = gp.axes[0] ?? 0;
    const dir = axis < -0.5 ? -1 : axis > 0.5 ? 1 : 0;
    if (dir !== 0) {
      if (padRef.current.axisDir !== dir || now - padRef.current.axisAt > 160) {
        handleMove(dir);
        padRef.current.axisAt = now;
        padRef.current.axisDir = dir;
      }
    } else {
      padRef.current.axisDir = 0;
    }
    padRef.current.buttons = pressed;
  }, [ascend, cyclePlaylist, descend, endSplash, handleMove, letterJump, toggleFavorite, primaryOrientation]);

  // ------------------------------------------------------------ divers
  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Fin de session de jeu : TOUS les chemins de retour passent par ce
  // point unique, pour qu'aucune branche n'oublie de lever l'état de
  // lancement (animation onGameEnter du thème : voile plein écran +
  // jaquette mise en avant).
  // - Processus externe : la fenêtre reprend le focus quand
  //   l'émulateur se ferme, ou redevient visible.
  // - Échec de lancement ou lecteur intégré (modale dans la MÊME
  //   fenêtre) : le focus ne quitte jamais la fenêtre, le focus seul ne
  //   peut donc rien lever — c'est l'événement explicite émis par App
  //   (utils/gameSession) qui termine la session. Sans lui, le voile
  //   restait collé indéfiniment, menus vivants en dessous.
  const endLaunchedGame = useCallback(() => {
    if (!launchedRef.current) return;
    launchedRef.current = false;
    runtimeRef.current?.gameExit();
  }, []);

  useEffect(() => {
    const onFocus = () => endLaunchedGame();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') endLaunchedGame();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    const offSession = onGameSessionEnded(endLaunchedGame);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      offSession();
    };
  }, [endLaunchedGame]);

  // Données rafraîchies (favori basculé, scan…) : reconstruire la collection.
  useEffect(() => {
    dataRef.current = {
      companies: props.companies,
      systems: props.systems,
      games: props.games,
      hiddenCompanyIds: props.hiddenCompanyIds,
      hiddenSystemIds: props.hiddenSystemIds,
      companyOrder: props.companyOrder,
    };
    if (phaseRef.current === 'main') applyCollection(true);
  }, [props.games, props.systems, props.companies, props.hiddenCompanyIds, props.hiddenSystemIds, props.companyOrder, applyCollection]);

  useEffect(() => {
    return () => {
      runtimeRef.current?.exit();
      playSound('unload');
      // La fenêtre du second écran ne survit pas à la vue thème.
      if (secondScreenOpenRef.current) {
        secondScreenOpenRef.current = false;
        void window.api?.closeSecondScreen?.().catch(() => undefined);
      }
    };
  }, [playSound]);

  // Textes de fichiers (reloadableText/ScrollingText de type fichier,
  // ex. `story`) : le format lit `medium_artwork/<type>/<jeu>.txt` dans
  // la collection (ou `system_artwork/<type>.txt`). Lecture asynchrone
  // par la vue, résultat passé au résolveur via le contexte.
  useEffect(() => {
    if (phase !== 'main' || !layout) return;
    const rt = runtimeRef.current;
    if (!rt) return;
    const item = rt.currentItem();
    const fileBase = item?.metadata.fileBase;
    const pathName = collectionPathName();
    const dataBase = themeBase.slice(0, themeBase.indexOf('/themes/') + 1);
    for (const el of layout.elements) {
      if (el.kind !== 'reloadableText' && el.kind !== 'reloadableScrollingText') continue;
      const type = el.props.type ?? '';
      if (!type || type === 'file' || canonicalTextType(type)) continue;
      if (!fileBase) {
        if (fileTextsRef.current[type]) {
          fileTextsRef.current = { ...fileTextsRef.current, [type]: '' };
          rt.refreshMedia();
        }
        continue;
      }
      const cacheKey = `${pathName}|${type}|${fileBase}`;
      const cached = fileTextCacheRef.current.get(cacheKey);
      if (cached !== undefined) {
        const want = cached ?? '';
        if (fileTextsRef.current[type] !== want) {
          fileTextsRef.current = { ...fileTextsRef.current, [type]: want };
          rt.refreshMedia();
        }
        continue;
      }
      fileTextCacheRef.current.set(cacheKey, null);
      if (fileTextsRef.current[type]) {
        fileTextsRef.current = { ...fileTextsRef.current, [type]: '' };
        rt.refreshMedia();
      }
      const t = encodeURIComponent(type);
      const fb = encodeURIComponent(fileBase);
      const candidates: string[] = [];
      // Noms de dossiers candidats (alias V3) : le thème peut nommer
      // la collection autrement que les données.
      for (const cand of collectionFolderCandidates(pathName)) {
        const seg = cand.split('/').map(encodeURIComponent).join('/');
        candidates.push(
          `${dataBase}collections/${seg}/medium_artwork/${t}/${fb}.txt`,
          `${themeBase}collections/${seg}/medium_artwork/${t}/${fb}.txt`,
          `${themeBase}collections/_common/medium_artwork/${t}/${fb}.txt`,
          `${dataBase}collections/${seg}/system_artwork/${t}.txt`,
          `${themeBase}collections/${seg}/system_artwork/${t}.txt`
        );
      }
      void (async () => {
        for (const url of candidates) {
          try {
            const resp = await fetch(url);
            if (resp.ok) {
              const text = await resp.text();
              fileTextCacheRef.current.set(cacheKey, text);
              fileTextsRef.current = { ...fileTextsRef.current, [type]: text };
              runtimeRef.current?.refreshMedia();
              return;
            }
          } catch {
            /* candidat suivant */
          }
        }
      })();
    }
  }, [hud, layout, phase, themeBase, collectionPathName]);

  // ------------------------------------------------------------ rendu
  /**
   * Taille effective d'un nœud : dimensions explicites, sinon déduites
   * des dimensions naturelles du média (rapport d'aspect conservé).
   * Sert aux reflets et au conteneur de rognage, qui ont besoin de la
   * boîte réelle même quand le thème n'impose qu'une dimension.
   */
  const effSize = (node: RenderNode): { w?: number; h?: number } => {
    const p = node.props;
    const nat = naturalDims[node.key];
    const eff = effectiveMediaSize(p, nat);
    if (eff) return { w: eff.w, h: eff.h };
    if (node.kind === 'menuItem') return { w: p.width, h: p.height };
    const w =
      p.width ?? (p.height !== undefined && nat ? (p.height * nat.w) / nat.h : nat?.w);
    const h =
      p.height ?? (p.width !== undefined && nat ? (p.width * nat.h) / nat.w : nat?.h);
    return { w, h };
  };

  /** Retient les dimensions naturelles d'un média chargé (une fois par nœud). */
  const noteNaturalDims = (key: string, w: number, h: number) => {
    if (w <= 0 || h <= 0) return;
    setNaturalDims((prev) => {
      const cur = prev[key];
      if (cur && cur.w === w && cur.h === h) return prev;
      return { ...prev, [key]: { w, h } };
    });
  };

  /**
   * Enveloppe un nœud de ses reflets éventuels (attribut `reflection` :
   * copie miroir écrasée de `reflectionScale`, décalée de
   * `reflectionDistance`, alpha multiplié par `reflectionAlpha`) et du
   * conteneur de rognage (`container*` : rectangle en coordonnées du
   * layout, appliqué en clip-path à l'ensemble élément + reflets).
   * L'angle de rotation est appliqué aux reflets comme chez RetroFE
   * (rendu pivoté autour du centre du rectangle du reflet, flip inclus).
   * Limite notée : le reflet d'une vidéo est une copie muette (pas de
   * seconde piste audio).
   */
  const renderNode = (node: RenderNode): React.ReactNode => {
    const main = renderNodeInner(node);
    if (!main || !React.isValidElement(main)) return main;
    const p = node.props;
    const { w, h } = effSize(node);
    let reflections: React.ReactNode[] = [];
    const isAudio = node.media?.kind === 'audio' || node.kind === 'reloadableAudio';
    if (p.reflection && !isAudio && w !== undefined && h !== undefined) {
      const dirs = (['top', 'bottom', 'left', 'right'] as const).filter((d) =>
        p.reflection.includes(d)
      );
      const fx = p.xOrigin;
      const fy = p.yOrigin;
      const boxLeft = p.x + p.xOffset - fx * w;
      const boxTop = p.y + p.yOffset - fy * h;
      const baseStyle = (main.props as { style?: React.CSSProperties }).style ?? {};
      reflections = dirs.map((dir) => {
        const style: React.CSSProperties = {
          ...baseStyle,
          opacity: p.alpha * p.reflectionAlpha,
          clipPath: undefined,
          // Les bornes min de l'élément ne s'appliquent pas au reflet
          // (sa taille est h * reflectionScale, comme chez RetroFE).
          minWidth: undefined,
          minHeight: undefined,
        };
        if (dir === 'bottom' || dir === 'top') {
          const rh = h * p.reflectionScale;
          const visualTop =
            dir === 'bottom' ? boxTop + h + p.reflectionDistance : boxTop - rh - p.reflectionDistance;
          style.left = p.x + p.xOffset;
          style.top = visualTop + fy * rh;
          style.width = w;
          style.height = rh;
          style.transform = `translate(${-fx * 100}%, ${-fy * 100}%) rotate(${p.angle}deg) scaleY(-1)`;
        } else {
          const rw = w * p.reflectionScale;
          const visualLeft =
            dir === 'right' ? boxLeft + w + p.reflectionDistance : boxLeft - rw - p.reflectionDistance;
          style.left = visualLeft + fx * rw;
          style.top = p.y + p.yOffset;
          style.width = rw;
          style.height = h;
          style.transform = `translate(${-fx * 100}%, ${-fy * 100}%) rotate(${p.angle}deg) scaleX(-1)`;
        }
        const extra: Record<string, unknown> = { key: `${node.key}-refl-${dir}`, style };
        // Le reflet d'une vidéo est muet (pas de piste audio doublée).
        if (node.media?.kind === 'video') extra.muted = true;
        return React.cloneElement(main as React.ReactElement, extra);
      });
    }
    let content: React.ReactNode =
      reflections.length > 0 ? (
        // Chez RetroFE, le composant est dessiné puis ses reflets
        // PAR-DESSUS (SDL::renderCopy enchaîne élément puis reflets).
        <React.Fragment key={node.key}>
          {main}
          {reflections}
        </React.Fragment>
      ) : (
        main
      );
    // Conteneur de rognage : actif seulement si les deux dimensions
    // sont strictement positives (SDL::renderCopy) ; la sentinelle
    // « pas de rognage » est une dimension négative ou nulle. Le
    // wrapper porte le zIndex du nœud : clip-path crée un contexte
    // d'empilement, sans quoi la couche du nœud serait perdue.
    if (p.containerWidth > 0 && p.containerHeight > 0 && layout) {
      const insetTop = Math.max(0, p.containerY);
      const insetLeft = Math.max(0, p.containerX);
      const insetRight = Math.max(0, layout.width - (p.containerX + p.containerWidth));
      const insetBottom = Math.max(0, layout.height - (p.containerY + p.containerHeight));
      content = (
        <div
          key={`${node.key}-clip`}
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: p.layer,
            clipPath: `inset(${insetTop}px ${insetRight}px ${insetBottom}px ${insetLeft}px)`,
            pointerEvents: 'none',
          }}
        >
          {content}
        </div>
      );
    }
    return content;
  };

  const renderNodeInner = (node: RenderNode): React.ReactNode => {
    const p = node.props;
    const fx = p.xOrigin;
    const fy = p.yOrigin;
    const style: React.CSSProperties = {
      position: 'absolute',
      left: p.x + p.xOffset,
      top: p.y + p.yOffset,
      width: p.width,
      height: p.height,
      maxWidth: p.maxWidth,
      maxHeight: p.maxHeight,
      minWidth: p.minWidth,
      minHeight: p.minHeight,
      opacity: p.alpha,
      zIndex: p.layer,
      transform: `translate(${-fx * 100}%, ${-fy * 100}%) rotate(${p.angle}deg)`,
      pointerEvents: 'none',
    };
    if (p.backgroundColor) {
      const bg = parseThemeColor(p.backgroundColor);
      if (bg) {
        // backgroundAlpha module l'opacité du fond (couleurs 6 chiffres).
        // Défaut du format (ViewInfo) : BackgroundAlpha = 0 — un fond
        // déclaré sans backgroundAlpha est invisible tant qu'une
        // animation ne le relève pas.
        const hex6 = /^#([0-9a-fA-F]{6})$/.exec(bg);
        if (hex6) {
          const bgAlpha = p.backgroundAlpha ?? 0;
          if (bgAlpha < 1) {
            const n = parseInt(hex6[1], 16);
            style.backgroundColor = `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${bgAlpha})`;
          } else {
            style.backgroundColor = bg;
          }
        } else {
          style.backgroundColor = bg;
        }
      }
    }
    const fontFamily = node.font ? fontFamilyFor(node.font) : undefined;
    const textStyle: React.CSSProperties = {
      ...style,
      fontFamily,
      fontSize: p.fontSize ?? layout?.loadFontSize ?? 32,
      color: parseThemeColor(node.fontColor) ?? '#ffffff',
      whiteSpace: 'nowrap',
      // RetroFE tronque les glyphes à la largeur de la boîte
      // (Text::draw s'arrête à imageMaxWidth) : pas de débordement.
      overflow: 'hidden',
      display: 'flex',
      alignItems: 'center',
      justifyContent: fx === 0.5 ? 'center' : fx === 1 ? 'flex-end' : 'flex-start',
    };

    if (node.kind === 'container') {
      // Un <container> dessine son fond éventuel (backgroundColor /
      // backgroundAlpha) ; sans fond, il reste invisible.
      if (!p.backgroundColor) return null;
      return <div key={node.key} style={style} />;
    }
    if (node.kind === 'text') {
      return (
        <div key={node.key} style={textStyle}>
          {node.text ?? ''}
        </div>
      );
    }
    if (node.kind === 'reloadableText' || node.kind === 'statusText') {
      return (
        <div key={node.key} style={textStyle}>
          {node.media?.kind === 'text' ? node.media.text : ''}
        </div>
      );
    }
    if (node.kind === 'reloadableHiscores') {
      // Table des scores : texte multi-lignes (une entrée par ligne),
      // vide tant qu'aucune source de hiscores n'alimente RetroMad.
      return (
        <div key={node.key} style={{ ...textStyle, whiteSpace: 'pre-line', alignItems: 'flex-start' }}>
          {node.media?.kind === 'text' ? node.media.text : ''}
        </div>
      );
    }
    if (node.kind === 'reloadableScrollingText') {
      // Boîte rognée à la taille de l'élément ; le texte défile à
      // l'intérieur selon le décalage calculé par le runtime. La vue
      // mesure la taille réelle du texte et la rapporte au runtime.
      const scrollText = node.media?.kind === 'text' ? node.media.text : '';
      const idxMatch = /^el-(\d+)$/.exec(node.key);
      const defProps = idxMatch ? layout?.elements[Number.parseInt(idxMatch[1], 10)]?.props : undefined;
      const vertical = (defProps?.direction ?? 'horizontal').toLowerCase() === 'vertical';
      const alignment = (defProps?.alignment ?? 'left').toLowerCase();
      const justify =
        alignment === 'right' ? 'flex-end' : alignment === 'centered' || alignment === 'center' ? 'center' : 'flex-start';
      return (
        <div
          key={node.key}
          style={{
            ...textStyle,
            overflow: 'hidden',
            justifyContent: vertical ? 'flex-start' : justify,
            alignItems: vertical ? (alignment === 'right' ? 'flex-end' : alignment === 'centered' || alignment === 'center' ? 'center' : 'flex-start') : 'center',
          }}
        >
          <span
            ref={(el) => {
              if (!el) return;
              const rt = phaseRef.current === 'splash' ? splashRuntimeRef.current : runtimeRef.current;
              const w = el.scrollWidth;
              const prev = textWidthsRef.current.get(node.key);
              if (w > 0 && prev !== w) {
                textWidthsRef.current.set(node.key, w);
                rt?.reportTextWidth(node.key, w);
              }
              if (vertical) rt?.reportTextHeight(node.key, el.scrollHeight);
            }}
            style={
              vertical
                ? {
                    display: 'block',
                    width: '100%',
                    whiteSpace: 'normal',
                    transform: `translateY(${p.scrollOffset}px)`,
                  }
                : {
                    display: 'inline-block',
                    whiteSpace: 'nowrap',
                    transform: `translateX(${p.scrollOffset}px)`,
                  }
            }
          >
            {scrollText}
          </span>
        </div>
      );
    }
    // Médias : les éléments fixes du thème utilisent un chemin relatif au thème.
    let media = node.media;
    let rawRel: string | null = null;
    if (
      (node.kind === 'image' || node.kind === 'video') &&
      media &&
      (media.kind === 'image' || media.kind === 'video')
    ) {
      const resolver = resolverRef.current;
      if (resolver && !/^(https?:|data:|blob:)/i.test(media.url)) {
        rawRel = media.url;
        media = { kind: media.kind, url: resolver.themeAssetUrl(media.url) };
      }
    }
    const activeRuntime = () =>
      phaseRef.current === 'splash' ? splashRuntimeRef.current : runtimeRef.current;
    // Échec d'un média fixe : repli sur le dossier du thème quand le
    // layout actif est une surcharge de collection.
    const fixedAssetFallback = (target: HTMLImageElement | HTMLVideoElement) => {
      const resolver = resolverRef.current;
      if (!resolver || !rawRel || layoutBaseRef.current === themeBase) return;
      if (target.dataset.fb) return;
      target.dataset.fb = '1';
      target.src = resolver.themeBaseAssetUrl(rawRel);
    };
    if (!media) {
      // Aucun média résolu : rien n'est dessiné. Le repli texte des
      // items de menu est décidé par le runtime (attribut textFallback
      // du <menu>, sémantique du format) et arrive ici en média texte.
      return null;
    }
    if (media.kind === 'text') {
      return (
        <div key={node.key} style={textStyle}>
          {media.text}
        </div>
      );
    }
    if (media.kind === 'audio') {
      // reloadableAudio : lecture automatique, redémarrée à chaque
      // changement de média (la clé inclut l'URL), volume du thème.
      return (
        <audio
          key={`${node.key}-${media.url}`}
          src={media.url}
          autoPlay
          onError={() => activeRuntime()?.reportMediaError(node.key, media.url)}
          ref={(el) => {
            if (el) el.volume = Math.max(0, Math.min(1, p.volume));
          }}
          style={{ display: 'none' }}
        />
      );
    }
    if (media.kind === 'video') {
      // numLoops du format : pour une <video> fixe, PageBuilder fixe
      // numLoops = 1 par défaut (lecture unique) et N = N lectures
      // (0 = boucle infinie). Pour les médias rechargeables et les
      // items de menu, le défaut du format est la boucle (videoLoop).
      const isFixedVideo = node.kind === 'video';
      const totalPlays = node.numLoops ?? 1;
      const loop = isFixedVideo
        ? totalPlays === 0
        : node.numLoops === undefined
          ? true
          : node.numLoops !== 1;
      const eff = effectiveMediaSize(p, naturalDims[node.key]);
      return (
        <video
          key={node.key}
          src={media.url}
          autoPlay
          loop={loop}
          muted={p.volume === 0}
          playsInline
          onEnded={(e) => {
            if (!isFixedVideo || loop) return;
            const plays = (videoPlaysRef.current.get(node.key) ?? 0) + 1;
            videoPlaysRef.current.set(node.key, plays);
            if (plays < totalPlays) {
              e.currentTarget.currentTime = 0;
              void e.currentTarget.play().catch(() => undefined);
            }
          }}
          onError={(e) => {
            if (node.kind === 'reloadableVideo' || node.kind === 'menuItem') {
              // Échec : le runtime réessaie la chaîne (repli image…).
              activeRuntime()?.reportMediaError(node.key, media.url);
            } else {
              fixedAssetFallback(e.currentTarget);
            }
          }}
          onLoadedMetadata={(e) => {
            noteNaturalDims(node.key, e.currentTarget.videoWidth, e.currentTarget.videoHeight);
          }}
          ref={(el) => {
            if (!el) return;
            el.volume = Math.max(0, Math.min(1, p.volume));
            const prevToken = videoTokensRef.current.get(node.key) ?? 0;
            if (node.restartToken !== prevToken) {
              videoTokensRef.current.set(node.key, node.restartToken);
              try {
                el.currentTime = 0;
                void el.play().catch(() => undefined);
              } catch {
                /* lecture automatique différée */
              }
            }
          }}
          style={{
            ...style,
            ...(eff
              ? { width: eff.w, height: eff.h, maxWidth: undefined, maxHeight: undefined, minWidth: undefined, minHeight: undefined }
              : {}),
            objectFit: eff || (p.width !== undefined && p.height !== undefined) ? 'fill' : 'contain',
          }}
        />
      );
    }
    // GIF et WebP animés : le DOM les joue nativement. La clé du nœud est
    // stable et le `src` ne change qu'avec le média : les re-rendus de la
    // boucle rAF ne redémarrent donc pas l'animation de l'image.
    const eff = effectiveMediaSize(p, naturalDims[node.key]);
    return (
      <img
        key={node.key}
        src={media.url}
        alt=""
        draggable={false}
        onLoad={(e) => {
          noteNaturalDims(node.key, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight);
        }}
        onError={(e) => {
          if (node.kind === 'menuItem' || node.kind === 'reloadableImage' || node.kind === 'reloadableVideo' || node.kind === 'reloadableAudio') {
            // Média en échec : le runtime repasse par les replis du
            // format (imageType, générique, default.png, texte).
            activeRuntime()?.reportMediaError(node.key, media.url);
          } else if (rawRel) {
            fixedAssetFallback(e.currentTarget);
          } else {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }
        }}
        style={{
          ...style,
          ...(eff
            ? { width: eff.w, height: eff.h, maxWidth: undefined, maxHeight: undefined, minWidth: undefined, minHeight: undefined }
            : {}),
          objectFit: eff || (p.width !== undefined && p.height !== undefined) ? 'fill' : 'contain',
        }}
      />
    );
  };

  if (phase === 'error') {
    return (
      <div className="fixed inset-0 bg-black flex items-center justify-center z-40">
        <div className="max-w-lg text-center space-y-4 p-8">
          <p className="text-red-400 font-bold text-lg">Moteur de thèmes RetroFE</p>
          <p className="text-slate-300 text-sm">{errorMsg}</p>
          <button
            onClick={() => props.onUnlockAdmin()}
            className="px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-black text-xs uppercase tracking-wider"
          >
            Ouvrir l'Administration
          </button>
          <p className="text-slate-500 text-xs">
            La borne bascule automatiquement sur la vue kiosque classique quand le thème ne peut pas être chargé.
          </p>
        </div>
      </div>
    );
  }

  // Mise à l'échelle du format : RetroFE étire le layout sur la
  // fenêtre avec des facteurs X et Y indépendants (SDL::renderCopy :
  // scaleX = windowWidth/layoutWidth, scaleY = windowHeight/
  // layoutHeight) — pas de letterbox. Ici la scène est étirée sur la
  // fenêtre MOINS la hauteur du bandeau d'aide du bas (HUD propre à
  // RetroMad, absent chez RetroFE) et ancrée en haut : sans cette
  // réserve, le pied des thèmes (playlist, compteur, aide — souvent à
  // quelques pixels du bord bas du layout) passe sous le bandeau et
  // les textes se superposent.
  const HAUTEUR_BANDEAU = 30;
  const hauteurScene = Math.max(0, viewport.h - HAUTEUR_BANDEAU);
  const scaleX = layout ? viewport.w / layout.width : 1;
  const scaleY = layout ? hauteurScene / layout.height : 1;

  return (
    <div className="fixed inset-0 bg-black overflow-hidden select-none z-40" onClick={() => phase === 'splash' && endSplash()}>
      {layout && (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: 0,
            width: layout.width,
            height: layout.height,
            transform: `translateX(-50%) scale(${scaleX}, ${scaleY})`,
            transformOrigin: 'top center',
          }}
        >
          {nodes.map(renderNode)}
        </div>
      )}
      {phase === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center">
          <p className="text-slate-300 text-sm font-bold tracking-widest uppercase">
            Chargement du thème « {themeName} »…
          </p>
        </div>
      )}
      {phase === 'main' && (
        <div className="absolute bottom-2 left-3 right-3 flex items-end justify-between pointer-events-none">
          <p className="text-[11px] text-white/50 font-mono">
            {hud.name} — {hud.size === 0 ? 0 : hud.index + 1}/{hud.size}
            {hud.level === 2 ? ` · playlist : ${hud.playlist === 'all' ? 'tous les jeux' : hud.playlist}` : ''}
          </p>
          <p className="text-[11px] text-white/40 font-mono text-right">
            ←/→ défiler · ↑/↓ lettre · PgUp/PgDn genre · Entrée valider · Échap retour (racine : quitter) · F favori · Tab playlist · F9 second écran · F12 admin · Start quitter · L3 menu
          </p>
        </div>
      )}
      {phase === 'splash' && (
        <div className="absolute bottom-2 right-3 pointer-events-none">
          <p className="text-[11px] text-white/40 font-mono">Une touche pour passer l'intro</p>
        </div>
      )}
    </div>
  );
};
