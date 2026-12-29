import React from 'react';
import {
  Menu,
  ChevronLeft,
  Flame,
  Landmark,
  Gamepad2,
  Tv,
  Dices,
  Heart,
  LayoutGrid,
  List,
  Layers,
  Disc3,
  Trophy,
  Swords,
  BookOpen,
  Sliders,
  Timer,
  Palette,
  Maximize2,
  ArrowLeft,
  Projector,
  Settings,
  LogOut,
} from 'lucide-react';

/**
 * Barre latérale gauche rétractable de la BORNE (mode kiosque).
 *
 * Remplace l'ancien en-tête du haut de KioskArcadeView : TOUS ses éléments
 * y migrent, mêmes actions et mêmes infobulles — fil d'Ariane, Crédits,
 * Hasard, Favoris et sélecteur de vue (niveau jeux), boutons ronds des
 * widgets (Jukebox, Succès, Tournois, Manuels, Shaders, Speedrun, CRT,
 * Studio de Thèmes, Mode Kiosque), boutons Retour, Projecteur, Aide PDF
 * et Administration.
 *
 * Même patron que la barre latérale de la vue standard (Navigation) :
 * fermée = liseré fin de 44 px avec le seul bouton hamburger ; ouverte =
 * panneau de 240 px avec libellés. L'état d'ouverture est un état de
 * SESSION propre à la borne, géré par KioskArcadeView (fermée à chaque
 * entrée en mode borne) — il ne touche pas au réglage persisté
 * sidebarCollapsed de la vue standard.
 *
 * DOUBLE USAGE (fusion « la borne = le thème ») : ce même panneau sert
 * aussi de SURCOUCHE par-dessus la vue thème RetroFE, qui est devenue
 * l'écran de la borne. Dans ce rôle, App le monte en position fixe et ne
 * lui passe ni fil d'Ariane ni sélecteur de vue (la navigation appartient
 * au thème) : seuls les handlers fournis sont affichés. Le bouton
 * « Quitter la borne » (onExitKiosk, modale PIN de sortie) est présent
 * dans LES DEUX vues de borne, tout en bas du panneau.
 */

export type KioskSidebarViewMode = 'showcase' | 'grid' | 'wheel' | 'list';
export type KioskSidebarStep = 'companies' | 'consoles' | 'games';

export interface KioskSidebarProps {
  open: boolean;
  onToggle: () => void;
  /** Niveau de navigation de la borne maison (absent en surcouche thème :
   * le fil d'Ariane et les boutons Retour ne sont alors pas affichés). */
  step?: KioskSidebarStep;
  /** Libellé firme du fil d'Ariane (déjà résolu et en majuscules), ou null. */
  companyLabel?: string | null;
  /** Libellé système du fil d'Ariane (déjà en majuscules), ou null. */
  systemLabel?: string | null;
  onBackToCompanies?: () => void;
  /** Clic sur la firme du fil d'Ariane (actif seulement au niveau jeux). */
  onBreadcrumbCompany?: () => void;
  onBackToConsoles?: () => void;
  /** Monnayeur « CRÉDITS: 99 » — présent seulement si le widget est actif. */
  onCoin?: () => void;
  /** Bouton Hasard — présent seulement si le widget est actif. */
  onRandom?: () => void;
  /** Filtre Favoris — visible seulement au niveau jeux. */
  showFavorites?: boolean;
  favoritesOnly?: boolean;
  onToggleFavorites?: () => void;
  /** Sélecteur de vue des jeux — visible seulement au niveau jeux. */
  showViewModes?: boolean;
  gameViewMode?: KioskSidebarViewMode;
  onSetGameViewMode?: (mode: KioskSidebarViewMode) => void;
  /** Boutons ronds des widgets (présents seulement si le widget est actif). */
  onOpenJukebox?: () => void;
  onOpenAchievements?: () => void;
  onOpenTournament?: () => void;
  onOpenManuals?: () => void;
  onOpenShaderProfiles?: () => void;
  onOpenSpeedrun?: () => void;
  crtEnabled?: boolean;
  onToggleCrt?: () => void;
  onOpenThemeStudio?: () => void;
  isCompactFit?: boolean;
  onEnterKioskFit?: () => void;
  onOpenProjectorModal?: () => void;
  onOpenUserManualPdf?: () => void;
  onUnlockAdmin: () => void;
  /** Sortie de la borne par bouton visible (modale PIN de sortie, gérée
   * par App). Affiché tout en bas du panneau quand il est fourni. */
  onExitKiosk?: () => void;
}

interface SidebarRowProps {
  icon: React.ReactNode;
  label: string;
  title: string;
  onClick?: () => void;
  className?: string;
  badge?: string;
}

/** Ligne d'action pleine largeur du panneau ouvert. */
const SidebarRow: React.FC<SidebarRowProps> = ({ icon, label, title, onClick, className = '', badge }) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition shadow-sm cursor-pointer w-full active:scale-95 ${className}`}
  >
    {icon}
    <span className="truncate">{label}</span>
    {badge && (
      <span className="px-1 py-0.2 rounded bg-white/10 text-[10px] font-mono ml-auto shrink-0">{badge}</span>
    )}
  </button>
);

export const KioskSidebar: React.FC<KioskSidebarProps> = ({
  open,
  onToggle,
  step = 'companies',
  companyLabel,
  systemLabel,
  onBackToCompanies,
  onBreadcrumbCompany,
  onBackToConsoles,
  onCoin,
  onRandom,
  showFavorites = false,
  favoritesOnly = false,
  onToggleFavorites,
  showViewModes = false,
  gameViewMode = 'showcase',
  onSetGameViewMode,
  onOpenJukebox,
  onOpenAchievements,
  onOpenTournament,
  onOpenManuals,
  onOpenShaderProfiles,
  onOpenSpeedrun,
  crtEnabled = false,
  onToggleCrt,
  onOpenThemeStudio,
  isCompactFit = false,
  onEnterKioskFit,
  onOpenProjectorModal,
  onOpenUserManualPdf,
  onUnlockAdmin,
  onExitKiosk,
}) => {
  /* ── ÉTAT FERMÉ : simple liseré fin avec bouton hamburger ───────────── */
  if (!open) {
    return (
      <aside className="w-11 shrink-0 bg-slate-950/95 border-r border-slate-800 flex flex-col items-center py-2 z-30 select-none">
        <button
          type="button"
          onClick={onToggle}
          title="Afficher le menu de la borne (Ctrl+B / L3 manette)"
          className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
        >
          <Menu className="w-4 h-4" />
        </button>
      </aside>
    );
  }

  /* ── ÉTAT OUVERT : panneau complet, tous les anciens éléments ───────── */
  const viewModes: { mode: KioskSidebarViewMode; label: string; title: string; icon: React.ReactNode }[] = [
    { mode: 'showcase', label: 'Vitrine', title: 'Vue Vitrine / Héros 3D (Touche V)', icon: <Tv className="w-3.5 h-3.5 shrink-0" /> },
    { mode: 'grid', label: 'Grille', title: 'Vue Grille / Mur de Jaquettes (Touche V)', icon: <LayoutGrid className="w-3.5 h-3.5 shrink-0" /> },
    { mode: 'wheel', label: 'Coverflow', title: 'Vue Roue 3D Arcade / Coverflow (Touche V)', icon: <Layers className="w-3.5 h-3.5 shrink-0" /> },
    { mode: 'list', label: 'Liste', title: 'Vue Liste Détaillée / Split View (Touche V)', icon: <List className="w-3.5 h-3.5 shrink-0" /> },
  ];

  return (
    <aside className="w-60 shrink-0 bg-slate-950/95 border-r border-slate-800 shadow-[4px_0_25px_rgba(0,0,0,0.5)] flex flex-col z-30 select-none overflow-y-auto overflow-x-hidden">
      {/* Logo + bouton Réduire */}
      <div className="flex items-start justify-between gap-1 px-3 pt-3 pb-2">
        <div className="flex items-center space-x-2 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-retro-pink via-retro-purple to-retro-accent flex items-center justify-center shadow-neon animate-pulse shrink-0">
            <Flame className="w-5 h-5 text-white" />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-sm font-black tracking-wider bg-gradient-to-r from-retro-accent via-white to-retro-pink bg-clip-text text-transparent leading-none">
              RETROMAD
            </span>
            <span className="text-[8px] tracking-widest text-slate-400 uppercase font-semibold mt-0.5">
              Borne Arcade
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onToggle}
          title="Réduire le menu de la borne (Ctrl+B / L3 manette)"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>

      {/* Fil d'Ariane (même navigation que l'ancien en-tête) — absent en
          surcouche thème, où la navigation appartient au thème. */}
      {onBackToCompanies && (
      <div className="px-3 pb-2 flex flex-col gap-1 text-xs font-black">
        <button
          type="button"
          onClick={onBackToCompanies}
          className={`flex items-center space-x-1.5 transition text-left ${
            step === 'companies'
              ? 'text-retro-accent drop-shadow-[0_0_8px_#00f2fe]'
              : 'text-slate-400 hover:text-white cursor-pointer'
          }`}
        >
          <Landmark className="w-3.5 h-3.5 shrink-0" />
          <span>FIRMES</span>
        </button>
        {companyLabel && (
          <div className="flex items-center space-x-1.5 pl-4 min-w-0">
            <span className="text-slate-600 font-bold shrink-0">❯</span>
            <button
              type="button"
              onClick={onBreadcrumbCompany}
              disabled={!onBreadcrumbCompany}
              className={`flex items-center space-x-1 transition truncate ${
                step === 'consoles'
                  ? 'text-retro-accent drop-shadow-[0_0_8px_#00f2fe]'
                  : 'text-slate-400 hover:text-white cursor-pointer'
              }`}
            >
              <Gamepad2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{companyLabel}</span>
            </button>
          </div>
        )}
        {systemLabel && (
          <div className="flex items-center space-x-1.5 pl-4 min-w-0">
            <span className="text-slate-600 font-bold shrink-0">❯</span>
            <span className="text-retro-pink font-black drop-shadow-[0_0_8px_#ff007f] flex items-center space-x-1 truncate">
              <Tv className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{systemLabel}</span>
            </span>
          </div>
        )}
      </div>
      )}

      <div className="h-px bg-slate-800 mx-3" />

      {/* ── ACTIONS PRINCIPALES ── */}
      <nav className="flex flex-col gap-1.5 p-2.5">
        {onCoin && (
          <SidebarRow
            icon={<span className="shrink-0">🪙</span>}
            label="CRÉDITS: 99"
            title="Insérer une pièce / Insert Coin"
            onClick={onCoin}
            className="bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/30 font-mono"
          />
        )}

        {onRandom && (
          <SidebarRow
            icon={<Dices className="w-3.5 h-3.5 text-purple-400 shrink-0" />}
            label="Hasard"
            title="Choisir un jeu au hasard (Touche R ou Select manette)"
            onClick={onRandom}
            className="bg-purple-500/15 hover:bg-purple-500/25 text-purple-300 border-purple-500/30 hover:text-white"
          />
        )}

        {showFavorites && onToggleFavorites && (
          <SidebarRow
            icon={<Heart className={`w-3.5 h-3.5 shrink-0 ${favoritesOnly ? 'fill-current' : ''}`} />}
            label="Favoris"
            title="Afficher uniquement les favoris (Touche F)"
            onClick={onToggleFavorites}
            className={
              favoritesOnly
                ? 'bg-rose-500 text-white border-rose-400 shadow-neon-pink'
                : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:text-white'
            }
          />
        )}
      </nav>

      {/* ── SÉLECTEUR DE VUE DES JEUX (niveau jeux uniquement) ── */}
      {showViewModes && onSetGameViewMode && (
        <>
          <div className="px-3 pt-1 pb-1 text-[9px] font-black uppercase tracking-widest text-slate-500">
            Affichage des jeux
          </div>
          <div className="flex flex-col gap-1.5 px-2.5 pb-2.5">
            {viewModes.map(({ mode, label, title, icon }) => (
              <SidebarRow
                key={mode}
                icon={icon}
                label={label}
                title={title}
                onClick={() => onSetGameViewMode(mode)}
                className={
                  gameViewMode === mode
                    ? 'bg-retro-accent text-retro-900 shadow-neon font-black border-retro-accent'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/80 bg-slate-900/90 border-slate-700/80'
                }
              />
            ))}
          </div>
        </>
      )}

      <div className="h-px bg-slate-800 mx-3" />

      {/* ── WIDGETS & OUTILS (anciens boutons ronds de l'en-tête) ── */}
      <div className="flex flex-col gap-1.5 p-2.5">
        {onOpenJukebox && (
          <SidebarRow
            icon={<Disc3 className="w-3.5 h-3.5 shrink-0" />}
            label="Jukebox Chiptune"
            title="Jukebox Chiptune 8/16-Bit"
            onClick={onOpenJukebox}
            className="border-pink-500/40 bg-pink-950/40 text-pink-300 hover:bg-pink-900/60"
          />
        )}

        {onOpenAchievements && (
          <SidebarRow
            icon={<Trophy className="w-3.5 h-3.5 shrink-0" />}
            label="Succès Rétro"
            title="RetroAchievements & Succès"
            onClick={onOpenAchievements}
            className="border-amber-500/40 bg-amber-950/40 text-amber-300 hover:bg-amber-900/60"
          />
        )}

        {onOpenTournament && (
          <SidebarRow
            icon={<Swords className="w-3.5 h-3.5 shrink-0" />}
            label="Tournois Arcade"
            title="Tournois Arcade Multijoueur"
            onClick={onOpenTournament}
            className="border-orange-500/40 bg-orange-950/40 text-orange-300 hover:bg-orange-900/60"
          />
        )}

        {onOpenManuals && (
          <SidebarRow
            icon={<BookOpen className="w-3.5 h-3.5 shrink-0" />}
            label="Manuels & Notices"
            title="Manuels & Notices d'Époque"
            onClick={onOpenManuals}
            className="border-emerald-500/40 bg-emerald-950/40 text-emerald-300 hover:bg-emerald-900/60"
          />
        )}

        {onOpenShaderProfiles && (
          <SidebarRow
            icon={<Sliders className="w-3.5 h-3.5 shrink-0" />}
            label="Profils Shaders"
            title="Changer de profil Shader (Trinitron, DMG, 15kHz...)"
            onClick={onOpenShaderProfiles}
            className="border-cyan-500/40 bg-cyan-950/40 text-cyan-300 hover:bg-cyan-900/60"
          />
        )}

        {onOpenSpeedrun && (
          <SidebarRow
            icon={<Timer className="w-3.5 h-3.5 shrink-0" />}
            label="Speedrun"
            title="Chronomètre Speedrun Arcade"
            onClick={onOpenSpeedrun}
            className="border-amber-500/40 bg-amber-950/40 text-amber-300 hover:bg-amber-900/60"
          />
        )}

        {onToggleCrt && (
          <SidebarRow
            icon={<Tv className="w-3.5 h-3.5 shrink-0" />}
            label="Filtre CRT"
            title="Activer / Désactiver le filtre d'écran CRT Rétro (Touche C)"
            onClick={onToggleCrt}
            className={
              crtEnabled
                ? 'bg-retro-accent/20 border-retro-accent/60 text-retro-accent shadow-[0_0_10px_rgba(0,242,254,0.3)]'
                : 'bg-slate-800/80 text-slate-400 border-slate-700 hover:text-white'
            }
          />
        )}

        {onOpenThemeStudio && (
          <SidebarRow
            icon={<Palette className="w-3.5 h-3.5 shrink-0" />}
            label="Studio de Thèmes"
            title="Studio & Éditeur de Thème Personnalisé (Couleurs, Bezels, Shaders, JSON)"
            onClick={onOpenThemeStudio}
            className="border-purple-500/40 bg-purple-950/40 text-purple-300 hover:bg-purple-900/60"
          />
        )}

        {onEnterKioskFit && (
          <SidebarRow
            icon={<Maximize2 className="w-3.5 h-3.5 shrink-0" />}
            label="Mode Kiosque"
            title="Entrer en mode Kiosque (plein écran + affichage ajusté, verrouillage)"
            onClick={onEnterKioskFit}
            className={
              isCompactFit
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 shadow-[0_0_10px_rgba(16,185,129,0.3)]'
                : 'bg-slate-800/80 text-slate-400 border-slate-700 hover:text-white'
            }
          />
        )}

        {/* Boutons Retour (selon le niveau, comme dans l'ancien en-tête) */}
        {step === 'consoles' && onBackToCompanies && (
          <SidebarRow
            icon={<ArrowLeft className="w-3.5 h-3.5 shrink-0" />}
            label="Firmes"
            title="Retourner à la liste des firmes (Touche B / Échap)"
            onClick={onBackToCompanies}
            className="bg-slate-800/80 hover:bg-slate-700 text-slate-300 border-slate-700"
          />
        )}

        {step === 'games' && onBackToConsoles && (
          <SidebarRow
            icon={<ArrowLeft className="w-3.5 h-3.5 shrink-0" />}
            label="Consoles"
            title="Retourner aux consoles de cette firme (Touche B / Échap)"
            onClick={onBackToConsoles}
            className="bg-slate-800/80 hover:bg-slate-700 text-slate-300 border-slate-700"
          />
        )}
      </div>

      {/* ── BAS DE BARRE : Projecteur, Aide PDF, Administration ── */}
      <div className="mt-auto flex flex-col gap-1.5 p-2.5 pt-2 border-t border-slate-800">
        {onOpenProjectorModal && (
          <SidebarRow
            icon={<Projector className="w-3.5 h-3.5 text-cyan-400 animate-pulse shrink-0" />}
            label="Projecteur"
            title="Projeter le Kiosque sur un 2ème écran / Rétroprojecteur"
            onClick={onOpenProjectorModal}
            className="bg-cyan-950/80 hover:bg-cyan-900 text-cyan-300 border-cyan-500/40"
          />
        )}

        {onOpenUserManualPdf && (
          <SidebarRow
            icon={<BookOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
            label="Aide PDF"
            title="Manuel Utilisateur Illustré & Guide Complet (Exportable en PDF / Touche F1)"
            onClick={onOpenUserManualPdf}
            className="bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border-emerald-500/40"
            badge="F1"
          />
        )}

        <SidebarRow
          icon={<Settings className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
          label="Administration"
          title="Ouvrir le Centre d'Administration complet"
          onClick={onUnlockAdmin}
          className="bg-slate-800/80 hover:bg-cyan-500/20 text-slate-300 hover:text-cyan-300 border-slate-700 hover:border-cyan-500/50 shadow-lg"
        />

        {onExitKiosk && (
          <SidebarRow
            icon={<LogOut className="w-3.5 h-3.5 text-rose-400 shrink-0" />}
            label="Quitter la borne"
            title="Quitter le mode borne (code PIN requis)"
            onClick={onExitKiosk}
            className="bg-rose-950/80 hover:bg-rose-900 text-rose-300 border-rose-500/40"
          />
        )}
      </div>
    </aside>
  );
};
