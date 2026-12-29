import React from 'react';
import {
  Gamepad2, Settings, Volume2, VolumeX, Lock, Unlock, ShieldCheck,
  Tv, Search, Flame, Bug, Video, Menu, ChevronLeft
} from 'lucide-react';

const APP_VERSION = (import.meta.env.VITE_APP_VERSION as string | undefined) ?? '';

export type NavTab = 'games' | 'companies' | 'computing' | 'bios' | 'bugs' | 'captures' | 'settings';

interface NavigationProps {
  currentTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  onOpenSettings?: () => void;
  onScan?: () => void;
  onScrape?: () => void;
  onOpenExtensions?: () => void;
  onOpenSearch: () => void;
  isScanning?: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  crtEnabled?: boolean;
  onToggleCrt?: () => void;
  totalGames: number;
  isKioskMode: boolean;
  isAdminUnlocked?: boolean;
  onEnterKiosk: () => void;
  onUnlockKiosk: () => void;
  selectedGenre?: string;
  onSelectGenre?: (genre: string) => void;
  availableGenres?: { genre: string; count: number }[];
  onOpenBezelStudio?: () => void;
  onOpenThemeStudio?: () => void;
  onOpenCentralizedStorage?: () => void;
  onOpenLanManager?: () => void;
  onOpenProjectorModal?: () => void;
  isProjectorKioskRunning?: boolean;
  onOpenUserManualPdf?: () => void;
  onOpenShaderProfiles?: () => void;
  onOpenSaveStateSync?: () => void;
  /** Prototype barre latérale gauche rétractable : état fermé + bascule. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

export const Navigation: React.FC<NavigationProps> = ({
  currentTab,
  onTabChange,
  onOpenSearch,
  soundEnabled,
  onToggleSound,
  crtEnabled = false,
  onToggleCrt,
  isKioskMode,
  isAdminUnlocked = false,
  onEnterKiosk,
  onUnlockKiosk,
  collapsed = false,
  onToggleCollapsed,
}) => {

  /* ── ÉTAT FERMÉ : simple liseré fin avec bouton hamburger ─────────────── */
  if (collapsed) {
    return (
      <aside className="w-11 shrink-0 bg-slate-950 border-r border-slate-800 flex flex-col items-center py-2 z-30 select-none">
        <button
          type="button"
          onClick={onToggleCollapsed}
          title="Afficher la barre latérale (Ctrl+B / L3 manette)"
          className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
        >
          <Menu className="w-4 h-4" />
        </button>
      </aside>
    );
  }

  /* ── ÉTAT OUVERT : barre latérale gauche complète ─────────────────────── */
  return (
    <aside className="w-60 shrink-0 bg-slate-950 border-r border-slate-800 shadow-[4px_0_25px_rgba(0,0,0,0.5)] flex flex-col z-30 select-none overflow-y-auto overflow-x-hidden">

      {/* Logo + bouton Réduire */}
      <div className="flex items-start justify-between gap-1 px-3 pt-3 pb-2">
        <div
          className="flex items-center space-x-2 cursor-pointer group"
          onClick={() => onTabChange('games')}
        >
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-retro-purple to-retro-accent flex items-center justify-center shadow-neon group-hover:scale-105 transition shrink-0">
            <Gamepad2 className="w-4 h-4 text-white" />
          </div>
          <div className="flex flex-col">
            <div className="flex items-center gap-1.5 leading-none">
              <span className="text-base font-black tracking-wider bg-gradient-to-r from-retro-accent via-white to-retro-pink bg-clip-text text-transparent">
                RETROMAD
              </span>
              {isKioskMode ? (
                <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[9px] font-bold flex items-center gap-0.5">
                  <Lock className="w-2.5 h-2.5" />KIOSK
                </span>
              ) : isAdminUnlocked ? (
                <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[9px] font-bold flex items-center gap-0.5">
                  <ShieldCheck className="w-2.5 h-2.5" />ADMIN
                </span>
              ) : (
                <span className="px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[9px] font-bold flex items-center gap-0.5">
                  <Lock className="w-2.5 h-2.5" />VERROUILLÉ
                </span>
              )}
            </div>
            <span className="text-[8px] tracking-widest text-slate-400 uppercase font-semibold mt-0.5">
              Frontend Arcade
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleCollapsed}
          title="Réduire la barre latérale (Ctrl+B / L3 manette)"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>

      <div className="h-px bg-slate-800 mx-3" />

      {/* ── BOUTONS EMPILÉS (mêmes actions que l'ancienne barre du haut) ── */}
      <nav className="flex flex-col gap-1.5 p-2.5">
        {!isKioskMode ? (
          <button
            type="button"
            onClick={onEnterKiosk}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-amber-500/20 via-orange-500/25 to-pink-500/20 hover:from-amber-500/35 hover:to-pink-500/35 border border-amber-500/50 hover:border-amber-400 text-amber-300 hover:text-white text-xs font-bold transition shadow-[0_0_12px_rgba(245,158,11,0.25)] active:scale-95 cursor-pointer w-full"
            title="Lancer le Mode Kiosque Arcade Plein Écran (Touche F11)"
          >
            <Flame className="w-3.5 h-3.5 text-amber-400 animate-pulse shrink-0" />
            <span className="font-black">Kiosque Arcade</span>
            <span className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 text-[9px] font-mono border border-amber-500/40 ml-auto">F11</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onUnlockKiosk}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/25 hover:bg-amber-500/40 text-amber-300 border border-amber-400 text-xs font-black transition shadow-[0_0_12px_rgba(245,158,11,0.3)] active:scale-95 cursor-pointer w-full"
            title="Déverrouiller et quitter le Mode Kiosque (Code PIN)"
          >
            <Unlock className="w-3.5 h-3.5 text-amber-300" />
            <span>Quitter Kiosk</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onTabChange('bugs')}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition shadow-sm cursor-pointer w-full ${
            currentTab === 'bugs'
              ? 'bg-rose-500/20 border-rose-400 text-rose-200 shadow-[0_0_12px_rgba(244,63,94,0.3)]'
              : 'bg-slate-800/80 border-slate-700/60 text-slate-300 hover:text-rose-300 hover:border-slate-500 hover:bg-slate-800'
          }`}
          title="Suivi des bugs GitHub"
        >
          <Bug className="w-3.5 h-3.5 text-rose-400" />
          <span>Suivi des bugs</span>
        </button>

        <button
          type="button"
          onClick={() => onTabChange('captures')}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition shadow-sm cursor-pointer w-full ${
            currentTab === 'captures'
              ? 'bg-fuchsia-500/20 border-fuchsia-400 text-fuchsia-200 shadow-[0_0_12px_rgba(217,70,239,0.3)]'
              : 'bg-slate-800/80 border-slate-700/60 text-slate-300 hover:text-fuchsia-300 hover:border-slate-500 hover:bg-slate-800'
          }`}
          title="Captures audio/vidéo"
        >
          <Video className="w-3.5 h-3.5 text-fuchsia-400" />
          <span>Captures</span>
        </button>

        <button
          type="button"
          onClick={() => onTabChange('settings')}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition shadow-sm cursor-pointer w-full ${
            currentTab === 'settings'
              ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-[0_0_12px_rgba(6,182,212,0.3)]'
              : 'bg-slate-800/80 border-slate-700/60 text-slate-200 hover:text-white hover:border-slate-500 hover:bg-slate-800'
          }`}
          title="Ouvrir le Centre d'Administration"
        >
          <Settings className="w-3.5 h-3.5 text-cyan-400" />
          <span>Administration</span>
        </button>

        {/* Bouton Recherche Spotlight */}
        <button
          type="button"
          onClick={onOpenSearch}
          title="Recherche globale (Ctrl+K)"
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800/80 border border-slate-700 text-slate-300 hover:text-white hover:border-slate-500 transition text-xs font-bold cursor-pointer w-full"
        >
          <Search className="w-3.5 h-3.5" />
          <span>Recherche</span>
          <span className="text-slate-500 text-[10px] font-mono ml-auto">⌘K</span>
        </button>
      </nav>

      {/* ── BAS DE BARRE : Contrôles Audio Réduits ── */}
      <div className="mt-auto sticky bottom-0 bg-slate-950 p-2.5 pb-1.5">
        <div className="flex items-center justify-center gap-0.5 bg-slate-900/60 p-0.5 rounded-lg border border-slate-800">
          {/* Effets Sonores FX */}
          <button
            type="button"
            onClick={onToggleSound}
            title={soundEnabled ? 'Désactiver les sons FX' : 'Activer les sons FX'}
            className="p-1.5 rounded-md text-slate-400 hover:text-white transition"
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-cyan-400" /> : <VolumeX className="w-3.5 h-3.5 text-slate-600" />}
          </button>

          {/* Filtre CRT Scanlines */}
          {onToggleCrt && (
            <button
              type="button"
              onClick={onToggleCrt}
              title={crtEnabled ? 'Filtre CRT Scanlines activé' : 'Activer le filtre CRT Scanlines'}
              className={`p-1.5 rounded-md transition ${
                crtEnabled
                  ? 'bg-cyan-500/25 text-cyan-300 shadow-[0_0_8px_rgba(0,242,254,0.3)]'
                  : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              <Tv className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {APP_VERSION && (
          <div className="pt-1.5 text-center">
            <span className="text-[9px] font-mono text-slate-600">RetroMad {APP_VERSION}</span>
          </div>
        )}
      </div>
    </aside>
  );
};
