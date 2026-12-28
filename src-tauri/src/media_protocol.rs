//! Protocole personnalisé `retromad-media://` pour servir hors-ligne les jaquettes,
//! vidéos MP4/WebM (avec support HTTP Range 206), manuels PDF et enregistrements.

use crate::storage::StorageService;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use tauri::http::{header, Request, Response, StatusCode};

/// Construit une URL de média compatible avec la WebView de l'OS hôte :
/// - Windows (WebView2) : `http://retromad-media.localhost/media/...`
/// - Linux / macOS (WebKit) : `retromad-media://localhost/media/...`
pub fn format_media_url(relative_path: &str) -> String {
    let trimmed = relative_path
        .trim_start_matches("retromad-media://localhost/")
        .trim_start_matches("retromad-media://")
        .trim_start_matches("http://retromad-media.localhost/")
        .trim_start_matches('/');

    if cfg!(target_os = "windows") {
        format!("http://retromad-media.localhost/{}", trimmed)
    } else {
        format!("retromad-media://localhost/{}", trimmed)
    }
}

/// Nettoie un chemin relatif pour bloquer toute traversée de répertoire (`..`).
fn sanitize_relative_path(raw: &str) -> Option<PathBuf> {
    let decoded = urlencoding::decode(raw).ok()?;
    let cleaned = decoded.trim_start_matches('/');
    let mut out = PathBuf::new();
    for comp in Path::new(cleaned).components() {
        match comp {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            _ => return None,
        }
    }
    if out.as_os_str().is_empty() {
        None
    } else {
        Some(out)
    }
}

fn mime_for_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("avif") => "image/avif",
        Some("svg") => "image/svg+xml",
        Some("mp4") | Some("m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("ogv") => "video/ogg",
        Some("mov") => "video/quicktime",
        Some("pdf") => "application/pdf",
        Some("mp3") => "audio/mpeg",
        Some("m4a") => "audio/mp4",
        Some("wav") => "audio/wav",
        Some("ogg") => "audio/ogg",
        _ => "application/octet-stream",
    }
}

/// Résout un chemin du protocole vers un fichier, en indiquant la
/// racine qui l'a servi (`public`, `portable`, `appdata`, `media`) —
/// l'en-tête `x-retromad-root` des réponses la publie (diagnostic).
fn resolve_media_file(
    storage: &StorageService,
    req_uri: &tauri::http::Uri,
) -> Option<(PathBuf, &'static str)> {
    let host = req_uri.host().unwrap_or("");
    let path_part = req_uri.path().trim_start_matches('/');

    let combined = if !host.is_empty() && host != "localhost" && host != "retromad-media.localhost" {
        if path_part.is_empty() {
            host.to_string()
        } else {
            format!("{}/{}", host, path_part)
        }
    } else {
        path_part.to_string()
    };

    let rel = sanitize_relative_path(&combined)?;

    // 0. Arborescences du moteur de thèmes (V3, choix de l'utilisateur :
    // organisation portable à la RetroFE) : pour `themes/` et
    // `collections/`, priorité au dossier `public/` du projet (celui
    // que l'utilisateur alimente à la main), puis au dossier de
    // l'exécutable (build installé hors sources), puis seulement aux
    // données de l'application (%APPDATA%) en repli historique.
    let first_segment = rel
        .components()
        .next()
        .and_then(|c| match c {
            Component::Normal(s) => s.to_str().map(|v| v.to_string()),
            _ => None,
        })
        .unwrap_or_default();
    let first_lower = first_segment.to_lowercase();
    if first_lower == "themes" || first_lower == "collections" {
        let candidate_public = storage.project_root.join("public").join(&rel);
        if candidate_public.is_file() {
            return Some((candidate_public, "public"));
        }
        let candidate_portable = storage.portable_dir.join(&rel);
        if candidate_portable.is_file() {
            return Some((candidate_portable, "portable"));
        }
    }

    // 1. Chercher sous data_dir/<rel>
    let candidate_data = storage.get_data_dir().join(&rel);
    if candidate_data.is_file() {
        return Some((candidate_data, "appdata"));
    }

    // 2. Si le chemin commence par "media/", chercher sous storage.media_dir
    if let Ok(stripped) = rel.strip_prefix("media") {
        let candidate_media = storage.media_dir.join(stripped);
        if candidate_media.is_file() {
            return Some((candidate_media, "media"));
        }
    } else {
        let candidate_media = storage.media_dir.join(&rel);
        if candidate_media.is_file() {
            return Some((candidate_media, "media"));
        }
    }

    // 3. Repli sur public/<rel>
    let candidate_public = storage.project_root.join("public").join(&rel);
    if candidate_public.is_file() {
        return Some((candidate_public, "public"));
    }

    None
}

/// Gestionnaire HTTP du schéma `retromad-media` avec support complet des requêtes `Range` (streaming vidéo).
pub fn handle_media_request(storage: &Arc<StorageService>, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let Some((full_path, root_tag)) = resolve_media_file(storage, request.uri()) else {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(b"Fichier introuvable".to_vec())
            .unwrap();
    };

    let content_type = mime_for_path(&full_path);
    let Ok(mut file) = File::open(&full_path) else {
        return Response::builder()
            .status(StatusCode::INTERNAL_SERVER_ERROR)
            .body(b"Lecture impossible".to_vec())
            .unwrap();
    };

    let Ok(meta) = file.metadata() else {
        return Response::builder()
            .status(StatusCode::INTERNAL_SERVER_ERROR)
            .body(b"Metadonnees inaccessibles".to_vec())
            .unwrap();
    };
    let total_size = meta.len();

    // Prise en charge de l'en-tête HTTP Range (indispensable pour <video> MP4/WebM)
    if let Some(range_val) = request.headers().get(header::RANGE).and_then(|v| v.to_str().ok()) {
        if let Some(spec) = range_val.strip_prefix("bytes=") {
            let mut parts = spec.splitn(2, '-');
            let start_str = parts.next().unwrap_or("");
            let end_str = parts.next().unwrap_or("");

            if let Ok(start) = start_str.parse::<u64>() {
                if start < total_size {
                    let max_chunk = 4 * 1024 * 1024; // 4 Mo par tranche max si fin omise
                    let end = if end_str.is_empty() {
                        (start + max_chunk - 1).min(total_size - 1)
                    } else {
                        end_str.parse::<u64>().unwrap_or(total_size - 1).min(total_size - 1)
                    };

                    if end >= start && file.seek(SeekFrom::Start(start)).is_ok() {
                        let len = (end - start + 1) as usize;
                        let mut buf = vec![0u8; len];
                        if file.read_exact(&mut buf).is_ok() {
                            return Response::builder()
                                .status(StatusCode::PARTIAL_CONTENT)
                                .header(header::CONTENT_TYPE, content_type)
                                .header("x-retromad-root", root_tag)
                                .header(header::ACCEPT_RANGES, "bytes")
                                .header("Access-Control-Expose-Headers", "x-retromad-root")
                                .header(header::CONTENT_LENGTH, len.to_string())
                                .header(
                                    header::CONTENT_RANGE,
                                    format!("bytes {}-{}/{}", start, end, total_size),
                                )
                                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                                .body(buf)
                                .unwrap();
                        }
                    }
                }
            }
        }
    }

    let mut buffer = Vec::with_capacity(total_size as usize);
    if file.read_to_end(&mut buffer).is_err() {
        return Response::builder()
            .status(StatusCode::INTERNAL_SERVER_ERROR)
            .body(b"Erreur de lecture".to_vec())
            .unwrap();
    }

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header("x-retromad-root", root_tag)
        .header(header::ACCEPT_RANGES, "bytes")
        .header("Access-Control-Expose-Headers", "x-retromad-root")
        .header(header::CONTENT_LENGTH, buffer.len().to_string())
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "public, max-age=3600")
        .body(buffer)
        .unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn test_protocole_media_et_http_range_206() {
        let tmp = tempfile::tempdir().unwrap();
        let storage = Arc::new(StorageService::new(
            tmp.path().join("data"),
            tmp.path().join("project"),
        ));
        let video_file = storage.media_dir.join("company-videos").join("nintendo.mp4");
        fs::write(&video_file, b"0123456789ABCDEF").unwrap();

        // Lecture complète 200 OK
        let req_full = Request::builder()
            .uri("http://retromad-media.localhost/media/company-videos/nintendo.mp4")
            .body(Vec::new())
            .unwrap();
        let res_full = handle_media_request(&storage, req_full);
        assert_eq!(res_full.status(), StatusCode::OK);
        assert_eq!(res_full.body().as_slice(), b"0123456789ABCDEF");

        // Lecture partielle Range 206 Partial Content
        let req_range = Request::builder()
            .uri("http://retromad-media.localhost/media/company-videos/nintendo.mp4")
            .header(header::RANGE, "bytes=4-9")
            .body(Vec::new())
            .unwrap();
        let res_range = handle_media_request(&storage, req_range);
        assert_eq!(res_range.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(res_range.body().as_slice(), b"456789");

        // Protection anti-traversée de chemin (`..`)
        let req_traversal = Request::builder()
            .uri("http://retromad-media.localhost/media/../../secret.txt")
            .body(Vec::new())
            .unwrap();
        let res_traversal = handle_media_request(&storage, req_traversal);
        assert_eq!(res_traversal.status(), StatusCode::NOT_FOUND);
    }

    #[test]
    fn test_themes_priorite_public_puis_portable_puis_appdata() {
        let tmp = tempfile::tempdir().unwrap();
        let mut service = StorageService::new(tmp.path().join("data"), tmp.path().join("project"));
        service.portable_dir = tmp.path().join("portable");
        let storage = Arc::new(service);

        // Le même layout existe dans public/ et dans les données :
        // public/ (choix de l'utilisateur) doit gagner.
        let public_layout = storage
            .project_root
            .join("public")
            .join("themes")
            .join("T")
            .join("layout.xml");
        fs::create_dir_all(public_layout.parent().unwrap()).unwrap();
        fs::write(&public_layout, b"PUBLIC").unwrap();
        let data_layout = storage
            .get_data_dir()
            .join("themes")
            .join("T")
            .join("layout.xml");
        fs::create_dir_all(data_layout.parent().unwrap()).unwrap();
        fs::write(&data_layout, b"APPDATA").unwrap();

        let req = Request::builder()
            .uri("http://retromad-media.localhost/themes/T/layout.xml")
            .body(Vec::new())
            .unwrap();
        let res = handle_media_request(&storage, req);
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(res.body().as_slice(), b"PUBLIC");
        assert_eq!(res.headers().get("x-retromad-root").unwrap(), "public");

        // Sans fichier dans public/, le dossier de l'exécutable sert.
        fs::remove_file(&public_layout).unwrap();
        let portable_layout = storage
            .portable_dir
            .join("themes")
            .join("T")
            .join("layout.xml");
        fs::create_dir_all(portable_layout.parent().unwrap()).unwrap();
        fs::write(&portable_layout, b"PORTABLE").unwrap();
        let req2 = Request::builder()
            .uri("http://retromad-media.localhost/themes/T/layout.xml")
            .body(Vec::new())
            .unwrap();
        let res2 = handle_media_request(&storage, req2);
        assert_eq!(res2.body().as_slice(), b"PORTABLE");
        assert_eq!(res2.headers().get("x-retromad-root").unwrap(), "portable");

        // Sans public/ ni portable, repli historique %APPDATA%.
        fs::remove_file(&portable_layout).unwrap();
        let req3 = Request::builder()
            .uri("http://retromad-media.localhost/themes/T/layout.xml")
            .body(Vec::new())
            .unwrap();
        let res3 = handle_media_request(&storage, req3);
        assert_eq!(res3.body().as_slice(), b"APPDATA");
        assert_eq!(res3.headers().get("x-retromad-root").unwrap(), "appdata");
    }
}
