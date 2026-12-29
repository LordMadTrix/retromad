//! Service de persistance JSON atomique et de gestion des répertoires RetroMad.

use crate::data::{builtin_companies, builtin_emulators, builtin_systems};
use crate::models::{AppSettings, Company, EmulatorProfile, Game, System};
use serde::de::DeserializeOwned;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub struct StorageService {
    data_dir: PathBuf,
    pub media_dir: PathBuf,
    pub project_root: PathBuf,
    /// Dossier de l'exécutable réel (organisation portable, V3) :
    /// repli de résolution pour `themes/` et `collections/` quand le
    /// dossier `public/` du projet n'a pas le fichier (build installé
    /// hors de l'arborescence des sources).
    pub portable_dir: PathBuf,
    settings_file: PathBuf,
    games_file: PathBuf,
    systems_file: PathBuf,
    companies_file: PathBuf,
    emulators_file: PathBuf,
    io_lock: Mutex<()>,
}

impl StorageService {
    /// Initialise le stockage avec le répertoire de données utilisateur et la racine du projet.
    pub fn new(data_dir: PathBuf, project_root: PathBuf) -> Self {
        let _ = fs::create_dir_all(&data_dir);

        let media_dir = data_dir.join("media");
        let _ = fs::create_dir_all(&media_dir);
        for sub in [
            "boxarts",
            "boxarts3d",
            "snaps",
            "titles",
            "wheels",
            "videos",
            "manuals",
            "fanarts",
            "marquees",
            "company-videos",
            "company-gallery",
            "recordings",
        ] {
            let _ = fs::create_dir_all(media_dir.join(sub));
        }

        let portable_dir = std::env::current_exe()
            .ok()
            .and_then(|exe| exe.parent().map(|p| p.to_path_buf()))
            .unwrap_or_else(|| data_dir.clone());

        Self {
            settings_file: data_dir.join("settings.json"),
            games_file: data_dir.join("games.json"),
            systems_file: data_dir.join("systems.json"),
            companies_file: data_dir.join("companies.json"),
            emulators_file: data_dir.join("emulators.json"),
            data_dir,
            media_dir,
            project_root,
            portable_dir,
            io_lock: Mutex::new(()),
        }
    }

    /// Résout automatiquement la racine du projet RetroMad (contenant `public/`).
    pub fn detect_project_root() -> PathBuf {
        if let Ok(cwd) = std::env::current_dir() {
            if cwd.join("public").exists() {
                return cwd;
            }
            if let Some(parent) = cwd.parent() {
                if parent.join("public").exists() {
                    return parent.to_path_buf();
                }
            }
        }
        if let Ok(exe) = std::env::current_exe() {
            let mut cursor = exe.parent();
            while let Some(dir) = cursor {
                if dir.join("public").exists() {
                    return dir.to_path_buf();
                }
                cursor = dir.parent();
            }
        }
        std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
    }

    pub fn get_data_dir(&self) -> &Path {
        &self.data_dir
    }

    /// Écriture JSON atomique via un fichier temporaire `.tmp` puis renommage.
    fn write_json_atomically<T: Serialize>(&self, file_path: &Path, value: &T) -> Result<(), String> {
        let _guard = self.io_lock.lock().map_err(|e| e.to_string())?;
        if let Some(parent) = file_path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let temp_name = format!(
            "{}.{}.{}.tmp",
            file_path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("data.json"),
            std::process::id(),
            nanos
        );
        let temp_path = file_path.with_file_name(temp_name);
        let serialized = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
        fs::write(&temp_path, serialized).map_err(|e| {
            let _ = fs::remove_file(&temp_path);
            e.to_string()
        })?;

        if let Err(_rename_err) = fs::rename(&temp_path, file_path) {
            // Sur Windows, remplacer si la cible est verrouillée un bref instant
            if file_path.exists() {
                let _ = fs::remove_file(file_path);
            }
            if let Err(e) = fs::rename(&temp_path, file_path) {
                let _ = fs::remove_file(&temp_path);
                return Err(e.to_string());
            }
        }
        Ok(())
    }

    fn read_json<T: DeserializeOwned>(&self, file_path: &Path) -> Option<T> {
        if !file_path.exists() {
            return None;
        }
        let content = fs::read_to_string(file_path).ok()?;
        serde_json::from_str(&content).ok()
    }

    /// Génère les paramètres par défaut compatibles Windows & Linux conformément aux garde-fous RetroMad.
    pub fn get_default_settings(&self) -> AppSettings {
        let public_dir = self.project_root.join("public");
        for sub in ["roms", "bios", "music", "themes", "emulators", "saves"] {
            let _ = fs::create_dir_all(public_dir.join(sub));
        }

        // Tout reste EN INTERNE, sur tous les OS : RetroArch et ses cœurs
        // vivent dans `public/emulators/` (jamais `C:\RetroArch-Win64`).
        let is_windows = cfg!(target_os = "windows");
        let retroarch_path = if is_windows {
            public_dir
                .join("emulators")
                .join("retroarch")
                .join("retroarch.exe")
                .to_string_lossy()
                .to_string()
        } else {
            "/usr/bin/retroarch".to_string()
        };
        let retroarch_cores_dir = public_dir
            .join("emulators")
            .join("cores")
            .to_string_lossy()
            .to_string();

        AppSettings {
            roms_dir: public_dir.join("roms").to_string_lossy().to_string(),
            bios_dir: public_dir.join("bios").to_string_lossy().to_string(),
            emulators_dir: Some(public_dir.join("emulators").to_string_lossy().to_string()),
            retroarch_path,
            retroarch_cores_dir,
            scraper_source: "both".to_string(),
            screen_scraper_user: None,
            screen_scraper_password: None,
            sound_enabled: true,
            sound_volume: Some(0.8),
            bgm_enabled: Some(false),
            bgm_volume: Some(0.35),
            crt_effect: Some(false),
            crt_shader_profile: None,
            kiosk_background_videos: None,
            kiosk_neon_glows: None,
            kiosk_animations: None,
            ui_theme: "neon-dark".to_string(),
            kiosk_mode: false,
            kiosk_pin: String::new(),
            kiosk_fullscreen: true,
            kiosk_only_favorites: false,
            attract_enabled: false,
            theme_engine_name: None,
            kiosk_widgets: None,
            kiosk_hidden_companies: None,
            kiosk_hidden_systems: None,
            kiosk_company_order: None,
            kiosk_featured_games: None,
            system_launchers: None,
            sidebar_collapsed: None,
        }
    }

    pub fn get_settings(&self) -> AppSettings {
        let defaults = self.get_default_settings();
        if !self.settings_file.exists() {
            return defaults;
        }
        let Ok(raw) = fs::read_to_string(&self.settings_file) else {
            return defaults;
        };
        let Ok(saved_val) = serde_json::from_str::<serde_json::Value>(&raw) else {
            return defaults;
        };
        let Ok(mut merged_val) = serde_json::to_value(&defaults) else {
            return defaults;
        };
        if let (Some(base_obj), Some(patch_obj)) = (merged_val.as_object_mut(), saved_val.as_object()) {
            for (k, v) in patch_obj {
                base_obj.insert(k.clone(), v.clone());
            }
        }
        let mut settings: AppSettings = serde_json::from_value(merged_val).unwrap_or(defaults.clone());
        // Migration des ANCIENNES valeurs d'usine Windows qui pointaient hors
        // de l'application (`C:\RetroArch-Win64\...`) vers les dossiers
        // internes. Seules ces valeurs d'usine connues sont remises en
        // interne ; un chemin choisi par l'utilisateur n'est jamais touché.
        if settings.retroarch_path == r"C:\RetroArch-Win64\retroarch.exe" {
            settings.retroarch_path = defaults.retroarch_path.clone();
        }
        if settings.retroarch_cores_dir == r"C:\RetroArch-Win64\cores" {
            settings.retroarch_cores_dir = defaults.retroarch_cores_dir.clone();
        }
        settings
    }

    /// Fusionne un objet partiel `Partial<AppSettings>` avec la configuration existante et sauvegarde.
    pub fn save_settings_patch(&self, patch: serde_json::Value) -> AppSettings {
        let current = self.get_settings();
        let mut current_val = serde_json::to_value(&current).unwrap_or(serde_json::Value::Null);
        if let (Some(base_obj), Some(patch_obj)) = (current_val.as_object_mut(), patch.as_object()) {
            for (k, v) in patch_obj {
                if v.is_null() {
                    base_obj.remove(k);
                } else {
                    base_obj.insert(k.clone(), v.clone());
                }
            }
        }
        let updated: AppSettings = serde_json::from_value(current_val).unwrap_or(current);
        if let Err(e) = self.write_json_atomically(&self.settings_file, &updated) {
            eprintln!("[RetroMad Storage] Erreur sauvegarde settings.json : {}", e);
        }
        updated
    }

    pub fn get_games(&self) -> Vec<Game> {
        self.read_json(&self.games_file).unwrap_or_default()
    }

    pub fn save_games(&self, games: &[Game]) {
        if let Err(e) = self.write_json_atomically(&self.games_file, &games) {
            eprintln!("[RetroMad Storage] Erreur sauvegarde games.json : {}", e);
        }
    }

    pub fn get_systems(&self) -> Vec<System> {
        self.read_json(&self.systems_file)
            .unwrap_or_else(|| builtin_systems().to_vec())
    }

    pub fn save_systems(&self, systems: &[System]) -> Vec<System> {
        if let Err(e) = self.write_json_atomically(&self.systems_file, &systems) {
            eprintln!("[RetroMad Storage] Erreur sauvegarde systems.json : {}", e);
        }
        systems.to_vec()
    }

    pub fn get_companies(&self) -> Vec<Company> {
        self.read_json(&self.companies_file)
            .unwrap_or_else(|| builtin_companies().to_vec())
    }

    pub fn save_companies(&self, companies: &[Company]) -> Vec<Company> {
        if let Err(e) = self.write_json_atomically(&self.companies_file, &companies) {
            eprintln!("[RetroMad Storage] Erreur sauvegarde companies.json : {}", e);
        }
        companies.to_vec()
    }

    pub fn get_emulators(&self) -> Vec<EmulatorProfile> {
        self.read_json(&self.emulators_file)
            .unwrap_or_else(|| builtin_emulators().to_vec())
    }

    pub fn save_emulators(&self, emulators: &[EmulatorProfile]) -> Vec<EmulatorProfile> {
        if let Err(e) = self.write_json_atomically(&self.emulators_file, &emulators) {
            eprintln!("[RetroMad Storage] Erreur sauvegarde emulators.json : {}", e);
        }
        emulators.to_vec()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_persistance_atomique_settings() {
        let tmp = tempfile::tempdir().unwrap();
        let storage = StorageService::new(tmp.path().join("data"), tmp.path().join("project"));

        let defaults = storage.get_settings();
        // Aucun code PIN par defaut : vide = non defini, l'application
        // propose sa creation au premier lancement.
        assert_eq!(defaults.kiosk_pin, "");
        assert_eq!(defaults.crt_effect, Some(false));
        assert_eq!(defaults.sound_volume, Some(0.8));
        // Mode demo (attract) : desactive par defaut, y compris pour un
        // ancien fichier de reglages qui ne contient pas le champ (la
        // fusion sur les defauts le fournit).
        assert_eq!(defaults.attract_enabled, false);

        let updated = storage.save_settings_patch(serde_json::json!({
            "kioskPin": "9876",
            "crtEffect": true,
            "attractEnabled": true
        }));
        assert_eq!(updated.kiosk_pin, "9876");
        assert_eq!(updated.crt_effect, Some(true));
        assert_eq!(updated.attract_enabled, true);

        let reloaded = storage.get_settings();
        assert_eq!(reloaded.kiosk_pin, "9876");
        assert_eq!(reloaded.crt_effect, Some(true));
        assert_eq!(reloaded.attract_enabled, true);
    }
}
