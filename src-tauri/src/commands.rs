//! Commandes IPC Tauri exposées au frontend React (`window.api`).
//! Couvre 100 % des fonctionnalités système de RetroMad en Rust natif.

use crate::bios_checker;
use crate::extensions;
use crate::launcher;
use crate::media_protocol::format_media_url;
use crate::models::*;
use crate::phone_gamepad::{ClientsCallback, InputCallback, PhoneGamepadManager};
use crate::scanner::{scan_and_merge_roms, scan_directory, RomsWatcherHandle};
use crate::scraper::ScraperService;
use crate::storage::StorageService;
use crate::usb;
use base64::Engine;
use chrono::{DateTime, Utc};
use regex::Regex;
use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State, WebviewWindow};

// Débounce pour les événements d'import de jeux
static LAST_GAMES_EMIT: Mutex<Option<(std::time::Instant, usize)>> = Mutex::new(None);

const GAMES_EMIT_DEBOUNCE_MS: u64 = 1000; // 1 seconde

/// Émet un événement de nouveau jeux importé avec débounce
pub(crate) fn emit_games_auto_imported_debounced(
    app: &AppHandle,
    new_count: usize,
) -> Result<(), String> {
    let mut last = LAST_GAMES_EMIT.lock().map_err(|e| e.to_string())?;

    let now = std::time::Instant::now();
    if let Some((last_time, last_count)) = *last {
        // Si moins d'une seconde s'est écoulée ET que le count est similaire, ne pas réémettre
        if now.duration_since(last_time).as_millis() < GAMES_EMIT_DEBOUNCE_MS as u128 {
            // Mise à jour du count si les nouveaux sont supérieurs
            if new_count > last_count {
                *last = Some((now, new_count));
                // On émet tout de même le nouveau count
                let _ = app.emit("games-auto-imported", new_count);
                return Ok(());
            }
            // Sinon, ignorer
            return Ok(());
        }
    }

    // Émission normale
    *last = Some((now, new_count));
    let _ = app.emit("games-auto-imported", new_count);
    Ok(())
}

pub struct AppState {
    pub storage: Arc<StorageService>,
    pub scraper: Arc<ScraperService>,
    pub phone_gamepad: Arc<PhoneGamepadManager>,
    pub roms_watcher: Mutex<RomsWatcherHandle>,
    pub preferred_capture_source_id: Mutex<Option<String>>,
    /// Demande d'annulation du scraping global en cours (bouton Annuler
    /// de la modale de progression). Remis à faux au départ de chaque lot.
    pub scrape_cancel: Arc<AtomicBool>,
}

impl AppState {
    pub fn refresh_roms_watcher(&self, app: &AppHandle) {
        let settings = self.storage.get_settings();
        let roms_dir = PathBuf::from(&settings.roms_dir);
        let storage_ref = Arc::clone(&self.storage);
        let app_handle = app.clone();

        let new_handle = RomsWatcherHandle::start(roms_dir, move || {
            let s = storage_ref.get_settings();
            let dir = Path::new(&s.roms_dir);
            if !dir.exists() {
                return;
            }
            let existing = storage_ref.get_games();
            let existing_paths: HashSet<String> = existing.into_iter().map(|g| g.path).collect();
            let scanned = scan_directory(dir, |_, _| {});
            let new_count = scanned
                .iter()
                .filter(|g| !existing_paths.contains(&g.path))
                .count();
            if new_count > 0 {
                println!(
                    "[RetroMad Watcher] {} nouvelle(s) ROM(s) détectée(s) et importée(s).",
                    new_count
                );
                let _ = scan_and_merge_roms(&storage_ref, |_, _| {});
                // Utilisation du débounce pour éviter les émissions multiples
                let _ = emit_games_auto_imported_debounced(&app_handle, new_count);
            }
        });

        if let Ok(mut guard) = self.roms_watcher.lock() {
            *guard = new_handle;
        }
    }
}

// ─── Paramètres & Dialogues Système ─────────────────────────────────────

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    Ok(state.storage.get_settings())
}

#[tauri::command]
pub async fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: serde_json::Value,
) -> Result<AppSettings, String> {
    let roms_dir_changed = settings.get("romsDir").is_some();
    let updated = state.storage.save_settings_patch(settings);
    if roms_dir_changed {
        state.refresh_roms_watcher(&app);
    }
    Ok(updated)
}

#[tauri::command]
pub async fn select_directory(
    app: AppHandle,
    _state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Sélectionner un répertoire RetroMad")
        .pick_folder()
        .await;
    let picked_path = picked.map(|h| h.path().to_string_lossy().to_string());

    // Validation : chemin absolu, existant et dossier.
    // Pas de confinement a public/ : ce selecteur sert a designer les dossiers
    // ROMs et BIOS, que l'utilisateur peut placer sur n'importe quel disque
    // (cle USB, disque externe...) - voir AdminHubModal / SettingsModal.
    if let Some(path) = &picked_path {
        let path = Path::new(path);
        if !path.is_absolute() || !path.is_dir() {
            show_error_app(&app, "Dossier invalide (chemin absolu et existant requis)");
            return Ok(None);
        }
    }

    Ok(picked_path)
}

fn show_error_app(app: &AppHandle, message: &str) {
    let _ = app.emit("show-notification", serde_json::json!({
        "message": message,
        "type": "error"
    }));
}

#[tauri::command]
pub async fn open_bios_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    system_id: String,
) -> Result<bool, String> {
    if system_id.is_empty()
        || !system_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Ok(false);
    }
    let settings = state.storage.get_settings();
    let bios_root = if settings.bios_dir.trim().is_empty() {
        state.storage.project_root.join("public").join("bios")
    } else {
        let p = PathBuf::from(settings.bios_dir.trim());
        if p.is_absolute() {
            p
        } else {
            state.storage.project_root.join(p)
        }
    };
    let target = bios_root.join(&system_id);

    // Securite : la cible doit rester dans la racine BIOS resolue
    // (dossier par defaut public/bios, ou biosDir personnalise des reglages).
    if !target.starts_with(&bios_root) {
        show_error_app(&app, "Chemin BIOS hors zone autorisée");
        return Ok(false);
    }

    if fs::create_dir_all(&target).is_err() {
        return Ok(false);
    }
    Ok(open::that(&target).is_ok())
}

#[tauri::command]
pub async fn open_external(url: String) -> Result<bool, String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Ok(false);
    }
    Ok(open::that(trimmed).is_ok())
}

// ─── Vidéos MP4 locales & Médiathèque d'archives par firme ──────────────

const COMPANY_VIDEO_EXTS: &[&str] = &[".mp4", ".webm", ".ogv", ".mov", ".m4v"];
const GALLERY_IMAGE_EXTS: &[&str] = &[".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"];

// Helper interne synchrone (non expose comme commande Tauri : aucun appelant
// ne l'attend, et une commande async prenant une reference doit retourner Result).
pub fn sanitize_company_id(id: &str) -> Option<&str> {
    if !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        Some(id)
    } else {
        None
    }
}

#[tauri::command]
pub async fn sanitize_and_validate_company_id(
    id: String,
) -> Result<String, String> {
    match sanitize_company_id(&id) {
        Some(valid_id) => Ok(valid_id.to_string()),
        None => Err(format!(
            "Identifiant de firme invalide : '{}' (max 64 chars, alphanum + _ -)",
            id
        )),
    }
}

fn lower_dot_ext(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|s| format!(".{}", s.to_ascii_lowercase()))
        .unwrap_or_default()
}

#[tauri::command]
pub async fn select_video_file(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Choisir une vidéo locale pour la firme")
        .add_filter(
            "Vidéos (MP4, WebM, OGV, MOV)",
            &["mp4", "webm", "ogv", "mov", "m4v"],
        )
        .pick_file()
        .await;
    let picked_path = picked.map(|h| h.path().to_string_lossy().to_string());

    // Validation : chemin absolu et dans dir autorisée
    if let Some(path) = &picked_path {
        let path = Path::new(path);
        if !path.is_absolute() {
            return Err("Chemin de fichier invalide".into());
        }
        // Accepter n'importe quel chemin absolu (séléction utilisateur)
        // La validation supplémentaire se fait au moment de l'import
    }

    Ok(picked_path)
}

#[tauri::command]
pub async fn select_media_files(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Choisir des photos et/ou vidéos pour la médiathèque")
        .add_filter(
            "Photos & vidéos",
            &[
                "png", "jpg", "jpeg", "webp", "gif", "avif", "mp4", "webm", "ogv", "mov", "m4v",
            ],
        )
        .pick_files()
        .await;
    let picked_paths = picked
        .unwrap_or_default()
        .into_iter()
        .map(|h| h.path().to_string_lossy().to_string())
        .collect();

    // Validation basique : tous les chemins doivent être absolus
    for path in &picked_paths {
        let p = Path::new(path);
        if !p.is_absolute() {
            return Err(format!("Chemin invalide : {}", path));
        }
    }

    Ok(picked_paths)
}

#[tauri::command]
pub async fn import_company_video(
    state: State<'_, AppState>,
    company_id: String,
    source_path: String,
) -> Result<CompanyVideoImportResult, String> {
    let Some(safe_id) = sanitize_company_id(&company_id) else {
        return Ok(CompanyVideoImportResult {
            ok: false,
            url: None,
            path: None,
            error: Some("Identifiant de firme invalide.".to_string()),
        });
    };
    let src = Path::new(&source_path);
    let ext = lower_dot_ext(src);
    if !COMPANY_VIDEO_EXTS.contains(&ext.as_str()) {
        return Ok(CompanyVideoImportResult {
            ok: false,
            url: None,
            path: None,
            error: Some(format!(
                "Format non supporté ({}). Utilisez MP4, WebM, OGV, MOV ou M4V.",
                ext
            )),
        });
    }
    if !src.is_file() {
        return Ok(CompanyVideoImportResult {
            ok: false,
            url: None,
            path: None,
            error: Some("Fichier introuvable.".to_string()),
        });
    }

    let dir = state.storage.media_dir.join("company-videos");
    let _ = fs::create_dir_all(&dir);
    let prefix = format!("{}.", safe_id);
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            if entry
                .file_name()
                .to_string_lossy()
                .starts_with(prefix.as_str())
            {
                let _ = fs::remove_file(entry.path());
            }
        }
    }

    let dest_filename = format!("{}{}", safe_id, ext);
    let dest = dir.join(&dest_filename);
    if let Err(e) = fs::copy(src, &dest) {
        return Ok(CompanyVideoImportResult {
            ok: false,
            url: None,
            path: None,
            error: Some(format!("Import impossible : {}", e)),
        });
    }

    let url = format_media_url(&format!("media/company-videos/{}", dest_filename));
    Ok(CompanyVideoImportResult {
        ok: true,
        url: Some(url),
        path: Some(dest.to_string_lossy().to_string()),
        error: None,
    })
}

#[tauri::command]
pub async fn get_company_video(
    state: State<'_, AppState>,
    company_id: String,
) -> Result<Option<String>, String> {
    let Some(safe_id) = sanitize_company_id(&company_id) else {
        return Ok(None);
    };
    let dir = state.storage.media_dir.join("company-videos");
    let prefix = format!("{}.", safe_id);
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let fname = entry.file_name().to_string_lossy().to_string();
            let ext = lower_dot_ext(&entry.path());
            if fname.starts_with(&prefix) && COMPANY_VIDEO_EXTS.contains(&ext.as_str()) {
                return Ok(Some(format_media_url(&format!(
                    "media/company-videos/{}",
                    fname
                ))));
            }
        }
    }
    Ok(None)
}

#[tauri::command]
pub async fn remove_company_video(
    state: State<'_, AppState>,
    company_id: String,
) -> Result<bool, String> {
    let Some(safe_id) = sanitize_company_id(&company_id) else {
        return Ok(false);
    };
    let dir = state.storage.media_dir.join("company-videos");
    let prefix = format!("{}.", safe_id);
    let mut removed = false;
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            if entry.file_name().to_string_lossy().starts_with(&prefix)
                && fs::remove_file(entry.path()).is_ok()
            {
                removed = true;
            }
        }
    }
    Ok(removed)
}

#[tauri::command]
pub async fn import_company_media(
    state: State<'_, AppState>,
    company_id: String,
    source_paths: Vec<String>,
) -> Result<CompanyMediaImportResult, String> {
    let Some(safe_id) = sanitize_company_id(&company_id) else {
        return Ok(CompanyMediaImportResult {
            ok: false,
            added: 0,
            skipped: None,
            error: Some("Identifiant de firme invalide.".to_string()),
        });
    };
    if source_paths.is_empty() {
        return Ok(CompanyMediaImportResult {
            ok: false,
            added: 0,
            skipped: None,
            error: Some("Aucun fichier sélectionné.".to_string()),
        });
    }

    let dir = state
        .storage
        .media_dir
        .join("company-gallery")
        .join(safe_id);
    let _ = fs::create_dir_all(&dir);

    let now_ms = Utc::now().timestamp_millis();
    let mut added = 0usize;
    let mut skipped = 0usize;

    for src_str in &source_paths {
        let src = Path::new(src_str);
        let ext = lower_dot_ext(src);
        let is_img = GALLERY_IMAGE_EXTS.contains(&ext.as_str());
        let is_vid = COMPANY_VIDEO_EXTS.contains(&ext.as_str());
        if (!is_img && !is_vid) || !src.is_file() {
            skipped += 1;
            continue;
        }
        let prefix = if is_img { "p" } else { "v" };
        let dest_name = format!("{}_{}_{}{}", prefix, now_ms, added, ext);
        if fs::copy(src, dir.join(dest_name)).is_ok() {
            added += 1;
        } else {
            skipped += 1;
        }
    }

    Ok(CompanyMediaImportResult {
        ok: added > 0,
        added,
        skipped: Some(skipped),
        error: if added == 0 {
            Some("Aucun fichier valide (formats photo ou vidéo attendus).".to_string())
        } else {
            None
        },
    })
}

#[tauri::command]
pub async fn list_company_media(
    state: State<'_, AppState>,
    company_id: String,
) -> Result<CompanyMediaList, String> {
    let Some(safe_id) = sanitize_company_id(&company_id) else {
        return Ok(CompanyMediaList {
            photos: Vec::new(),
            videos: Vec::new(),
        });
    };
    let dir = state
        .storage
        .media_dir
        .join("company-gallery")
        .join(safe_id);
    let mut photos = Vec::new();
    let mut videos = Vec::new();

    if let Ok(entries) = fs::read_dir(&dir) {
        let mut files: Vec<_> = entries.flatten().collect();
        files.sort_by_key(|e| e.file_name());
        for entry in files {
            let fname = entry.file_name().to_string_lossy().to_string();
            let ext = lower_dot_ext(&entry.path());
            let url = format_media_url(&format!("media/company-gallery/{}/{}", safe_id, fname));
            if GALLERY_IMAGE_EXTS.contains(&ext.as_str()) {
                photos.push(CompanyMediaItem { url, name: fname });
            } else if COMPANY_VIDEO_EXTS.contains(&ext.as_str()) {
                videos.push(CompanyMediaItem { url, name: fname });
            }
        }
    }

    Ok(CompanyMediaList { photos, videos })
}

#[tauri::command]
pub async fn remove_company_media(
    state: State<'_, AppState>,
    company_id: String,
    file_name: String,
) -> Result<bool, String> {
    let Some(safe_id) = sanitize_company_id(&company_id) else {
        return Ok(false);
    };
    if file_name.is_empty()
        || file_name.contains("..")
        || !file_name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return Ok(false);
    }
    let target = state
        .storage
        .media_dir
        .join("company-gallery")
        .join(safe_id)
        .join(&file_name);
    Ok(target.is_file() && fs::remove_file(target).is_ok())
}

// ─── Données Patrimoniales & Gestion des ROMs ───────────────────────────

#[tauri::command]
pub async fn get_systems(state: State<'_, AppState>) -> Result<Vec<System>, String> {
    Ok(state.storage.get_systems())
}

#[tauri::command]
pub async fn save_systems(
    state: State<'_, AppState>,
    systems: Vec<System>,
) -> Result<Vec<System>, String> {
    Ok(state.storage.save_systems(&systems))
}

#[tauri::command]
pub async fn get_companies(state: State<'_, AppState>) -> Result<Vec<Company>, String> {
    Ok(state.storage.get_companies())
}

#[tauri::command]
pub async fn save_companies(
    state: State<'_, AppState>,
    companies: Vec<Company>,
) -> Result<Vec<Company>, String> {
    Ok(state.storage.save_companies(&companies))
}

#[tauri::command]
pub async fn get_games(state: State<'_, AppState>) -> Result<Vec<Game>, String> {
    let storage = Arc::clone(&state.storage);
    tokio::task::spawn_blocking(move || {
        let settings = storage.get_settings();
        let roms_path = Path::new(&settings.roms_dir);
        if !settings.roms_dir.is_empty() && roms_path.exists() {
            let existing = storage.get_games();
            let existing_paths: HashSet<String> =
                existing.iter().map(|g| g.path.clone()).collect();
            let scanned = scan_directory(roms_path, |_, _| {});
            let has_new = scanned.iter().any(|g| !existing_paths.contains(&g.path));
            if has_new || (existing.is_empty() && !scanned.is_empty()) {
                return scan_and_merge_roms(&storage, |_, _| {});
            }
            return existing;
        }
        storage.get_games()
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_games(state: State<'_, AppState>, games: Vec<Game>) -> Result<bool, String> {
    state.storage.save_games(&games);
    Ok(true)
}

#[tauri::command]
pub async fn toggle_favorite(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<bool, String> {
    let mut games = state.storage.get_games();
    if let Some(game) = games.iter_mut().find(|g| g.id == game_id) {
        game.favorite = !game.favorite;
        let new_fav = game.favorite;
        state.storage.save_games(&games);
        return Ok(new_fav);
    }
    Ok(false)
}

#[tauri::command]
pub async fn scan_roms(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<Game>, String> {
    let storage = Arc::clone(&state.storage);
    tokio::task::spawn_blocking(move || {
        scan_and_merge_roms(&storage, |count, file| {
            let _ = app.emit(
                "scan-progress",
                ScanProgressPayload {
                    count,
                    file: file.to_string(),
                },
            );
        })
    })
    .await
    .map_err(|e| e.to_string())
}

// ─── Scraping Asynchrone ────────────────────────────────────────────────

#[tauri::command]
pub async fn scrape_game(state: State<'_, AppState>, game: Game) -> Result<Game, String> {
    let settings = state.storage.get_settings();
    let updated = state
        .scraper
        .scrape_game(&state.storage, game, &settings)
        .await;
    let mut games = state.storage.get_games();
    if let Some(slot) = games.iter_mut().find(|g| g.id == updated.id) {
        *slot = updated.clone();
        state.storage.save_games(&games);
    }
    Ok(updated)
}

#[tauri::command]
pub async fn search_scrape_candidates(
    state: State<'_, AppState>,
    game: Game,
    query: Option<String>,
) -> Result<Vec<ScrapeCandidate>, String> {
    let settings = state.storage.get_settings();
    Ok(state
        .scraper
        .search_candidates(&state.storage, &game, query.as_deref(), &settings)
        .await)
}

#[tauri::command]
pub async fn scrape_game_with_title(
    state: State<'_, AppState>,
    game: Game,
    chosen_title: String,
) -> Result<Game, String> {
    let settings = state.storage.get_settings();
    let updated = state
        .scraper
        .scrape_game_with_title(&state.storage, game, &chosen_title, &settings)
        .await;
    let mut games = state.storage.get_games();
    if let Some(slot) = games.iter_mut().find(|g| g.id == updated.id) {
        *slot = updated.clone();
        state.storage.save_games(&games);
    }
    Ok(updated)
}

/// Annulation du scraping global en cours : positionne le drapeau que la
/// boucle de `scrape_all` consulte entre chaque jeu. Le lot s'arrête
/// proprement, sauvegarde ce qui a déjà été récupéré et renvoie un bilan
/// partiel marqué `cancelled`.
#[tauri::command]
pub fn cancel_scrape_all(state: State<'_, AppState>) -> Result<(), String> {
    state.scrape_cancel.store(true, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub async fn scrape_all(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ScrapeAllResult, String> {
    state.scrape_cancel.store(false, Ordering::SeqCst);
    let games = state.storage.get_games();
    let settings = state.storage.get_settings();
    let total = games.len();
    let mut updated_games = Vec::with_capacity(total);
    let mut found = 0usize;
    let mut not_found = 0usize;
    let mut skipped = 0usize;
    let mut cancelled = false;

    let mut iter = games.into_iter().enumerate();
    while let Some((idx, game)) = iter.next() {
        // Annulation demandée par l'utilisateur : on garde le jeu courant
        // et tous les suivants tels quels, le bilan sera partiel.
        if state.scrape_cancel.load(Ordering::SeqCst) {
            cancelled = true;
            updated_games.push(game);
            updated_games.extend(iter.map(|(_, g)| g));
            break;
        }

        let _ = app.emit(
            "scrape-progress",
            ScrapeProgressPayload {
                total,
                current: idx + 1,
                current_game_title: game.clean_title.clone(),
                system_id: Some(game.system_id.clone()),
                found,
                not_found,
                skipped,
                current_boxart_url: None,
            },
        );

        let local_boxart = state
            .storage
            .media_dir
            .join("boxarts")
            .join(format!("{}.png", game.id));

        // Reprise polie : un jeu qui possède DÉJÀ sa jaquette en fichier
        // local n'a pas besoin d'un nouveau passage réseau — il est compté
        // « déjà en local » et le lot passe au suivant. (Le scraping
        // unitaire reste disponible pour forcer un passage complet.)
        if local_boxart.is_file() {
            skipped += 1;
            let current_boxart_url = game
                .media
                .boxart2d
                .clone()
                .or_else(|| Some(format!("media/boxarts/{}.png", game.id)));
            let _ = app.emit(
                "scrape-progress",
                ScrapeProgressPayload {
                    total,
                    current: idx + 1,
                    current_game_title: game.clean_title.clone(),
                    system_id: Some(game.system_id.clone()),
                    found,
                    not_found,
                    skipped,
                    current_boxart_url,
                },
            );
            updated_games.push(game);
            continue;
        }

        let updated = state
            .scraper
            .scrape_game(&state.storage, game, &settings)
            .await;

        let has_local_now = local_boxart.is_file();
        // Une référence non distante (chemin local) vaut jaquette locale,
        // même si le fichier n'est pas le nom canonique <id>.png.
        let is_local_ref = updated
            .media
            .boxart2d
            .as_deref()
            .map(|v| !v.starts_with("http://") && !v.starts_with("https://"))
            .unwrap_or(false);
        let current_boxart_url = if has_local_now || is_local_ref {
            found += 1;
            updated
                .media
                .boxart2d
                .clone()
                .or_else(|| Some(format!("media/boxarts/{}.png", updated.id)))
        } else {
            // Pas de jaquette LOCALE au bout du passage : sans résultat
            // pour ce lot. L'ancien code comptait « déjà en local » les
            // jeux dont l'URL devinée (morte) venait d'être élaguée —
            // bilan gonflé, corrigé le 2026-12-29 : le compteur « déjà
            // en local » est réservé au chemin rapide ci-dessus.
            not_found += 1;
            None
        };

        let _ = app.emit(
            "scrape-progress",
            ScrapeProgressPayload {
                total,
                current: idx + 1,
                current_game_title: updated.clean_title.clone(),
                system_id: Some(updated.system_id.clone()),
                found,
                not_found,
                skipped,
                current_boxart_url,
            },
        );

        updated_games.push(updated);

        // Rythme raisonnable envers les sources (Libretro) : courte pause
        // entre deux jeux réellement scrapés via le réseau.
        tokio::time::sleep(Duration::from_millis(200)).await;
    }

    state.storage.save_games(&updated_games);
    Ok(ScrapeAllResult {
        games: updated_games,
        cancelled,
        found,
        not_found,
        skipped,
        processed: found + not_found + skipped,
    })
}

// ─── BIOS, Émulateurs & Lancement ───────────────────────────────────────

#[tauri::command]
pub async fn check_bios(state: State<'_, AppState>) -> Result<Vec<BiosStatus>, String> {
    let settings = state.storage.get_settings();
    let bios_dir = PathBuf::from(settings.bios_dir);
    tokio::task::spawn_blocking(move || bios_checker::check_bios_directory(&bios_dir))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn launch_game(
    state: State<'_, AppState>,
    game: Game,
    emulator_id: Option<String>,
) -> Result<LaunchResult, String> {
    let storage = Arc::clone(&state.storage);
    tokio::task::spawn_blocking(move || launcher::launch_game(storage, game, emulator_id))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn read_rom_file(
    state: State<'_, AppState>,
    rom_path: String,
) -> Result<ReadRomResult, String> {
    if rom_path.is_empty() || rom_path.contains("..") {
        return Ok(ReadRomResult {
            ok: false,
            data_b64: None,
            error: Some("Chemin invalide".to_string()),
        });
    }

    let settings = state.storage.get_settings();
    let mut allowed_roots = vec![state.storage.project_root.join("public").join("roms")];
    if !settings.roms_dir.trim().is_empty() {
        allowed_roots.push(PathBuf::from(&settings.roms_dir));
    }

    let candidate = PathBuf::from(&rom_path);
    if candidate.is_file() {
        if let Ok(canon_cand) = fs::canonicalize(&candidate) {
            let allowed = allowed_roots.iter().any(|r| {
                fs::canonicalize(r)
                    .map(|cr| canon_cand.starts_with(&cr))
                    .unwrap_or(false)
            });
            if allowed {
                if let Ok(bytes) = fs::read(&canon_cand) {
                    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
                    return Ok(ReadRomResult {
                        ok: true,
                        data_b64: Some(b64),
                        error: None,
                    });
                }
            }
        }
    }

    // Recherche par nom de fichier dans les racines autorisées
    let Some(basename) = Path::new(&rom_path).file_name() else {
        return Ok(ReadRomResult {
            ok: false,
            data_b64: None,
            error: Some("Nom de fichier ROM introuvable".to_string()),
        });
    };

    for root in &allowed_roots {
        if !root.exists() {
            continue;
        }
        for entry in walkdir::WalkDir::new(root)
            .follow_links(false)
            .into_iter()
            .filter_map(|e| e.ok())
        {
            if entry.file_type().is_file() && entry.file_name() == basename {
                if let Ok(bytes) = fs::read(entry.path()) {
                    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
                    return Ok(ReadRomResult {
                        ok: true,
                        data_b64: Some(b64),
                        error: None,
                    });
                }
            }
        }
    }

    Ok(ReadRomResult {
        ok: false,
        data_b64: None,
        error: Some(format!("ROM introuvable : {}", basename.to_string_lossy())),
    })
}

#[tauri::command]
pub async fn get_emulators(state: State<'_, AppState>) -> Result<Vec<EmulatorProfile>, String> {
    Ok(state.storage.get_emulators())
}

#[tauri::command]
pub async fn save_emulators(
    state: State<'_, AppState>,
    emulators: Vec<EmulatorProfile>,
) -> Result<Vec<EmulatorProfile>, String> {
    Ok(state.storage.save_emulators(&emulators))
}

#[tauri::command]
pub async fn detect_emulators(state: State<'_, AppState>) -> Result<Vec<EmulatorProfile>, String> {
    let storage = Arc::clone(&state.storage);
    tokio::task::spawn_blocking(move || {
        let settings = storage.get_settings();
        launcher::detect_installed_emulators(&storage, &settings)
    })
    .await
    .map_err(|e| e.to_string())
}

// ─── Extensions & Cœurs Libretro ────────────────────────────────────────

#[tauri::command]
pub async fn list_extensions(state: State<'_, AppState>) -> Result<Vec<ExtensionInfo>, String> {
    let storage = Arc::clone(&state.storage);
    tokio::task::spawn_blocking(move || extensions::list_extensions(&storage))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn install_all_extensions(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<InstallAllExtensionsResult, String> {
    Ok(extensions::install_all_extensions(
        &state.storage,
        &state.scraper.client,
        |progress| {
            let _ = app.emit("extension-progress", progress);
        },
    )
    .await)
}

#[tauri::command]
pub async fn install_extension(
    state: State<'_, AppState>,
    core_name: String,
) -> Result<bool, String> {
    Ok(extensions::install_extension(&state.storage, &state.scraper.client, &core_name).await)
}

#[tauri::command]
pub async fn create_roms_folders(
    state: State<'_, AppState>,
) -> Result<RomsFoldersResult, String> {
    let storage = Arc::clone(&state.storage);
    tokio::task::spawn_blocking(move || extensions::create_roms_folder_structure(&storage))
        .await
        .map_err(|e| e.to_string())
}

// ─── Fenêtrage & Mode Kiosk ─────────────────────────────────────────────

#[tauri::command]
pub async fn set_kiosk_mode(window: WebviewWindow, enabled: bool) -> Result<bool, String> {
    let _ = window.set_fullscreen(enabled);
    Ok(true)
}

#[tauri::command]
pub async fn window_minimize(window: WebviewWindow) -> Result<(), String> {
    let _ = window.minimize();
    Ok(())
}

#[tauri::command]
pub async fn window_maximize(window: WebviewWindow) -> Result<(), String> {
    if window.is_maximized().unwrap_or(false) {
        let _ = window.unmaximize();
    } else {
        let _ = window.maximize();
    }
    Ok(())
}

#[tauri::command]
pub async fn window_close(window: WebviewWindow) -> Result<(), String> {
    let _ = window.close();
    Ok(())
}

// ─── Plug & Play Clé USB ────────────────────────────────────────────────

#[tauri::command]
pub async fn detect_usb_drives() -> Result<Vec<UsbDriveInfo>, String> {
    tokio::task::spawn_blocking(usb::detect_usb_drives)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn import_from_usb(
    state: State<'_, AppState>,
    usb_path: String,
) -> Result<UsbImportResult, String> {
    let storage = Arc::clone(&state.storage);
    tokio::task::spawn_blocking(move || usb::import_from_usb(&storage, &usb_path))
        .await
        .map_err(|e| e.to_string())
}

// ─── Manette Smartphone (GSM / Wi-Fi Local) ─────────────────────────────

#[tauri::command]
pub async fn phone_gamepad_start(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<PhoneGamepadStatus, String> {
    let app_in = app.clone();
    let app_cl = app;
    let on_input: InputCallback = Arc::new(move |payload| {
        let _ = app_in.emit("phone-gamepad-input", payload);
    });
    let on_clients: ClientsCallback = Arc::new(move |count| {
        let _ = app_cl.emit("phone-gamepad-clients", count);
    });
    state.phone_gamepad.start(on_input, on_clients).await
}

#[tauri::command]
pub async fn phone_gamepad_stop(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<PhoneGamepadStatus, String> {
    let app_in = app.clone();
    let app_cl = app;
    let on_input: InputCallback = Arc::new(move |payload| {
        let _ = app_in.emit("phone-gamepad-input", payload);
    });
    let on_clients: ClientsCallback = Arc::new(move |count| {
        let _ = app_cl.emit("phone-gamepad-clients", count);
    });
    Ok(state.phone_gamepad.stop(on_input, on_clients).await)
}

#[tauri::command]
pub async fn phone_gamepad_status(
    state: State<'_, AppState>,
) -> Result<PhoneGamepadStatus, String> {
    Ok(state.phone_gamepad.get_status())
}

// ─── Suivi des Issues GitHub (Bug Tracker) ──────────────────────────────

#[tauri::command]
pub async fn fetch_github_issues(
    state: State<'_, AppState>,
    repo: String,
    issue_state: Option<String>,
) -> Result<GitHubIssuesResponse, String> {
    if repo.trim().is_empty() || !repo.contains('/') {
        return Ok(GitHubIssuesResponse {
            ok: false,
            issues: None,
            error: Some("Repo invalide".to_string()),
            status: None,
        });
    }
    let st = issue_state.unwrap_or_else(|| "all".to_string());
    let url = format!(
        "https://api.github.com/repos/{}/issues?state={}&per_page=50",
        repo, st
    );

    let resp = match state
        .scraper
        .client
        .get(&url)
        .header("Accept", "application/vnd.github+json")
        .header("User-Agent", "RetroMad-Desktop")
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            return Ok(GitHubIssuesResponse {
                ok: false,
                issues: None,
                error: Some(e.to_string()),
                status: None,
            });
        }
    };

    let code = resp.status().as_u16();
    if code != 200 {
        return Ok(GitHubIssuesResponse {
            ok: false,
            issues: None,
            error: Some(format!("GitHub API erreur {}", code)),
            status: Some(code),
        });
    }

    let Ok(raw_items) = resp.json::<Vec<serde_json::Value>>().await else {
        return Ok(GitHubIssuesResponse {
            ok: false,
            issues: None,
            error: Some("Réponse JSON GitHub illisible".to_string()),
            status: Some(code),
        });
    };

    let issues: Vec<GitHubIssue> = raw_items
        .into_iter()
        .filter_map(|item| {
            Some(GitHubIssue {
                id: item.get("id")?.as_u64()?,
                number: item.get("number")?.as_u64()?,
                title: item.get("title")?.as_str()?.to_string(),
                state: item
                    .get("state")
                    .and_then(|v| v.as_str())
                    .unwrap_or("open")
                    .to_string(),
                html_url: item
                    .get("html_url")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                body: item.get("body").and_then(|v| v.as_str()).map(str::to_string),
                user: GitHubUser {
                    login: item
                        .pointer("/user/login")
                        .and_then(|v| v.as_str())
                        .unwrap_or("utilisateur")
                        .to_string(),
                    avatar_url: item
                        .pointer("/user/avatar_url")
                        .and_then(|v| v.as_str())
                        .map(str::to_string),
                },
                labels: item
                    .get("labels")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|l| {
                                Some(GitHubLabel {
                                    name: l.get("name")?.as_str()?.to_string(),
                                    color: l
                                        .get("color")
                                        .and_then(|c| c.as_str())
                                        .unwrap_or("888888")
                                        .to_string(),
                                })
                            })
                            .collect()
                    })
                    .unwrap_or_default(),
                created_at: item
                    .get("created_at")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                updated_at: item
                    .get("updated_at")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                is_pull_request: Some(item.get("pull_request").is_some()),
            })
        })
        .collect();

    Ok(GitHubIssuesResponse {
        ok: true,
        issues: Some(issues),
        error: None,
        status: Some(200),
    })
}

// ─── Enregistrements Audio / Vidéo (Captures AV) ────────────────────────

fn is_valid_recording_filename(filename: &str) -> bool {
    static RE_REC: OnceLock<Regex> = OnceLock::new();
    let re = RE_REC
        .get_or_init(|| Regex::new(r"(?i)^[a-zA-Z0-9_][a-zA-Z0-9_ .-]{0,126}\.(webm|mp4|ogg|mp3|wav|m4a)$").unwrap());
    !filename.contains("..")
        && !filename.contains('/')
        && !filename.contains('\\')
        && re.is_match(filename)
}

fn recordings_dir(storage: &StorageService) -> PathBuf {
    let dir = storage.media_dir.join("recordings");
    let _ = fs::create_dir_all(&dir);
    dir
}

#[tauri::command]
pub async fn get_screen_sources(window: WebviewWindow) -> Result<Vec<ScreenSource>, String> {
    let mut sources = Vec::new();
    if let Ok(monitors) = window.available_monitors() {
        for (idx, m) in monitors.into_iter().enumerate() {
            let label = m
                .name()
                .map(|n| format!("Écran {} ({})", idx + 1, n))
                .unwrap_or_else(|| format!("Écran {}", idx + 1));
            sources.push(ScreenSource {
                id: format!("screen:{}:0", idx),
                name: label,
                display_id: idx.to_string(),
                source_type: "screen".to_string(),
            });
        }
    }
    if sources.is_empty() {
        sources.push(ScreenSource {
            id: "screen:0:0".to_string(),
            name: "Écran principal".to_string(),
            display_id: "0".to_string(),
            source_type: "screen".to_string(),
        });
    }
    sources.push(ScreenSource {
        id: "window:retromad:0".to_string(),
        name: "RetroMad - Borne d'Arcade".to_string(),
        display_id: "0".to_string(),
        source_type: "window".to_string(),
    });
    Ok(sources)
}

#[tauri::command]
pub async fn set_screen_source(
    state: State<'_, AppState>,
    source_id: Option<String>,
) -> Result<bool, String> {
    if let Some(ref s) = source_id {
        if s.trim().is_empty() {
            return Ok(false);
        }
    }
    if let Ok(mut guard) = state.preferred_capture_source_id.lock() {
        *guard = source_id;
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub async fn save_recording(
    state: State<'_, AppState>,
    filename: String,
    data_b64: Option<String>,
    data: Option<Vec<u8>>,
    _duration_ms: Option<u64>,
) -> Result<SaveRecordingResult, String> {
    if !is_valid_recording_filename(&filename) {
        return Ok(SaveRecordingResult {
            ok: false,
            path: None,
            name: None,
            size: None,
            error: Some("Nom de fichier invalide.".to_string()),
        });
    }

    let bytes = if let Some(b64) = data_b64 {
        match base64::engine::general_purpose::STANDARD.decode(b64.as_bytes()) {
            Ok(b) => b,
            Err(e) => {
                return Ok(SaveRecordingResult {
                    ok: false,
                    path: None,
                    name: None,
                    size: None,
                    error: Some(format!("Décodage base64 impossible : {}", e)),
                });
            }
        }
    } else if let Some(raw) = data {
        raw
    } else {
        return Ok(SaveRecordingResult {
            ok: false,
            path: None,
            name: None,
            size: None,
            error: Some("Données d'enregistrement absentes.".to_string()),
        });
    };

    let dir = recordings_dir(&state.storage);
    let mut dest = dir.join(&filename);
    if dest.exists() {
        let ts = Utc::now().format("%Y-%m-%dT%H-%M-%S").to_string();
        let stem = Path::new(&filename)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("capture");
        let ext = lower_dot_ext(Path::new(&filename));
        dest = dir.join(format!("{}_{}{}", stem, ts, ext));
    }

    if let Err(e) = fs::write(&dest, &bytes) {
        return Ok(SaveRecordingResult {
            ok: false,
            path: None,
            name: None,
            size: None,
            error: Some(e.to_string()),
        });
    }

    let final_name = dest
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&filename)
        .to_string();

    Ok(SaveRecordingResult {
        ok: true,
        path: Some(dest.to_string_lossy().to_string()),
        name: Some(final_name),
        size: Some(bytes.len() as u64),
        error: None,
    })
}

#[tauri::command]
pub async fn list_recordings(state: State<'_, AppState>) -> Result<Vec<Recording>, String> {
    let dir = recordings_dir(&state.storage);
    let mut out = Vec::new();

    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let full = entry.path();
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if !meta.is_file() {
                continue;
            }
            let fname = entry.file_name().to_string_lossy().to_string();
            if fname.ends_with(".thumb.jpg") {
                continue;
            }
            let ext = lower_dot_ext(&full);
            let (mime, rec_type) = match ext.as_str() {
                ".webm" => ("video/webm", "video"),
                ".mp4" => ("video/mp4", "video"),
                ".m4a" => ("audio/mp4", "audio"),
                ".ogg" => ("audio/ogg", "audio"),
                ".mp3" => ("audio/mpeg", "audio"),
                ".wav" => ("audio/wav", "audio"),
                _ => continue,
            };

            let stem = full
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(&fname);
            let thumb_name = format!("{}.thumb.jpg", stem);
            let thumb_path = dir.join(&thumb_name);
            let thumbnail_url = if thumb_path.is_file() {
                Some(format_media_url(&format!(
                    "media/recordings/{}",
                    urlencoding::encode(&thumb_name)
                )))
            } else {
                None
            };

            let created_time = meta
                .created()
                .or_else(|_| meta.modified())
                .map(|st| DateTime::<Utc>::from(st).to_rfc3339())
                .unwrap_or_else(|_| Utc::now().to_rfc3339());

            out.push(Recording {
                id: fname.clone(),
                name: fname.clone(),
                path: full.to_string_lossy().to_string(),
                url: format_media_url(&format!(
                    "media/recordings/{}",
                    urlencoding::encode(&fname)
                )),
                size: meta.len(),
                mime: mime.to_string(),
                duration_ms: None,
                created_at: created_time,
                recording_type: rec_type.to_string(),
                thumbnail_url,
            });
        }
    }

    out.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(out)
}

#[tauri::command]
pub async fn delete_recording(
    state: State<'_, AppState>,
    filename: String,
) -> Result<bool, String> {
    if filename.is_empty()
        || filename.contains('/')
        || filename.contains('\\')
        || filename.contains("..")
    {
        return Ok(false);
    }
    let dir = recordings_dir(&state.storage);
    let target = dir.join(&filename);
    if !target.is_file() {
        return Ok(false);
    }
    // Supprimer aussi la miniature side-car si présente
    if let Some(stem) = target.file_stem().and_then(|s| s.to_str()) {
        let thumb = dir.join(format!("{}.thumb.jpg", stem));
        let _ = fs::remove_file(thumb);
    }
    Ok(fs::remove_file(target).is_ok())
}

#[tauri::command]
pub async fn open_recordings_folder(state: State<'_, AppState>) -> Result<bool, String> {
    let dir = recordings_dir(&state.storage);
    Ok(open::that(dir).is_ok())
}

#[tauri::command]
pub async fn save_thumbnail(
    state: State<'_, AppState>,
    filename: String,
    data_url: String,
) -> Result<bool, String> {
    if !is_valid_recording_filename(&filename) {
        return Ok(false);
    }
    let Some((_, b64_part)) = data_url.split_once(";base64,") else {
        return Ok(false);
    };
    let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64_part.as_bytes()) else {
        return Ok(false);
    };
    if bytes.is_empty() {
        return Ok(false);
    }
    let dir = recordings_dir(&state.storage);
    let stem = Path::new(&filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("capture");
    let dest = dir.join(format!("{}.thumb.jpg", stem));
    Ok(fs::write(dest, bytes).is_ok())
}

#[tauri::command]
pub async fn save_recording_as(
    state: State<'_, AppState>,
    filename: String,
) -> Result<SaveRecordingAsResult, String> {
    if !is_valid_recording_filename(&filename) {
        return Ok(SaveRecordingAsResult {
            ok: false,
            path: None,
            name: None,
            size: None,
            error: Some("Nom de fichier invalide.".to_string()),
        });
    }
    let src = recordings_dir(&state.storage).join(&filename);
    if !src.is_file() {
        return Ok(SaveRecordingAsResult {
            ok: false,
            path: None,
            name: None,
            size: None,
            error: Some("Fichier source introuvable.".to_string()),
        });
    }

    let picked = rfd::AsyncFileDialog::new()
        .set_title("Sauvegarder l'enregistrement sous…")
        .set_file_name(&filename)
        .add_filter("Fichiers vidéo", &["webm", "mp4"])
        .add_filter("Tous les fichiers", &["*"])
        .save_file()
        .await;

    let Some(handle) = picked else {
        return Ok(SaveRecordingAsResult {
            ok: false,
            path: None,
            name: None,
            size: None,
            error: Some("Annulé par l’utilisateur.".to_string()),
        });
    };

    let dest = handle.path();
    if let Err(e) = fs::copy(&src, dest) {
        return Ok(SaveRecordingAsResult {
            ok: false,
            path: None,
            name: None,
            size: None,
            error: Some(e.to_string()),
        });
    }
    let size = fs::metadata(dest).map(|m| m.len()).unwrap_or(0);
    let name = dest
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&filename)
        .to_string();

    Ok(SaveRecordingAsResult {
        ok: true,
        path: Some(dest.to_string_lossy().to_string()),
        name: Some(name),
        size: Some(size),
        error: None,
    })
}

// ======================================================================
// Moteur de thèmes RetroFE — V3
// ======================================================================

/// Nettoie un segment de chemin pour l'arborescence RetroFE exportée
/// (les noms de systèmes RetroMad peuvent contenir « / », « : »…).
fn sanitize_export_segment(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '-'
            } else {
                c
            }
        })
        .collect();
    cleaned.trim().trim_matches('.').to_string()
}

/// Résout le fichier local d'un média stocké (valeur relative du type
/// `media/boxarts/<id>.png`), comme le protocole média : données de
/// l'application, cache média, puis `public/` du projet. Les URL
/// distantes ne sont pas des fichiers : None.
fn resolve_stored_media_file(storage: &StorageService, rel_value: &str) -> Option<PathBuf> {
    let rel = rel_value.trim();
    if rel.is_empty() || rel.starts_with("http://") || rel.starts_with("https://") || rel.contains("://") {
        return None;
    }
    let rel_path = Path::new(rel);
    // Sécurité : refuser les chemins absolus et les traversées « .. »
    // (une valeur de games.json ne doit jamais sortir des racines).
    if rel_path.is_absolute()
        || rel_path
            .components()
            .any(|c| matches!(c, Component::ParentDir | Component::RootDir | Component::Prefix(_)))
    {
        return None;
    }
    let direct = storage.get_data_dir().join(rel_path);
    if direct.is_file() {
        return Some(direct);
    }
    if let Ok(stripped) = rel_path.strip_prefix("media") {
        let in_media = storage.media_dir.join(stripped);
        if in_media.is_file() {
            return Some(in_media);
        }
    } else {
        let in_media = storage.media_dir.join(rel_path);
        if in_media.is_file() {
            return Some(in_media);
        }
    }
    let in_public = storage.project_root.join("public").join(rel_path);
    if in_public.is_file() {
        return Some(in_public);
    }
    None
}

/// Exporte (COPIE, jamais de déplacement) les images du Musée —
/// les médias scrapés des jeux — vers l'arborescence RetroFE
/// `public/collections/<collection>/medium_artwork/<type>/<jeu>.<ext>`
/// du projet, là où les thèmes viennent les lire. Re-export propre :
/// un fichier déjà présent avec la même taille n'est pas recopié.
#[tauri::command]
pub async fn export_museum_artwork(
    state: State<'_, AppState>,
) -> Result<MuseumExportReport, String> {
    let storage = Arc::clone(&state.storage);
    tokio::task::spawn_blocking(move || {
        let games = storage.get_games();
        let systems = storage.get_systems();
        let root = storage.project_root.join("public").join("collections");
        let mut report = MuseumExportReport {
            root: root.to_string_lossy().to_string(),
            total_copied: 0,
            total_skipped: 0,
            total_missing: 0,
            collections: Vec::new(),
        };
        for system in &systems {
            let sys_games: Vec<&Game> = games.iter().filter(|g| g.system_id == system.id).collect();
            if sys_games.is_empty() {
                continue;
            }
            let sys_seg = sanitize_export_segment(&system.name);
            if sys_seg.is_empty() {
                continue;
            }
            let collection_dir = root.join(sys_seg).join("medium_artwork");
            let mut col_count = MuseumExportCollectionCount {
                collection: system.name.clone(),
                copied: 0,
                types: Vec::new(),
            };
            for game in sys_games {
                let m = &game.media;
                let mapping: [(&str, &Option<String>); 9] = [
                    ("logo", &m.wheel),
                    ("boxart", &m.boxart2d),
                    ("artwork_front", &m.boxart2d),
                    ("medium_front", &m.boxart3d),
                    ("screenshot", &m.snap),
                    ("screentitle", &m.title_screen),
                    ("fanart", &m.fanart),
                    ("video", &m.video),
                    ("marquee", &m.marquee),
                ];
                let file_base = Path::new(&game.filename)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or(&game.title)
                    .to_string();
                for (media_type, value) in mapping {
                    let Some(rel_value) = value.as_deref() else {
                        continue;
                    };
                    let tc = match col_count.types.iter_mut().find(|t| t.media_type == media_type) {
                        Some(t) => t,
                        None => {
                            col_count.types.push(MuseumExportTypeCount {
                                media_type: media_type.to_string(),
                                copied: 0,
                                skipped: 0,
                                missing: 0,
                            });
                            col_count.types.last_mut().unwrap()
                        }
                    };
                    let Some(src) = resolve_stored_media_file(&storage, rel_value) else {
                        tc.missing += 1;
                        report.total_missing += 1;
                        continue;
                    };
                    let clean_base = sanitize_export_segment(&file_base);
                    if clean_base.is_empty() {
                        tc.missing += 1;
                        report.total_missing += 1;
                        continue;
                    }
                    let ext = src
                        .extension()
                        .and_then(|e| e.to_str())
                        .unwrap_or("png")
                        .to_string();
                    let dest = collection_dir
                        .join(media_type)
                        .join(format!("{}.{}", clean_base, ext));
                    let src_size = fs::metadata(&src).map(|md| md.len()).unwrap_or(0);
                    let dest_size = fs::metadata(&dest).map(|md| md.len()).ok();
                    if dest_size == Some(src_size) && src_size > 0 {
                        tc.skipped += 1;
                        report.total_skipped += 1;
                        continue;
                    }
                    if let Some(parent) = dest.parent() {
                        let _ = fs::create_dir_all(parent);
                    }
                    match fs::copy(&src, &dest) {
                        Ok(_) => {
                            tc.copied += 1;
                            col_count.copied += 1;
                            report.total_copied += 1;
                        }
                        Err(_) => {
                            tc.missing += 1;
                            report.total_missing += 1;
                        }
                    }
                }
            }
            if !col_count.types.is_empty() {
                report.collections.push(col_count);
            }
        }
        Ok(report)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Liste les NOMS d'entrées (fichiers, ou dossiers si `dirs`) d'un
/// dossier relatif des arborescences `themes/` / `collections/`, en
/// fusionnant les racines dans l'ordre de résolution du protocole
/// média (public/, dossier de l'exe, données de l'application). Sert
/// au moteur de thèmes : playlists (`collections/<c>/playlists/*.txt`)
/// et sous-collections `.sub`.
#[tauri::command]
pub async fn list_data_files(
    state: State<'_, AppState>,
    dir: String,
    dirs: bool,
) -> Result<Vec<String>, String> {
    let storage = Arc::clone(&state.storage);
    tokio::task::spawn_blocking(move || {
        let mut rel = PathBuf::new();
        for comp in Path::new(dir.trim()).components() {
            match comp {
                std::path::Component::Normal(part) => rel.push(part),
                std::path::Component::CurDir => {}
                _ => return Err("Chemin refusé.".to_string()),
            }
        }
        let first = rel
            .components()
            .next()
            .and_then(|c| match c {
                std::path::Component::Normal(s) => s.to_str().map(|v| v.to_string()),
                _ => None,
            })
            .unwrap_or_default();
        let first_lower = first.to_lowercase();
        if first_lower != "themes" && first_lower != "collections" {
            return Err("Dossier hors arborescences thèmes/collections.".to_string());
        }
        let roots = [
            storage.project_root.join("public"),
            storage.portable_dir.clone(),
            storage.get_data_dir().to_path_buf(),
        ];
        let mut names = std::collections::BTreeSet::new();
        for root in roots {
            if let Ok(entries) = fs::read_dir(root.join(&rel)) {
                for entry in entries.flatten() {
                    let is_match = entry
                        .file_type()
                        .map(|t| if dirs { t.is_dir() } else { t.is_file() })
                        .unwrap_or(false);
                    if is_match {
                        names.insert(entry.file_name().to_string_lossy().to_string());
                    }
                }
            }
        }
        Ok(names.into_iter().collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Ouvre (ou ramène au premier plan) la fenêtre du second écran des
/// thèmes RetroFE (label `marquee`) : elle charge la même application
/// avec `?window=marquee&theme=<nom>` et rend le layout `monitor="1"`.
#[tauri::command]
pub async fn open_second_screen(app: AppHandle, theme: String) -> Result<bool, String> {
    use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
    if let Some(win) = app.get_webview_window("marquee") {
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(true);
    }
    let url = format!(
        "index.html?window=marquee&theme={}",
        urlencoding::encode(&theme)
    );
    WebviewWindowBuilder::new(&app, "marquee", WebviewUrl::App(url.into()))
        .title("RetroMad — Second écran (thème RetroFE)")
        .inner_size(1280.0, 720.0)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(true)
}

/// Ferme la fenêtre du second écran si elle est ouverte.
#[tauri::command]
pub async fn close_second_screen(app: AppHandle) -> Result<bool, String> {
    use tauri::Manager;
    if let Some(win) = app.get_webview_window("marquee") {
        win.close().map_err(|e| e.to_string())?;
    }
    Ok(true)
}
