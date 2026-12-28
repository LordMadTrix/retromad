/**
 * Fenêtre du second écran des thèmes RetroFE (V3).
 *
 * Ouverte par la fenêtre principale (touche F9 du mode thème,
 * commande Rust `open_second_screen`) avec `?window=marquee&theme=<nom>`.
 * Elle rend les éléments `monitor="1"` du thème : ceux du layout
 * principal qui portent l'attribut, plus les fichiers de layout
 * dédiés second écran du format (`layout - 1.xml`,
 * `layout 2nd screen - *.xml`, `layout 2nd animated screen - *.xml`,
 * dont tous les éléments sont forcés sur le moniteur 1).
 *
 * La fenêtre principale publie l'état de navigation (collection et
 * item sélectionné) via l'événement Tauri `retrofe-second-screen` ;
 * cette fenêtre affiche alors les artwork de l'item (marquee…).
 * Sans contenu second écran dans le thème, un message clair s'affiche.
 */
import React, { useEffect, useRef, useState } from 'react';
import { parseLayout } from '../theme-engine/parser';
import { ThemeLayout } from '../theme-engine/model';
import { ThemeMediaResolver } from '../theme-engine/mediaResolver';
import { EngineItem, RenderNode, ThemeRuntime } from '../theme-engine/runtime';
import { formatTauriMediaUrl } from '../services/tauriApi';

/** Couleur du format (RRGGBB ou AARRGGBB) vers CSS — même règle que la vue principale. */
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

interface SecondScreenState {
  themeName: string;
  collectionName: string;
  collectionPathName: string;
  playlistName: string;
  collectionSize: number;
  collectionIndex: number;
  item: EngineItem | null;
}

const SECOND_SCREEN_FILES = [
  'layout 2nd screen - Animated 16x9.xml',
  'layout 2nd animated screen - Animated 16x9.xml',
  'layout 2nd screen - Animated.xml',
  'layout 2nd animated screen - Animated.xml',
  'layout - 1.xml',
  'layout 2nd screen - None.xml',
  'layout 2nd animated screen - None.xml',
];

const MAIN_LAYOUT_FILES = ['layout.xml', 'layout - 0.xml', 'layout - 16x9.xml', 'layout - 4x3.xml'];

async function fetchText(url: string): Promise<string | null> {
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const text = await resp.text();
    return text.trimStart().startsWith('<') ? text : null;
  } catch {
    return null;
  }
}

export default function SecondScreenApp(): React.ReactElement {
  const params = new URLSearchParams(window.location.search);
  const themeName = params.get('theme') ?? '';
  const themeBase = formatTauriMediaUrl(`themes/${themeName}/`);

  const [ready, setReady] = useState(false);
  const [hasContent, setHasContent] = useState(false);
  const [layout, setLayout] = useState<ThemeLayout | null>(null);
  const [nodes, setNodes] = useState<RenderNode[]>([]);
  const [state, setState] = useState<SecondScreenState | null>(null);
  const [scale, setScale] = useState(1);
  const [, setFailedTick] = useState(0);

  const runtimeRef = useRef<ThemeRuntime | null>(null);
  const resolverRef = useRef<ThemeMediaResolver | null>(null);
  const stateRef = useRef<SecondScreenState | null>(null);
  stateRef.current = state;
  // URL de médias en échec (404) : le résolveur les écarte et passe au
  // candidat suivant (alias, repli…), comme la vue principale.
  const failedUrlsRef = useRef<string[]>([]);
  const markFailed = (url: string) => {
    if (!url || failedUrlsRef.current.includes(url)) return;
    failedUrlsRef.current = [...failedUrlsRef.current, url];
    const rt = runtimeRef.current;
    if (rt) rt.refreshMedia();
    setFailedTick((t) => t + 1);
  };

  // ------------------------------------------------------------ chargement du layout second écran
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Layout principal : source des éléments monitor="1".
      let main: ThemeLayout | null = null;
      for (const file of MAIN_LAYOUT_FILES) {
        const xml = await fetchText(themeBase + encodeURIComponent(file));
        if (xml) {
          main = parseLayout(xml);
          break;
        }
      }
      const elements = main
        ? main.elements.filter((el) => (el.props.monitor ?? '').trim() === '1')
        : [];
      // Fichiers dédiés second écran : tous leurs éléments sont du
      // second écran par construction. On ne retient que le PREMIER
      // fichier dédié présent (les variantes d'un thème — Animated,
      // None, ratios… — sont des alternatives, pas des couches à
      // empiler) et on respecte SES dimensions (un marquee fait
      // souvent 1920x360, pas 1920x1080).
      let dedicated: ThemeLayout | null = null;
      for (const file of SECOND_SCREEN_FILES) {
        const xml = await fetchText(themeBase + encodeURIComponent(file));
        if (!xml) continue;
        const parsed = parseLayout(xml);
        // Coquilles vides du format (ex. « layout - 1.xml » de 115
        // octets chez Arcades, variantes « None ») : ne pas s'arrêter
        // dessus, un fichier dédié plus riche peut suivre.
        if (parsed.elements.length === 0) continue;
        dedicated = parsed;
        for (const el of dedicated.elements) {
          el.props = { ...el.props, monitor: '1' };
          elements.push(el);
        }
        break;
      }
      if (cancelled) return;
      const merged: ThemeLayout = {
        width: dedicated?.width ?? main?.width ?? 1920,
        height: dedicated?.height ?? main?.height ?? 1080,
        font: dedicated?.font ?? main?.font,
        loadFontSize: dedicated?.loadFontSize ?? main?.loadFontSize,
        fontColor: dedicated?.fontColor ?? main?.fontColor,
        elements,
        sounds: {},
        warnings: main?.warnings ?? [],
      };
      setLayout(merged);
      setHasContent(elements.length > 0);
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeName]);

  // ------------------------------------------------------------ runtime
  useEffect(() => {
    if (!layout || !hasContent) return;
    const resolver = new ThemeMediaResolver(() => ({
      themeBaseUrl: themeBase,
      layoutBaseUrl: themeBase,
      collectionName: stateRef.current?.collectionName ?? 'Main',
      collectionPathName: stateRef.current?.collectionPathName ?? 'Main',
      playlistName: stateRef.current?.playlistName ?? 'all',
      collectionSize: stateRef.current?.collectionSize ?? 0,
      collectionIndex: stateRef.current?.collectionIndex ?? 0,
      parentItem: null,
      fileTexts: {},
      failedUrls: failedUrlsRef.current,
    }));
    resolverRef.current = resolver;
    const rt = new ThemeRuntime(
      layout,
      {
        resolveReloadable: (el, ctx) => resolver.resolveReloadable(el, ctx),
        resolveMenuItemMedia: () => null,
        playSound: () => undefined,
        getStatusText: () => '',
      },
      { monitor: 1 }
    );
    runtimeRef.current = rt;
    // État de navigation déjà reçu avant la création du runtime
    // (démarrage à froid) : l'appliquer tout de suite.
    const cur = stateRef.current;
    rt.setCollection(cur?.item ? [cur.item] : [], cur?.collectionName ?? 'Main');
    rt.enter();
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      rt.tick(dt);
      setNodes(rt.getSnapshot());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      rt.exit();
      runtimeRef.current = null;
    };
  }, [layout, hasContent, themeBase, themeName]);

  // ------------------------------------------------------------ réception de l'état de navigation
  useEffect(() => {
    const ev = (
      window as unknown as {
        __TAURI__?: {
          event?: {
            listen?: (
              event: string,
              handler: (e: { payload: SecondScreenState }) => void
            ) => Promise<() => void>;
          };
        };
      }
    ).__TAURI__?.event;
    if (!ev?.listen) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void ev
      .listen('retrofe-second-screen', (e) => {
        if (disposed) return;
        const payload = e.payload;
        setState(payload);
        const rt = runtimeRef.current;
        if (rt) {
          rt.setCollection(payload.item ? [payload.item] : [], payload.collectionName);
          rt.refreshMedia();
        }
      })
      .then((fn) => {
        // Nettoyage déjà exécuté (StrictMode) : désinscrire aussitôt.
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // ------------------------------------------------------------ police du thème (@font-face)
  useEffect(() => {
    if (!layout?.font || !resolverRef.current) return;
    const fontPath = layout.font;
    const family =
      fontPath
        .split('/')
        .pop()
        ?.replace(/\.[^.]*$/, '') ?? 'theme-font';
    const style = document.createElement('style');
    style.textContent = `@font-face { font-family: '${family}'; src: url('${resolverRef.current.themeAssetUrl(fontPath)}'); }`;
    document.head.appendChild(style);
    return () => {
      style.remove();
    };
  }, [layout]);

  // ------------------------------------------------------------ échelle de la scène
  useEffect(() => {
    if (!layout) return;
    const update = () => {
      setScale(Math.min(window.innerWidth / layout.width, window.innerHeight / layout.height));
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [layout]);

  const renderNode = (node: RenderNode): React.ReactNode => {
    const p = node.props;
    const style: React.CSSProperties = {
      position: 'absolute',
      left: p.x + p.xOffset,
      top: p.y + p.yOffset,
      width: p.width,
      height: p.height,
      opacity: p.alpha,
      zIndex: p.layer,
      transform: `translate(${-p.xOrigin * 100}%, ${-p.yOrigin * 100}%) rotate(${p.angle}deg)`,
      pointerEvents: 'none',
    };
    if (p.backgroundColor) {
      const bg = parseThemeColor(p.backgroundColor);
      if (bg) style.backgroundColor = bg;
    }
    const textStyle: React.CSSProperties = {
      ...style,
      fontFamily: node.font,
      fontSize: p.fontSize ?? layout?.loadFontSize ?? 32,
      color: parseThemeColor(node.fontColor) ?? '#ffffff',
      whiteSpace: 'nowrap',
      display: 'flex',
      alignItems: 'center',
    };
    if (node.kind === 'container') {
      return p.backgroundColor ? <div key={node.key} style={style} /> : null;
    }
    if (node.kind === 'text') {
      return (
        <div key={node.key} style={textStyle}>
          {node.text ?? ''}
        </div>
      );
    }
    // Médias fixes du thème : le snapshot porte le chemin relatif —
    // le convertir en URL du protocole média (comme la vue principale).
    let media = node.media;
    if (
      media &&
      (node.kind === 'image' || node.kind === 'video') &&
      (media.kind === 'image' || media.kind === 'video') &&
      !/^(https?:|data:|blob:)/i.test(media.url) &&
      resolverRef.current
    ) {
      media = { kind: media.kind, url: resolverRef.current.themeAssetUrl(media.url) };
    }
    if (!media) return null;
    if (media.kind === 'text') {
      return (
        <div key={node.key} style={{ ...textStyle, whiteSpace: 'pre-line' }}>
          {media.text}
        </div>
      );
    }
    if (media.kind === 'audio') return null;
    if (media.kind === 'video') {
      return (
        <video
          key={`${node.key}-${media.url}`}
          src={media.url}
          autoPlay
          loop
          muted
          playsInline
          onError={() => markFailed(media.url)}
          style={{ ...style, objectFit: 'fill' }}
        />
      );
    }
    return (
      <img
        key={node.key}
        src={media.url}
        alt=""
        draggable={false}
        onError={() => markFailed(media.url)}
        style={{ ...style, objectFit: p.width !== undefined && p.height !== undefined ? 'fill' : 'contain' }}
      />
    );
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: '#000',
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {!ready && (
        <div style={{ color: '#9fb4d8', fontFamily: 'Segoe UI, sans-serif', fontSize: 18 }}>
          Second écran — chargement du thème « {themeName} »…
        </div>
      )}
      {ready && !hasContent && (
        <div
          style={{
            color: '#9fb4d8',
            fontFamily: 'Segoe UI, sans-serif',
            fontSize: 18,
            textAlign: 'center',
            padding: 32,
            lineHeight: 1.6,
          }}
        >
          Le thème « {themeName} » ne définit aucun élément de second écran
          <br />
          (aucun élément <code>monitor="1"</code>, aucun fichier <code>layout - 1.xml</code> ou{' '}
          <code>layout 2nd screen - *.xml</code>).
        </div>
      )}
      {ready && hasContent && layout && (
        <div
          style={{
            width: layout.width,
            height: layout.height,
            position: 'relative',
            flex: '0 0 auto',
            transform: `scale(${scale})`,
            transformOrigin: 'center center',
            background: '#05070c',
          }}
        >
          {nodes.map(renderNode)}
        </div>
      )}
    </div>
  );
}
