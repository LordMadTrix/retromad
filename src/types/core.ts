export interface CompanyMilestone {
  year: number;
  title: string;
  description: string;
}

export interface CompanyFigure {
  name: string;
  role: string;
  contribution: string;
}

export interface CompanyMuseumExhibition {
  tagline: string;
  curatorIntro: string;
  eras: {
    era: string;
    period: string;
    title: string;
    description: string;
  }[];
  milestones: CompanyMilestone[];
  keyFigures: CompanyFigure[];
  philosophy: string;
  culturalImpact: string;
  franchiseHistories?: {
    name: string;
    year: number;
    description: string;
  }[];
  anecdotes: string[];
  totalConsolesSoldEstimate?: string;
  bestSellingConsole?: string;
  bestSellingGame?: string;
  youtubeId?: string;
}

export interface Company {
  id: string;
  name: string;
  country: string;
  founded: number;
  logoText: string;
  accentColor: string;
  description: string;
  famousFranchises: string[];
  consoles: string[];
  videoUrl?: string;
  youtubeId?: string;
  museum?: CompanyMuseumExhibition;
}

export interface SystemSpecs {
  cpu: string;
  gpuOrAudio: string;
  resolution: string;
  media: string;
  unitsSold?: string;
}

export interface BiosRequirement {
  filename: string;
  description: string;
  md5?: string;
  size?: number;
  optional?: boolean;
}

export interface BiosDefinition extends BiosRequirement {
  systemId: string;
  systemName: string;
}

export interface HardwareHighlights {
  cpuArchitecture?: string;
  ram?: string;
  soundChip?: string;
  videoChip?: string;
  colors?: string;
  controllers?: string;
}

export interface MuseumExhibition {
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

export interface System {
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

export interface GameMetadata {
  releaseDate?: string;
  developer?: string;
  publisher?: string;
  genres?: string[];
  players?: string;
  rating?: number;
  synopsis?: string;
  esrbOrPegi?: string;
  coop?: boolean;
  /** Type de contrôle principal (V3, moteur de thèmes) — aucune source actuelle ne l'alimente. */
  ctrlType?: string;
  /** Nombre de boutons (V3, moteur de thèmes) — aucune source actuelle ne l'alimente. */
  numberButtons?: string;
  /** Directions du joystick (V3, moteur de thèmes) — aucune source actuelle ne l'alimente. */
  joyWays?: string;
}

export interface GameMedia {
  boxart2d?: string;
  boxart3d?: string;
  snap?: string;
  titleScreen?: string;
  wheel?: string;
  video?: string;
  manual?: string;
  fanart?: string;
  /** Marquee du jeu (V3) — fourni par ScreenScraper (type `marquee`), surtout arcade. */
  marquee?: string;
}

export interface Game {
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

export interface BiosStatus {
  systemId: string;
  systemName: string;
  filename: string;
  description: string;
  expectedMd5?: string;
  found: boolean;
  actualMd5?: string;
  md5Match?: boolean;
  path?: string;
  optional: boolean;
}

export interface AppSettings {
  romsDir: string;
  biosDir: string;
  emulatorsDir?: string;
  retroarchPath: string;
  retroarchCoresDir: string;
  scraperSource: 'libretro' | 'screenscraper' | 'both';
  screenScraperUser?: string;
  screenScraperPassword?: string;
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
  /** Option « Mode démo (attract) » de la borne : éteinte par défaut.
   * Éteinte, aucun attract ne démarre jamais, quel que soit le
   * settings.conf du thème ; allumée, le délai du thème s'applique. */
  attractEnabled: boolean;
  /** Nom du thème RetroFE de la borne (dossier themes/<nom> des données de
   * l'application). La borne affiche toujours ce thème ; vide ou
   * introuvable : « Brandir » ; illisible : repli automatique sur la vue
   * kiosque classique. (L'ancien booléen d'activation a été retiré : les
   * réglages qui le contiennent encore le perdent à la sauvegarde.) */
  themeEngineName?: string;
  kioskWidgets?: Record<string, boolean | string>;
  kioskHiddenCompanies?: string[];
  kioskHiddenSystems?: string[];
  kioskCompanyOrder?: string[];
  kioskFeaturedGames?: string[];
  systemLaunchers?: Record<string, string>;
  /** Prototype barre latérale gauche rétractable (vue standard) : dernier état ouvert/fermé mémorisé. Absent = fermée par défaut. */
  sidebarCollapsed?: boolean;
}

export interface EmulatorProfile {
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

export interface ScrapeProgress {
  total: number;
  current: number;
  currentGameTitle: string;
  systemName: string;
  status: 'idle' | 'running' | 'completed' | 'error';
  log: string[];
}

export interface ExtensionInfo {
  id: string;
  name: string;
  coreName: string;
  systemName: string;
  isInstalled: boolean;
  filePath?: string;
  fileSize?: number;
  extensions: string[];
  /** false = aucun téléchargement officiel portable proposé pour cette entrée. */
  downloadAvailable?: boolean;
}

export interface ExtensionProgress {
  total: number;
  current: number;
  currentItem: string;
  percent: number;
  status: 'downloading' | 'extracting' | 'configuring' | 'complete' | 'error';
  message: string;
}

export interface ScrapeCandidate {
  title: string;
  cleanTitle: string;
  systemId: string;
  score: number;
  boxartUrl?: string;
  source: 'libretro' | 'screenscraper' | 'local';
  region?: string;
  extra?: {
    year?: string;
    developer?: string;
    publisher?: string;
    genre?: string;
  };
}

export interface GitHubIssue {
  id: number;
  number: number;
  title: string;
  state: 'open' | 'closed';
  htmlUrl: string;
  body?: string | null;
  user: {
    login: string;
    avatarUrl?: string;
  };
  labels: { name: string; color: string }[];
  createdAt: string;
  updatedAt: string;
  isPullRequest?: boolean;
}

export type ShareNetwork = 'youtube' | 'twitter' | 'tiktok' | 'discord';

export type RecordingType = 'video' | 'audio' | 'screen';

export interface Recording {
  id: string;
  name: string;
  path: string;
  url: string;
  size: number;
  mime: string;
  durationMs?: number;
  createdAt: string;
  type: RecordingType;
  thumbnailUrl?: string;
}

export interface ScreenSource {
  id: string;
  name: string;
  displayId: string;
  type: 'screen' | 'window';
}

export interface SaveRecordingResult {
  ok: boolean;
  path?: string;
  name?: string;
  size?: number;
  error?: string;
}

export interface SaveRecordingAsResult {
  ok: boolean;
  path?: string;
  name?: string;
  size?: number;
  error?: string;
}
