//! Lanceur multiplateforme d'émulateurs (RetroArch, Flatpak, Standalone) en Rust.
//! Configure automatiquement le raccourci arcade universel `Select + Start` et comptabilise les sessions.

use crate::data::{builtin_emulators, builtin_systems};
use crate::models::{AppSettings, EmulatorProfile, Game, LaunchResult};
use crate::storage::StorageService;
use chrono::Utc;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::Instant;

/// Découpe une ligne d'arguments en respectant les guillemets simples et doubles.
pub fn parse_args(command_str: &str) -> Vec<String> {
    let mut args = Vec::new();
    let mut current = String::new();
    let mut in_quote: Option<char> = None;
    let mut had_quote = false;

    for ch in command_str.chars() {
        match in_quote {
            Some(q) => {
                if ch == q {
                    in_quote = None;
                } else {
                    current.push(ch);
                }
            }
            None => {
                if ch == '"' || ch == '\'' {
                    in_quote = Some(ch);
                    had_quote = true;
                } else if ch.is_whitespace() {
                    if !current.is_empty() || had_quote {
                        args.push(std::mem::take(&mut current));
                        had_quote = false;
                    }
                } else {
                    current.push(ch);
                }
            }
        }
    }
    if !current.is_empty() || had_quote {
        args.push(current);
    }
    args
}

/// Construit une `Command` dont la fenêtre console est masquée sous Windows.
///
/// RetroMad est une application GUI (`windows_subsystem = "windows"`) : elle n'a
/// pas de console à hériter. Sans le drapeau `CREATE_NO_WINDOW`, chaque processus
/// enfant console (p. ex. `where.exe` pendant la détection des émulateurs) reçoit
/// une nouvelle fenêtre console visible — au démarrage, la détection enchaînait
/// une quinzaine d'appels et autant de fenêtres qui clignotaient à l'écran.
/// Les flux pipés et le code de retour sont inchangés.
pub fn hidden_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Dossier interne des émulateurs (`public/emulators/` par défaut).
pub fn get_emulators_dir(settings: &AppSettings) -> PathBuf {
    match settings.emulators_dir.as_deref() {
        Some(dir) if !dir.trim().is_empty() => {
            let raw = dir.trim();
            if let Some(rest) = raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
                if let Some(home) = dirs::home_dir() {
                    return home.join(rest);
                }
            }
            PathBuf::from(raw)
        }
        _ => PathBuf::from("public").join("emulators"),
    }
}

/// Recherche un exécutable d'émulateur DANS les dossiers internes de
/// l'application (`public/emulators/<dossier>/<exe>`, recherche récursive
/// peu profonde, nom comparé sans la casse). C'est la source de vérité pour
/// les émulateurs téléchargés par RetroMad : rien ne dépend plus du PATH
/// Windows pour eux.
pub fn find_internal_emulator(
    settings: &AppSettings,
    folder_hint: &str,
    exe_name: &str,
) -> Option<PathBuf> {
    let base = get_emulators_dir(settings);
    let mut roots = vec![base.join(folder_hint), base.clone()];
    roots.dedup();
    for root in roots {
        if !root.is_dir() {
            continue;
        }
        for entry in walkdir::WalkDir::new(&root).max_depth(3).into_iter().flatten() {
            if entry.file_type().is_file()
                && entry
                    .file_name()
                    .to_string_lossy()
                    .eq_ignore_ascii_case(exe_name)
            {
                return Some(entry.path().to_path_buf());
            }
        }
    }
    None
}

/// Recherche un exécutable dans le PATH système (Windows `where`, Linux `which`).
pub fn find_binary_in_path(binary_name: &str) -> Option<String> {
    if binary_name.is_empty()
        || !binary_name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return None;
    }
    let checker = if cfg!(target_os = "windows") {
        "where"
    } else {
        "which"
    };
    let output = hidden_command(checker)
        .arg(binary_name)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let first_line = String::from_utf8_lossy(&output.stdout)
        .lines()
        .next()?
        .trim()
        .to_string();
    if first_line.is_empty() || !Path::new(&first_line).exists() {
        None
    } else {
        Some(first_line)
    }
}

/// Détecte automatiquement les émulateurs installés sur la machine hôte.
pub fn detect_installed_emulators(
    storage: &StorageService,
    settings: &AppSettings,
) -> Vec<EmulatorProfile> {
    let is_windows = cfg!(target_os = "windows");
    let profiles = storage.get_emulators();

    profiles
        .into_iter()
        .map(|mut emu| {
            let exe = if is_windows {
                emu.executable_windows.clone()
            } else {
                emu.executable_linux.clone()
            };

            if exe.is_empty() {
                emu.is_detected = Some(false);
                emu.detected_path = None;
                return emu;
            }

            let mut detected = false;
            let mut detected_path: Option<String> = None;

            // Priorité aux dossiers INTERNES de l'application : un émulateur
            // téléchargé par RetroMad vit dans `public/emulators/` et doit
            // être détecté là, pas via le PATH Windows.
            let internal = if Path::new(&exe).is_absolute() {
                Path::new(&exe)
                    .file_name()
                    .map(|f| f.to_string_lossy().to_string())
                    .and_then(|fname| find_internal_emulator(settings, &emu.id, &fname))
            } else {
                find_internal_emulator(settings, &emu.id, &exe)
            };

            if let Some(found) = internal {
                detected = true;
                detected_path = Some(found.to_string_lossy().to_string());
            } else if !is_windows && emu.category == "flatpak" {
                if let Ok(status) = hidden_command("flatpak")
                    .args(["info", "org.libretro.RetroArch"])
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status()
                {
                    if status.success() {
                        detected = true;
                        detected_path = Some("Flatpak: org.libretro.RetroArch".to_string());
                    }
                }
            } else if Path::new(&exe).is_absolute() {
                if Path::new(&exe).exists() {
                    detected = true;
                    detected_path = Some(exe.clone());
                } else if emu.id == "retroarch" && Path::new(&settings.retroarch_path).exists() {
                    detected = true;
                    detected_path = Some(settings.retroarch_path.clone());
                }
            } else if let Some(found) = find_binary_in_path(&exe) {
                detected = true;
                detected_path = Some(found);
            }

            emu.is_detected = Some(detected);
            emu.detected_path = detected_path.or_else(|| if detected { Some(exe) } else { None });
            emu
        })
        .collect()
}

/// Lance une ROM avec l'émulateur configuré et enregistre la session de jeu.
pub fn launch_game(
    storage: Arc<StorageService>,
    mut game: Game,
    preferred_emulator_id: Option<String>,
) -> LaunchResult {
    let settings = storage.get_settings();
    let systems = storage.get_systems();
    let system = systems
        .iter()
        .find(|s| s.id == game.system_id)
        .or_else(|| builtin_systems().iter().find(|s| s.id == game.system_id));

    let Some(system) = system else {
        return LaunchResult {
            success: false,
            message: format!("Système inconnu : {}", game.system_id),
        };
    };

    let rom_path = PathBuf::from(&game.path);
    if !rom_path.exists() {
        return LaunchResult {
            success: false,
            message: format!("Fichier ROM introuvable : {}", game.path),
        };
    }

    let is_windows = cfg!(target_os = "windows");
    let core_name = if is_windows {
        &system.default_core_windows
    } else {
        &system.default_core_linux
    };
    let core_path = Path::new(&settings.retroarch_cores_dir).join(core_name);

    let target_emu_id = preferred_emulator_id
        .or_else(|| {
            settings
                .system_launchers
                .as_ref()
                .and_then(|m| m.get(&game.system_id).cloned())
        })
        .unwrap_or_else(|| "retroarch".to_string());

    let emulators = storage.get_emulators();
    let emu_profile = emulators
        .iter()
        .find(|e| e.id == target_emu_id)
        .or_else(|| emulators.first())
        .or_else(|| builtin_emulators().first())
        .expect("Profil d'émulateur par défaut manquant");

    let mut executable = if is_windows {
        emu_profile.executable_windows.clone()
    } else {
        emu_profile.executable_linux.clone()
    };
    let template = if is_windows {
        &emu_profile.args_template_windows
    } else {
        &emu_profile.args_template_linux
    };

    if emu_profile.id == "retroarch" && !settings.retroarch_path.trim().is_empty() {
        executable = settings.retroarch_path.clone();
    }

    let core_path_str = core_path.to_string_lossy().to_string();
    let resolved_core_path = if core_path.exists() {
        &core_path_str
    } else {
        core_name
    };

    let resolved_template = template
        .replace("{rom}", &game.path)
        .replace("{corePath}", resolved_core_path)
        .replace("{coreName}", core_name)
        .replace("{core}", &core_path_str);

    let mut args = parse_args(&resolved_template);

    // Génération automatique des raccourcis arcade universels (Select + Start = Quitter)
    if emu_profile.id == "retroarch" {
        let hotkeys_cfg_path = storage.media_dir.join("arcade_hotkeys.cfg");
        let cfg_content = [
            "# Raccourcis Arcade Universels RetroMad (Sortie directe et ergonomie Kiosk)",
            "input_enable_hotkey_btn = \"8\"",
            "input_exit_emulator_btn = \"9\"",
            "input_exit_emulator = \"escape\"",
            "input_menu_toggle_btn = \"3\"",
            "input_save_state_btn = \"5\"",
            "input_load_state_btn = \"4\"",
            "input_rewind_btn = \"2\"",
            "input_pause_toggle_btn = \"0\"",
            "quit_press_twice = \"false\"",
        ]
        .join("\n");

        if fs::write(&hotkeys_cfg_path, cfg_content).is_ok()
            && !args.iter().any(|a| a == "--appendconfig")
        {
            args.push("--appendconfig".to_string());
            args.push(hotkeys_cfg_path.to_string_lossy().to_string());
        }
    }

    // Résolution INTERNE d'abord : un exécutable nu (ou un chemin absolu
    // disparu) est recherché dans `public/emulators/` avant tout repli,
    // pour que les émulateurs téléchargés par RetroMad se lancent sans
    // dépendre du PATH Windows.
    {
        let exe_path = Path::new(&executable);
        let needs_internal = !exe_path.is_absolute() || !exe_path.exists();
        if needs_internal {
            let fname = exe_path
                .file_name()
                .map(|f| f.to_string_lossy().to_string())
                .unwrap_or_else(|| executable.clone());
            if let Some(found) = find_internal_emulator(&settings, &emu_profile.id, &fname) {
                executable = found.to_string_lossy().to_string();
            }
        }
    }

    if Path::new(&executable).is_absolute() && !Path::new(&executable).exists() {
        return LaunchResult {
            success: false,
            message: format!(
                "L'exécutable \"{}\" est introuvable. Installez {} ou configurez son chemin dans les paramètres.",
                executable, emu_profile.name
            ),
        };
    }

    let start_instant = Instant::now();
    let mut cmd = Command::new(&executable);
    cmd.args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(err) => {
            return LaunchResult {
                success: false,
                message: format!("Impossible de démarrer {} : {}", emu_profile.name, err),
            };
        }
    };

    // Comptabilisation immédiate du lancement
    game.play_count = game.play_count.saturating_add(1);
    game.last_played = Some(Utc::now().to_rfc3339());
    let game_id = game.id.clone();
    let game_title = game.title.clone();
    let emu_name = emu_profile.name.clone();

    let mut saved_games = storage.get_games();
    if let Some(slot) = saved_games.iter_mut().find(|g| g.id == game_id) {
        slot.play_count = game.play_count;
        slot.last_played.clone_from(&game.last_played);
        storage.save_games(&saved_games);
    }

    // Suivi non-bloquant de la durée réelle de la partie jusqu'à la fermeture de l'émulateur
    let storage_bg = Arc::clone(&storage);
    std::thread::spawn(move || {
        let _ = child.wait();
        let elapsed_mins = ((start_instant.elapsed().as_secs_f64() / 60.0).round() as u32).max(1);
        println!(
            "[RetroMad Launcher] Fin de session pour \"{}\" : {} minute(s) de jeu.",
            game_title, elapsed_mins
        );
        let mut fresh_games = storage_bg.get_games();
        if let Some(target) = fresh_games.iter_mut().find(|g| g.id == game_id) {
            target.play_time_minutes =
                Some(target.play_time_minutes.unwrap_or(0).saturating_add(elapsed_mins));
            storage_bg.save_games(&fresh_games);
        }
    });

    LaunchResult {
        success: true,
        message: format!("Lancement de \"{}\" avec {}", game.title, emu_name),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_tokenisation_arguments_lanceur() {
        let parsed = parse_args("-L /cores/snes9x_libretro.so \"/games/Super Mario World.sfc\"");
        assert_eq!(parsed.len(), 3);
        assert_eq!(parsed[0], "-L");
        assert_eq!(parsed[1], "/cores/snes9x_libretro.so");
        assert_eq!(parsed[2], "/games/Super Mario World.sfc");
    }
}
