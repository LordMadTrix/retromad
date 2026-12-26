//! Service de scan haute performance des ROMs en Rust :
//! nettoyage No-Intro, détection de région, hachage natif CRC32/MD5/SHA-256,
//! identification multi-critères des consoles et surveillance temps réel (`notify`).

use crate::data::builtin_systems;
use crate::models::{Game, GameMedia, GameMetadata};
use crate::storage::StorageService;
use chrono::Utc;
use md5::{Digest as Md5Digest, Md5};
use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use regex::Regex;
use sha2::Sha256;
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

fn normalize_alnum(input: &str) -> String {
    input
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

/// Identifie une console à partir du nom d'un dossier parent (`snes`, `megadrive`, etc.).
pub fn identify_system_folder(folder_name: &str) -> Option<String> {
    let normalized = normalize_alnum(folder_name);
    if normalized.is_empty() {
        return None;
    }
    builtin_systems()
        .iter()
        .find(|sys| {
            let sub = normalize_alnum(&sys.subfolder);
            let id = sys.id.to_ascii_lowercase();
            let short = normalize_alnum(&sys.short_name);
            normalized == sub || normalized == id || normalized == short
        })
        .map(|s| s.id.clone())
}

/// Nettoie un nom de fichier ROM (convention No-Intro / GoodTools) et extrait la région.
pub fn clean_title(filename: &str) -> (String, Option<String>) {
    static RE_FR: OnceLock<Regex> = OnceLock::new();
    static RE_EU: OnceLock<Regex> = OnceLock::new();
    static RE_US: OnceLock<Regex> = OnceLock::new();
    static RE_JP: OnceLock<Regex> = OnceLock::new();
    static RE_WORLD: OnceLock<Regex> = OnceLock::new();
    static RE_PARENS: OnceLock<Regex> = OnceLock::new();
    static RE_BRACKETS: OnceLock<Regex> = OnceLock::new();
    static RE_UNDERSCORES: OnceLock<Regex> = OnceLock::new();
    static RE_SPACES: OnceLock<Regex> = OnceLock::new();

    let re_fr = RE_FR.get_or_init(|| Regex::new(r"(?i)\b(France|French|FRA|FR)\b").unwrap());
    let re_eu = RE_EU.get_or_init(|| Regex::new(r"(?i)\b(Europe|EUR|PAL)\b").unwrap());
    let re_us = RE_US.get_or_init(|| Regex::new(r"(?i)\b(USA|US|NTSC-U)\b").unwrap());
    let re_jp = RE_JP.get_or_init(|| Regex::new(r"(?i)\b(Japan|JPN|JAP|NTSC-J)\b").unwrap());
    let re_world = RE_WORLD.get_or_init(|| Regex::new(r"(?i)\b(World)\b").unwrap());
    let re_parens = RE_PARENS.get_or_init(|| Regex::new(r"\s*\([^)]*\)").unwrap());
    let re_brackets = RE_BRACKETS.get_or_init(|| Regex::new(r"\s*\[[^\]]*\]").unwrap());
    let re_underscores = RE_UNDERSCORES.get_or_init(|| Regex::new(r"_+").unwrap());
    let re_spaces = RE_SPACES.get_or_init(|| Regex::new(r"\s+").unwrap());

    let path = Path::new(filename);
    let base_name = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(filename);

    let region = if re_fr.is_match(base_name) {
        Some("France".to_string())
    } else if re_eu.is_match(base_name) {
        Some("Europe".to_string())
    } else if re_us.is_match(base_name) {
        Some("USA".to_string())
    } else if re_jp.is_match(base_name) {
        Some("Japan".to_string())
    } else if re_world.is_match(base_name) {
        Some("World".to_string())
    } else {
        None
    };

    let without_parens = re_parens.replace_all(base_name, "");
    let without_brackets = re_brackets.replace_all(&without_parens, "");
    let without_underscores = re_underscores.replace_all(without_brackets.trim(), " ");
    let collapsed = re_spaces.replace_all(&without_underscores, " ");
    let cleaned = collapsed.trim();

    let final_title = if cleaned.is_empty() {
        base_name.to_string()
    } else {
        cleaned.to_string()
    };

    (final_title, region)
}

/// Calcule le CRC32 hexadécimal majuscule sur 8 caractères.
pub fn calculate_crc32(buffer: &[u8]) -> String {
    let mut hasher = crc32fast::Hasher::new();
    hasher.update(buffer);
    format!("{:08X}", hasher.finalize())
}

/// Calcule les empreintes MD5 et CRC32 d'une ROM (échantillonne 8 Mo au-delà de 50 Mo pour rester instantané).
pub fn get_file_hashes(file_path: &Path) -> (String, String) {
    let Ok(meta) = fs::metadata(file_path) else {
        return (String::new(), String::new());
    };
    let Ok(mut file) = File::open(file_path) else {
        return (String::new(), String::new());
    };

    let sample_size = if meta.len() > 50 * 1024 * 1024 {
        8 * 1024 * 1024
    } else {
        meta.len() as usize
    };

    let mut buffer = vec![0u8; sample_size];
    let Ok(bytes_read) = file.read(&mut buffer) else {
        return (String::new(), String::new());
    };
    buffer.truncate(bytes_read);

    let crc32 = calculate_crc32(&buffer);
    let mut md5_hasher = Md5::new();
    md5_hasher.update(&buffer);
    let md5 = format!("{:x}", md5_hasher.finalize());

    (md5, crc32)
}

/// Associe un fichier ROM à l'identifiant de sa console.
pub fn identify_system(file_path: &Path, parent_dir_name: &str) -> Option<String> {
    let ext = format!(
        ".{}",
        file_path
            .extension()
            .and_then(|e| e.to_str())?
            .to_ascii_lowercase()
    );

    let systems = builtin_systems();
    let folder_sys_id = identify_system_folder(parent_dir_name);
    let matched_by_dir = folder_sys_id
        .as_deref()
        .and_then(|id| systems.iter().find(|s| s.id == id));

    if let Some(sys) = matched_by_dir {
        if sys.extensions.iter().any(|e| e.eq_ignore_ascii_case(&ext)) {
            return Some(sys.id.clone());
        }
    }

    let matching_systems: Vec<_> = systems
        .iter()
        .filter(|s| s.extensions.iter().any(|e| e.eq_ignore_ascii_case(&ext)))
        .collect();

    if !matching_systems.is_empty() {
        return Some(matching_systems[0].id.clone());
    }

    matched_by_dir.map(|s| s.id.clone())
}

/// Parcourt récursivement un répertoire de ROMs et construit la liste des jeux détectés.
pub fn scan_directory<F>(dir_path: &Path, mut on_progress: F) -> Vec<Game>
where
    F: FnMut(usize, &str),
{
    let mut games = Vec::new();
    if !dir_path.exists() {
        return games;
    }

    let systems = builtin_systems();
    let all_extensions: HashSet<String> = systems
        .iter()
        .flat_map(|s| s.extensions.iter().map(|e| e.to_ascii_lowercase()))
        .collect();

    let mut scanned_count = 0usize;

    fn walk<F: FnMut(usize, &str)>(
        current_dir: &Path,
        inherited_system_id: Option<&str>,
        all_extensions: &HashSet<String>,
        scanned_count: &mut usize,
        games: &mut Vec<Game>,
        on_progress: &mut F,
    ) {
        let Ok(read_dir) = fs::read_dir(current_dir) else {
            return;
        };

        let dir_name = current_dir
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("");
        let own_sys = identify_system_folder(dir_name);
        let effective_sys = own_sys.as_deref().or(inherited_system_id);

        let mut entries: Vec<_> = read_dir.filter_map(|e| e.ok()).collect();
        entries.sort_by_key(|e| e.file_name());

        for entry in entries {
            let full_path = entry.path();
            let entry_name = entry.file_name().to_string_lossy().to_string();

            let Ok(ft) = entry.file_type() else {
                continue;
            };

            if ft.is_dir() {
                if !entry_name.starts_with('.') {
                    walk(
                        &full_path,
                        effective_sys,
                        all_extensions,
                        scanned_count,
                        games,
                        on_progress,
                    );
                }
            } else if ft.is_file() {
                let Some(raw_ext) = full_path.extension().and_then(|e| e.to_str()) else {
                    continue;
                };
                let ext = format!(".{}", raw_ext.to_ascii_lowercase());
                if !all_extensions.contains(&ext) {
                    continue;
                }

                *scanned_count += 1;
                on_progress(*scanned_count, &entry_name);

                let systems = builtin_systems();
                let inferred = effective_sys.and_then(|id| systems.iter().find(|s| s.id == id));
                let system_id = if let Some(sys) = inferred {
                    if sys.extensions.iter().any(|e| e.eq_ignore_ascii_case(&ext)) {
                        Some(sys.id.clone())
                    } else {
                        identify_system(&full_path, dir_name)
                    }
                } else {
                    identify_system(&full_path, dir_name)
                };

                let Some(system_id) = system_id else {
                    continue;
                };

                let Ok(meta) = fs::metadata(&full_path) else {
                    continue;
                };

                let (cleaned_title, region) = clean_title(&entry_name);
                let (md5, crc32) = get_file_hashes(&full_path);

                let libretro_repo = inferred
                    .map(|s| s.libretro_system_name.as_str())
                    .or_else(|| {
                        systems
                            .iter()
                            .find(|s| s.id == system_id)
                            .map(|s| s.libretro_system_name.as_str())
                    })
                    .unwrap_or("");

                let mut base_media = GameMedia::default();
                if !libretro_repo.is_empty() && !cleaned_title.is_empty() {
                    let region_tag = match region.as_deref() {
                        Some("Japan") => " (Japan)",
                        Some("Europe") | Some("France") => " (Europe)",
                        Some("World") => " (USA, Europe)",
                        _ => " (USA)",
                    };
                    let candidate_name = format!("{}{}", cleaned_title, region_tag);
                    base_media.boxart2d = Some(format!(
                        "https://raw.githubusercontent.com/libretro-thumbnails/{}/master/Named_Boxarts/{}.png",
                        libretro_repo,
                        urlencoding::encode(&candidate_name)
                    ));
                }

                let canonical = fs::canonicalize(&full_path).unwrap_or_else(|_| full_path.clone());
                let mut sha = Sha256::new();
                sha.update(canonical.to_string_lossy().as_bytes());
                let hash_hex = format!("{:x}", sha.finalize());
                let id = format!("{}_{}", system_id, &hash_hex[..24]);

                let title = full_path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or(&entry_name)
                    .to_string();

                games.push(Game {
                    id,
                    system_id,
                    title,
                    clean_title: cleaned_title,
                    path: full_path.to_string_lossy().to_string(),
                    filename: entry_name,
                    extension: ext,
                    size: meta.len(),
                    crc32: if crc32.is_empty() { None } else { Some(crc32) },
                    md5: if md5.is_empty() { None } else { Some(md5) },
                    region,
                    favorite: false,
                    play_count: 0,
                    last_played: None,
                    play_time_minutes: None,
                    scraped_at: None,
                    metadata: GameMetadata::default(),
                    media: base_media,
                });
            }
        }
    }

    walk(
        dir_path,
        None,
        &all_extensions,
        &mut scanned_count,
        &mut games,
        &mut on_progress,
    );
    games
}

/// Met à jour `public/roms/_index.json` et `dist/roms/_index.json` pour la compatibilité mode Web / EmulatorJS.
pub fn update_roms_index_json(storage: &StorageService, scanned_games: &[Game]) {
    let public_roms = storage.project_root.join("public").join("roms");
    let dist_roms = storage.project_root.join("dist").join("roms");
    let settings = storage.get_settings();
    let configured_roms = PathBuf::from(&settings.roms_dir);

    let files: Vec<serde_json::Value> = scanned_games
        .iter()
        .map(|g| {
            let g_path = Path::new(&g.path);
            let rel = if let Ok(r) = g_path.strip_prefix(&public_roms) {
                r.to_string_lossy().to_string()
            } else if let Ok(r) = g_path.strip_prefix(&configured_roms) {
                r.to_string_lossy().to_string()
            } else {
                g.filename.clone()
            };
            let normalized = format!("/{}", rel.replace('\\', "/").trim_start_matches('/'));
            serde_json::json!({
                "path": normalized,
                "filename": g.filename,
                "size": g.size
            })
        })
        .collect();

    let payload = serde_json::json!({
        "generated": Utc::now().to_rfc3339(),
        "count": scanned_games.len(),
        "files": files
    });

    if let Ok(content) = serde_json::to_string_pretty(&payload) {
        if public_roms.exists() {
            let _ = fs::write(public_roms.join("_index.json"), &content);
        }
        if dist_roms.exists() {
            let _ = fs::write(dist_roms.join("_index.json"), &content);
        }
    }
}

/// Scanne le répertoire configuré et fusionne avec les métadonnées/favoris/temps de jeu existants.
pub fn scan_and_merge_roms<F>(storage: &StorageService, on_progress: F) -> Vec<Game>
where
    F: FnMut(usize, &str),
{
    let settings = storage.get_settings();
    let existing_games = storage.get_games();
    let existing_map: HashMap<String, Game> = existing_games
        .into_iter()
        .map(|g| (g.path.clone(), g))
        .collect();

    let scanned = scan_directory(Path::new(&settings.roms_dir), on_progress);
    let merged: Vec<Game> = scanned
        .into_iter()
        .map(|mut new_game| {
            if let Some(existing) = existing_map.get(&new_game.path) {
                new_game.favorite = existing.favorite;
                new_game.play_count = existing.play_count;
                new_game.last_played.clone_from(&existing.last_played);
                new_game.play_time_minutes = existing.play_time_minutes;
                new_game.scraped_at.clone_from(&existing.scraped_at);
                new_game.metadata.merge_from(&existing.metadata);
                new_game.media.merge_from(&existing.media);
            }
            new_game
        })
        .collect();

    storage.save_games(&merged);
    update_roms_index_json(storage, &merged);
    merged
}

/// Gestionnaire de surveillance temps réel du dossier ROMs (`notify`).
pub struct RomsWatcherHandle {
    _watcher: Option<RecommendedWatcher>,
}

impl RomsWatcherHandle {
    pub fn empty() -> Self {
        Self { _watcher: None }
    }

    pub fn start<F>(roms_dir: PathBuf, on_new_roms: F) -> Self
    where
        F: Fn() + Send + Sync + 'static,
    {
        if !roms_dir.exists() {
            return Self::empty();
        }

        let last_trigger = Arc::new(Mutex::new(Instant::now() - Duration::from_secs(10)));
        let callback = Arc::new(on_new_roms);

        let watcher_res = RecommendedWatcher::new(
            move |res: Result<Event, notify::Error>| {
                if let Ok(event) = res {
                    let relevant = event.paths.iter().any(|p| {
                        let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
                        !name.is_empty()
                            && !name.starts_with('.')
                            && !name.ends_with("_index.json")
                            && !name.ends_with(".tmp")
                    });
                    if !relevant {
                        return;
                    }
                    if let Ok(mut guard) = last_trigger.lock() {
                        if guard.elapsed() < Duration::from_millis(1500) {
                            return;
                        }
                        *guard = Instant::now();
                    }
                    let cb = Arc::clone(&callback);
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_millis(800));
                        cb();
                    });
                }
            },
            Config::default(),
        );

        match watcher_res {
            Ok(mut watcher) => {
                let _ = watcher.watch(&roms_dir, RecursiveMode::Recursive);
                Self {
                    _watcher: Some(watcher),
                }
            }
            Err(e) => {
                eprintln!("[RetroMad Watcher] Impossible d'initialiser la surveillance ROMs : {}", e);
                Self::empty()
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_nettoyage_titres_no_intro() {
        let (t1, r1) = clean_title("Super Mario World (USA) [!].sfc");
        assert_eq!(t1, "Super Mario World");
        assert_eq!(r1.as_deref(), Some("USA"));

        let (t2, r2) = clean_title("Sonic The Hedgehog 2 (Europe) (Fr,En,De).md");
        assert_eq!(t2, "Sonic The Hedgehog 2");
        assert!(matches!(r2.as_deref(), Some("Europe") | Some("France")));

        let (t3, r3) = clean_title("Castlevania_Symphony_of_the_Night_(Japan).cue");
        assert_eq!(t3, "Castlevania Symphony of the Night");
        assert_eq!(r3.as_deref(), Some("Japan"));
    }

    #[test]
    fn test_identification_systemes_et_scan_recursif() {
        assert_eq!(
            identify_system(Path::new("/roms/snes/smw.sfc"), "snes").as_deref(),
            Some("snes")
        );
        assert_eq!(
            identify_system(Path::new("/roms/megadrive/sonic.md"), "megadrive").as_deref(),
            Some("megadrive")
        );
        assert_eq!(
            identify_system(Path::new("/roms/random/game.pce"), "random").as_deref(),
            Some("pcengine")
        );

        let tmp = tempfile::tempdir().unwrap();
        let nested1 = tmp.path().join("snes").join("homebrew");
        let nested2 = tmp.path().join("snes").join("retail");
        fs::create_dir_all(&nested1).unwrap();
        fs::create_dir_all(&nested2).unwrap();
        fs::write(nested1.join("Test Game (USA).sfc"), b"nested rom").unwrap();
        fs::write(nested2.join("Test Game (USA).sfc"), b"standard rom").unwrap();

        let scanned = scan_directory(tmp.path(), |_, _| {});
        assert_eq!(scanned.len(), 2);
        assert!(scanned.iter().all(|g| g.system_id == "snes"));
        assert_ne!(scanned[0].id, scanned[1].id);
        assert!(scanned[0].crc32.is_some());
        assert!(scanned[0].md5.is_some());
    }
}
