//! Vérificateur de conformité des BIOS et calcul MD5 en flux (streaming).

use crate::data::builtin_bios_definitions;
use crate::models::BiosStatus;
use md5::{Digest, Md5};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};

/// Calcule l'empreinte MD5 hexadécimale minuscule complète d'un fichier BIOS.
pub fn calculate_md5(file_path: &Path) -> String {
    let Ok(mut file) = File::open(file_path) else {
        return String::new();
    };
    let mut hasher = Md5::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        match file.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => hasher.update(&buf[..n]),
            Err(_) => return String::new(),
        }
    }
    format!("{:x}", hasher.finalize())
}

/// Analyse le répertoire BIOS (ainsi que les sous-dossiers `<biosDir>/<systemId>/`)
/// et retourne le statut de conformité pour chaque BIOS référencé.
pub fn check_bios_directory(bios_dir: &Path) -> Vec<BiosStatus> {
    let mut existing_files: HashMap<String, PathBuf> = HashMap::new();

    if bios_dir.exists() {
        if let Ok(entries) = fs::read_dir(bios_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_file() {
                    if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                        existing_files.insert(name.to_ascii_lowercase(), p);
                    }
                } else if p.is_dir() {
                    if let Ok(sub_entries) = fs::read_dir(&p) {
                        for sub in sub_entries.flatten() {
                            let sp = sub.path();
                            if sp.is_file() {
                                if let Some(name) = sp.file_name().and_then(|n| n.to_str()) {
                                    existing_files
                                        .entry(name.to_ascii_lowercase())
                                        .or_insert(sp);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    builtin_bios_definitions()
        .iter()
        .map(|def| {
            let lower = def.filename.to_ascii_lowercase();
            if let Some(found_path) = existing_files.get(&lower) {
                let (actual_md5, md5_match) = if let Some(expected) = &def.md5 {
                    let actual = calculate_md5(found_path);
                    let matches = !actual.is_empty() && actual.eq_ignore_ascii_case(expected);
                    (Some(actual), Some(matches))
                } else {
                    (None, None)
                };

                BiosStatus {
                    system_id: def.system_id.clone(),
                    system_name: def.system_name.clone(),
                    filename: def.filename.clone(),
                    description: def.description.clone(),
                    expected_md5: def.md5.clone(),
                    found: true,
                    actual_md5,
                    md5_match,
                    path: Some(found_path.to_string_lossy().to_string()),
                    optional: def.optional.unwrap_or(false),
                }
            } else {
                BiosStatus {
                    system_id: def.system_id.clone(),
                    system_name: def.system_name.clone(),
                    filename: def.filename.clone(),
                    description: def.description.clone(),
                    expected_md5: def.md5.clone(),
                    found: false,
                    actual_md5: None,
                    md5_match: None,
                    path: None,
                    optional: def.optional.unwrap_or(false),
                }
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_verification_md5_bios() {
        let tmp = tempfile::tempdir().unwrap();
        let bios_file = tmp.path().join("scph5501.bin");
        fs::write(&bios_file, b"bios_test_payload").unwrap();

        let md5 = calculate_md5(&bios_file);
        assert_eq!(md5.len(), 32);

        let statuses = check_bios_directory(tmp.path());
        let psx_bios = statuses.iter().find(|b| b.filename == "scph5501.bin").unwrap();
        assert!(psx_bios.found);
        assert_eq!(psx_bios.md5_match, Some(false));
    }
}
