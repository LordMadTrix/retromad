//! Détection Plug & Play des clés USB / supports amovibles (Windows & Linux)
//! et import automatique en 1 clic des ROMs dans les dossiers consoles appropriés.

use crate::models::{UsbDriveInfo, UsbImportResult};
use crate::scanner::{scan_and_merge_roms, scan_directory};
use crate::storage::StorageService;
use std::fs;
use std::path::{Path, PathBuf};

/// Liste les répertoires racines des supports amovibles montés (Windows `DRIVE_REMOVABLE` & Linux `/media`, `/run/media`).
fn candidate_usb_roots() -> Vec<(PathBuf, String)> {
    let mut roots = Vec::new();

    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives};
        const DRIVE_REMOVABLE: u32 = 2;

        // SAFETY: Appels Win32 en lecture seule sans pointeur mutable externe.
        unsafe {
            let mask = GetLogicalDrives();
            for i in 0..26u32 {
                if (mask & (1 << i)) != 0 {
                    let letter = (b'A' + i as u8) as char;
                    if letter == 'A' || letter == 'B' || letter == 'C' {
                        continue;
                    }
                    let wide: [u16; 4] = [letter as u16, b':' as u16, b'\\' as u16, 0];
                    let dtype = GetDriveTypeW(wide.as_ptr());
                    if dtype == DRIVE_REMOVABLE {
                        let drive_str = format!("{}:\\", letter);
                        let label = format!("Clé USB ({}:)", letter);
                        roots.push((PathBuf::from(drive_str), label));
                    }
                }
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        // Nom de l'utilisateur courant, resolu dynamiquement (aucun nom
        // code en dur) : variables d'environnement, sinon dossier personnel.
        let user = std::env::var("USER")
            .or_else(|_| std::env::var("USERNAME"))
            .or_else(|_| {
                std::env::var("HOME").map(|home| {
                    PathBuf::from(&home)
                        .file_name()
                        .map(|n| n.to_string_lossy().to_string())
                        .unwrap_or_default()
                })
            })
            .unwrap_or_default();
        let mut media_bases = vec![PathBuf::from("/media"), PathBuf::from("/run/media")];
        if !user.is_empty() {
            media_bases.insert(0, PathBuf::from("/media").join(&user));
            media_bases.push(PathBuf::from("/run/media").join(&user));
        }

        for base in media_bases {
            if let Ok(entries) = fs::read_dir(&base) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.is_dir() {
                        let label = p
                            .file_name()
                            .and_then(|n| n.to_str())
                            .unwrap_or("USB")
                            .to_string();
                        if !roots.iter().any(|(existing, _)| existing == &p) {
                            roots.push((p, label));
                        }
                    }
                }
            }
        }
    }

    roots
}

/// Détecte les clés USB contenant des ROMs reconnues.
pub fn detect_usb_drives() -> Vec<UsbDriveInfo> {
    let mut detected = Vec::new();
    for (drive_path, label) in candidate_usb_roots() {
        let scanned = scan_directory(&drive_path, |_, _| {});
        if !scanned.is_empty() {
            detected.push(UsbDriveInfo {
                path: drive_path.to_string_lossy().to_string(),
                label,
                roms_count: scanned.len(),
            });
        }
    }
    detected
}

/// Importe toutes les ROMs détectées sur une clé USB vers les sous-dossiers consoles de RetroMad.
pub fn import_from_usb(storage: &StorageService, usb_path: &str) -> UsbImportResult {
    let src_root = Path::new(usb_path);
    if usb_path.trim().is_empty() || !src_root.exists() {
        return UsbImportResult {
            success: false,
            imported: 0,
            total: None,
            games: None,
            message: Some("Chemin USB invalide".to_string()),
        };
    }

    let settings = storage.get_settings();
    let roms_dir = if settings.roms_dir.trim().is_empty() {
        storage.project_root.join("public").join("roms")
    } else {
        PathBuf::from(&settings.roms_dir)
    };

    let scanned = scan_directory(src_root, |_, _| {});
    let total = scanned.len();
    let mut imported_count = 0usize;

    for game in &scanned {
        let target_dir = roms_dir.join(&game.system_id);
        let _ = fs::create_dir_all(&target_dir);
        let Some(fname) = Path::new(&game.path).file_name() else {
            continue;
        };
        let target_path = target_dir.join(fname);
        if !target_path.exists() && fs::copy(&game.path, &target_path).is_ok() {
            imported_count += 1;
        }
    }

    let updated_games = scan_and_merge_roms(storage, |_, _| {});
    UsbImportResult {
        success: true,
        imported: imported_count,
        total: Some(total),
        games: Some(updated_games),
        message: None,
    }
}
