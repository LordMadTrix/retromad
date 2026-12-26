//! Gestionnaire natif des extensions et cœurs Libretro en Rust :
//! inventaire, téléchargement depuis `buildbot.libretro.com`, décompression ZIP pure Rust
//! et génération de l'arborescence complète des 119 dossiers de ROMs.

use crate::data::builtin_systems;
use crate::launcher::find_binary_in_path;
use crate::models::{
    ExtensionInfo, ExtensionProgress, InstallAllExtensionsResult, RomsFoldersResult,
};
use crate::storage::StorageService;
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Cursor;
use std::path::{Path, PathBuf};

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

/// Liste l'état d'installation de tous les cœurs Libretro et émulateurs autonomes.
pub fn list_extensions(storage: &StorageService) -> Vec<ExtensionInfo> {
    let is_windows = cfg!(target_os = "windows");
    let cores_dir = get_cores_dir(storage);

    builtin_systems()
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
                }
            } else {
                let standalone_cmd = if core_file.is_empty() {
                    sys.id.clone()
                } else {
                    core_file.clone()
                };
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
                }
            }
        })
        .collect()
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

/// Télécharge et installe un cœur Libretro depuis le buildbot officiel.
pub async fn install_extension(
    storage: &StorageService,
    client: &reqwest::Client,
    core_name: &str,
) -> bool {
    if !is_valid_core_name(core_name) {
        eprintln!(
            "[RetroMad Extensions] Nom de cœur invalide rejeté : \"{}\"",
            core_name
        );
        return false;
    }

    let cores_dir = get_cores_dir(storage);
    let url = get_core_download_url(core_name);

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
        Ok(()) => true,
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
}
