//! Modèles de données fortement typés pour RetroMad (compatibles JSON camelCase avec le frontend React/TypeScript).

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyMilestone {
    pub year: i32,
    pub title: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyFigure {
    pub name: String,
    pub role: String,
    pub contribution: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyEra {
    pub era: String,
    pub period: String,
    pub title: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FranchiseHistory {
    pub name: String,
    pub year: i32,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyMuseumExhibition {
    pub tagline: String,
    pub curator_intro: String,
    #[serde(default)]
    pub eras: Vec<CompanyEra>,
    #[serde(default)]
    pub milestones: Vec<CompanyMilestone>,
    #[serde(default)]
    pub key_figures: Vec<CompanyFigure>,
    pub philosophy: String,
    pub cultural_impact: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub franchise_histories: Option<Vec<FranchiseHistory>>,
    #[serde(default)]
    pub anecdotes: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_consoles_sold_estimate: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub best_selling_console: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub best_selling_game: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub youtube_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Company {
    pub id: String,
    pub name: String,
    pub country: String,
    pub founded: i32,
    pub logo_text: String,
    pub accent_color: String,
    pub description: String,
    #[serde(default)]
    pub famous_franchises: Vec<String>,
    #[serde(default)]
    pub consoles: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub video_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub youtube_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub museum: Option<CompanyMuseumExhibition>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSpecs {
    pub cpu: String,
    pub gpu_or_audio: String,
    pub resolution: String,
    pub media: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub units_sold: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BiosRequirement {
    pub filename: String,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub md5: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub optional: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BiosDefinition {
    pub system_id: String,
    pub system_name: String,
    pub filename: String,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub md5: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub optional: Option<bool>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareHighlights {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cpu_architecture: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ram: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sound_chip: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub video_chip: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub colors: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub controllers: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseumExhibition {
    pub tagline: String,
    pub history: String,
    #[serde(default)]
    pub innovations: Vec<String>,
    #[serde(default)]
    pub anecdotes: Vec<String>,
    #[serde(default)]
    pub iconic_games: Vec<String>,
    #[serde(default)]
    pub hardware_highlights: HardwareHighlights,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rivalry: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub curator_note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub youtube_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct System {
    pub id: String,
    pub name: String,
    pub short_name: String,
    pub company_id: String,
    pub manufacturer: String,
    pub release_year: i32,
    pub generation: String,
    pub specs: SystemSpecs,
    #[serde(default)]
    pub extensions: Vec<String>,
    pub libretro_system_name: String,
    pub default_core_linux: String,
    pub default_core_windows: String,
    pub subfolder: String,
    pub icon: String,
    pub theme_color: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logo_url: Option<String>,
    #[serde(default)]
    pub bios_list: Vec<BiosRequirement>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub museum: Option<MuseumExhibition>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameMetadata {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub developer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub publisher: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub genres: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub players: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rating: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub synopsis: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub esrb_or_pegi: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub coop: Option<bool>,
    /// Type de contrôle principal (V3, types nommés du moteur de
    /// thèmes) — ScreenScraper ne le fournit pas : reste absent tant
    /// qu'aucune source ne l'alimente.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ctrl_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub number_buttons: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub joy_ways: Option<String>,
}

impl GameMetadata {
    pub fn merge_from(&mut self, other: &GameMetadata) {
        if other.release_date.is_some() {
            self.release_date.clone_from(&other.release_date);
        }
        if other.developer.is_some() {
            self.developer.clone_from(&other.developer);
        }
        if other.publisher.is_some() {
            self.publisher.clone_from(&other.publisher);
        }
        if other.genres.is_some() {
            self.genres.clone_from(&other.genres);
        }
        if other.players.is_some() {
            self.players.clone_from(&other.players);
        }
        if other.rating.is_some() {
            self.rating = other.rating;
        }
        if other.synopsis.is_some() {
            self.synopsis.clone_from(&other.synopsis);
        }
        if other.esrb_or_pegi.is_some() {
            self.esrb_or_pegi.clone_from(&other.esrb_or_pegi);
        }
        if other.coop.is_some() {
            self.coop = other.coop;
        }
        if other.ctrl_type.is_some() {
            self.ctrl_type.clone_from(&other.ctrl_type);
        }
        if other.number_buttons.is_some() {
            self.number_buttons.clone_from(&other.number_buttons);
        }
        if other.joy_ways.is_some() {
            self.joy_ways.clone_from(&other.joy_ways);
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameMedia {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub boxart2d: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub boxart3d: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub snap: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title_screen: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wheel: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub video: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manual: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fanart: Option<String>,
    /// Marquee du jeu (V3) — ScreenScraper, type `marquee`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub marquee: Option<String>,
}

impl GameMedia {
    pub fn merge_from(&mut self, other: &GameMedia) {
        if other.boxart2d.is_some() {
            self.boxart2d.clone_from(&other.boxart2d);
        }
        if other.boxart3d.is_some() {
            self.boxart3d.clone_from(&other.boxart3d);
        }
        if other.snap.is_some() {
            self.snap.clone_from(&other.snap);
        }
        if other.title_screen.is_some() {
            self.title_screen.clone_from(&other.title_screen);
        }
        if other.wheel.is_some() {
            self.wheel.clone_from(&other.wheel);
        }
        if other.video.is_some() {
            self.video.clone_from(&other.video);
        }
        if other.manual.is_some() {
            self.manual.clone_from(&other.manual);
        }
        if other.fanart.is_some() {
            self.fanart.clone_from(&other.fanart);
        }
        if other.marquee.is_some() {
            self.marquee.clone_from(&other.marquee);
        }
    }
}

/// Modèle de ROM conforme aux règles d'ingénierie RetroMad (titre nettoyé, région, CRC32/MD5, sessions de jeu).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Game {
    pub id: String,
    pub system_id: String,
    pub title: String,
    pub clean_title: String,
    pub path: String,
    pub filename: String,
    pub extension: String,
    pub size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub crc32: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub md5: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub region: Option<String>,
    #[serde(default)]
    pub favorite: bool,
    #[serde(default)]
    pub play_count: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_played: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub play_time_minutes: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scraped_at: Option<String>,
    #[serde(default)]
    pub metadata: GameMetadata,
    #[serde(default)]
    pub media: GameMedia,
}

/// Statut de conformité BIOS (Valide = found && md5_match == Some(true), Présent = found, Manquant = !found).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BiosStatus {
    pub system_id: String,
    pub system_name: String,
    pub filename: String,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expected_md5: Option<String>,
    pub found: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub actual_md5: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub md5_match: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    pub optional: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub roms_dir: String,
    pub bios_dir: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub emulators_dir: Option<String>,
    pub retroarch_path: String,
    pub retroarch_cores_dir: String,
    pub scraper_source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub screen_scraper_user: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub screen_scraper_password: Option<String>,
    pub sound_enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sound_volume: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bgm_enabled: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bgm_volume: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub crt_effect: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub crt_shader_profile: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kiosk_background_videos: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kiosk_neon_glows: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kiosk_animations: Option<bool>,
    pub ui_theme: String,
    pub kiosk_mode: bool,
    pub kiosk_pin: String,
    pub kiosk_fullscreen: bool,
    pub kiosk_only_favorites: bool,
    // Option « Mode demo (attract) » de la borne : eteinte par defaut.
    // Eteinte, aucun attract ne demarre jamais, quel que soit le
    // settings.conf du theme ; allumee, le delai du theme s'applique.
    // Les anciens reglages sans ce champ le lisent a false (defaut
    // serde, et fusion des reglages sur les defauts dans storage.rs).
    #[serde(default)]
    pub attract_enabled: bool,
    // L'ancien champ theme_engine_enabled a ete retire : la borne affiche
    // toujours le theme. Un reglage qui le contient encore est lu sans
    // erreur (champ inconnu ignore) et le perd a la sauvegarde.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub theme_engine_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kiosk_widgets: Option<HashMap<String, serde_json::Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kiosk_hidden_companies: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kiosk_hidden_systems: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kiosk_company_order: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kiosk_featured_games: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub system_launchers: Option<HashMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sidebar_collapsed: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmulatorProfile {
    pub id: String,
    pub name: String,
    pub category: String,
    pub executable_linux: String,
    pub executable_windows: String,
    pub args_template_linux: String,
    pub args_template_windows: String,
    #[serde(default)]
    pub supported_systems: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_detected: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detected_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionInfo {
    pub id: String,
    pub name: String,
    pub core_name: String,
    pub system_name: String,
    pub is_installed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_size: Option<u64>,
    #[serde(default)]
    pub extensions: Vec<String>,
    /// `false` quand aucun téléchargement officiel portable n'est proposé
    /// pour cette entrée (l'interface doit l'afficher honnêtement au lieu
    /// d'un bouton « Télécharger » qui échouerait).
    #[serde(default = "default_download_available")]
    pub download_available: bool,
}

fn default_download_available() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionProgress {
    pub total: usize,
    pub current: usize,
    pub current_item: String,
    pub percent: u32,
    pub status: String,
    pub message: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeCandidateExtra {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub year: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub developer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub publisher: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub genre: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeCandidate {
    pub title: String,
    pub clean_title: String,
    pub system_id: String,
    pub score: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub boxart_url: Option<String>,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub region: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extra: Option<ScrapeCandidateExtra>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgressPayload {
    pub count: usize,
    pub file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeProgressPayload {
    pub total: usize,
    pub current: usize,
    pub current_game_title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub system_id: Option<String>,
    pub found: usize,
    pub not_found: usize,
    pub skipped: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_boxart_url: Option<String>,
}

/// Bilan complet renvoyé par `scrape_all` : la liste des jeux mise à jour
/// ET les compteurs réels de la session (nouvelles jaquettes locales,
/// déjà en local, sans résultat), pour que l'interface affiche un bilan
/// honnête au lieu de recompter des présences d'URL.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeAllResult {
    pub games: Vec<Game>,
    /// Vrai si l'utilisateur a annulé : `games` contient alors les jeux
    /// déjà traités (mis à jour) suivis des jeux non traités (inchangés).
    pub cancelled: bool,
    pub found: usize,
    pub not_found: usize,
    pub skipped: usize,
    /// Nombre de jeux réellement traités (found + not_found + skipped).
    pub processed: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubUser {
    pub login: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubLabel {
    pub name: String,
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubIssue {
    pub id: u64,
    pub number: u64,
    pub title: String,
    pub state: String,
    pub html_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    pub user: GitHubUser,
    #[serde(default)]
    pub labels: Vec<GitHubLabel>,
    pub created_at: String,
    pub updated_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_pull_request: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubIssuesResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub issues: Option<Vec<GitHubIssue>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<u16>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Recording {
    pub id: String,
    pub name: String,
    pub path: String,
    pub url: String,
    pub size: u64,
    pub mime: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    pub created_at: String,
    #[serde(rename = "type")]
    pub recording_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumbnail_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenSource {
    pub id: String,
    pub name: String,
    pub display_id: String,
    #[serde(rename = "type")]
    pub source_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveRecordingResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveRecordingAsResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneGamepadStatus {
    pub running: bool,
    pub port: u16,
    pub url: String,
    pub pin: String,
    pub connected_clients: usize,
    pub qr_data_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneGamepadInputPayload {
    pub key: String,
    pub pressed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsbDriveInfo {
    pub path: String,
    pub label: String,
    pub roms_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsbImportResult {
    pub success: bool,
    pub imported: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub games: Option<Vec<Game>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchResult {
    pub success: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadRomResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_b64: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyVideoImportResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyMediaImportResult {
    pub ok: bool,
    pub added: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skipped: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyMediaItem {
    pub url: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyMediaList {
    pub photos: Vec<CompanyMediaItem>,
    pub videos: Vec<CompanyMediaItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RomsFoldersResult {
    pub created: usize,
    pub total: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallAllExtensionsResult {
    pub success: usize,
    pub failed: usize,
    pub total: usize,
}

/// Compteurs d'export des images du Musée pour un type d'artwork (V3).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseumExportTypeCount {
    pub media_type: String,
    pub copied: usize,
    /// Déjà présents et identiques (re-export sans doublon).
    pub skipped: usize,
    /// Source absente ou distante (URL) : rien à copier.
    pub missing: usize,
}

/// Compteurs d'export pour une collection (un système).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseumExportCollectionCount {
    pub collection: String,
    pub copied: usize,
    pub types: Vec<MuseumExportTypeCount>,
}

/// Rapport de la commande `export_museum_artwork` (V3).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseumExportReport {
    /// Racine de l'arborescence écrite (`public/collections` du projet).
    pub root: String,
    pub total_copied: usize,
    pub total_skipped: usize,
    pub total_missing: usize,
    pub collections: Vec<MuseumExportCollectionCount>,
}
