import React, { useState, useEffect, useCallback, useMemo, Suspense } from 'react';
import { System, Company, Game, AppSettings, BiosStatus, EmulatorProfile, ScrapeCandidate } from './types';
import { Navigation, NavTab } from './components/Navigation';
import { SystemSelector } from './components/SystemSelector';
import { GameGrid } from './components/GameGrid';
import { KioskArcadeView } from './components/KioskArcadeView';
import { useGamepad } from './hooks/useGamepad';
import { usePhoneGamepad } from './hooks/usePhoneGamepad';
import { useAudio } from './hooks/useAudio';
import { syncNewRoms } from './services/romScanner';
import { scheduleChunkPreload } from './utils/chunkPreloader';
import type { CrtShaderProfileId } from './components/retro/RetroShaderProfilesModal';
import {
  RetroAchievement,
  GameCheat,
  SaveStateItem,
  DailyChallenge,
  PlayerProfile,
  BezelConfig,
} from './types/retroFeatures';
import {
  INITIAL_ACHIEVEMENTS,
  INITIAL_PLAYER_PROFILE,
  INITIAL_CHEATS,
  INITIAL_SAVESTATES,
  INITIAL_MANUALS,
  INITIAL_DAILY_CHALLENGES,
} from './data/retroFeaturesData';
import { useRetroJukebox } from './hooks/useRetroJukebox';
import {
  GamePlayStats,
  PlaySession,
  UserProfile,
  ParentalControlConfig,
  HandheldOverlayConfig,
  NomadBackupPackage,
} from './types/extendedFeatures';
import {
  INITIAL_PLAY_STATS,
  INITIAL_PLAY_SESSIONS,
  INITIAL_PROFILES,
  INITIAL_PARENTAL_CONFIG,
  INITIAL_HANDHELD_CONFIG,
  HISTORICAL_MILESTONES,
} from './data/extendedFeaturesData';
import { useAutoPerformance } from './hooks/useAutoPerformance';
import {
  INITIAL_CENTRALIZED_ROMS,
  INITIAL_CENTRALIZED_BIOS,
  INITIAL_CENTRALIZED_THEMES,
  INITIAL_CENTRALIZED_CORES,
  INITIAL_CENTRALIZED_SAVES,
} from './data/centralizedStorageData';
import { CentralizedRomItem, CentralizedThemeItem } from './types/extendedFeatures';
export default App;

// Modales et vues chargées à la demande (Code-Splitting / Lazy-Loading).
// Chaque chunk est défini par un thunk d'import partagé : React.lazy l'utilise
// pour le rendu, le préchargeur d'arrière-plan le réchauffe pendant les temps
// morts → un premier accès ne télécharge plus rien.
const loadGameDetailModal = () => import('./components/GameDetailModal').then((m) => ({ default: m.GameDetailModal }));
const loadAdminHubModal = () => import('./components/AdminHubModal').then((m) => ({ default: m.AdminHubModal }));
const loadGameEditModal = () => import('./components/GameEditModal').then((m) => ({ default: m.GameEditModal }));
const loadSystemEditModal = () => import('./components/SystemEditModal').then((m) => ({ default: m.SystemEditModal }));
const loadCompanyEditModal = () => import('./components/CompanyEditModal').then((m) => ({ default: m.CompanyEditModal }));
const loadScraperModal = () => import('./components/ScraperModal').then((m) => ({ default: m.ScraperModal }));
const loadScrapeCandidateModal = () => import('./components/ScrapeCandidateModal').then((m) => ({ default: m.ScrapeCandidateModal }));

const GameDetailModal = React.lazy(loadGameDetailModal);
const AdminHubModal = React.lazy(loadAdminHubModal);
const GameEditModal = React.lazy(loadGameEditModal);
const SystemEditModal = React.lazy(loadSystemEditModal);
const CompanyEditModal = React.lazy(loadCompanyEditModal);
const ScraperModal = React.lazy(loadScraperModal);
const ScrapeCandidateModal = React.lazy(loadScrapeCandidateModal);

// Vues secondaires chargées à la demande (thunks définis plus haut, partagés
// avec le préchargeur d'arrière-plan).
const CompanyView = React.lazy(loadCompanyView);
const BugTracker = React.lazy(loadBugTracker);
const CapturesView = React.lazy(loadCapturesView);
const BiosManager = React.lazy(loadBiosManager);
const ComputingView = React.lazy(loadComputingView);
const KioskAttractMode = React.lazy(loadKioskAttractMode);
const GamepadHint = React.lazy(loadGamepadHint);
const RetroJukeboxFloatingPlayer = React.lazy(loadJukeboxFloatingPlayer);




// ========================================================
// LES 8 NOUVELLES FONCTIONNALITÉS DU LABO RÉTRO
// ========================================================

/*
 * Notification Toast : systèmeuni avec anti-doublon.
 * Empêche les notifications de s'empiler au démarrage.
 */
const { show: showNotification, success, error, info, warning, dismiss } = useCurrentToast();

/**
 * Affiche une notification avec anti-doublon.
 * Si la même notification est déjà affichée, elle est remplacée au lieu de s'empiler.
 */
const handleShowNotification = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
  showNotification(message, type);
}, [showNotification]);

/**
 * File de préchargement d'arrière-plan, par ordre d'utilité :
 * 1. les onglets de navigation (firmes, informatique, BIOS) → changements
 *    d'onglet instantanés ;
 * 2. les écrans exposés dès l'accueil (musées, fiche jeu, Admin, PIN,
 *    recherche, émulateur, attract mode, hints) ;
 * 3. le reste des modules rétro.
 */
const PRELOAD_NAV_TABS = [loadCompanyView, loadComputingView, loadBiosManager, loadBugTracker, loadCapturesView];
const PRELOAD_PRIMARY_OVERLAYS = [
  loadConsoleExhibitionModal,
  loadCompanyExhibitionModal,
  loadGameDetailModal,
  loadAdminHubModal,
  loadKioskPinModal,
  loadGlobalSearchModal,
  loadWebEmulatorModal,
  loadArcadeHotkeysGuideModal,
  loadKioskAttractMode,
  loadGamepadHint,
  loadJukeboxFloatingPlayer,
];
const PRELOAD_SECONDARY_MODULES = [
  loadRetroManualPdfGuideModal,
  loadRetroShaderProfilesModal,
  loadRetroJukeboxModal,
  loadRetroRouletteModal,
  loadArcadeTournamentModal,
  loadRetroAchievementsModal,
  loadRetroManualsViewerModal,
  loadVirtualCartridgeShelfModal,
  loadArcadeSpeedrunModal,
  loadRomScannerModal,
  loadScraperModal,
  loadScrapeCandidateModal,
  loadGameEditModal,
  loadSystemEditModal,
  loadCompanyEditModal,
  loadExtensionsDownloaderModal,
  loadRetroSaveStatesModal,
  loadRetroCheatsModal,
  loadRetroAttractModeModal,
  loadRetroAnalyticsModal,
  loadGamepadTesterModal,
  loadMultiProfileModal,
  loadHistoryTimelineModal,
  loadPrintStudioModal,
  loadNomadBackupModal,
  handOverlaysModal,
  loadArcadePartyModal,
  loadMusicManagerModal,
  loadCentralizedStorageModal,
  loadCommunityThemeStudioModal,
  loadRetroPasswordNotebookModal,
  loadLanNetworkManagerModal,
  loadProjectorKioskManagerModal,
  loadSaveStateSyncModal,
  loadBezelStudioModal,
];

import {
  getStoredGames,
  saveStoredGames,
  filterOutDeletedGames,
  markGameDeleted,
} from './services/romStorage';

// ... suite du fichier inchangé