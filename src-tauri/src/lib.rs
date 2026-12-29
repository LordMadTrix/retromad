//! Point d'entrée de la bibliothèque Rust RetroMad (Tauri v2).
//! Configure le verrou d'instance unique, le protocole `retromad-media://`,
//! la surveillance automatique des ROMs et l'ensemble des commandes IPC.

pub mod bios_checker;
pub mod commands;
pub mod data;
pub mod extensions;
pub mod launcher;
pub mod media_protocol;
pub mod models;
pub mod phone_gamepad;
pub mod scanner;
pub mod scraper;
pub mod storage;
pub mod usb;

use commands::AppState;
use phone_gamepad::PhoneGamepadManager;
use scanner::{scan_and_merge_roms, scan_directory, RomsWatcherHandle};
use scraper::ScraperService;
use std::collections::HashSet;
use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use storage::StorageService;
use tauri::Manager;

/// Migration unique, par COPIE (jamais de suppression, jamais d'écrasement
/// d'un fichier déjà présent), des données historiques stockées dans
/// `%APPDATA%/retromad` vers `public/donnees/`. L'ancien dossier reste en
/// place comme sauvegarde. Les sous-dossiers `themes/` de l'ancien
/// emplacement ne sont pas copiés : ce sont des replis du moteur de thèmes,
/// déjà maîtrisés dans `public/themes/`.
fn migrate_legacy_data_dir(new_dir: &Path) {
    let Some(legacy) = dirs::config_dir().map(|d| d.join("retromad")) else {
        return;
    };
    if legacy == new_dir || !legacy.is_dir() || new_dir.join("games.json").exists() {
        return;
    }
    fn copy_missing(src: &Path, dst: &Path) {
        let Ok(entries) = std::fs::read_dir(src) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name();
            let dest = dst.join(&name);
            if path.is_dir() {
                if name == "themes" {
                    continue;
                }
                copy_missing(&path, &dest);
            } else if !dest.exists() {
                if let Some(parent) = dest.parent() {
                    let _ = std::fs::create_dir_all(parent);
                }
                let _ = std::fs::copy(&path, &dest);
            }
        }
    }
    copy_missing(&legacy, new_dir);
    println!(
        "[RetroMad] Données migrées par copie de {} vers {} (ancien dossier conservé).",
        legacy.display(),
        new_dir.display()
    );
}

pub fn run() {
    let project_root = StorageService::detect_project_root();
    // Choix de l'utilisateur : TOUTES les données de l'application vivent dans
    // le répertoire `public/` du projet (registre des jeux, réglages,
    // métadonnées et médias dans `public/donnees/`) — rien en dehors.
    let data_dir = project_root.join("public").join("donnees");
    migrate_legacy_data_dir(&data_dir);

    let storage = Arc::new(StorageService::new(data_dir, project_root));
    let storage_for_protocol = Arc::clone(&storage);

    let app_state = AppState {
        storage: Arc::clone(&storage),
        scraper: Arc::new(ScraperService::new()),
        phone_gamepad: Arc::new(PhoneGamepadManager::new()),
        roms_watcher: Mutex::new(RomsWatcherHandle::empty()),
        preferred_capture_source_id: Mutex::new(None),
        scrape_cancel: Arc::new(AtomicBool::new(false)),
    };

    tauri::Builder::default()
        // Verrou d'instance unique : réactive la fenêtre existante si RetroMad est déjà ouvert
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            println!(
                "[RetroMad] Une session est déjà ouverte — réactivation de la fenêtre existante."
            );
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            }
        }))
        // Protocole hors-ligne retromad-media:// pour les jaquettes, vidéos de firmes et captures AV
        .register_uri_scheme_protocol("retromad-media", move |_ctx, request| {
            media_protocol::handle_media_request(&storage_for_protocol, request)
        })
        .manage(app_state)
        .setup(|app| {
            let state = app.state::<AppState>();

            // Appliquer le plein écran Kiosk initial si activé dans les réglages
            let initial_settings = state.storage.get_settings();
            if initial_settings.kiosk_mode && initial_settings.kiosk_fullscreen {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.set_fullscreen(true);
                }
            }

            // Démarrer la surveillance temps réel du dossier ROMs
            let handle = app.handle().clone();
            state.refresh_roms_watcher(&handle);

            // Auto-scan initial non-bloquant au démarrage
            let storage_bg = Arc::clone(&state.storage);
            let app_bg = app.handle().clone();
            std::thread::spawn(move || {
                let settings = storage_bg.get_settings();
                let roms_path = Path::new(&settings.roms_dir);
                if !settings.roms_dir.is_empty() && roms_path.exists() {
                    let existing = storage_bg.get_games();
                    let existing_paths: HashSet<String> =
                        existing.iter().map(|g| g.path.clone()).collect();
                    let scanned = scan_directory(roms_path, |_, _| {});
                    let new_count = scanned
                        .iter()
                        .filter(|g| !existing_paths.contains(&g.path))
                        .count();
                    if new_count > 0 || (existing.is_empty() && !scanned.is_empty()) {
                        let merged = scan_and_merge_roms(&storage_bg, |_, _| {});
                        println!(
                            "[RetroMad Rust] Auto-scan initial : {} jeu(x) au total ({} nouveau(x)).",
                            merged.len(),
                            new_count
                        );
                        if new_count > 0 {
                            let _ = commands::emit_games_auto_imported_debounced(&app_bg, new_count);
                        }
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::save_settings,
            commands::select_directory,
            commands::open_bios_folder,
            commands::open_external,
            commands::select_video_file,
            commands::select_media_files,
            commands::import_company_video,
            commands::get_company_video,
            commands::remove_company_video,
            commands::import_company_media,
            commands::list_company_media,
            commands::remove_company_media,
            commands::get_systems,
            commands::save_systems,
            commands::get_companies,
            commands::save_companies,
            commands::get_games,
            commands::save_games,
            commands::toggle_favorite,
            commands::scan_roms,
            commands::scrape_game,
            commands::search_scrape_candidates,
            commands::scrape_game_with_title,
            commands::scrape_all,
            commands::cancel_scrape_all,
            commands::check_bios,
            commands::launch_game,
            commands::read_rom_file,
            commands::get_emulators,
            commands::save_emulators,
            commands::detect_emulators,
            commands::list_extensions,
            commands::install_all_extensions,
            commands::install_extension,
            commands::create_roms_folders,
            commands::set_kiosk_mode,
            commands::window_minimize,
            commands::window_maximize,
            commands::window_close,
            commands::detect_usb_drives,
            commands::import_from_usb,
            commands::phone_gamepad_start,
            commands::phone_gamepad_stop,
            commands::phone_gamepad_status,
            commands::fetch_github_issues,
            commands::get_screen_sources,
            commands::set_screen_source,
            commands::save_recording,
            commands::list_recordings,
            commands::delete_recording,
            commands::open_recordings_folder,
            commands::save_thumbnail,
            commands::save_recording_as,
            commands::export_museum_artwork,
            commands::list_data_files,
            commands::open_second_screen,
            commands::close_second_screen,
        ])
        .run(tauri::generate_context!())
        .expect("Erreur critique lors de l'exécution du moteur Rust RetroMad");
}

#[cfg(test)]
mod tests {
    #[test]
    fn test_protocole_embarque_actif_par_defaut() {
        assert!(
            cfg!(feature = "custom-protocol"),
            "La feature custom-protocol doit être active par défaut pour éviter l'erreur localhost:5173"
        );
        let ctx: tauri::Context<tauri::Wry> = tauri::generate_context!();
        assert!(
            ctx.assets().get(&"/index.html".into()).is_some(),
            "Le bundle frontend dist/index.html doit être embarqué dans l'exécutable Rust"
        );
    }
}
