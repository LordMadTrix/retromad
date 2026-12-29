//! Service asynchrone de scraping multimédia et de correspondance floue en Rust :
//! - Libretro Thumbnails CDN (gratuit, sans clé, cache d'index sur disque + `tree-list` GitHub)
//! - ScreenScraper.fr API v2 (métadonnées françaises, vidéos MP4, notices PDF, boîtes 3D, wheels)
//! - Manuels PDF ouverts (Archive.org & Libretro Docs)
//! - Détection locale compatible Batocera / RetroPie / EmulationStation
//! - Calcul de similarité floue (CamelCase + sous-chaîne + Jaccard tokens + coefficient de Dice)

use crate::data::builtin_systems;
use crate::models::{
    AppSettings, Game, GameMedia, GameMetadata, ScrapeCandidate, ScrapeCandidateExtra,
};
use crate::storage::StorageService;
use chrono::Utc;
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub struct ScraperService {
    pub client: reqwest::Client,
    index_cache: Mutex<HashMap<String, Vec<String>>>,
}

impl Default for ScraperService {
    fn default() -> Self {
        Self::new()
    }
}

impl ScraperService {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) RetroMad-RustScraper/2.0")
            .redirect(reqwest::redirect::Policy::limited(5))
            .timeout(Duration::from_secs(30))
            .build()
            .expect("Impossible d'initialiser le client HTTP reqwest");

        Self {
            client,
            index_cache: Mutex::new(HashMap::new()),
        }
    }

    /// Télécharge un média distant vers `dest_path` de façon atomique (sans jamais laisser de fichier partiel).
    pub async fn download_file(&self, url: &str, dest_path: &Path, timeout_ms: u64) -> bool {
        let resp = match self
            .client
            .get(url)
            .timeout(Duration::from_millis(timeout_ms))
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => r,
            _ => return false,
        };

        let Ok(bytes) = resp.bytes().await else {
            return false;
        };
        if bytes.is_empty() {
            return false;
        }

        if let Some(parent) = dest_path.parent() {
            let _ = fs::create_dir_all(parent);
        }

        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let tmp_path = dest_path.with_file_name(format!(
            "{}.{}.{}.download",
            dest_path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("asset"),
            std::process::id(),
            nanos
        ));

        if fs::write(&tmp_path, &bytes).is_err() {
            let _ = fs::remove_file(&tmp_path);
            return false;
        }

        if fs::rename(&tmp_path, dest_path).is_err() {
            if dest_path.exists() {
                let _ = fs::remove_file(dest_path);
            }
            if fs::rename(&tmp_path, dest_path).is_err() {
                let _ = fs::remove_file(&tmp_path);
                return false;
            }
        }

        true
    }

    /// Détecte les médias stockés localement à côté de la ROM ou dans le cache centralisé.
    pub fn detect_local_media(&self, storage: &StorageService, game: &Game) -> GameMedia {
        let mut media = game.media.clone();
        let rom_dir = Path::new(&game.path)
            .parent()
            .unwrap_or_else(|| Path::new(""));
        let stem = Path::new(&game.filename)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(&game.title);

        let resolve_rel = |p: &Path, subfolder: &str| -> String {
            if p.starts_with(&storage.media_dir) {
                if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                    return format!("media/{}/{}", subfolder, name);
                }
            }
            p.to_string_lossy().to_string()
        };

        let video_candidates = [
            storage
                .media_dir
                .join("videos")
                .join(format!("{}.mp4", game.id)),
            storage
                .media_dir
                .join("videos")
                .join(format!("{}.webm", game.id)),
            rom_dir.join(format!("{}.mp4", stem)),
            rom_dir.join(format!("{}-video.mp4", stem)),
            rom_dir.join("videos").join(format!("{}.mp4", stem)),
            rom_dir.join("snap").join(format!("{}.mp4", stem)),
            storage
                .project_root
                .join("public")
                .join("videos")
                .join(format!("{}.mp4", game.id)),
        ];
        for cand in &video_candidates {
            if cand.is_file() {
                media.video = Some(resolve_rel(cand, "videos"));
                break;
            }
        }

        let manual_candidates = [
            storage
                .media_dir
                .join("manuals")
                .join(format!("{}.pdf", game.id)),
            rom_dir.join(format!("{}.pdf", stem)),
            rom_dir.join(format!("{}-manual.pdf", stem)),
            rom_dir.join("manuals").join(format!("{}.pdf", stem)),
            storage
                .project_root
                .join("public")
                .join("manuals")
                .join(format!("{}.pdf", stem)),
            storage
                .project_root
                .join("public")
                .join("manuals")
                .join(format!("{}.pdf", game.id)),
        ];
        for cand in &manual_candidates {
            if cand.is_file() {
                media.manual = Some(resolve_rel(cand, "manuals"));
                break;
            }
        }

        let box3d_candidates = [
            storage
                .media_dir
                .join("boxarts3d")
                .join(format!("{}.png", game.id)),
            rom_dir.join("box3d").join(format!("{}.png", stem)),
            rom_dir.join(format!("{}-3d.png", stem)),
        ];
        for cand in &box3d_candidates {
            if cand.is_file() {
                media.boxart3d = Some(resolve_rel(cand, "boxarts3d"));
                break;
            }
        }

        let title_candidates = [
            storage
                .media_dir
                .join("titles")
                .join(format!("{}.png", game.id)),
            rom_dir.join("titles").join(format!("{}.png", stem)),
        ];
        for cand in &title_candidates {
            if cand.is_file() {
                media.title_screen = Some(resolve_rel(cand, "titles"));
                break;
            }
        }

        let wheel_candidates = [
            storage
                .media_dir
                .join("wheels")
                .join(format!("{}.png", game.id)),
            rom_dir.join("wheels").join(format!("{}.png", stem)),
        ];
        for cand in &wheel_candidates {
            if cand.is_file() {
                media.wheel = Some(resolve_rel(cand, "wheels"));
                break;
            }
        }

        // Marquee (V3) : cache centralisé ou dossier `marquee(s)` de la ROM.
        let marquee_candidates = [
            storage
                .media_dir
                .join("marquees")
                .join(format!("{}.png", game.id)),
            rom_dir.join("marquees").join(format!("{}.png", stem)),
            rom_dir.join("marquee").join(format!("{}.png", stem)),
            rom_dir.join(format!("{}-marquee.png", stem)),
        ];
        for cand in &marquee_candidates {
            if cand.is_file() {
                media.marquee = Some(resolve_rel(cand, "marquees"));
                break;
            }
        }

        media
    }

    /// Récupère (avec cache mémoire + cache disque 14 jours) l'index d'un dépôt `libretro-thumbnails`.
    pub async fn get_libretro_index(
        &self,
        storage: &StorageService,
        libretro_system: &str,
        folder: &str,
    ) -> Vec<String> {
        let cache_key = format!("{}/{}", libretro_system, folder);
        if let Ok(guard) = self.index_cache.lock() {
            if let Some(cached) = guard.get(&cache_key) {
                if !cached.is_empty() {
                    return cached.clone();
                }
            }
        }

        let disk_cache = storage
            .media_dir
            .join(format!(".idx-{}-{}.json", libretro_system, folder));
        if let Ok(meta) = fs::metadata(&disk_cache) {
            if let Ok(modified) = meta.modified() {
                if modified.elapsed().unwrap_or(Duration::MAX) < Duration::from_secs(14 * 86400) {
                    if let Ok(raw) = fs::read_to_string(&disk_cache) {
                        if let Ok(parsed) = serde_json::from_str::<Vec<String>>(&raw) {
                            if !parsed.is_empty() {
                                if let Ok(mut guard) = self.index_cache.lock() {
                                    guard.insert(cache_key, parsed.clone());
                                }
                                return parsed;
                            }
                        }
                    }
                }
            }
        }

        let mut names = Vec::new();
        static RE_TREE: OnceLock<Regex> = OnceLock::new();
        let re_tree = RE_TREE.get_or_init(|| Regex::new(r"tree-list/([a-f0-9]+)").unwrap());

        // 1. Récupération rapide via GitHub tree-list (sans limite de quota API)
        let find_url = format!(
            "https://github.com/libretro-thumbnails/{}/find/master",
            libretro_system
        );
        if let Ok(res) = self
            .client
            .get(&find_url)
            .timeout(Duration::from_secs(12))
            .send()
            .await
        {
            if res.status().is_success() {
                if let Ok(html) = res.text().await {
                    if let Some(caps) = re_tree.captures(&html) {
                        let commit_hash = &caps[1];
                        let list_url = format!(
                            "https://github.com/libretro-thumbnails/{}/tree-list/{}",
                            libretro_system, commit_hash
                        );
                        if let Ok(list_res) = self
                            .client
                            .get(&list_url)
                            .header("Accept", "application/json")
                            .timeout(Duration::from_secs(15))
                            .send()
                            .await
                        {
                            if let Ok(json_val) = list_res.json::<serde_json::Value>().await {
                                let prefix = format!("{}/", folder);
                                if let Some(paths) =
                                    json_val.get("paths").and_then(|v| v.as_array())
                                {
                                    for p in paths {
                                        if let Some(s) = p.as_str() {
                                            if let Some(rest) = s.strip_prefix(&prefix) {
                                                names.push(rest.to_string());
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // 2. Repli API GitHub Contents si tree-list indisponible
        if names.is_empty() {
            for page in 1..=4 {
                let api_url = format!(
                    "https://api.github.com/repos/libretro-thumbnails/{}/contents/{}?per_page=1000&page={}",
                    libretro_system, folder, page
                );
                let Ok(res) = self
                    .client
                    .get(&api_url)
                    .header("Accept", "application/vnd.github+json")
                    .timeout(Duration::from_secs(10))
                    .send()
                    .await
                else {
                    break;
                };
                if !res.status().is_success() {
                    break;
                }
                let Ok(arr) = res.json::<Vec<serde_json::Value>>().await else {
                    break;
                };
                if arr.is_empty() {
                    break;
                }
                let count = arr.len();
                for item in arr {
                    if let Some(n) = item.get("name").and_then(|v| v.as_str()) {
                        names.push(n.to_string());
                    }
                }
                if count < 1000 {
                    break;
                }
            }
        }

        if !names.is_empty() {
            if let Ok(mut guard) = self.index_cache.lock() {
                guard.insert(cache_key, names.clone());
            }
            if let Ok(serialized) = serde_json::to_string(&names) {
                let _ = fs::write(&disk_cache, serialized);
            }
        }

        names
    }

    /// Scrape les jaquettes 2D, captures en jeu et écrans-titres depuis Libretro CDN.
    pub async fn scrape_libretro(&self, storage: &StorageService, game: &Game) -> GameMedia {
        let mut media = game.media.clone();
        let Some(system) = builtin_systems().iter().find(|s| s.id == game.system_id) else {
            return media;
        };

        let libretro_system = &system.libretro_system_name;
        if libretro_system.is_empty() {
            return media;
        }
        let base_url = format!(
            "https://raw.githubusercontent.com/libretro-thumbnails/{}/master",
            libretro_system
        );

        let ref_name = if game.filename.is_empty() {
            &game.title
        } else {
            &game.filename
        };
        let lower_ref = ref_name.to_ascii_lowercase();
        let region_tags: &[&str] = if lower_ref.contains("usa") || lower_ref.contains("(u)") {
            &[
                " (USA)",
                " (USA, Europe)",
                " (World)",
                " (Europe)",
                " (Japan)",
                "",
            ]
        } else if lower_ref.contains("europe")
            || lower_ref.contains("france")
            || lower_ref.contains("(e)")
            || lower_ref.contains("(fr)")
        {
            &[
                " (Europe)",
                " (Europe, USA)",
                " (USA, Europe)",
                " (World)",
                " (USA)",
                " (France)",
                " (Japan)",
                "",
            ]
        } else if lower_ref.contains("japan") || lower_ref.contains("(j)") {
            &[" (Japan)", " (Japan, USA)", " (World)", " (USA)", " (Europe)", ""]
        } else if lower_ref.contains("world") || lower_ref.contains("(w)") {
            &[" (World)", " (USA)", " (Europe)", " (Japan)", ""]
        } else {
            &[
                " (Europe)",
                " (USA)",
                " (USA, Europe)",
                " (World)",
                " (Japan)",
                "",
            ]
        };

        let base = if game.clean_title.is_empty() {
            game.title.clone()
        } else {
            game.clean_title.clone()
        };

        let mut name_bases = Vec::new();
        let mut push_unique = |s: String| {
            if !s.is_empty() && !name_bases.contains(&s) {
                name_bases.push(s);
            }
        };

        push_unique(base.clone());
        let split_camel = split_camel_case(&base);
        if split_camel != base {
            push_unique(split_camel.clone());
        }
        if let Some(stripped) = base.strip_suffix(", The") {
            push_unique(format!("The {}", stripped.trim()));
        }
        if let Some(stripped) = base.strip_prefix("The ") {
            push_unique(format!("{}, The", stripped.trim()));
            push_unique(stripped.trim().to_string());
        }
        push_unique(base.replace("Bros", "Bros.").replace("Dr", "Dr."));

        let mut candidates = Vec::new();
        if !game.title.is_empty() {
            candidates.push(game.title.clone());
        }
        for nb in &name_bases {
            for tag in region_tags {
                let c = format!("{}{}", nb, tag);
                if !candidates.contains(&c) {
                    candidates.push(c);
                }
            }
        }

        let sanitize_libretro = |name: &str| -> String {
            name.chars()
                .map(|c| {
                    if matches!(c, ':' | '/' | '\\' | '*' | '?' | '"' | '<' | '>' | '|' | '&') {
                        '_'
                    } else {
                        c
                    }
                })
                .collect()
        };

        let boxart_dest = storage
            .media_dir
            .join("boxarts")
            .join(format!("{}.png", game.id));
        let snap_dest = storage
            .media_dir
            .join("snaps")
            .join(format!("{}.png", game.id));
        let title_dest = storage
            .media_dir
            .join("titles")
            .join(format!("{}.png", game.id));

        let mut found_boxart = boxart_dest.is_file();
        let mut found_snap = snap_dest.is_file();
        let mut found_title = title_dest.is_file();

        if !found_boxart {
            for cand in &candidates {
                let safe = sanitize_libretro(cand);
                let url = format!(
                    "{}/Named_Boxarts/{}.png",
                    base_url,
                    urlencoding::encode(&safe)
                );
                if self.download_file(&url, &boxart_dest, 15000).await {
                    found_boxart = true;
                    break;
                }
            }

            if !found_boxart {
                let wanted = normalize_words(&base);
                if !wanted.is_empty() {
                    let index = self
                        .get_libretro_index(storage, libretro_system, "Named_Boxarts")
                        .await;
                    if let Some(matched) = index.iter().find(|entry| {
                        let stem = entry.strip_suffix(".png").unwrap_or(entry);
                        normalize_words(stem).starts_with(&wanted)
                    }) {
                        let stem = matched.strip_suffix(".png").unwrap_or(matched);
                        let url = format!(
                            "{}/Named_Boxarts/{}.png",
                            base_url,
                            urlencoding::encode(stem)
                        );
                        if self.download_file(&url, &boxart_dest, 15000).await {
                            found_boxart = true;
                        }
                    }
                }
            }
        }

        if !found_snap {
            for cand in candidates.iter().take(12) {
                let safe = sanitize_libretro(cand);
                let url = format!(
                    "{}/Named_Snaps/{}.png",
                    base_url,
                    urlencoding::encode(&safe)
                );
                if self.download_file(&url, &snap_dest, 12000).await {
                    found_snap = true;
                    break;
                }
            }
        }

        if !found_title {
            for cand in candidates.iter().take(12) {
                let safe = sanitize_libretro(cand);
                let url = format!(
                    "{}/Named_Titles/{}.png",
                    base_url,
                    urlencoding::encode(&safe)
                );
                if self.download_file(&url, &title_dest, 12000).await {
                    found_title = true;
                    break;
                }
            }
        }

        if found_boxart {
            media.boxart2d = Some(format!("media/boxarts/{}.png", game.id));
        }
        if found_snap {
            media.snap = Some(format!("media/snaps/{}.png", game.id));
        }
        if found_title {
            media.title_screen = Some(format!("media/titles/{}.png", game.id));
        }

        media
    }

    /// Scrape ScreenScraper.fr (métadonnées FR, vidéos, manuels PDF, boîtes 3D, wheels, fanarts).
    pub async fn scrape_screenscraper(
        &self,
        storage: &StorageService,
        game: &Game,
        user: &str,
        pass: &str,
    ) -> (GameMetadata, GameMedia) {
        let mut metadata = game.metadata.clone();
        let mut media = game.media.clone();

        if user.trim().is_empty() || pass.trim().is_empty() {
            return (metadata, media);
        }

        let url = format!(
            "https://api.screenscraper.fr/api2/jeuInfos.php?devid=anonymous&devpassword=anonymous&softname=RetroMad&output=json&ssid={}&sspassword={}&romnom={}&crc={}&md5={}",
            urlencoding::encode(user),
            urlencoding::encode(pass),
            urlencoding::encode(&game.filename),
            game.crc32.as_deref().unwrap_or(""),
            game.md5.as_deref().unwrap_or("")
        );

        let Ok(resp) = self.client.get(&url).send().await else {
            return (metadata, media);
        };
        if !resp.status().is_success() {
            return (metadata, media);
        }
        let Ok(data) = resp.json::<serde_json::Value>().await else {
            return (metadata, media);
        };
        let Some(jeu) = data.pointer("/response/jeu") else {
            return (metadata, media);
        };

        if let Some(d) = jeu
            .pointer("/dates/0/text")
            .and_then(|v| v.as_str())
        {
            metadata.release_date = Some(d.to_string());
        }
        if let Some(dev) = jeu.pointer("/developpeur/text").and_then(|v| v.as_str()) {
            metadata.developer = Some(dev.to_string());
        }
        if let Some(ed) = jeu.pointer("/editeur/text").and_then(|v| v.as_str()) {
            metadata.publisher = Some(ed.to_string());
        }
        if let Some(players) = jeu.pointer("/joueurs/text").and_then(|v| v.as_str()) {
            metadata.players = Some(players.to_string());
        }
        if let Some(note_str) = jeu.pointer("/note/text").and_then(|v| v.as_str()) {
            if let Ok(n) = note_str.parse::<f64>() {
                metadata.rating = Some(((n * 5.0).round() as u32).min(100));
            }
        }
        if let Some(pegi) = jeu
            .pointer("/classification/pegi/text")
            .and_then(|v| v.as_str())
        {
            metadata.esrb_or_pegi = Some(format!("PEGI {}", pegi));
        } else if let Some(esrb) = jeu
            .pointer("/classification/esrb/text")
            .and_then(|v| v.as_str())
        {
            metadata.esrb_or_pegi = Some(format!("ESRB {}", esrb));
        }

        if let Some(genres_arr) = jeu.get("genres").and_then(|v| v.as_array()) {
            let mut genres = Vec::new();
            for g in genres_arr {
                if let Some(noms) = g.get("noms").and_then(|v| v.as_array()) {
                    let fr = noms
                        .iter()
                        .find(|n| n.get("langue").and_then(|l| l.as_str()) == Some("fr"))
                        .and_then(|n| n.get("text").and_then(|t| t.as_str()));
                    let fallback = noms
                        .first()
                        .and_then(|n| n.get("text").and_then(|t| t.as_str()));
                    if let Some(label) = fr.or(fallback) {
                        genres.push(label.to_string());
                    }
                }
            }
            if !genres.is_empty() {
                metadata.genres = Some(genres);
            }
        }

        if let Some(syn_arr) = jeu.get("synopsis").and_then(|v| v.as_array()) {
            let fr = syn_arr
                .iter()
                .find(|s| s.get("langue").and_then(|l| l.as_str()) == Some("fr"))
                .and_then(|s| s.get("text").and_then(|t| t.as_str()));
            let en = syn_arr
                .iter()
                .find(|s| s.get("langue").and_then(|l| l.as_str()) == Some("en"))
                .and_then(|s| s.get("text").and_then(|t| t.as_str()));
            if let Some(txt) = fr.or(en) {
                metadata.synopsis = Some(txt.to_string());
            }
        }

        if let Some(medias_arr) = jeu.get("medias").and_then(|v| v.as_array()) {
            let find_media_url = |types: &[&str]| -> Option<String> {
                medias_arr.iter().find_map(|m| {
                    let t = m.get("type").and_then(|v| v.as_str())?;
                    if types.contains(&t) {
                        m.get("url").and_then(|u| u.as_str()).map(|s| s.to_string())
                    } else {
                        None
                    }
                })
            };

            if media.video.is_none() {
                if let Some(u) = find_media_url(&["video-normalized", "video"]) {
                    let dest = storage
                        .media_dir
                        .join("videos")
                        .join(format!("{}.mp4", game.id));
                    if self.download_file(&u, &dest, 45000).await {
                        media.video = Some(format!("media/videos/{}.mp4", game.id));
                    }
                }
            }
            if media.manual.is_none() {
                if let Some(u) = find_media_url(&["manuel", "manual"]) {
                    let dest = storage
                        .media_dir
                        .join("manuals")
                        .join(format!("{}.pdf", game.id));
                    if self.download_file(&u, &dest, 35000).await {
                        media.manual = Some(format!("media/manuals/{}.pdf", game.id));
                    }
                }
            }
            if media.boxart3d.is_none() {
                if let Some(u) = find_media_url(&["boite-3D", "box-3d"]) {
                    let dest = storage
                        .media_dir
                        .join("boxarts3d")
                        .join(format!("{}.png", game.id));
                    if self.download_file(&u, &dest, 25000).await {
                        media.boxart3d = Some(format!("media/boxarts3d/{}.png", game.id));
                    }
                }
            }
            if media.wheel.is_none() {
                if let Some(u) = find_media_url(&["wheel"]) {
                    let dest = storage
                        .media_dir
                        .join("wheels")
                        .join(format!("{}.png", game.id));
                    if self.download_file(&u, &dest, 25000).await {
                        media.wheel = Some(format!("media/wheels/{}.png", game.id));
                    }
                }
            }
            if media.title_screen.is_none() {
                if let Some(u) = find_media_url(&["screen-title", "titre"]) {
                    let dest = storage
                        .media_dir
                        .join("titles")
                        .join(format!("{}.png", game.id));
                    if self.download_file(&u, &dest, 25000).await {
                        media.title_screen = Some(format!("media/titles/{}.png", game.id));
                    }
                }
            }
            if media.fanart.is_none() {
                if let Some(u) = find_media_url(&["fanart"]) {
                    let dest = storage
                        .media_dir
                        .join("fanarts")
                        .join(format!("{}.png", game.id));
                    if self.download_file(&u, &dest, 25000).await {
                        media.fanart = Some(format!("media/fanarts/{}.png", game.id));
                    }
                }
            }
            // Marquee (V3) : type `marquee` de ScreenScraper (arcade
            // surtout) — alimente le second écran des thèmes RetroFE.
            if media.marquee.is_none() {
                if let Some(u) = find_media_url(&["marquee"]) {
                    let dest = storage
                        .media_dir
                        .join("marquees")
                        .join(format!("{}.png", game.id));
                    if self.download_file(&u, &dest, 25000).await {
                        media.marquee = Some(format!("media/marquees/{}.png", game.id));
                    }
                }
            }
        }

        (metadata, media)
    }

    pub async fn scrape_open_manuals(
        &self,
        storage: &StorageService,
        game: &Game,
    ) -> Option<String> {
        if game.media.manual.is_some() {
            return None;
        }
        let clean: String = (if game.clean_title.is_empty() {
            &game.title
        } else {
            &game.clean_title
        })
        .chars()
        .filter(|c| !matches!(c, ':' | '/' | '\\' | '*' | '?' | '"' | '<' | '>' | '|'))
        .collect();

        let dest = storage
            .media_dir
            .join("manuals")
            .join(format!("{}.pdf", game.id));
        let candidates = [
            format!(
                "https://archive.org/download/retro-game-manuals/{}.pdf",
                urlencoding::encode(&clean)
            ),
            format!(
                "https://raw.githubusercontent.com/libretro-thumbnails/RetroArch-Docs/master/manuals/{}/{}.pdf",
                game.system_id,
                urlencoding::encode(&clean)
            ),
        ];

        for url in &candidates {
            if self.download_file(url, &dest, 15000).await {
                return Some(format!("media/manuals/{}.pdf", game.id));
            }
        }
        None
    }

    /// Vérifie qu'une URL distante répond vraiment (le scan historique
    /// posait des URL « devinées » jamais vérifiées, souvent des 404).
    async fn remote_url_alive(&self, url: &str) -> bool {
        if let Ok(res) = self
            .client
            .head(url)
            .timeout(Duration::from_secs(6))
            .send()
            .await
        {
            if res.status().is_success() {
                return true;
            }
            if res.status().as_u16() != 405 && res.status().as_u16() != 501 {
                return false;
            }
        }
        matches!(
            self.client
                .get(url)
                .timeout(Duration::from_secs(6))
                .send()
                .await,
            Ok(res) if res.status().is_success()
        )
    }

    /// Retire des médias toutes les URL distantes mortes : une jaquette
    /// qui n'existe pas ne doit plus compter comme « trouvée » (c'était la
    /// cause du « le scraping dit qu'il trouve, mais rien ne change »).
    async fn prune_dead_remote_media(&self, media: &mut GameMedia) {
        let fields: Vec<&mut Option<String>> = vec![
            &mut media.boxart2d,
            &mut media.boxart3d,
            &mut media.snap,
            &mut media.title_screen,
            &mut media.wheel,
            &mut media.video,
            &mut media.manual,
            &mut media.fanart,
            &mut media.marquee,
        ];
        for field in fields {
            let is_remote = field
                .as_deref()
                .map(|v| v.starts_with("http://") || v.starts_with("https://"))
                .unwrap_or(false);
            if is_remote {
                let url = field.clone().unwrap_or_default();
                if !self.remote_url_alive(&url).await {
                    *field = None;
                }
            }
        }
    }

    /// Exécute le pipeline complet de scraping d'un jeu (« La Totale »).
    pub async fn scrape_game(
        &self,
        storage: &StorageService,
        mut game: Game,
        settings: &AppSettings,
    ) -> Game {
        game.media = self.detect_local_media(storage, &game);

        if settings.scraper_source == "libretro" || settings.scraper_source == "both" {
            let lib_media = self.scrape_libretro(storage, &game).await;
            game.media.merge_from(&lib_media);
        }

        if (settings.scraper_source == "screenscraper" || settings.scraper_source == "both")
            && settings
                .screen_scraper_user
                .as_deref()
                .map(|u| !u.is_empty())
                .unwrap_or(false)
        {
            let user = settings.screen_scraper_user.as_deref().unwrap_or("");
            let pass = settings.screen_scraper_password.as_deref().unwrap_or("");
            let (ss_meta, ss_media) = self.scrape_screenscraper(storage, &game, user, pass).await;
            game.metadata.merge_from(&ss_meta);
            game.media.merge_from(&ss_media);
        }

        if game.media.manual.is_none() {
            if let Some(manual_rel) = self.scrape_open_manuals(storage, &game).await {
                game.media.manual = Some(manual_rel);
            }
        }

        self.prune_dead_remote_media(&mut game.media).await;
        mirror_media_to_collections(storage, &game);

        game.scraped_at = Some(Utc::now().to_rfc3339());
        game
    }

    /// Scrape un jeu en forçant un titre précis choisi par l'utilisateur dans la modale de correspondances.
    pub async fn scrape_game_with_title(
        &self,
        storage: &StorageService,
        mut game: Game,
        chosen_title: &str,
        settings: &AppSettings,
    ) -> Game {
        let (cleaned, _) = crate::scanner::clean_title(chosen_title);
        game.title = chosen_title.to_string();
        game.clean_title = if cleaned.is_empty() {
            chosen_title.to_string()
        } else {
            cleaned
        };

        if let Some(system) = builtin_systems().iter().find(|s| s.id == game.system_id) {
            if !system.libretro_system_name.is_empty() {
                let base_url = format!(
                    "https://raw.githubusercontent.com/libretro-thumbnails/{}/master",
                    system.libretro_system_name
                );
                let safe: String = chosen_title
                    .chars()
                    .map(|c| {
                        if matches!(c, ':' | '/' | '\\' | '*' | '?' | '"' | '<' | '>' | '|') {
                            '_'
                        } else {
                            c
                        }
                    })
                    .collect();

                let box_dest = storage
                    .media_dir
                    .join("boxarts")
                    .join(format!("{}.png", game.id));
                let snap_dest = storage
                    .media_dir
                    .join("snaps")
                    .join(format!("{}.png", game.id));
                let title_dest = storage
                    .media_dir
                    .join("titles")
                    .join(format!("{}.png", game.id));

                let box_url = format!(
                    "{}/Named_Boxarts/{}.png",
                    base_url,
                    urlencoding::encode(&safe)
                );
                if self.download_file(&box_url, &box_dest, 15000).await {
                    game.media.boxart2d = Some(format!("media/boxarts/{}.png", game.id));
                }

                let snap_url = format!(
                    "{}/Named_Snaps/{}.png",
                    base_url,
                    urlencoding::encode(&safe)
                );
                if self.download_file(&snap_url, &snap_dest, 15000).await {
                    game.media.snap = Some(format!("media/snaps/{}.png", game.id));
                }

                let title_url = format!(
                    "{}/Named_Titles/{}.png",
                    base_url,
                    urlencoding::encode(&safe)
                );
                if self.download_file(&title_url, &title_dest, 15000).await {
                    game.media.title_screen = Some(format!("media/titles/{}.png", game.id));
                }
            }
        }

        let local = self.detect_local_media(storage, &game);
        game.media.merge_from(&local);

        if let (Some(u), Some(p)) = (
            settings.screen_scraper_user.as_deref(),
            settings.screen_scraper_password.as_deref(),
        ) {
            if !u.is_empty() && !p.is_empty() {
                let (ss_meta, ss_media) = self.scrape_screenscraper(storage, &game, u, p).await;
                game.metadata.merge_from(&ss_meta);
                game.media.merge_from(&ss_media);
            }
        }

        if game.media.manual.is_none() {
            if let Some(manual_rel) = self.scrape_open_manuals(storage, &game).await {
                game.media.manual = Some(manual_rel);
            }
        }

        self.prune_dead_remote_media(&mut game.media).await;
        mirror_media_to_collections(storage, &game);

        game.scraped_at = Some(Utc::now().to_rfc3339());
        game
    }

    /// Recherche jusqu'à 30 titres candidats similaires (Libretro + ScreenScraper + bibliothèque locale).
    pub async fn search_candidates(
        &self,
        storage: &StorageService,
        game: &Game,
        custom_query: Option<&str>,
        settings: &AppSettings,
    ) -> Vec<ScrapeCandidate> {
        let query = custom_query
            .map(str::trim)
            .filter(|q| !q.is_empty())
            .unwrap_or_else(|| {
                if !game.clean_title.trim().is_empty() {
                    game.clean_title.trim()
                } else {
                    game.title.trim()
                }
            });

        if query.is_empty() {
            return Vec::new();
        }

        let mut candidates_map: HashMap<String, ScrapeCandidate> = HashMap::new();
        let query_lower = query.to_ascii_lowercase();

        // 1. Index Libretro du système
        if let Some(system) = builtin_systems().iter().find(|s| s.id == game.system_id) {
            if !system.libretro_system_name.is_empty() {
                let lib_sys = &system.libretro_system_name;
                let boxart_names = self
                    .get_libretro_index(storage, lib_sys, "Named_Boxarts")
                    .await;

                for raw_name in boxart_names {
                    let title = raw_name.strip_suffix(".png").unwrap_or(&raw_name);
                    let (clean, _) = crate::scanner::clean_title(title);
                    let score = calculate_similarity(query, &clean);

                    if score >= 20 || clean.to_ascii_lowercase().contains(&query_lower) {
                        let lower_t = title.to_ascii_lowercase();
                        let region = if lower_t.contains("france") || lower_t.contains("(fr") {
                            "France"
                        } else if lower_t.contains("europe") || lower_t.contains("eur") {
                            "Europe"
                        } else if lower_t.contains("usa") || lower_t.contains("(us") {
                            "USA"
                        } else if lower_t.contains("japan") || lower_t.contains("jpn") {
                            "Japon"
                        } else {
                            "Monde"
                        };

                        let boxart_url = format!(
                            "https://raw.githubusercontent.com/libretro-thumbnails/{}/master/Named_Boxarts/{}.png",
                            urlencoding::encode(lib_sys),
                            urlencoding::encode(title)
                        );

                        let key = clean.to_ascii_lowercase();
                        let should_insert = candidates_map
                            .get(&key)
                            .map(|ex| ex.score < score)
                            .unwrap_or(true);
                        if should_insert {
                            candidates_map.insert(
                                key,
                                ScrapeCandidate {
                                    title: title.to_string(),
                                    clean_title: clean,
                                    system_id: game.system_id.clone(),
                                    score,
                                    boxart_url: Some(boxart_url),
                                    source: "libretro".to_string(),
                                    region: Some(region.to_string()),
                                    extra: None,
                                },
                            );
                        }
                    }
                }
            }
        }

        // 2. Recherche ScreenScraper si configuré
        if let (Some(u), Some(p)) = (
            settings.screen_scraper_user.as_deref(),
            settings.screen_scraper_password.as_deref(),
        ) {
            if !u.is_empty() && !p.is_empty() {
                let ss_url = format!(
                    "https://api.screenscraper.fr/api2/jeuRecherche.php?devid=anonymous&devpassword=anonymous&softname=RetroMad&output=json&ssid={}&sspassword={}&recherche={}",
                    urlencoding::encode(u),
                    urlencoding::encode(p),
                    urlencoding::encode(query)
                );
                if let Ok(res) = self
                    .client
                    .get(&ss_url)
                    .timeout(Duration::from_secs(10))
                    .send()
                    .await
                {
                    if let Ok(data) = res.json::<serde_json::Value>().await {
                        if let Some(jeux) = data.pointer("/response/jeux").and_then(|v| v.as_array())
                        {
                            for ss_jeu in jeux {
                                let noms = ss_jeu.get("noms").and_then(|v| v.as_array());
                                let nom_fr = noms.and_then(|arr| {
                                    arr.iter().find_map(|n| {
                                        let reg = n.get("region").and_then(|r| r.as_str())?;
                                        if reg == "fr" || reg == "eu" {
                                            n.get("text").and_then(|t| t.as_str())
                                        } else {
                                            None
                                        }
                                    })
                                });
                                let nom_def = noms
                                    .and_then(|arr| {
                                        arr.first()
                                            .and_then(|n| n.get("text").and_then(|t| t.as_str()))
                                    })
                                    .or_else(|| ss_jeu.get("nom").and_then(|n| n.as_str()));

                                let Some(title) = nom_fr.or(nom_def) else {
                                    continue;
                                };
                                let (clean, _) = crate::scanner::clean_title(title);
                                let score = calculate_similarity(query, &clean);
                                let boxart_url = ss_jeu
                                    .get("medias")
                                    .and_then(|v| v.as_array())
                                    .and_then(|arr| {
                                        arr.iter().find_map(|m| {
                                            let t = m.get("type").and_then(|v| v.as_str())?;
                                            if t == "boite-2D" || t == "box-2D" {
                                                m.get("url")
                                                    .and_then(|u| u.as_str())
                                                    .map(str::to_string)
                                            } else {
                                                None
                                            }
                                        })
                                    });

                                let key = clean.to_ascii_lowercase();
                                let should_insert = candidates_map
                                    .get(&key)
                                    .map(|ex| ex.score < score)
                                    .unwrap_or(true);
                                if should_insert {
                                    candidates_map.insert(
                                        key,
                                        ScrapeCandidate {
                                            title: title.to_string(),
                                            clean_title: clean,
                                            system_id: game.system_id.clone(),
                                            score,
                                            boxart_url,
                                            source: "screenscraper".to_string(),
                                            region: Some(
                                                if nom_fr.is_some() { "France" } else { "Monde" }
                                                    .to_string(),
                                            ),
                                            extra: Some(ScrapeCandidateExtra {
                                                year: ss_jeu
                                                    .pointer("/dates/0/text")
                                                    .and_then(|v| v.as_str())
                                                    .map(str::to_string),
                                                developer: ss_jeu
                                                    .pointer("/developpeur/text")
                                                    .and_then(|v| v.as_str())
                                                    .map(str::to_string),
                                                publisher: None,
                                                genre: None,
                                            }),
                                        },
                                    );
                                }
                            }
                        }
                    }
                }
            }
        }

        // 3. Bibliothèque locale actuelle
        for g in storage.get_games() {
            if g.id == game.id {
                continue;
            }
            let score = calculate_similarity(query, &g.clean_title);
            if score >= 35 {
                let key = g.clean_title.to_ascii_lowercase();
                candidates_map.entry(key).or_insert_with(|| ScrapeCandidate {
                    title: g.title.clone(),
                    clean_title: g.clean_title.clone(),
                    system_id: g.system_id.clone(),
                    score,
                    boxart_url: g.media.boxart2d.clone(),
                    source: "local".to_string(),
                    region: g.region.clone(),
                    extra: Some(ScrapeCandidateExtra {
                        year: g.metadata.release_date.clone(),
                        developer: g.metadata.developer.clone(),
                        publisher: g.metadata.publisher.clone(),
                        genre: None,
                    }),
                });
            }
        }

        let mut sorted: Vec<ScrapeCandidate> = candidates_map.into_values().collect();
        sorted.sort_by(|a, b| b.score.cmp(&a.score));
        sorted.truncate(30);
        sorted
    }
}

fn split_camel_case(input: &str) -> String {
    static RE_CAMEL1: OnceLock<Regex> = OnceLock::new();
    static RE_CAMEL2: OnceLock<Regex> = OnceLock::new();
    let re1 = RE_CAMEL1.get_or_init(|| Regex::new(r"([a-z0-9])([A-Z])").unwrap());
    let re2 = RE_CAMEL2.get_or_init(|| Regex::new(r"([A-Z]+)([A-Z][a-z])").unwrap());
    let step1 = re1.replace_all(input, "$1 $2");
    re2.replace_all(&step1, "$1 $2").trim().to_string()
}

fn normalize_words(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut prev_space = true;
    for ch in input.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_space = false;
        } else if !prev_space {
            out.push(' ');
            prev_space = true;
        }
    }
    out.trim().to_string()
}

/// Calcule un score de ressemblance floue entre 0 et 100 (CamelCase + sous-chaîne + tokens + bigrammes de Dice).
pub fn calculate_similarity(str1: &str, str2: &str) -> u32 {
    let s1 = split_camel_case(str1).to_ascii_lowercase();
    let s2 = split_camel_case(str2).to_ascii_lowercase();
    if s1.is_empty() || s2.is_empty() {
        return 0;
    }
    if s1 == s2 {
        return 100;
    }

    let clean1 = normalize_words(&s1);
    let clean2 = normalize_words(&s2);
    if clean1.is_empty() || clean2.is_empty() {
        return 0;
    }
    if clean1 == clean2 {
        return 99;
    }

    let mut score = 0u32;

    if clean2.contains(&clean1) || clean1.contains(&clean2) {
        score = score.max(65);
    }

    let set1: HashSet<&str> = clean1.split_whitespace().filter(|w| w.len() > 1).collect();
    let set2: HashSet<&str> = clean2.split_whitespace().filter(|w| w.len() > 1).collect();
    if !set1.is_empty() && !set2.is_empty() {
        let common = set1.intersection(&set2).count();
        let denom = set1.len().max(set2.len()) as f64;
        let ratio = common as f64 / denom;
        let token_score = if common == set1.len() {
            75 + (ratio * 20.0).round() as u32
        } else {
            (ratio * 80.0).round() as u32
        };
        score = score.max(token_score);
    }

    let chars1: Vec<char> = clean1.chars().collect();
    let chars2: Vec<char> = clean2.chars().collect();
    if chars1.len() >= 2 && chars2.len() >= 2 {
        let mut b1: HashMap<(char, char), usize> = HashMap::new();
        for pair in chars1.windows(2) {
            *b1.entry((pair[0], pair[1])).or_insert(0) += 1;
        }
        let mut b2: HashMap<(char, char), usize> = HashMap::new();
        for pair in chars2.windows(2) {
            *b2.entry((pair[0], pair[1])).or_insert(0) += 1;
        }

        let mut intersection = 0usize;
        for (bg, c1) in &b1 {
            if let Some(c2) = b2.get(bg) {
                intersection += (*c1).min(*c2);
            }
        }
        let total_bigrams = ((chars1.len() - 1) + (chars2.len() - 1)).max(1);
        let dice = (((2 * intersection) as f64 / total_bigrams as f64) * 100.0).round() as u32;
        score = score.max(dice);
    }

    score.min(100)
}

/// Nettoie un segment de chemin pour l'arborescence des collections
/// (même règle que l'export Musée → RetroFE des commandes).
fn sanitize_collection_segment(name: &str) -> String {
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
/// `media/boxarts/<id>.png`) : données de l'application, cache média, puis
/// `public/` du projet. Les URL distantes ne sont pas des fichiers : None.
fn resolve_local_media_file(storage: &StorageService, rel_value: &str) -> Option<std::path::PathBuf> {
    use std::path::Component;
    let rel = rel_value.trim();
    if rel.is_empty() || rel.contains("://") {
        return None;
    }
    let rel_path = Path::new(rel);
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

/// Recopie (sans jamais déplacer ni écraser un fichier de même taille) les
/// médias locaux d'un jeu vers l'arborescence des thèmes
/// `public/collections/<système>/medium_artwork/<type>/<jeu>.<ext>` — la
/// même que l'export Musée → RetroFE — pour que les jaquettes scrapées
/// vivent dans `public/` et soient lisibles par les thèmes.
pub fn mirror_media_to_collections(storage: &StorageService, game: &Game) {
    let systems = storage.get_systems();
    let Some(system) = systems.iter().find(|s| s.id == game.system_id) else {
        return;
    };
    let sys_seg = sanitize_collection_segment(&system.name);
    if sys_seg.is_empty() {
        return;
    }
    let file_base = sanitize_collection_segment(
        Path::new(&game.filename)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(&game.title),
    );
    if file_base.is_empty() {
        return;
    }
    let root = storage
        .project_root
        .join("public")
        .join("collections")
        .join(sys_seg)
        .join("medium_artwork");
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
    for (media_type, value) in mapping {
        let Some(rel_value) = value.as_deref() else {
            continue;
        };
        let Some(src) = resolve_local_media_file(storage, rel_value) else {
            continue;
        };
        let ext = src
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("png")
            .to_string();
        let dest = root
            .join(media_type)
            .join(format!("{}.{}", file_base, ext));
        let src_size = fs::metadata(&src).map(|md| md.len()).unwrap_or(0);
        let dest_size = fs::metadata(&dest).map(|md| md.len()).ok();
        if dest_size == Some(src_size) && src_size > 0 {
            continue;
        }
        if let Some(parent) = dest.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let _ = fs::copy(&src, &dest);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_similarite_floue_titres() {
        let sim1 = calculate_similarity("Super Mario World", "Super Mario World (USA)");
        assert!(sim1 >= 85, "Attendu >= 85, obtenu {}", sim1);

        let sim2 = calculate_similarity("Mario World", "Super Mario World (USA, Europe)");
        assert!(sim2 >= 70, "Attendu >= 70, obtenu {}", sim2);

        let sim3 = calculate_similarity("Zelda", "The Legend of Zelda (Europe)");
        assert!(sim3 >= 60, "Attendu >= 60, obtenu {}", sim3);
    }

    #[test]
    fn test_miroir_medias_vers_collections_public() {
        let tmp = tempfile::tempdir().unwrap();
        let project = tmp.path().join("project");
        let storage = StorageService::new(tmp.path().join("data"), project.clone());
        // Un média local dans le cache média de l'application.
        let src = storage.media_dir.join("boxarts").join("nes_test.png");
        fs::write(&src, b"PNGDATA").unwrap();

        let mut game = Game {
            id: "nes_test".to_string(),
            system_id: "nes".to_string(),
            title: "Test Game".to_string(),
            clean_title: "Test Game".to_string(),
            path: "C:/roms/Test Game.zip".to_string(),
            filename: "Test Game.zip".to_string(),
            extension: ".zip".to_string(),
            size: 1,
            crc32: None,
            md5: None,
            region: None,
            favorite: false,
            play_count: 0,
            last_played: None,
            play_time_minutes: None,
            scraped_at: None,
            metadata: GameMetadata::default(),
            media: GameMedia::default(),
        };
        game.media.boxart2d = Some("media/boxarts/nes_test.png".to_string());

        mirror_media_to_collections(&storage, &game);

        let systems = storage.get_systems();
        let nes_name = systems
            .iter()
            .find(|s| s.id == "nes")
            .map(|s| s.name.clone())
            .unwrap();
        let dest = project
            .join("public")
            .join("collections")
            .join(sanitize_collection_segment(&nes_name))
            .join("medium_artwork")
            .join("boxart")
            .join("Test Game.png");
        assert!(dest.is_file(), "miroir attendu : {}", dest.display());
        assert_eq!(fs::read(&dest).unwrap(), b"PNGDATA");
    }
}
