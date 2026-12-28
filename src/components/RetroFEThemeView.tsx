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
 * complète / favoris au niveau jeux. La vue kiosque classique reste le
 * repli intégré quand le moteur est désactivé dans les réglages.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Company, Game, System } from '../types';
import { formatTauriMediaUrl } from '../services/tauriApi';
import { parseLayout } from '../theme-engine/parser';
import { ThemeLayout } from '../theme-engine/model';
import { EngineItem, RenderNode, ThemeRuntime } from '../theme-engine/runtime';
import { ThemeMediaResolver } from '../theme-engine/mediaResolver';
import {
  LibraryData,
  PlaylistName,
  buildCompanyItems,
  buildGameItems,
  buildMainItems,
  companyOfItem,
  gameOfItem,
  systemOfItem,
} from '../theme-engine/collectionsProvider';

interface RetroFEThemeViewProps {
  games: Game[];
  systems: System[];
  companies: Company[];
  themeName: string;
  onLaunchGame: (game: Game) => void;
  onToggleFavorite: (gameId: string) => void;
  onUnlockAdmin: () => void;
  soundEnabled?: boolean;
  soundVolume?: number;
  hiddenCompanyIds?: string[];
  hiddenSystemIds?: string[];
  companyOrder?: string[];
}

interface NavState {
  level: 0 | 1 | 2;
  companyId: string | null;
  systemId: string | null;
  systemName: string;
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
    playlist: 'all',
    selectionStack: [],
  });
  const runtimeRef = useRef<ThemeRuntime | null>(null);
  const splashRuntimeRef = useRef<ThemeRuntime | null>(null);
  const resolverRef = useRef<ThemeMediaResolver | null>(null);
  const layoutRef = useRef<ThemeLayout | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const propsRef = useRef(props);
  propsRef.current = props;
  const launchedRef = useRef(false);
  const loadStartedRef = useRef(false);
  const videoTokensRef = useRef(new Map<string, number>());
  // Items de menu dont l'image a échoué : repli sur le nom en texte.
  const [failedMediaKeys, setFailedMediaKeys] = useState<ReadonlySet<string>>(new Set());

  const themeBase = formatTauriMediaUrl(`themes/${themeName}/`);

  const playSound = useCallback(
    (type: string) => {
      const p = propsRef.current;
      if (!p.soundEnabled) return;
      const src = layoutRef.current?.sounds[type];
      const resolver = resolverRef.current;
      if (!src || !resolver) return;
      const audio = new Audio(resolver.themeAssetUrl(src));
      audio.volume = Math.max(0, Math.min(1, p.soundVolume ?? 0.8));
      void audio.play().catch(() => undefined);
    },
    []
  );

  const currentItems = useCallback((): { items: EngineItem[]; name: string } => {
    const nav = navRef.current;
    const data = dataRef.current;
    if (nav.level === 0) return { items: buildMainItems(data), name: 'Main' };
    if (nav.level === 1 && nav.companyId) {
      const company = data.companies.find((c) => c.id === nav.companyId);
      return { items: buildCompanyItems(data, nav.companyId), name: company?.name ?? 'Systèmes' };
    }
    if (nav.level === 2 && nav.systemId) {
      return { items: buildGameItems(data, nav.systemId, nav.playlist), name: nav.systemName };
    }
    return { items: [], name: 'Main' };
  }, []);

  const syncHud = useCallback(() => {
    const rt = runtimeRef.current;
    const nav = navRef.current;
    if (!rt) return;
    setHud({
      name: rt.collectionName,
      index: rt.selectedIndex,
      size: rt.collection.length,
      playlist: nav.playlist,
      level: nav.level,
    });
  }, []);

  const applyCollection = useCallback(
    (keepSelection = false) => {
      const rt = runtimeRef.current;
      if (!rt) return;
      const { items, name } = currentItems();
      rt.setCollection(items, name, { keepSelection });
      rt.menuDepth = navRef.current.level;
      syncHud();
    },
    [currentItems, syncHud]
  );

  // ------------------------------------------------------------ chargement
  useEffect(() => {
    if (loadStartedRef.current) return;
    loadStartedRef.current = true;
    let cancelled = false;
    (async () => {
      const resolver = new ThemeMediaResolver(() => ({
        themeBaseUrl: themeBase,
        collectionName: runtimeRef.current?.collectionName ?? 'Main',
        playlistName: navRef.current.playlist,
        collectionSize: runtimeRef.current?.collection.length ?? 0,
        collectionIndex: runtimeRef.current?.selectedIndex ?? 0,
      }));
      resolverRef.current = resolver;
      try {
        const resp = await fetch(`${themeBase}layout.xml`);
        if (!resp.ok) throw new Error(`layout.xml introuvable (HTTP ${resp.status})`);
        const xml = await resp.text();
        const mainLayout = parseLayout(xml);
        if (mainLayout.elements.length === 0) {
          throw new Error('layout.xml ne contient aucun élément affichable.');
        }
        if (cancelled) return;
        layoutRef.current = mainLayout;
        setLayout(mainLayout);

        // Polices du thème en @font-face.
        const fontPaths = new Set<string>();
        if (mainLayout.font) fontPaths.add(mainLayout.font);
        for (const el of mainLayout.elements) if (el.props.font) fontPaths.add(el.props.font);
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

        const host = {
          resolveReloadable: (el: Parameters<ThemeMediaResolver['resolveReloadable']>[0], item: EngineItem | null) =>
            resolver.resolveReloadable(el, item),
          resolveMenuItemMedia: (menu: Parameters<ThemeMediaResolver['resolveMenuItemMedia']>[0], item: EngineItem) =>
            resolver.resolveMenuItemMedia(menu, item),
          playSound,
        };
        const rt = new ThemeRuntime(mainLayout, host);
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
          const srt = new ThemeRuntime(splashLayout, host);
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

  // ------------------------------------------------------------ navigation
  const descend = useCallback(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    const item = rt.currentItem();
    if (!item) return;
    const nav = navRef.current;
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
      syncHud();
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
      syncHud();
    } else {
      const game = gameOfItem(dataRef.current, item);
      if (!game) return;
      rt.confirmSelection();
      rt.gameEnter();
      launchedRef.current = true;
      window.setTimeout(() => propsRef.current.onLaunchGame(game), 700);
    }
  }, [applyCollection, syncHud]);

  const ascend = useCallback(() => {
    const rt = runtimeRef.current;
    const nav = navRef.current;
    if (!rt) return;
    if (nav.level === 0) {
      propsRef.current.onUnlockAdmin();
      return;
    }
    rt.dispatch('onMenuExit');
    if (nav.level === 2) {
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
    syncHud();
  }, [applyCollection, syncHud]);

  const cyclePlaylist = useCallback(() => {
    const rt = runtimeRef.current;
    const nav = navRef.current;
    if (!rt || nav.level !== 2 || !nav.systemId) return;
    const next: PlaylistName = nav.playlist === 'all' ? 'favorites' : 'all';
    nav.playlist = next;
    rt.changePlaylist(next);
    applyCollection();
    syncHud();
  }, [applyCollection, syncHud]);

  const toggleFavorite = useCallback(() => {
    const rt = runtimeRef.current;
    const nav = navRef.current;
    if (!rt || nav.level !== 2) return;
    const item = rt.currentItem();
    if (!item) return;
    const game = gameOfItem(dataRef.current, item);
    if (game) propsRef.current.onToggleFavorite(game.id);
  }, []);

  const letterJump = useCallback((dir: 1 | -1) => {
    const rt = runtimeRef.current;
    if (!rt || rt.collection.length === 0) return;
    const items = rt.collection;
    const cur = items[rt.selectedIndex]?.metadata.firstLetter;
    for (let step = 1; step <= items.length; step++) {
      const idx = (((rt.selectedIndex + dir * step) % items.length) + items.length) % items.length;
      if (items[idx].metadata.firstLetter !== cur) {
        rt.jumpTo(idx);
        syncHud();
        return;
      }
    }
  }, [syncHud]);

  const handleMove = useCallback(
    (delta: number) => {
      const rt = runtimeRef.current;
      if (!rt) return;
      rt.moveSelection(delta);
      syncHud();
    },
    [syncHud]
  );

  // ------------------------------------------------------------ clavier
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (phaseRef.current === 'splash') {
        endSplash();
        return;
      }
      if (phaseRef.current !== 'main') return;
      switch (e.code) {
        case 'ArrowLeft':
          e.preventDefault();
          handleMove(-1);
          break;
        case 'ArrowRight':
          e.preventDefault();
          handleMove(1);
          break;
        case 'ArrowUp':
          e.preventDefault();
          letterJump(-1);
          break;
        case 'ArrowDown':
          e.preventDefault();
          letterJump(1);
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
        case 'KeyF':
          toggleFavorite();
          break;
        case 'Tab':
          e.preventDefault();
          cyclePlaylist();
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ascend, cyclePlaylist, descend, endSplash, handleMove, letterJump, toggleFavorite]);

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
    if (edge(14)) handleMove(-1);
    if (edge(15)) handleMove(1);
    if (edge(12)) letterJump(-1);
    if (edge(13)) letterJump(1);
    if (edge(0)) descend();
    if (edge(1)) ascend();
    if (edge(3)) toggleFavorite();
    if (edge(2)) cyclePlaylist();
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
  }, [ascend, cyclePlaylist, descend, endSplash, handleMove, letterJump, toggleFavorite]);

  // ------------------------------------------------------------ divers
  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onFocus = () => {
      if (launchedRef.current) {
        launchedRef.current = false;
        runtimeRef.current?.gameExit();
      }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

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
    };
  }, [playSound]);

  // ------------------------------------------------------------ rendu
  const renderNode = (node: RenderNode): React.ReactNode => {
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
      if (bg) style.backgroundColor = bg;
    }
    const fontFamily = node.font ? fontFamilyFor(node.font) : undefined;
    const textStyle: React.CSSProperties = {
      ...style,
      fontFamily,
      fontSize: p.fontSize ?? layout?.loadFontSize ?? 32,
      color: parseThemeColor(node.fontColor) ?? '#ffffff',
      whiteSpace: 'nowrap',
      display: 'flex',
      alignItems: 'center',
      justifyContent: fx === 0.5 ? 'center' : fx === 1 ? 'flex-end' : 'flex-start',
    };

    if (node.kind === 'text') {
      return (
        <div key={node.key} style={textStyle}>
          {node.text ?? ''}
        </div>
      );
    }
    if (node.kind === 'reloadableText') {
      return (
        <div key={node.key} style={textStyle}>
          {node.media?.kind === 'text' ? node.media.text : ''}
        </div>
      );
    }
    // Médias : les éléments fixes du thème utilisent un chemin relatif au thème.
    let media = node.media;
    if (
      (node.kind === 'image' || node.kind === 'video') &&
      media &&
      (media.kind === 'image' || media.kind === 'video')
    ) {
      const resolver = resolverRef.current;
      if (resolver && !/^(https?:|data:|blob:)/i.test(media.url)) {
        media = { kind: media.kind, url: resolver.themeAssetUrl(media.url) };
      }
    }
    if (!media || (node.kind === 'menuItem' && media.kind === 'image' && failedMediaKeys.has(node.key))) {
      if (node.kind === 'menuItem') {
        // Repli texte : aucun artwork affichable pour cet item, on affiche son nom.
        return (
          <div
            key={node.key}
            style={{ ...textStyle, fontSize: p.fontSize ?? 35, overflow: 'hidden' }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{node.itemName ?? ''}</span>
          </div>
        );
      }
      return null;
    }
    if (media.kind === 'text') {
      return (
        <div key={node.key} style={textStyle}>
          {media.text}
        </div>
      );
    }
    if (media.kind === 'video') {
      const loop = node.numLoops === undefined ? true : node.numLoops !== 1;
      return (
        <video
          key={node.key}
          src={media.url}
          autoPlay
          loop={loop}
          muted={p.volume === 0}
          playsInline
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
          style={{ ...style, objectFit: p.width !== undefined && p.height !== undefined ? 'fill' : 'contain' }}
        />
      );
    }
    return (
      <img
        key={node.key}
        src={media.url}
        alt=""
        draggable={false}
        onError={(e) => {
          if (node.kind === 'menuItem') {
            setFailedMediaKeys((prev) => {
              if (prev.has(node.key)) return prev;
              const next = new Set(prev);
              next.add(node.key);
              return next;
            });
          } else {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }
        }}
        style={{ ...style, objectFit: p.width !== undefined && p.height !== undefined ? 'fill' : 'contain' }}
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
            Désactivez le moteur de thèmes dans Borne &amp; Ambiance pour retrouver la vue kiosque classique.
          </p>
        </div>
      </div>
    );
  }

  const scale = layout ? Math.min(viewport.w / layout.width, viewport.h / layout.height) : 1;

  return (
    <div className="fixed inset-0 bg-black overflow-hidden select-none z-40" onClick={() => phase === 'splash' && endSplash()}>
      {layout && (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: layout.width,
            height: layout.height,
            transform: `translate(-50%, -50%) scale(${scale})`,
            transformOrigin: 'center',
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
            {hud.level === 2 ? ` · playlist : ${hud.playlist === 'all' ? 'tous les jeux' : 'favoris'}` : ''}
          </p>
          <p className="text-[11px] text-white/40 font-mono text-right">
            ←/→ défiler · ↑/↓ lettre · Entrée valider · Échap retour · F favori · Tab playlist · F12 admin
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
