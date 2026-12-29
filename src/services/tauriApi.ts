/**
 * Pont IPC Frontend <-> Backend Rust (Tauri v2).
 * Expose l'intégralité de l'interface `window.api` en s'appuyant sur le runtime global Tauri
 * (`window.__TAURI__`), sans aucune dépendance à Electron ni Node.js côté client.
 */
import {
  AppSettings,
  BiosStatus,
  Company,
  EmulatorProfile,
  ExtensionInfo,
  ExtensionProgress,
  Game,
  GitHubIssue,
  Recording,
  SaveRecordingAsResult,
  SaveRecordingResult,
  ScrapeCandidate,
  ScreenSource,
  System,
} from '../types';

/** Bilan complet renvoyé par la commande Rust `scrape_all`. */
export interface ScrapeAllResult {
  games: Game[];
  /** Vrai si l'utilisateur a annulé : bilan partiel, jeux traités conservés. */
  cancelled: boolean;
  /** Jeux ayant gagné une jaquette locale pendant ce lot. */
  found: number;
  /** Jeux sans aucun résultat. */
  notFound: number;
  /** Jeux déjà pourvus en local (sautés sans appel réseau). */
  skipped: number;
  /** Nombre de jeux réellement traités (found + notFound + skipped). */
  processed: number;
}

interface TauriGlobal {
  core: {
    invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  event: {
    listen: <T = unknown>(
      event: string,
      handler: (event: { payload: T }) => void
    ) => Promise<() => void>;
  };
}

function getTauriGlobal(): TauriGlobal | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { __TAURI__?: TauriGlobal };
  return w.__TAURI__ ?? null;
}

export function isTauriEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    (window as unknown as { isTauri?: boolean }).isTauri ||
      '__TAURI_INTERNALS__' in window ||
      '__TAURI__' in window
  );
}

function invokeRust<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const tauri = getTauriGlobal();
  if (tauri?.core?.invoke) {
    return tauri.core.invoke<T>(cmd, args);
  }
  const internals = (window as unknown as {
    __TAURI_INTERNALS__?: { invoke: <R>(c: string, a?: Record<string, unknown>) => Promise<R> };
  }).__TAURI_INTERNALS__;
  if (internals?.invoke) {
    return internals.invoke<T>(cmd, args);
  }
  return Promise.reject(new Error(`Runtime Rust Tauri indisponible pour la commande "${cmd}"`));
}

function listenRustEvent<T>(eventName: string, callback: (payload: T) => void): () => void {
  let disposed = false;
  let unlistenFn: (() => void) | null = null;
  const tauri = getTauriGlobal();

  if (tauri?.event?.listen) {
    tauri.event
      .listen<T>(eventName, (ev) => {
        if (!disposed) {
          callback(ev.payload);
        }
      })
      .then((unlisten) => {
        if (disposed) {
          unlisten();
        } else {
          unlistenFn = unlisten;
        }
      })
      .catch((err) => {
        console.warn(`[RetroMad Rust] Impossible d'écouter "${eventName}" :`, err);
      });
  }

  return () => {
    disposed = true;
    if (unlistenFn) {
      unlistenFn();
    }
  };
}

/** Encodage rapide ArrayBuffer -> Base64 par blocs de 32 Ko (sans dépassement de pile). */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

export function formatTauriMediaUrl(rawPath: string): string {
  const cleaned = rawPath
    .replace(/^retromad-media:\/\/localhost\//, '')
    .replace(/^retromad-media:\/\//, '')
    .replace(/^http:\/\/retromad-media\.localhost\//, '')
    .replace(/^\/+/, '');

  const isWindowsWebView =
    typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);

  return isWindowsWebView
    ? `http://retromad-media.localhost/${cleaned}`
    : `retromad-media://localhost/${cleaned}`;
}

export function createTauriApi() {
  return {
    // Paramètres & Système de fichiers
    getSettings: (): Promise<AppSettings> => invokeRust<AppSettings>('get_settings'),
    saveSettings: (settings: Partial<AppSettings>): Promise<AppSettings> =>
      invokeRust<AppSettings>('save_settings', { settings }),
    selectDirectory: (): Promise<string | null> => invokeRust<string | null>('select_directory'),
    openBiosFolder: (systemId: string): Promise<boolean> =>
      invokeRust<boolean>('open_bios_folder', { systemId }),
    openExternal: (url: string): Promise<boolean> =>
      invokeRust<boolean>('open_external', { url }),

    // Vidéos MP4 locales & Médiathèque d'archives par firme
    selectVideoFile: (): Promise<string | null> => invokeRust<string | null>('select_video_file'),
    selectMediaFiles: (): Promise<string[]> => invokeRust<string[]>('select_media_files'),
    importCompanyVideo: (
      companyId: string,
      sourcePath: string
    ): Promise<{ ok: boolean; url?: string; path?: string; error?: string }> =>
      invokeRust('import_company_video', { companyId, sourcePath }),
    getCompanyVideo: (companyId: string): Promise<string | null> =>
      invokeRust<string | null>('get_company_video', { companyId }),
    removeCompanyVideo: (companyId: string): Promise<boolean> =>
      invokeRust<boolean>('remove_company_video', { companyId }),
    importCompanyMedia: (
      companyId: string,
      sourcePaths: string[]
    ): Promise<{ ok: boolean; added: number; skipped?: number; error?: string }> =>
      invokeRust('import_company_media', { companyId, sourcePaths }),
    listCompanyMedia: (
      companyId: string
    ): Promise<{ photos: { url: string; name: string }[]; videos: { url: string; name: string }[] }> =>
      invokeRust('list_company_media', { companyId }),
    removeCompanyMedia: (companyId: string, fileName: string): Promise<boolean> =>
      invokeRust<boolean>('remove_company_media', { companyId, fileName }),

    // Données patrimoniales
    getSystems: (): Promise<System[]> => invokeRust<System[]>('get_systems'),
    saveSystems: (systems: System[]): Promise<System[]> =>
      invokeRust<System[]>('save_systems', { systems }),
    getCompanies: (): Promise<Company[]> => invokeRust<Company[]>('get_companies'),
    saveCompanies: (companies: Company[]): Promise<Company[]> =>
      invokeRust<Company[]>('save_companies', { companies }),

    // Gestion des ROMs & Surveillance
    getGames: (): Promise<Game[]> => invokeRust<Game[]>('get_games'),
    saveGames: (games: Game[]): Promise<boolean> => invokeRust<boolean>('save_games', { games }),
    toggleFavorite: (gameId: string): Promise<boolean> =>
      invokeRust<boolean>('toggle_favorite', { gameId }),
    scanRoms: (): Promise<Game[]> => invokeRust<Game[]>('scan_roms'),
    refreshGamesAfterAutoScan: (callback: (count: number) => void) =>
      listenRustEvent<number>('games-auto-imported', callback),
    onScanProgress: (callback: (data: { count: number; file: string }) => void) =>
      listenRustEvent<{ count: number; file: string }>('scan-progress', callback),

    // Scraping
    scrapeGame: (game: Game): Promise<Game> => invokeRust<Game>('scrape_game', { game }),
    searchScrapeCandidates: (game: Game, query?: string): Promise<ScrapeCandidate[]> =>
      invokeRust<ScrapeCandidate[]>('search_scrape_candidates', { game, query: query ?? null }),
    scrapeGameWithTitle: (game: Game, chosenTitle: string): Promise<Game> =>
      invokeRust<Game>('scrape_game_with_title', { game, chosenTitle }),
    scrapeAll: (): Promise<ScrapeAllResult> => invokeRust<ScrapeAllResult>('scrape_all'),
    cancelScrapeAll: (): Promise<void> => invokeRust<void>('cancel_scrape_all'),
    onScrapeProgress: (
      callback: (data: {
        total: number;
        current: number;
        currentGameTitle: string;
        systemId?: string;
        found?: number;
        notFound?: number;
        skipped?: number;
        currentBoxartUrl?: string;
      }) => void
    ) => listenRustEvent('scrape-progress', callback),

    // BIOS, Émulateurs & Lancement
    checkBios: (): Promise<BiosStatus[]> => invokeRust<BiosStatus[]>('check_bios'),
    launchGame: (
      game: Game,
      emulatorId?: string
    ): Promise<{ success: boolean; message: string }> =>
      invokeRust('launch_game', { game, emulatorId: emulatorId ?? null }),
    readRomFile: (
      romPath: string
    ): Promise<{ ok: boolean; dataB64?: string; error?: string }> =>
      invokeRust('read_rom_file', { romPath }),
    getEmulators: (): Promise<EmulatorProfile[]> => invokeRust<EmulatorProfile[]>('get_emulators'),
    saveEmulators: (emulators: EmulatorProfile[]): Promise<EmulatorProfile[]> =>
      invokeRust<EmulatorProfile[]>('save_emulators', { emulators }),
    detectEmulators: (): Promise<EmulatorProfile[]> =>
      invokeRust<EmulatorProfile[]>('detect_emulators'),

    // Extensions & Cœurs Libretro
    listExtensions: (): Promise<ExtensionInfo[]> => invokeRust<ExtensionInfo[]>('list_extensions'),
    installAllExtensions: (): Promise<{ success: number; failed: number; total: number }> =>
      invokeRust('install_all_extensions'),
    installExtension: (coreName: string): Promise<boolean> =>
      invokeRust<boolean>('install_extension', { coreName }),
    createRomsFolders: (): Promise<{ created: number; total: number }> =>
      invokeRust('create_roms_folders'),
    onExtensionProgress: (callback: (data: ExtensionProgress) => void) =>
      listenRustEvent<ExtensionProgress>('extension-progress', callback),

    // Fenêtrage & Mode Kiosk
    setKioskMode: (enabled: boolean): Promise<boolean> =>
      invokeRust<boolean>('set_kiosk_mode', { enabled }),
    minimizeWindow: () => {
      void invokeRust('window_minimize');
    },
    maximizeWindow: () => {
      void invokeRust('window_maximize');
    },
    closeWindow: () => {
      void invokeRust('window_close');
    },

    // Clés USB Plug & Play
    detectUsbDrives: (): Promise<{ path: string; label: string; romsCount: number }[]> =>
      invokeRust('detect_usb_drives'),
    importFromUsb: (
      usbPath: string
    ): Promise<{
      success: boolean;
      imported: number;
      total?: number;
      games?: Game[];
      message?: string;
    }> => invokeRust('import_from_usb', { usbPath }),

    // Manette Smartphone (GSM / Wi-Fi local)
    phoneGamepadStart: (): Promise<unknown> => invokeRust('phone_gamepad_start'),
    phoneGamepadStop: (): Promise<unknown> => invokeRust('phone_gamepad_stop'),
    phoneGamepadStatus: (): Promise<unknown> => invokeRust('phone_gamepad_status'),
    onPhoneGamepadInput: (
      handler: (payload: { key: string; pressed: boolean }) => void
    ): (() => void) => listenRustEvent('phone-gamepad-input', handler),
    onPhoneGamepadClients: (handler: (count: number) => void): (() => void) =>
      listenRustEvent<number>('phone-gamepad-clients', handler),

    // Suivi des issues GitHub
    fetchGithubIssues: (
      repo: string,
      state?: 'open' | 'closed' | 'all'
    ): Promise<{ ok: boolean; issues?: GitHubIssue[]; error?: string; status?: number }> =>
      invokeRust('fetch_github_issues', { repo, issueState: state ?? 'all' }),

    // Enregistrement Audio / Vidéo (Captures AV)
    getScreenSources: (): Promise<ScreenSource[]> =>
      invokeRust<ScreenSource[]>('get_screen_sources'),
    setScreenSource: (sourceId: string | null): Promise<boolean> =>
      invokeRust<boolean>('set_screen_source', { sourceId }),
    saveThumbnail: (filename: string, dataUrl: string): Promise<boolean> =>
      invokeRust<boolean>('save_thumbnail', { filename, dataUrl }),
    saveRecording: (
      filename: string,
      data: ArrayBuffer,
      durationMs?: number
    ): Promise<SaveRecordingResult> =>
      invokeRust<SaveRecordingResult>('save_recording', {
        filename,
        dataB64: arrayBufferToBase64(data),
        durationMs: durationMs ?? null,
      }),
    saveRecordingAs: (filename: string): Promise<SaveRecordingAsResult> =>
      invokeRust<SaveRecordingAsResult>('save_recording_as', { filename }),
    listRecordings: (): Promise<Recording[]> => invokeRust<Recording[]>('list_recordings'),
    deleteRecording: (filename: string): Promise<boolean> =>
      invokeRust<boolean>('delete_recording', { filename }),
    openRecordingsFolder: (): Promise<boolean> => invokeRust<boolean>('open_recordings_folder'),

    // Moteur de thèmes RetroFE — V3
    exportMuseumArtwork: (): Promise<MuseumExportReport> =>
      invokeRust<MuseumExportReport>('export_museum_artwork'),
    listDataFiles: (dir: string): Promise<string[]> =>
      invokeRust<string[]>('list_data_files', { dir, dirs: false }),
    listDataDirs: (dir: string): Promise<string[]> =>
      invokeRust<string[]>('list_data_files', { dir, dirs: true }),
    openSecondScreen: (theme: string): Promise<boolean> =>
      invokeRust<boolean>('open_second_screen', { theme }),
    closeSecondScreen: (): Promise<boolean> => invokeRust<boolean>('close_second_screen'),
  };
}

/** Compteurs d'export Musée → RetroFE pour un type d'artwork (V3). */
export interface MuseumExportTypeCount {
  mediaType: string;
  copied: number;
  skipped: number;
  missing: number;
}

/** Compteurs d'export Musée → RetroFE pour une collection (V3). */
export interface MuseumExportCollectionCount {
  collection: string;
  copied: number;
  types: MuseumExportTypeCount[];
}

/** Rapport de l'export des images du Musée vers l'arborescence RetroFE (V3). */
export interface MuseumExportReport {
  root: string;
  totalCopied: number;
  totalSkipped: number;
  totalMissing: number;
  collections: MuseumExportCollectionCount[];
}

export function setupTauriApi(): boolean {
  if (!isTauriEnvironment()) return false;
  // Tauri v2 définit déjà `window.isTauri` en lecture seule via `Object.defineProperty` (writable: false).
  // Une réassignation directe en mode strict ES Module lèverait une TypeError bloquante avant le montage React.
  if (!('isTauri' in window)) {
    try {
      window.isTauri = true;
    } catch {
      /* propriété déjà verrouillée par Tauri */
    }
  }
  try {
    // Conserver le marqueur desktop `isElectron` pour les composants vérifiant le mode bureau natif
    window.isElectron = true;
  } catch {
    /* ignore */
  }
  window.api = createTauriApi() as unknown as typeof window.api;
  return true;
}
