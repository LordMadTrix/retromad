//! Gestionnaire natif des extensions et cœurs Libretro en Rust :
//! inventaire, téléchargement depuis `buildbot.libretro.com`, décompression ZIP pure Rust
//! et génération de l'arborescence complète des 119 dossiers de ROMs.
//!
//! Émulateurs autonomes (Cemu, xenia, RPCS3…) : téléchargement des archives
//! PORTABLES officielles uniquement, extraction EN INTERNE dans
//! `public/emulators/<dossier>/`. Aucun installeur Windows n'est jamais
//! exécuté et rien n'est écrit hors des dossiers de l'application.

use crate::data::builtin_systems;
use crate::launcher::{find_binary_in_path, find_internal_emulator, get_emulators_dir, hidden_command};
use crate::models::{
    ExtensionInfo, ExtensionProgress, InstallAllExtensionsResult, RomsFoldersResult,
};
use crate::storage::StorageService;
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Cursor;
use std::path::{Path, PathBuf};

/// Client HTTP DÉDIÉ aux téléchargements d'extensions.
///
/// Le client partagé du scraper est plafonné à 30 secondes par requête :
/// bien pour des jaquettes, insuffisant pour des archives de plusieurs
/// dizaines (voire centaines) de mégaoctets — c'est lui qui faisait
/// échouer, sans message, les gros émulateurs (xemu : 11,5 Mo) et qui
/// menaçait les gros cœurs (mame : ~108 Mo). Ici : 15 minutes, 10
/// redirections (GitHub sert les fichiers via un CDN signé).
fn download_client() -> &'static reqwest::Client {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .user_agent("RetroMad")
            .redirect(reqwest::redirect::Policy::limited(10))
            .timeout(std::time::Duration::from_secs(900))
            .build()
            .expect("Impossible d'initialiser le client de téléchargement RetroMad")
    })
}

/// Journal des installations, écrit DANS les dossiers de l'application
/// (`public/emulators/installations.log`) : un échec de téléchargement ne
/// doit plus jamais être silencieux.
fn log_install(storage: &StorageService, message: &str) {
    eprintln!("[RetroMad Extensions] {}", message);
    let settings = storage.get_settings();
    let dir = get_emulators_dir(&settings);
    let _ = fs::create_dir_all(&dir);
    let line = format!(
        "[{}] {}\n",
        chrono::Local::now().format("%Y-%m-%d %H:%M:%S"),
        message
    );
    let path = dir.join("installations.log");
    let mut content = fs::read_to_string(&path).unwrap_or_default();
    content.push_str(&line);
    let _ = fs::write(&path, content);
}

fn expand_tilde(raw: &str) -> PathBuf {
    if let Some(rest) = raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
        if let Some(home) = dirs::home_dir() {
            return home.join(rest);
        }
    } else if raw == "~" {
        if let Some(home) = dirs::home_dir() {
            return home;
        }
    }
    PathBuf::from(raw)
}

pub fn get_cores_dir(storage: &StorageService) -> PathBuf {
    let settings = storage.get_settings();
    let dir = expand_tilde(&settings.retroarch_cores_dir);
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn get_roms_dir(storage: &StorageService) -> PathBuf {
    let settings = storage.get_settings();
    let dir = expand_tilde(&settings.roms_dir);
    let _ = fs::create_dir_all(&dir);
    dir
}

/// Construit l'URL officielle du buildbot Libretro pour l'OS courant (Windows `.dll` ou Linux `.so`).
pub fn get_core_download_url(core_name: &str) -> String {
    let is_windows = cfg!(target_os = "windows");
    let ext = if is_windows { ".dll" } else { ".so" };
    let platform_part = if is_windows {
        "windows/x86_64/latest"
    } else {
        "linux/x86_64/latest"
    };
    format!(
        "https://buildbot.libretro.com/nightly/{}/{}{}.zip",
        platform_part, core_name, ext
    )
}

/// Nom sous lequel un cœur est réellement publié sur le buildbot officiel.
/// Deux cœurs ont été renommés par le projet Libretro (`beetle_*` →
/// `mednafen_*`) : l'URL `beetle_*.dll.zip` répond 404, la `mednafen_*`
/// répond 200 (vérifié le 2026-12-29). Après extraction, le fichier est
/// renommé sous le nom attendu par RetroMad pour que détection et
/// lancement restent inchangés.
fn core_download_name(core_name: &str) -> &str {
    match core_name {
        "beetle_pcfx_libretro" => "mednafen_pcfx_libretro",
        "beetle_saturn_libretro" => "mednafen_saturn_libretro",
        _ => core_name,
    }
}

// ---------------------------------------------------------------------------
// Catalogue des émulateurs autonomes téléchargeables (Windows).
//
// Chaque entrée décrit la source OFFICIELLE de l'archive portable du projet
// et le dossier interne d'installation. Vérifié le 2026-12-29 :
//  - Cemu 2.6          : GitHub cemu-project/Cemu, `cemu-2.6-windows-x64.zip`
//  - xenia (canary)    : xenia.jp désigne la branche canary comme la branche
//                        Windows active (master « inactive ») ; archive
//                        `xenia_canary_windows.7z` du dépôt xenia-canary.
//  - RPCS3 0.0.44      : GitHub RPCS3/rpcs3-binaries-win (dépôt de builds
//                        officiel du projet), `rpcs3-*_win64_msvc.7z`.
//  - shadPS4 0.22.0    : GitHub shadps4-emu/shadPS4, `shadps4-win64-sdl-*.zip`.
//  - Vita3K build 4819 : GitHub Vita3K/Vita3K-builds (dépôt de builds
//                        officiel), `vita3k-*-windows-x86_64.7z`.
//  - xemu 0.8.141      : GitHub xemu-project/xemu, `xemu-*-windows-x86_64.zip`.
//  - RetroArch 1.22.2  : buildbot Libretro stable, `RetroArch.7z`.
//  - Ryujinx           : projet officiel disparu (dépôt GitHub supprimé,
//                        site hors ligne) → AUCUN lien proposé, l'interface
//                        affiche « téléchargement non disponible ».
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum StandaloneSource {
    /// URL directe et stable de l'archive portable officielle.
    Direct(&'static str),
    /// À résoudre au moment du téléchargement via l'API GitHub
    /// (`/repos/<repo>/releases/latest`) : le nom du fichier contient la
    /// version, on choisit l'asset qui contient tous les motifs et aucun
    /// des motifs exclus (comparaison sans la casse).
    GitHub {
        repo: &'static str,
        contains: &'static [&'static str],
        excludes: &'static [&'static str],
    },
    /// Aucun canal officiel portable disponible.
    Unavailable,
}

#[derive(Debug, Clone, Copy)]
pub struct StandaloneEmu {
    /// Nom de l'exécutable attendu (clé utilisée par l'interface).
    pub exe: &'static str,
    /// Dossier interne sous `public/emulators/`.
    pub folder: &'static str,
    pub source: StandaloneSource,
    /// Autres noms d'exécutable acceptés comme « installé » (ex. canary).
    pub extra_exes: &'static [&'static str],
}

pub fn standalone_catalog() -> &'static [StandaloneEmu] {
    &[
        StandaloneEmu {
            exe: "retroarch.exe",
            folder: "retroarch",
            source: StandaloneSource::Direct(
                "https://buildbot.libretro.com/stable/1.22.2/windows/x86_64/RetroArch.7z",
            ),
            extra_exes: &[],
        },
        StandaloneEmu {
            exe: "Cemu.exe",
            folder: "cemu",
            source: StandaloneSource::GitHub {
                repo: "cemu-project/Cemu",
                contains: &["-windows-x64.zip"],
                excludes: &["ubuntu", "macos", "appimage"],
            },
            extra_exes: &[],
        },
        StandaloneEmu {
            exe: "xenia.exe",
            folder: "xenia",
            source: StandaloneSource::Direct(
                "https://github.com/xenia-canary/xenia-canary/releases/latest/download/xenia_canary_windows.7z",
            ),
            extra_exes: &["xenia_canary.exe"],
        },
        StandaloneEmu {
            exe: "rpcs3.exe",
            folder: "rpcs3",
            source: StandaloneSource::GitHub {
                repo: "RPCS3/rpcs3-binaries-win",
                contains: &["_win64", ".7z"],
                excludes: &[".sha256"],
            },
            extra_exes: &[],
        },
        StandaloneEmu {
            exe: "shadps4.exe",
            folder: "shadps4",
            source: StandaloneSource::GitHub {
                repo: "shadps4-emu/shadPS4",
                contains: &["shadps4-win64", ".zip"],
                excludes: &["linux", "macos", "ubuntu"],
            },
            extra_exes: &[],
        },
        StandaloneEmu {
            exe: "Vita3K.exe",
            folder: "vita3k",
            source: StandaloneSource::GitHub {
                repo: "Vita3K/Vita3K-builds",
                contains: &["-windows-x86_64.7z"],
                excludes: &["arm64"],
            },
            extra_exes: &[],
        },
        StandaloneEmu {
            exe: "xemu.exe",
            folder: "xemu",
            source: StandaloneSource::GitHub {
                repo: "xemu-project/xemu",
                contains: &["-windows-x86_64.zip"],
                excludes: &["dbg", "pdb", "arm64"],
            },
            extra_exes: &[],
        },
        StandaloneEmu {
            exe: "Ryujinx.exe",
            folder: "ryujinx",
            source: StandaloneSource::Unavailable,
            extra_exes: &[],
        },
    ]
}

/// Cherche une entrée du catalogue par nom d'exécutable (sans la casse).
pub fn standalone_entry(exe_name: &str) -> Option<&'static StandaloneEmu> {
    standalone_catalog()
        .iter()
        .find(|e| e.exe.eq_ignore_ascii_case(exe_name))
}

/// Choisit l'asset d'une release GitHub : premier fichier dont le nom
/// contient tous les motifs et aucun motif exclu (sans la casse).
fn pick_github_asset<'a>(
    assets: &'a [(String, String)],
    contains: &[&str],
    excludes: &[&str],
) -> Option<&'a (String, String)> {
    assets.iter().find(|(name, _)| {
        let lower = name.to_lowercase();
        contains.iter().all(|c| lower.contains(&c.to_lowercase()))
            && !excludes.iter().any(|e| lower.contains(&e.to_lowercase()))
    })
}

/// Résout l'URL de téléchargement d'un asset GitHub via l'API officielle
/// (`releases/latest` = dernière version publiée non-brouillon ; pour les
/// dépôts de builds continus, la plus récente).
async fn resolve_github_asset(
    client: &reqwest::Client,
    repo: &str,
    contains: &[&str],
    excludes: &[&str],
) -> Option<(String, String)> {
    let api_url = format!("https://api.github.com/repos/{}/releases/latest", repo);
    let resp = client
        .get(&api_url)
        .header("User-Agent", "RetroMad")
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        eprintln!(
            "[RetroMad Extensions] API GitHub {} pour {}",
            resp.status(),
            repo
        );
        return None;
    }
    let json: serde_json::Value = resp.json().await.ok()?;
    let assets: Vec<(String, String)> = json
        .get("assets")?
        .as_array()?
        .iter()
        .filter_map(|a| {
            Some((
                a.get("name")?.as_str()?.to_string(),
                a.get("browser_download_url")?.as_str()?.to_string(),
            ))
        })
        .collect();
    // Les assets sont stockés en (nom, URL) pour le choix ; on retourne
    // ici (URL, nom de fichier) comme l'attend l'appelant.
    pick_github_asset(&assets, contains, excludes)
        .map(|(name, url)| (url.clone(), name.clone()))
}

/// Liste l'état d'installation de tous les cœurs Libretro et émulateurs autonomes.
pub fn list_extensions(storage: &StorageService) -> Vec<ExtensionInfo> {
    let is_windows = cfg!(target_os = "windows");
    let cores_dir = get_cores_dir(storage);
    let settings = storage.get_settings();

    let mut list: Vec<ExtensionInfo> = Vec::new();

    // Carte synthétique RetroArch (le moteur Libretro lui-même) : il se
    // télécharge et s'installe en interne comme les autres émulateurs.
    if is_windows {
        if let Some(entry) = standalone_entry("retroarch.exe") {
            let found = find_internal_emulator(&settings, entry.folder, entry.exe);
            list.push(ExtensionInfo {
                id: "retroarch".to_string(),
                name: "RetroArch (moteur Libretro)".to_string(),
                core_name: entry.exe.to_string(),
                system_name: "RetroArch".to_string(),
                is_installed: found.is_some(),
                file_path: found
                    .as_ref()
                    .map(|p| p.to_string_lossy().to_string()),
                file_size: found
                    .as_ref()
                    .and_then(|p| fs::metadata(p).ok())
                    .map(|m| m.len()),
                extensions: Vec::new(),
                download_available: true,
            });
        }
    }

    let mut systems_list: Vec<ExtensionInfo> = builtin_systems()
        .iter()
        .map(|sys| {
            let core_file = if is_windows {
                &sys.default_core_windows
            } else {
                &sys.default_core_linux
            };
            let is_libretro = core_file.contains("_libretro");

            if is_libretro && !core_file.is_empty() {
                let base_core = core_file
                    .trim_end_matches(".dll")
                    .trim_end_matches(".so")
                    .to_string();
                let target_path = cores_dir.join(core_file);
                let meta = fs::metadata(&target_path).ok();
                let is_installed = meta.is_some();
                let file_size = meta.map(|m| m.len());

                ExtensionInfo {
                    id: sys.id.clone(),
                    name: format!("{} ({})", sys.name, base_core),
                    core_name: base_core,
                    system_name: sys.name.clone(),
                    is_installed,
                    file_path: if is_installed {
                        Some(target_path.to_string_lossy().to_string())
                    } else {
                        None
                    },
                    file_size,
                    extensions: sys.extensions.clone(),
                    download_available: true,
                }
            } else {
                let standalone_cmd = if core_file.is_empty() {
                    sys.id.clone()
                } else {
                    core_file.clone()
                };
                // Émulateur autonome : la présence se juge DANS le dossier
                // interne (`public/emulators/<dossier>/`), jamais dans le
                // PATH Windows.
                if let Some(entry) = standalone_entry(&standalone_cmd) {
                    let mut found =
                        find_internal_emulator(&settings, entry.folder, entry.exe);
                    if found.is_none() {
                        for extra in entry.extra_exes {
                            found = find_internal_emulator(&settings, entry.folder, extra);
                            if found.is_some() {
                                break;
                            }
                        }
                    }
                    ExtensionInfo {
                        id: sys.id.clone(),
                        name: format!("{} ({})", sys.name, standalone_cmd),
                        core_name: standalone_cmd,
                        system_name: sys.name.clone(),
                        is_installed: found.is_some(),
                        file_path: found
                            .as_ref()
                            .map(|p| p.to_string_lossy().to_string()),
                        file_size: found
                            .as_ref()
                            .and_then(|p| fs::metadata(p).ok())
                            .map(|m| m.len()),
                        extensions: sys.extensions.clone(),
                        download_available: entry.source != StandaloneSource::Unavailable,
                    }
                } else {
                    // Autonome hors catalogue (autres OS) : ancien comportement,
                    // mais aucun téléchargement n'est promis.
                    let is_installed = find_binary_in_path(&standalone_cmd).is_some();
                    ExtensionInfo {
                        id: sys.id.clone(),
                        name: format!("{} ({})", sys.name, standalone_cmd),
                        core_name: standalone_cmd,
                        system_name: sys.name.clone(),
                        is_installed,
                        file_path: None,
                        file_size: None,
                        extensions: sys.extensions.clone(),
                        download_available: false,
                    }
                }
            }
        })
        .collect();

    list.append(&mut systems_list);
    list
}

/// Génère l'arborescence hiérarchique `Roms/<constructeur>/<console>/_INFOS_EXTENSIONS.txt`.
pub fn create_roms_folder_structure(storage: &StorageService) -> RomsFoldersResult {
    let roms_dir = get_roms_dir(storage);
    let systems = builtin_systems();
    let mut created = 0usize;

    for sys in systems {
        let company_folder = if sys.company_id.is_empty() {
            "autres"
        } else {
            &sys.company_id
        };
        let folder_path = roms_dir.join(company_folder).join(&sys.subfolder);
        if !folder_path.exists() && fs::create_dir_all(&folder_path).is_ok() {
            created += 1;
        }

        let readme_path = folder_path.join("_INFOS_EXTENSIONS.txt");
        if !readme_path.exists() {
            let bios_section = if sys.bios_list.is_empty() {
                "BIOS : Aucun fichier BIOS supplémentaire requis pour cette console.".to_string()
            } else {
                let lines: Vec<String> = sys
                    .bios_list
                    .iter()
                    .map(|b| format!("- {} : {}", b.filename, b.description))
                    .collect();
                format!("BIOS REQUIS OU CONSEILLÉS :\n  {}", lines.join("\n  "))
            };

            let content = [
                "============================================================".to_string(),
                format!(
                    "  DOSSIER DE ROMS : {} ({})",
                    sys.name.to_uppercase(),
                    sys.short_name
                ),
                format!(
                    "  Hiérarchie      : Roms / {} / {}",
                    company_folder.to_uppercase(),
                    sys.subfolder
                ),
                format!(
                    "  Constructeur    : {} ({})",
                    sys.manufacturer, sys.release_year
                ),
                "============================================================".to_string(),
                String::new(),
                "FORMATS DE FICHIERS ET EXTENSIONS ACCEPTÉES :".to_string(),
                format!("  {}", sys.extensions.join("  ")),
                String::new(),
                "INSTRUCTIONS :".to_string(),
                "  Déposez simplement vos fichiers de jeux (.zip, .7z, ou ROM brute)".to_string(),
                "  dans ce dossier. RetroMad les identifiera automatiquement lors du scan."
                    .to_string(),
                String::new(),
                bios_section,
                String::new(),
                "RetroMad Frontend Retrogaming (Édition Rust)".to_string(),
                "============================================================".to_string(),
            ]
            .join("\n");

            let _ = fs::write(readme_path, content);
        }
    }

    RomsFoldersResult {
        created,
        total: systems.len(),
    }
}

fn is_valid_core_name(core_name: &str) -> bool {
    !core_name.is_empty()
        && core_name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// Extrait en toute sécurité une archive ZIP en mémoire dans `target_dir` (protection Zip-Slip incluse).
fn extract_zip_bytes(zip_bytes: &[u8], target_dir: &Path) -> Result<(), String> {
    let reader = Cursor::new(zip_bytes);
    let mut archive = zip::ZipArchive::new(reader).map_err(|e| e.to_string())?;
    let _ = fs::create_dir_all(target_dir);

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        if entry.is_dir() {
            continue;
        }
        let Some(safe_rel) = entry.enclosed_name() else {
            continue;
        };
        let Some(file_name) = safe_rel.file_name() else {
            continue;
        };
        let out_path = target_dir.join(file_name);
        let mut out_file = File::create(&out_path).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut out_file).map_err(|e| e.to_string())?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&out_path, fs::Permissions::from_mode(0o755));
        }
    }
    Ok(())
}

/// Extrait une archive ZIP en PRÉSERVANT l'arborescence (émulateurs
/// autonomes : leurs fichiers vivent dans des sous-dossiers).
/// Protection Zip-Slip incluse via `enclosed_name`.
fn extract_zip_preserve(zip_bytes: &[u8], target_dir: &Path) -> Result<(), String> {
    let reader = Cursor::new(zip_bytes);
    let mut archive = zip::ZipArchive::new(reader).map_err(|e| e.to_string())?;
    let _ = fs::create_dir_all(target_dir);

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let Some(safe_rel) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        let out_path = target_dir.join(&safe_rel);
        if entry.is_dir() {
            let _ = fs::create_dir_all(&out_path);
            continue;
        }
        if let Some(parent) = out_path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let mut out_file = File::create(&out_path).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut out_file).map_err(|e| e.to_string())?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&out_path, fs::Permissions::from_mode(0o755));
        }
    }
    Ok(())
}

/// Extrait une archive `.7z` SANS jamais exécuter un installeur : on écrit
/// l'archive dans un dossier temporaire interne puis on la décompresse avec
/// l'extracteur d'archives du système (`tar` libarchive, intégré à
/// Windows 10/11 ; `7z` ou `tar` sous Linux). Seule l'extraction a lieu.
fn extract_7z_bytes(archive_bytes: &[u8], target_dir: &Path, file_name: &str) -> Result<(), String> {
    let tmp_dir = target_dir.join(".retromad-tmp");
    let _ = fs::create_dir_all(&tmp_dir);
    let archive_path = tmp_dir.join(file_name);
    fs::write(&archive_path, archive_bytes).map_err(|e| e.to_string())?;
    let _ = fs::create_dir_all(target_dir);

    let archive_str = archive_path.to_string_lossy().to_string();
    let target_str = target_dir.to_string_lossy().to_string();

    let mut attempts: Vec<(&str, Vec<String>)> = Vec::new();
    if cfg!(target_os = "windows") {
        attempts.push((
            "tar",
            vec![
                "-xf".to_string(),
                archive_str.clone(),
                "-C".to_string(),
                target_str.clone(),
            ],
        ));
    } else {
        attempts.push((
            "7z",
            vec![
                "x".to_string(),
                "-y".to_string(),
                format!("-o{}", target_str),
                archive_str.clone(),
            ],
        ));
        attempts.push((
            "tar",
            vec![
                "-xf".to_string(),
                archive_str.clone(),
                "-C".to_string(),
                target_str.clone(),
            ],
        ));
    }

    let mut last_err = String::new();
    let mut ok = false;
    for (program, args) in attempts {
        match hidden_command(program).args(&args).output() {
            Ok(out) if out.status.success() => {
                ok = true;
                break;
            }
            Ok(out) => {
                last_err = format!(
                    "{} : {}",
                    program,
                    String::from_utf8_lossy(&out.stderr).trim()
                );
            }
            Err(e) => {
                last_err = format!("{} : {}", program, e);
            }
        }
    }

    let _ = fs::remove_dir_all(&tmp_dir);
    if ok {
        Ok(())
    } else {
        Err(format!("Extraction .7z impossible ({})", last_err))
    }
}

/// Télécharge et installe un émulateur autonome depuis sa source officielle,
/// EN INTERNE dans `public/emulators/<dossier>/`. Aucun installeur n'est
/// exécuté : les projets retenus publient des archives portables.
async fn install_standalone(
    storage: &StorageService,
    _client: &reqwest::Client,
    entry: &StandaloneEmu,
) -> bool {
    // Client dédié longues durées (le client du scraper, plafonné à 30 s,
    // faisait échouer les grosses archives sans message).
    let client = download_client();
    let settings = storage.get_settings();
    let emulators_dir = get_emulators_dir(&settings);
    let target_dir = emulators_dir.join(entry.folder);

    let (url, file_name) = match entry.source {
        StandaloneSource::Unavailable => {
            log_install(
                storage,
                &format!(
                    "Aucun téléchargement officiel portable pour {}",
                    entry.exe
                ),
            );
            return false;
        }
        StandaloneSource::Direct(url) => {
            let name = url
                .rsplit('/')
                .next()
                .unwrap_or("emulateur-archive")
                .to_string();
            (url.to_string(), name)
        }
        StandaloneSource::GitHub {
            repo,
            contains,
            excludes,
        } => match resolve_github_asset(client, repo, contains, excludes).await {
            Some(found) => found,
            None => {
                log_install(
                    storage,
                    &format!(
                        "Asset introuvable sur GitHub pour {} ({})",
                        entry.exe, repo
                    ),
                );
                return false;
            }
        },
    };

    log_install(
        storage,
        &format!("Téléchargement de {} depuis {}", entry.exe, url),
    );
    let resp = match client.get(&url).send().await {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            log_install(
                storage,
                &format!("Échec HTTP {} pour {}", r.status(), url),
            );
            return false;
        }
        Err(e) => {
            log_install(
                storage,
                &format!("Erreur réseau pour {} : {}", url, e),
            );
            return false;
        }
    };
    let Ok(bytes) = resp.bytes().await else {
        log_install(storage, &format!("Corps illisible pour {}", entry.exe));
        return false;
    };
    if bytes.is_empty() {
        log_install(storage, &format!("Archive vide pour {}", entry.exe));
        return false;
    }
    log_install(
        storage,
        &format!(
            "{} : {} octets reçus, extraction vers {}",
            entry.exe,
            bytes.len(),
            target_dir.display()
        ),
    );

    let lower_name = file_name.to_lowercase();
    let extracted = if lower_name.ends_with(".zip") {
        extract_zip_preserve(&bytes, &target_dir)
    } else if lower_name.ends_with(".7z") {
        extract_7z_bytes(&bytes, &target_dir, &file_name)
    } else {
        Err(format!("Format d'archive non géré : {}", file_name))
    };
    if let Err(e) = extracted {
        log_install(
            storage,
            &format!("Échec d'extraction pour {} : {}", entry.exe, e),
        );
        return false;
    }

    // Cas xenia : l'archive canary contient `xenia_canary.exe`, RetroMad
    // attend `xenia.exe` — on pose une copie sous le nom attendu, dans le
    // même dossier interne.
    if find_internal_emulator(&settings, entry.folder, entry.exe).is_none() {
        for extra in entry.extra_exes {
            if let Some(found) = find_internal_emulator(&settings, entry.folder, extra) {
                let dest = found.with_file_name(entry.exe);
                if fs::copy(&found, &dest).is_ok() {
                    break;
                }
            }
        }
    }

    let installed = find_internal_emulator(&settings, entry.folder, entry.exe).is_some()
        || entry
            .extra_exes
            .iter()
            .any(|extra| find_internal_emulator(&settings, entry.folder, extra).is_some());
    if installed {
        log_install(
            storage,
            &format!("{} installé dans {}", entry.exe, target_dir.display()),
        );
    } else {
        log_install(
            storage,
            &format!(
                "{} absent après extraction dans {}",
                entry.exe,
                target_dir.display()
            ),
        );
    }
    installed
}

/// Télécharge et installe un cœur Libretro depuis le buildbot officiel,
/// ou un émulateur autonome depuis son archive portable officielle.
pub async fn install_extension(
    storage: &StorageService,
    _client: &reqwest::Client,
    core_name: &str,
) -> bool {
    // Client dédié longues durées pour tous les téléchargements
    // d'extensions (voir `download_client`).
    let client = download_client();

    // Émulateurs autonomes : la clé transmise par l'interface est le nom de
    // l'exécutable (ex. `xenia.exe`) — le catalogue décide de la source.
    if let Some(entry) = standalone_entry(core_name) {
        return install_standalone(storage, client, entry).await;
    }

    if !is_valid_core_name(core_name) {
        eprintln!(
            "[RetroMad Extensions] Nom de cœur invalide rejeté : \"{}\"",
            core_name
        );
        return false;
    }

    let cores_dir = get_cores_dir(storage);
    let download_name = core_download_name(core_name);
    let url = get_core_download_url(download_name);

    let resp = match client.get(&url).send().await {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            eprintln!(
                "[RetroMad Extensions] Échec HTTP {} pour {}",
                r.status(),
                url
            );
            return false;
        }
        Err(e) => {
            eprintln!("[RetroMad Extensions] Erreur réseau pour {} : {}", url, e);
            return false;
        }
    };

    let Ok(bytes) = resp.bytes().await else {
        return false;
    };

    match extract_zip_bytes(&bytes, &cores_dir) {
        Ok(()) => {
            // Cœur renommé sur le buildbot (beetle_* → mednafen_*) : le
            // fichier extrait est renommé sous le nom attendu par RetroMad.
            if download_name != core_name {
                let is_windows = cfg!(target_os = "windows");
                let ext = if is_windows { ".dll" } else { ".so" };
                let downloaded = cores_dir.join(format!("{}{}", download_name, ext));
                let expected = cores_dir.join(format!("{}{}", core_name, ext));
                if downloaded.exists() {
                    let _ = fs::rename(&downloaded, &expected);
                }
            }
            true
        }
        Err(e) => {
            eprintln!(
                "[RetroMad Extensions] Échec décompression ZIP pour {} : {}",
                core_name, e
            );
            false
        }
    }
}

/// Installe l'arborescence des dossiers de ROMs et l'ensemble des cœurs Libretro uniques.
pub async fn install_all_extensions<F>(
    storage: &StorageService,
    client: &reqwest::Client,
    mut on_progress: F,
) -> InstallAllExtensionsResult
where
    F: FnMut(ExtensionProgress),
{
    let all_exts = list_extensions(storage);
    let libretro_exts: Vec<_> = all_exts
        .into_iter()
        .filter(|e| e.core_name.contains("_libretro"))
        .collect();

    let mut seen = HashSet::new();
    let mut unique_cores = Vec::new();
    for ext in &libretro_exts {
        if seen.insert(ext.core_name.clone()) {
            unique_cores.push(ext.core_name.clone());
        }
    }

    let total = unique_cores.len() + 1;
    let mut current = 1usize;
    let mut success = 0usize;
    let mut failed = 0usize;

    on_progress(ExtensionProgress {
        total,
        current,
        current_item: "Arborescence des dossiers de ROMs".to_string(),
        percent: ((current as f64 / total as f64) * 100.0).round() as u32,
        status: "configuring".to_string(),
        message: format!(
            "Génération des {} dossiers de ROMs et fiches d'extensions...",
            builtin_systems().len()
        ),
    });

    let _ = create_roms_folder_structure(storage);

    for core_name in &unique_cores {
        current += 1;
        let related = libretro_exts.iter().find(|e| &e.core_name == core_name);
        let label = related
            .map(|r| format!("{} ({})", r.system_name, core_name))
            .unwrap_or_else(|| core_name.clone());
        let sys_label = related
            .map(|r| r.system_name.as_str())
            .unwrap_or(core_name.as_str());

        on_progress(ExtensionProgress {
            total,
            current,
            current_item: label,
            percent: ((current as f64 / total as f64) * 100.0).round() as u32,
            status: "downloading".to_string(),
            message: format!("Téléchargement du cœur d'émulation pour {}...", sys_label),
        });

        if install_extension(storage, client, core_name).await {
            success += 1;
        } else {
            failed += 1;
        }
    }

    on_progress(ExtensionProgress {
        total,
        current: total,
        current_item: "Installation terminée".to_string(),
        percent: 100,
        status: "complete".to_string(),
        message: format!(
            "Installation terminée ! ({} cœurs Libretro installés, {} échecs)",
            success, failed
        ),
    });

    InstallAllExtensionsResult {
        success,
        failed,
        total: unique_cores.len(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_url_buildbot_et_arborescence_roms() {
        let url = get_core_download_url("snes9x_libretro");
        assert!(url.contains("buildbot.libretro.com"));
        assert!(url.contains("snes9x_libretro"));

        let tmp = tempfile::tempdir().unwrap();
        let storage = StorageService::new(tmp.path().join("data"), tmp.path().join("project"));
        let res = create_roms_folder_structure(&storage);
        assert_eq!(res.total, builtin_systems().len());
        assert_eq!(res.created, builtin_systems().len());

        let list = list_extensions(&storage);
        assert!(list.len() >= 100);
        assert!(list.iter().any(|e| e.id == "snes" && e.core_name == "snes9x_libretro"));
    }

    #[test]
    fn test_alias_coeurs_renommes_buildbot() {
        // Les URL beetle_* répondent 404 sur le buildbot officiel, les
        // mednafen_* répondent 200 (vérifié le 2026-12-29).
        assert_eq!(core_download_name("beetle_pcfx_libretro"), "mednafen_pcfx_libretro");
        assert_eq!(core_download_name("beetle_saturn_libretro"), "mednafen_saturn_libretro");
        assert_eq!(core_download_name("snes9x_libretro"), "snes9x_libretro");
        let url = get_core_download_url(core_download_name("beetle_saturn_libretro"));
        assert!(url.contains("mednafen_saturn_libretro"));
    }

    #[test]
    fn test_catalogue_autonomes() {
        // xenia : source directe canary (branche Windows active selon xenia.jp).
        let xenia = standalone_entry("xenia.exe").expect("xenia au catalogue");
        assert_eq!(xenia.folder, "xenia");
        assert!(matches!(xenia.source, StandaloneSource::Direct(_)));
        // La recherche est insensible à la casse.
        assert!(standalone_entry("XENIA.EXE").is_some());
        assert!(standalone_entry("Cemu.exe").is_some());
        assert!(standalone_entry("rpcs3.exe").is_some());
        assert!(standalone_entry("Vita3K.exe").is_some());
        assert!(standalone_entry("xemu.exe").is_some());
        assert!(standalone_entry("shadps4.exe").is_some());
        // Ryujinx : projet officiel disparu → aucun lien proposé.
        let ryujinx = standalone_entry("Ryujinx.exe").expect("ryujinx au catalogue");
        assert_eq!(ryujinx.source, StandaloneSource::Unavailable);
        // Un cœur Libretro n'est pas un autonome.
        assert!(standalone_entry("snes9x_libretro").is_none());
    }

    #[test]
    fn test_choix_asset_github() {
        let assets = vec![
            (
                "rpcs3-v0.0.44-20788-87c3b58b_win64_msvc.7z".to_string(),
                "https://example.invalid/rpcs3.7z".to_string(),
            ),
            (
                "rpcs3-v0.0.44-20788-87c3b58b_win64_msvc.7z.sha256".to_string(),
                "https://example.invalid/rpcs3.sha".to_string(),
            ),
            (
                "xemu-0.8.141-dbg-windows-x86_64.zip".to_string(),
                "https://example.invalid/dbg.zip".to_string(),
            ),
            (
                "xemu-0.8.141-windows-x86_64.zip".to_string(),
                "https://example.invalid/xemu.zip".to_string(),
            ),
        ];
        let rpcs3 = pick_github_asset(&assets, &["_win64", ".7z"], &[".sha256"])
            .expect("asset rpcs3");
        assert!(rpcs3.0.ends_with("_win64_msvc.7z"));
        let xemu = pick_github_asset(
            &assets,
            &["-windows-x86_64.zip"],
            &["dbg", "pdb", "arm64"],
        )
        .expect("asset xemu");
        assert_eq!(xemu.1, "https://example.invalid/xemu.zip");
    }
}
