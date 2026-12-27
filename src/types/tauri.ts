// Types standardisés pour les réponses API Tauri
// Permet un type commun entre Rust (Result<T, String>) et TypeScript

import type { Game, System } from './core';
import type { GamePlayStats } from './extendedFeatures';
import type { GameCheat, RetroAchievement, SaveStateItem } from './retroFeatures';

/** Réponse réussie d'une commande Tauri */
export interface ApiSuccess<T> {
    ok: true;
    data: T;
    error: null;
}

/** Réponse d'erreur d'une commande Tauri */
export interface ApiError {
    ok: false;
    data: null;
    error: string;
}

/** Union de succès ou d'erreur */
export type ApiResponse<T> = ApiSuccess<T> | ApiError;

/** Paramètres pour les commandes qui nécessitent un chemin de répertoire */
export interface WithProjectRoot {
    projectRoot: string;
}

/** Options pour la sélection de répertoire */
export interface DirectorySelectionOptions {
    title?: string;
    defaultPath?: string;
    canCreateFolders?: boolean;
}

/** Résultat d'un sélecteur de fichier */
export interface FileSelectionResult {
    /** Chemin du fichier sélectionné */
    filePath: string;
    /** Nom du fichier */
    fileName: string;
    /** Extension du fichier */
    fileExt: string;
}

/** Statut BIOS */
export interface BiosCheckStatus {
    systemId: string;
    filename: string;
    expectedMd5?: string;
    found: boolean;
    actualMd5?: string;
    md5Match: boolean;
    optional: boolean;
    path?: string;
}

/** Résultat de lecture de fichier ROM */
export interface ReadRomResult {
    ok: boolean;
    /** Données en Base64 (uniquement si ok === true) */
    dataB64?: string;
    /** Message d'erreur (uniquement si ok === false) */
    error?: string;
    /** Chemin du fichier ROM */
    romPath?: string;
}

/** Résultat du lancement d'un jeu */
export interface LaunchResult {
    success: boolean;
    /** Message à afficher à l'utilisateur */
    message: string;
    /** Nom de l'émulateur utilisé (optionnel) */
    emulator?: string;
}

/** Progression du scraping */
export interface ScrapeProgress {
    total: number;
    current: number;
    currentGameTitle: string;
    /** ID système optionnel */
    systemId?: string;
    status: 'idle' | 'running' | 'completed' | 'error';
    log: string[];
    /** Compteurs */
    found: number;
    notFound: number;
    skipped: number;
    /** URL de la jaquette courante (optionnelle) */
    currentBoxartUrl?: string;
}

/** Résultat d'import d'une vidéo d'entreprise */
export interface CompanyVideoImportResult {
    ok: boolean;
    /** URL du fichier importé (si ok) */
    url?: string;
    /** Chemin du fichier (si ok) */
    path?: string;
    /** Message d'erreur (si !ok) */
    error: string;
}

/** Résultat d'import de la médiathèque d'entreprise */
export interface CompanyMediaImportResult {
    ok: boolean;
    /** Nombre de fichiers ajoutés */
    added: number;
    /** Nombre de fichiers ignorés */
    skipped: number;
    /** Message d'erreur */
    error?: string;
}

/** Liste de médias d'entreprise */
export interface CompanyMediaList {
    photos: { url: string; name: string }[];
    videos: { url: string; name: string }[];
}

/** Item de média d'entreprise */
export interface CompanyMediaItem {
    url: string;
    name: string;
}

/** Progrès d'installation d'extension */
export interface ExtensionProgress {
    total: number;
    current: number;
    currentItem: string;
    percent: number;
    status: 'downloading' | 'extracting' | 'configuring' | 'complete' | 'error';
    message: string;
}

/** Package de sauvegarde Nomad */
export interface NomadBackupPackage {
    appVersion: string;
    exportedAt: string;
    machineId: string;
    profiles: UserProfile[];
    playStats: GamePlayStats[];
    achievements: RetroAchievement[];
    cheats: GameCheat[];
    saveStates: SaveStateItem[];
    games: Game[];
    systems: System[];
}

/** Configuration d'overlay portable */
export interface HandheldOverlayConfig {
    /** Modèle de console */
    consoleModel: 'gameboy_dmg' | 'gameboy_color' | 'gba_indigo' | 'game_gear' | 'neogeo_pocket';
    /** Taille de l'overlay */
    overlaySize: number;
    /** Position */
    position: { x: number; y: number };
    /** Opacité */
    opacity: number;
}

/** Statut du téléphone gamepad */
export interface PhoneGamepadStatus {
    /** Nombre de clients connectés */
    clientCount: number;
    /** État de connexion */
    connected: boolean;
    /** Batterie restante (si applicable) */
    batteryLevel?: number;
}

/** Types étendus non présents dans core.ts */
export interface UserProfile {
    id: string;
    name: string;
    totalXp: number;
    level: number;
    createdAt: string;
    lastPlayedAt?: string;
    favoriteGames: string[];
}

/** Type pour les données de performance */
export interface PerformanceStats {
    cpuUsage?: number;
    memoryUsage?: number;
    gpuUsage?: number;
    frameRate?: number;
    temperature?: number;
}