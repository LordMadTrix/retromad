// src/store/useStore.ts
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type {
  DailyChallenge,
  GameCheat,
  RetroAchievement,
  SaveStateItem,
} from '../types';

// Types du state global
interface System {
  id: string;
  name: string;
  shortName: string;
  companyId: string;
  manufacturer: string;
  releaseYear: number;
  generation: string;
  specs: SystemSpecs;
  extensions: string[];
  libretroSystemName: string;
  defaultCoreLinux: string;
  defaultCoreWindows: string;
  subfolder: string;
  icon: string;
  themeColor: string;
  logoUrl?: string;
  biosList: BiosRequirement[];
  museum?: MuseumExhibition;
}

interface SystemSpecs {
  cpu: string;
  gpuOrAudio: string;
  resolution: string;
  media: string;
  unitsSold?: string;
}

interface BiosRequirement {
  filename: string;
  description: string;
  md5?: string;
  size?: number;
  optional?: boolean;
}

interface MuseumExhibition {
  tagline: string;
  history: string;
  innovations: string[];
  anecdotes: string[];
  iconicGames: string[];
  hardwareHighlights: HardwareHighlights;
  rivalry?: string;
  curatorNote?: string;
  youtubeId?: string;
}

interface HardwareHighlights {
  cpuArchitecture?: string;
  ram?: string;
  soundChip?: string;
  videoChip?: string;
  colors?: string;
  controllers?: string;
}

interface Game {
  id: string;
  systemId: string;
  title: string;
  cleanTitle: string;
  path: string;
  filename: string;
  extension: string;
  size: number;
  crc32?: string;
  md5?: string;
  region?: string;
  favorite: boolean;
  playCount: number;
  lastPlayed?: string;
  playTimeMinutes?: number;
  scrapedAt?: string;
  metadata: GameMetadata;
  media: GameMedia;
}

interface GameMetadata {
  releaseDate?: string;
  developer?: string;
  publisher?: string;
  genres?: string[];
  players?: string;
  rating?: number;
  synopsis?: string;
  esrbOrPegi?: string;
  coop?: boolean;
}

interface GameMedia {
  boxart2d?: string;
  boxart3d?: string;
  snap?: string;
  titleScreen?: string;
  wheel?: string;
  video?: string;
  manual?: string;
  fanart?: string;
}

interface Company {
  id: string;
  name: string;
  country: string;
  founded: number;
  logoText: string;
  description: string;
  famousFranchises: string[];
  consoles: string[];
  videoUrl?: string;
  youtubeId?: string;
  museum?: CompanyMuseumExhibition;
}

interface CompanyMuseumExhibition {
  tagline: string;
  curatorIntro: string;
  eras: {
    era: string;
    period: string;
    title: string;
    description: string;
  }[];
  milestones: Milestone[];
  keyFigures: KeyFigure[];
  philosophy: string;
  culturalImpact: string;
  franchiseHistories?: FranchiseHistory[];
  anecdotes: string[];
  totalConsolesSoldEstimate?: string;
  bestSellingConsole?: string;
  bestSellingGame?: string;
}

interface Milestone {
  year: number;
  title: string;
  description: string;
}

interface KeyFigure {
  name: string;
  role: string;
  contribution: string;
}

interface FranchiseHistory {
  name: string;
  year: number;
  description: string;
}

interface AppSettings {
  romsDir: string;
  biosDir: string;
  musicDir?: string;
  themesDir?: string;
  emulatorsDir?: string;
  savesDir?: string;
  publicCentralized?: boolean;
  retroarchPath: string;
  retroarchCoresDir: string;
  scraperSource: 'libretro' | 'screenscraper' | 'both';
  screenScraperUser?: string;
  screenScraperPassword?: string;
  language: 'fr' | 'en';
  soundEnabled: boolean;
  soundVolume?: number;
  bgmEnabled?: boolean;
  bgmVolume?: number;
  crtEffect?: boolean;
  crtShaderProfile?: 'arcade-15khz' | 'trinitron-pvm' | 'dmg-matrix' | 'gba-tft' | 'vectrex' | 'pure';
  kioskBackgroundVideos?: boolean;
  kioskNeonGlows?: boolean;
  kioskAnimations?: boolean;
  uiTheme: 'neon-dark' | 'arcade' | 'cyberpunk';
  kioskMode: boolean;
  kioskPin: string;
  kioskFullscreen: boolean;
  kioskOnlyFavorites: boolean;
  themeEngineEnabled?: boolean;
  themeEngineName?: string;
  kioskWidgets?: Record<string, boolean | string>;
  kioskHiddenCompanies?: string[];
  kioskHiddenSystems?: string[];
  kioskCompanyOrder?: string[];
  kioskFeaturedGames?: string[];
  systemLaunchers?: Record<string, string>;
}

interface EmulatorProfile {
  id: string;
  name: string;
  category: 'retroarch' | 'flatpak' | 'standalone';
  executableLinux: string;
  executableWindows: string;
  argsTemplateLinux: string;
  argsTemplateWindows: string;
  supportedSystems: string[];
  isDetected?: boolean;
  detectedPath?: string;
}

interface PlayerProfile {
  id: string;
  name: string;
  totalXp: number;
  level: number;
  createdAt: string;
  lastPlayedAt?: string;
  favoriteGames: string[];
}

interface GamePlayStats {
  gameId: string;
  gameTitle: string;
  systemId: string;
  systemName: string;
  playTimeMinutes: number;
  sessionCount: number;
  lastPlayedAt?: string;
}

interface KioskConfig {
  mode: boolean;
  pin: string;
  fullscreen: boolean;
  onlyFavorites: boolean;
  widgets: Record<string, boolean | string>;
  hiddenCompanies: string[];
  hiddenSystems: string[];
  companyOrder: string[];
  featuredGames: string[];
}

interface RetroMadState {
  systems: System[];
  companies: Company[];
  emulators: EmulatorProfile[];
  games: Game[];
  settings: AppSettings;
  playerProfile: PlayerProfile;
  cheats: GameCheat[];
  saveStates: SaveStateItem[];
  achievements: RetroAchievement[];
  dailyChallenges: DailyChallenge[];
  kioskConfig: KioskConfig;

  // Actions systèmes
  setSystems: (s: System[]) => void;
  setCompanies: (c: Company[]) => void;
  setEmulators: (e: EmulatorProfile[]) => void;
  setGames: (g: Game[]) => void;
  toggleFavorite: (gameId: string) => void;
  updateSettings: (s: Partial<AppSettings>) => void;
  loadFromLocalStorage: () => void;
  clearCache: () => void;

  // Actions kiosk
  setKioskConfig: (c: KioskConfig) => void;
  toggleKioskMode: () => void;

  // Actions player
  updatePlayerProfile: (p: Partial<PlayerProfile>) => void;
  addPlayStat: (stat: GamePlayStats) => void;
}

/** Store Zustand avec persistance automatique */
export const useStore = create<RetroMadState>()(
  persist(
    (set, get) => ({
      // État initial
      systems: [],
      companies: [],
      emulators: [],
      games: [],
      playerProfile: {
        id: 'profile-1',
        name: 'Joueur',
        totalXp: 0,
        level: 1,
        createdAt: new Date().toISOString(),
        favoriteGames: [],
      },
      cheats: [],
      saveStates: [],
      achievements: [],
      dailyChallenges: [],
      kioskConfig: {
        mode: false,
        pin: '0000',
        fullscreen: true,
        onlyFavorites: false,
        widgets: {},
        hiddenCompanies: [],
        hiddenSystems: [],
        companyOrder: [],
        featuredGames: [],
      },
      settings: {
        romsDir: 'public/roms',
        biosDir: 'public/bios',
        musicDir: 'public/music',
        themesDir: 'public/themes',
        emulatorsDir: 'public/emulators',
        savesDir: 'public/saves',
        publicCentralized: true,
        retroarchPath: '/usr/bin/retroarch',
        retroarchCoresDir: 'public/emulators/cores',
        scraperSource: 'both',
        language: 'fr',
        soundEnabled: true,
        soundVolume: 0.8,
        crtEffect: false,
        uiTheme: 'neon-dark',
        kioskMode: false,
        kioskPin: '0000',
        kioskFullscreen: true,
        kioskOnlyFavorites: false,
        themeEngineEnabled: false,
        themeEngineName: 'Arcades',
        kioskWidgets: {},
        kioskHiddenCompanies: [],
        kioskHiddenSystems: [],
        kioskCompanyOrder: [],
        kioskFeaturedGames: [],
      },

      // --- Actions Systèmes ---
      setSystems: (s: System[]) => set({ systems: s }),
      setCompanies: (c: Company[]) => set({ companies: c }),
      setEmulators: (e: EmulatorProfile[]) => set({ emulators: e }),
      setGames: (g: Game[]) => set({ games: g }),

      toggleFavorite: (gameId: string) =>
        set((state) => {
          const game = state.games.find((g) => g.id === gameId);
          if (!game) return state;
          return {
            games: state.games.map((g) =>
              g.id === gameId
                ? { ...game, favorite: !game.favorite }
                : g
            ),
          };
        }),

      updateSettings: (s: Partial<AppSettings>) =>
        set({ settings: { ...get().settings, ...s } }),

      loadFromLocalStorage: () => {
        try {
          const stored = localStorage.getItem('retromad-store');
          if (stored) {
            const parsed = JSON.parse(stored);
            set({
              games: parsed.games || [],
              settings: parsed.settings || get().settings,
              kioskConfig: parsed.kioskConfig || get().kioskConfig,
            });
          }
        } catch (e) {
          console.warn('[useStore] Erreur lecture localStorage:', e);
        }
      },

      clearCache: () => {
        localStorage.removeItem('retromad-store');
        set({
          games: [],
          kioskConfig: {
            mode: false,
            pin: '0000',
            fullscreen: true,
            onlyFavorites: false,
            widgets: {},
            hiddenCompanies: [],
            hiddenSystems: [],
            companyOrder: [],
            featuredGames: [],
          },
        });
      },

      // --- Actions Kiosk ---
      setKioskConfig: (c: KioskConfig) => set({ kioskConfig: c }),
      toggleKioskMode: () =>
        set((state) => ({
          kioskConfig: {
            ...state.kioskConfig,
            mode: !state.kioskConfig.mode,
          },
        })),

      // --- Actions Player ---
      updatePlayerProfile: (p: Partial<PlayerProfile>) =>
        set((state) => ({
          playerProfile: { ...state.playerProfile, ...p },
        })),
      addPlayStat: (stat: GamePlayStats) =>
        set((state) => ({
          playerProfile: {
            ...state.playerProfile,
            totalXp: state.playerProfile.totalXp + stat.playTimeMinutes,
            favoriteGames: [
              ...state.playerProfile.favoriteGames,
              stat.gameId,
            ].filter((g, i, arr) => arr.indexOf(g) === i),
          },
        })),
    }),
    {
      name: 'retromad-store',
      storage: createJSONStorage(() => localStorage),
      // Ne persiste que ce qui change rarement ou est critique
      partialize: (state) => ({
        kioskConfig: state.kioskConfig,
        settings: state.settings,
        playerProfile: state.playerProfile,
      }),
      // Rehydratation progressive
      onRehydrateStorage: () => (state, error) => {
        if (error) return;
        // Validation des données à la réhydratation
        if (state?.settings) {
          // S'assurer que les valeurs par défaut sont présentes
          state.settings = {
            ...state.settings,
            romsDir: state.settings.romsDir || 'public/roms',
            biosDir: state.settings.biosDir || 'public/bios',
            language: state.settings.language || 'fr',
            soundEnabled: state.settings.soundEnabled !== undefined
              ? state.settings.soundEnabled
              : true,
            soundVolume: state.settings.soundVolume ?? 0.8,
            uiTheme: state.settings.uiTheme || 'neon-dark',
            kioskMode: state.settings.kioskMode ?? false,
            kioskFullscreen: state.settings.kioskFullscreen ?? true,
          };
        }
      },
    }
  )
);

/** Hooks utilisateurs dérivés du store */
export const useSystems = () => useStore((state) => state.systems);
export const useCompanies = () => useStore((state) => state.companies);
export const useEmulators = () => useStore((state) => state.emulators);
export const useGames = () => useStore((state) => state.games);
export const useSettings = () => useStore((state) => state.settings);
export const useKioskConfig = () => useStore((state) => state.kioskConfig);
export const usePlayerProfile = () => useStore((state) => state.playerProfile);
export const useAchievements = () => useStore((state) => state.achievements);
export const useDailyChallenges = () => useStore((state) => state.dailyChallenges);

/** Hooks d'actions */
export const useToggleFavorite = (gameId: string) =>
  useStore((state) => state.toggleFavorite(gameId));

export const useUpdateSettings = (settings: Partial<AppSettings>) =>
  useStore((state) => state.updateSettings(settings));

export const useSetSystems = (systems: System[]) =>
  useStore((state) => state.setSystems(systems));

export const useSetGames = (games: Game[]) =>
  useStore((state) => state.setGames(games));

export const useToggleKiosk = () => useStore((state) => state.toggleKioskMode());

export const useSetKioskConfig = (config: KioskConfig) =>
  useStore((state) => state.setKioskConfig(config));

/** Utilitaires store */
export const useStoreActions = () => {
  const store = useStore.getState();
  return {
    systems: store.systems,
    companies: store.companies,
    emulators: store.emulators,
    games: store.games,
    settings: store.settings,
    kioskConfig: store.kioskConfig,
    playerProfile: store.playerProfile,
    setSystems: store.setSystems,
    setCompanies: store.setCompanies,
    setEmulators: store.setEmulators,
    setGames: store.setGames,
    toggleFavorite: store.toggleFavorite,
    updateSettings: store.updateSettings,
    loadFromLocalStorage: store.loadFromLocalStorage,
    clearCache: store.clearCache,
    setKioskConfig: store.setKioskConfig,
    toggleKioskMode: store.toggleKioskMode,
    updatePlayerProfile: store.updatePlayerProfile,
    addPlayStat: store.addPlayStat,
  };
};

/** Nettoyage manuel optionnel */
export const persistNow = () => {
  const state = useStore.getState();
  try {
    localStorage.setItem('retromad-store-snapshot', JSON.stringify(state));
  } catch (e) {
    console.warn('[useStore] Impossible de sauvegarder manuellement:', e);
  }
};