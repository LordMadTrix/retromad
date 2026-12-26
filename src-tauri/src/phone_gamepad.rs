//! Serveur Manette Smartphone (Wi-Fi local) 100 % Rust asynchrone (HTTP + WebSocket + QR Code PNG).
//! Permet à n'importe quel smartphone sur le réseau local de servir de manette tactile SNES/Arcade
//! sans aucune application à installer.

use crate::models::{PhoneGamepadInputPayload, PhoneGamepadStatus};
use base64::Engine;
use futures_util::{SinkExt, StreamExt};
use qrcode::{Color, QrCode};
use rand::Rng;
use std::collections::{HashMap, HashSet};
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc, Mutex,
};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, watch};
use tokio_tungstenite::tungstenite::Message;

const DEFAULT_PORT: u16 = 8090;
const MAX_PORT: u16 = 8099;

const ALLOWED_KEYS: &[&str] = &[
    "x",
    "z",
    "a",
    "s",
    "q",
    "e",
    "v",
    "Enter",
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
];

fn is_allowed_key(key: &str) -> bool {
    ALLOWED_KEYS.contains(&key)
}

/// Génère un code PIN de 4 caractères sans ambiguïté visuelle (exclut 0/O et 1/I/L).
pub fn generate_pin() -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    let mut rng = rand::thread_rng();
    (0..4)
        .map(|_| {
            let idx = rng.gen_range(0..ALPHABET.len());
            ALPHABET[idx] as char
        })
        .collect()
}

/// Détecte l'adresse IPv4 locale LAN pour que le smartphone puisse joindre le PC.
pub fn detect_local_ip() -> String {
    local_ip_address::local_ip()
        .map(|ip| ip.to_string())
        .unwrap_or_else(|_| "127.0.0.1".to_string())
}

/// Génère un QR code PNG encodé en `data:image/png;base64,...` en pur Rust.
pub fn generate_qr_data_url(url: &str) -> String {
    let Ok(code) = QrCode::new(url.as_bytes()) else {
        return String::new();
    };
    let qr_width = code.width();
    let colors = code.to_colors();
    let margin = 2usize;
    let modules = qr_width + margin * 2;
    let scale = (220 / modules).max(4);
    let img_size = modules * scale;

    let mut rgba = vec![255u8; img_size * img_size * 4];

    for my in 0..qr_width {
        for mx in 0..qr_width {
            if colors[my * qr_width + mx] == Color::Dark {
                let start_y = (my + margin) * scale;
                let start_x = (mx + margin) * scale;
                for py in start_y..(start_y + scale) {
                    for px in start_x..(start_x + scale) {
                        let offset = (py * img_size + px) * 4;
                        // Couleur sombre arcade #090d1a
                        rgba[offset] = 9;
                        rgba[offset + 1] = 13;
                        rgba[offset + 2] = 26;
                        rgba[offset + 3] = 255;
                    }
                }
            }
        }
    }

    let mut png_bytes = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut png_bytes, img_size as u32, img_size as u32);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        if let Ok(mut writer) = encoder.write_header() {
            let _ = writer.write_image_data(&rgba);
        } else {
            return String::new();
        }
    }

    let b64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
    format!("data:image/png;base64,{}", b64)
}

/// Page HTML tactile servie au navigateur mobile.
pub fn build_gamepad_html() -> &'static str {
    r#"<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<meta name="mobile-web-app-capable" content="yes">
<title>RetroMAD Manette</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; -webkit-tap-highlight-color:transparent; user-select:none; -webkit-user-select:none; touch-action:none; }
  html,body { height:100%; overflow:hidden; background:#090d1a; color:#e2e8f0; font-family:'Segoe UI',system-ui,sans-serif; }
  #app { display:flex; flex-direction:column; height:100%; padding:env(safe-area-inset-top) 8px env(safe-area-inset-bottom); }
  header { display:flex; align-items:center; justify-content:space-between; padding:6px 10px; font-size:12px; color:#64748b; }
  .dot { display:inline-block; width:8px; height:8px; border-radius:50%; background:#64748b; margin-right:6px; }
  .dot.on { background:#00ff88; box-shadow:0 0 8px #00ff88; }
  main { flex:1; display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:0; }
  .btn { display:flex; align-items:center; justify-content:center; border-radius:50%; font-weight:800;
         background:#1b2a56; color:#cbd5e1; border:2px solid #2a3c70; box-shadow:0 3px 0 #101a38;
         touch-action:none; cursor:pointer; }
  .btn.pressed { background:#00f2fe; color:#04121a; transform:translateY(2px); box-shadow:0 1px 0 #101a38; border-color:#00f2fe; }
  #dpad { display:grid; grid-template-columns:repeat(3,1fr); grid-template-rows:repeat(3,1fr); width:44vmin; height:44vmin; gap:4px; }
  #dpad .btn { border-radius:14px; font-size:18px; }
  #dpad .up{grid-area:1/2} #dpad .left{grid-area:2/1} #dpad .right{grid-area:2/3} #dpad .down{grid-area:3/2}
  #dpad .center{grid-area:2/2; background:#101a38; border-color:#1b2a56; box-shadow:none; cursor:default;}
  #face { position:relative; width:46vmin; height:46vmin; }
  #face .btn { position:absolute; width:32%; height:32%; font-size:16px; }
  #face .y{ left:9%; top:0; } #face .x{ right:0; top:18%; } #face .b{ left:0; bottom:18%; } #face .a{ right:9%; bottom:0; }
  #mid { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; }
  #mid .row { display:flex; gap:10px; }
  #mid .btn { width:15vmin; height:9vmin; border-radius:999px; font-size:11px; letter-spacing:1px; }
  #shoulders { display:flex; justify-content:space-between; padding:0 4px; gap:8px; }
  #shoulders .btn { width:38%; height:8vmin; border-radius:12px 12px 6px 6px; font-size:13px; }
  footer { text-align:center; font-size:10px; color:#475569; padding:4px 0 6px; }
  #gate { position:fixed; inset:0; background:#090d1a; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:14px; text-align:center; padding:24px; z-index:10; }
  #gate h1 { font-size:20px; color:#00f2fe; letter-spacing:2px; }
  #gate p { color:#94a3b8; font-size:13px; line-height:1.6; }
  #gate.hidden { display:none; }
  #state { font-size:13px; color:#00ff88; min-height:18px; }
</style>
</head>
<body>
<div id="gate">
  <h1>🎮 RETROMAD</h1>
  <p>Manette tactile pour votre borne.<br>Connexion au PC…</p>
  <div id="state">…</div>
</div>
<div id="app" style="visibility:hidden">
  <header><span><span class="dot" id="dot"></span><span id="conn">Déconnecté</span></span><span>Manette RetroMAD (Rust)</span></header>
  <div id="shoulders">
    <div class="btn" data-key="q">L</div>
    <div class="btn" data-key="e">R</div>
  </div>
  <main>
    <div id="dpad">
      <div class="btn up" data-key="ArrowUp">▲</div>
      <div class="btn left" data-key="ArrowLeft">◀</div>
      <div class="btn center"></div>
      <div class="btn right" data-key="ArrowRight">▶</div>
      <div class="btn down" data-key="ArrowDown">▼</div>
    </div>
    <div id="mid">
      <div class="row">
        <div class="btn" data-key="v">SELECT</div>
        <div class="btn" data-key="Enter">START</div>
      </div>
    </div>
    <div id="face">
      <div class="btn y" data-key="s">Y</div>
      <div class="btn x" data-key="a">X</div>
      <div class="btn b" data-key="x">B</div>
      <div class="btn a" data-key="z">A</div>
    </div>
  </main>
  <footer>A = z · B = x · X = a · Y = s · L = q · R = e · Select = v · Start = Entrée</footer>
</div>
<script>
(function(){
  var pin = new URLSearchParams(location.search).get('pin') || '';
  var ws = null;
  var gate = document.getElementById('gate'), state = document.getElementById('state');
  var dot = document.getElementById('dot'), conn = document.getElementById('conn');
  var app = document.getElementById('app');

  function setState(t, ok){ state.textContent = t; state.style.color = ok ? '#00ff88' : '#f43f5e'; }

  function connect(){
    var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    setState('Connexion…', true);
    try { ws = new WebSocket(proto + location.host + '/ws?pin=' + encodeURIComponent(pin)); }
    catch(e){ setState('Impossible de se connecter', false); return; }
    ws.onmessage = function(ev){
      var msg = {}; try { msg = JSON.parse(ev.data); } catch(e){ return; }
      if (msg.type === 'auth') {
        if (msg.ok) {
          gate.classList.add('hidden');
          app.style.visibility = 'visible';
          dot.classList.add('on'); conn.textContent = 'Connecté';
        } else {
          setState('Code PIN invalide — rouvrez le lien depuis l\'Admin', false);
        }
      } else if (msg.type === 'closed') {
        dot.classList.remove('on'); conn.textContent = 'PC fermé';
      }
    };
    ws.onclose = function(){ dot.classList.remove('on'); conn.textContent = 'Déconnecté';
      if (!gate.classList.contains('hidden')) setState('Serveur injoignable', false);
      setTimeout(connect, 2000); };
  }

  function press(el, down){
    var key = el.getAttribute('data-key'); if (!key) return;
    el.classList.toggle('pressed', down);
    if (down && navigator.vibrate) { try { navigator.vibrate(12); } catch(e){} }
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type:'input', key:key, pressed:down }));
  }

  document.querySelectorAll('.btn[data-key]').forEach(function(el){
    el.addEventListener('pointerdown', function(e){ e.preventDefault(); el.setPointerCapture(e.pointerId); press(el, true); });
    el.addEventListener('pointerup', function(e){ e.preventDefault(); press(el, false); });
    el.addEventListener('pointercancel', function(){ press(el, false); });
    el.addEventListener('contextmenu', function(e){ e.preventDefault(); });
  });

  document.addEventListener('touchmove', function(e){ e.preventDefault(); }, { passive:false });
  document.addEventListener('gesturestart', function(e){ e.preventDefault(); });

  function releaseAll(){
    document.querySelectorAll('.btn.pressed').forEach(function(el){ el.classList.remove('pressed'); });
    if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify({ type:'release-all' })); } catch(e){} }
  }
  document.addEventListener('visibilitychange', function(){ if (document.hidden) releaseAll(); });
  window.addEventListener('pagehide', releaseAll);

  connect();
})();
</script>
</body>
</html>"#
}

struct ClientRecord {
    held_keys: HashSet<String>,
    close_tx: mpsc::UnboundedSender<()>,
}

pub type InputCallback = Arc<dyn Fn(PhoneGamepadInputPayload) + Send + Sync>;
pub type ClientsCallback = Arc<dyn Fn(usize) + Send + Sync>;

struct ActiveServer {
    shutdown_tx: watch::Sender<bool>,
    clients: Arc<Mutex<HashMap<u64, ClientRecord>>>,
}

pub struct PhoneGamepadManager {
    status: Arc<Mutex<PhoneGamepadStatus>>,
    active: Mutex<Option<ActiveServer>>,
    next_client_id: Arc<AtomicU64>,
}

impl Default for PhoneGamepadManager {
    fn default() -> Self {
        Self::new()
    }
}

impl PhoneGamepadManager {
    pub fn new() -> Self {
        Self {
            status: Arc::new(Mutex::new(PhoneGamepadStatus {
                running: false,
                port: DEFAULT_PORT,
                url: String::new(),
                pin: String::new(),
                connected_clients: 0,
                qr_data_url: String::new(),
            })),
            active: Mutex::new(None),
            next_client_id: Arc::new(AtomicU64::new(1)),
        }
    }

    pub fn get_status(&self) -> PhoneGamepadStatus {
        self.status
            .lock()
            .map(|s| s.clone())
            .unwrap_or(PhoneGamepadStatus {
                running: false,
                port: DEFAULT_PORT,
                url: String::new(),
                pin: String::new(),
                connected_clients: 0,
                qr_data_url: String::new(),
            })
    }

    pub async fn start(
        &self,
        on_input: InputCallback,
        on_clients: ClientsCallback,
    ) -> Result<PhoneGamepadStatus, String> {
        if self.get_status().running {
            return Ok(self.get_status());
        }

        let mut bound_listener: Option<(TcpListener, u16)> = None;
        for port in DEFAULT_PORT..=MAX_PORT {
            if let Ok(listener) = TcpListener::bind(("0.0.0.0", port)).await {
                bound_listener = Some((listener, port));
                break;
            }
        }

        let Some((listener, port)) = bound_listener else {
            return Err(format!(
                "Aucun port libre dans la plage {}-{}",
                DEFAULT_PORT, MAX_PORT
            ));
        };

        let pin = generate_pin();
        let ip = detect_local_ip();
        let url = format!("http://{}:{}/?pin={}", ip, port, pin);
        let qr_data_url = generate_qr_data_url(&url);

        let new_status = PhoneGamepadStatus {
            running: true,
            port,
            url: url.clone(),
            pin: pin.clone(),
            connected_clients: 0,
            qr_data_url,
        };

        if let Ok(mut guard) = self.status.lock() {
            *guard = new_status.clone();
        }

        let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
        let clients: Arc<Mutex<HashMap<u64, ClientRecord>>> = Arc::new(Mutex::new(HashMap::new()));

        if let Ok(mut active_guard) = self.active.lock() {
            *active_guard = Some(ActiveServer {
                shutdown_tx,
                clients: Arc::clone(&clients),
            });
        }

        let status_ref = Arc::clone(&self.status);
        let id_counter = Arc::clone(&self.next_client_id);

        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = shutdown_rx.changed() => {
                        if *shutdown_rx.borrow() {
                            break;
                        }
                    }
                    accept_res = listener.accept() => {
                        let Ok((stream, _peer)) = accept_res else {
                            continue;
                        };
                        let pin_clone = pin.clone();
                        let clients_clone = Arc::clone(&clients);
                        let status_clone = Arc::clone(&status_ref);
                        let on_input_clone = Arc::clone(&on_input);
                        let on_clients_clone = Arc::clone(&on_clients);
                        let cid = id_counter.fetch_add(1, Ordering::Relaxed);

                        tokio::spawn(async move {
                            handle_connection(
                                stream,
                                cid,
                                pin_clone,
                                clients_clone,
                                status_clone,
                                on_input_clone,
                                on_clients_clone,
                            ).await;
                        });
                    }
                }
            }
        });

        println!("[RetroMad Manette Smartphone] Serveur Rust actif sur {}", url);
        Ok(new_status)
    }

    pub async fn stop(&self, on_input: InputCallback, on_clients: ClientsCallback) -> PhoneGamepadStatus {
        let active_opt = self.active.lock().ok().and_then(|mut g| g.take());
        if let Some(active) = active_opt {
            let _ = active.shutdown_tx.send(true);
            if let Ok(mut map) = active.clients.lock() {
                for (_, rec) in map.drain() {
                    for key in rec.held_keys {
                        on_input(PhoneGamepadInputPayload {
                            key,
                            pressed: false,
                        });
                    }
                    let _ = rec.close_tx.send(());
                }
            }
            on_clients(0);
        }

        let stopped = PhoneGamepadStatus {
            running: false,
            port: DEFAULT_PORT,
            url: String::new(),
            pin: String::new(),
            connected_clients: 0,
            qr_data_url: String::new(),
        };
        if let Ok(mut guard) = self.status.lock() {
            *guard = stopped.clone();
        }
        // Laisser un court instant au socket TCP pour libérer le port proprement
        tokio::time::sleep(Duration::from_millis(25)).await;
        stopped
    }
}

fn extract_pin_from_request_line(req_header: &str) -> String {
    let first_line = req_header.lines().next().unwrap_or("");
    let target = first_line.split_whitespace().nth(1).unwrap_or("");
    if let Some((_, query)) = target.split_once('?') {
        for pair in query.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                if k == "pin" {
                    return urlencoding::decode(v)
                        .map(|s| s.into_owned())
                        .unwrap_or_else(|_| v.to_string());
                }
            }
        }
    }
    String::new()
}

fn extract_path_from_request_line(req_header: &str) -> &str {
    let first_line = req_header.lines().next().unwrap_or("");
    let target = first_line.split_whitespace().nth(1).unwrap_or("/");
    target.split('?').next().unwrap_or("/")
}

async fn handle_connection(
    mut stream: TcpStream,
    client_id: u64,
    expected_pin: String,
    clients: Arc<Mutex<HashMap<u64, ClientRecord>>>,
    status_ref: Arc<Mutex<PhoneGamepadStatus>>,
    on_input: InputCallback,
    on_clients: ClientsCallback,
) {
    let mut peek_buf = [0u8; 2048];
    let n = match tokio::time::timeout(Duration::from_secs(3), stream.peek(&mut peek_buf)).await {
        Ok(Ok(n)) if n > 0 => n,
        _ => return,
    };

    let header_preview = String::from_utf8_lossy(&peek_buf[..n]);
    let is_ws = header_preview
        .lines()
        .any(|line| line.to_ascii_lowercase().contains("upgrade: websocket"));

    if !is_ws {
        let mut discard = [0u8; 2048];
        let _ = stream.read(&mut discard).await;
        let path = extract_path_from_request_line(&header_preview);
        if path == "/" || path == "/index.html" {
            let body = build_gamepad_html();
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            let _ = stream.write_all(resp.as_bytes()).await;
        } else {
            let body = "Not found";
            let resp = format!(
                "HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            let _ = stream.write_all(resp.as_bytes()).await;
        }
        let _ = stream.shutdown().await;
        return;
    }

    let given_pin = extract_pin_from_request_line(&header_preview);
    let Ok(mut ws_stream) = tokio_tungstenite::accept_async(stream).await else {
        return;
    };

    if !given_pin.eq_ignore_ascii_case(&expected_pin) {
        let _ = ws_stream
            .send(Message::Text(r#"{"type":"auth","ok":false}"#.to_string()))
            .await;
        tokio::time::sleep(Duration::from_millis(250)).await;
        let _ = ws_stream.close(None).await;
        return;
    }

    let _ = ws_stream
        .send(Message::Text(r#"{"type":"auth","ok":true}"#.to_string()))
        .await;

    let (close_tx, mut close_rx) = mpsc::unbounded_channel::<()>();
    {
        if let Ok(mut map) = clients.lock() {
            map.insert(
                client_id,
                ClientRecord {
                    held_keys: HashSet::new(),
                    close_tx,
                },
            );
            let count = map.len();
            if let Ok(mut st) = status_ref.lock() {
                st.connected_clients = count;
            }
            on_clients(count);
        }
    }

    loop {
        tokio::select! {
            _ = close_rx.recv() => {
                let _ = ws_stream.send(Message::Text(r#"{"type":"closed"}"#.to_string())).await;
                let _ = ws_stream.close(None).await;
                break;
            }
            msg_opt = ws_stream.next() => {
                let Some(Ok(msg)) = msg_opt else {
                    break;
                };
                if let Message::Text(txt) = msg {
                    let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&txt) else {
                        continue;
                    };
                    match parsed.get("type").and_then(|v| v.as_str()) {
                        Some("input") => {
                            let Some(key) = parsed.get("key").and_then(|v| v.as_str()) else {
                                continue;
                            };
                            let Some(pressed) = parsed.get("pressed").and_then(|v| v.as_bool()) else {
                                continue;
                            };
                            if is_allowed_key(key) {
                                if let Ok(mut map) = clients.lock() {
                                    if let Some(rec) = map.get_mut(&client_id) {
                                        if pressed {
                                            rec.held_keys.insert(key.to_string());
                                        } else {
                                            rec.held_keys.remove(key);
                                        }
                                    }
                                }
                                on_input(PhoneGamepadInputPayload {
                                    key: key.to_string(),
                                    pressed,
                                });
                            }
                        }
                        Some("release-all") => {
                            let released: Vec<String> = if let Ok(mut map) = clients.lock() {
                                map.get_mut(&client_id)
                                    .map(|rec| rec.held_keys.drain().collect())
                                    .unwrap_or_default()
                            } else {
                                Vec::new()
                            };
                            for key in released {
                                on_input(PhoneGamepadInputPayload {
                                    key,
                                    pressed: false,
                                });
                            }
                        }
                        _ => {}
                    }
                } else if msg.is_close() {
                    break;
                }
            }
        }
    }

    // Nettoyage automatique à la déconnexion du smartphone (évite les touches bloquées)
    let remaining_keys: Vec<String> = if let Ok(mut map) = clients.lock() {
        let keys = map
            .remove(&client_id)
            .map(|r| r.held_keys.into_iter().collect())
            .unwrap_or_default();
        let count = map.len();
        if let Ok(mut st) = status_ref.lock() {
            st.connected_clients = count;
        }
        on_clients(count);
        keys
    } else {
        Vec::new()
    };

    for key in remaining_keys {
        on_input(PhoneGamepadInputPayload {
            key,
            pressed: false,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_serveur_manette_smartphone_cycle_complet() {
        let manager = PhoneGamepadManager::new();
        assert!(!manager.get_status().running);

        let received_inputs: Arc<Mutex<Vec<PhoneGamepadInputPayload>>> =
            Arc::new(Mutex::new(Vec::new()));
        let inputs_ref = Arc::clone(&received_inputs);
        let on_in: InputCallback = Arc::new(move |payload| {
            inputs_ref.lock().unwrap().push(payload);
        });
        let noop_cl: ClientsCallback = Arc::new(|_| {});

        let st = manager
            .start(Arc::clone(&on_in), Arc::clone(&noop_cl))
            .await
            .unwrap();
        assert!(st.running);
        assert!((8090..=8099).contains(&st.port));
        assert_eq!(st.pin.len(), 4);
        assert!(st.qr_data_url.starts_with("data:image/png;base64,"));

        // Vérifier que la page tactile est servie en HTTP direct (sans proxy système)
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let page_url = format!("http://127.0.0.1:{}/?pin={}", st.port, st.pin);
        let resp = client.get(&page_url).send().await.unwrap();
        assert_eq!(resp.status().as_u16(), 200);
        let html = resp.text().await.unwrap();
        for key in ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter"] {
            assert!(html.contains(key));
        }
        for key in ["z", "x", "a", "s", "q", "e", "v"] {
            assert!(html.contains(&format!("data-key=\"{}\"", key)));
        }

        // Vérifier l'authentification WebSocket par code PIN et la transmission temps réel des touches
        let ws_url = format!("ws://127.0.0.1:{}/ws?pin={}", st.port, st.pin);
        let (mut ws, _) = tokio_tungstenite::connect_async(&ws_url).await.unwrap();
        let auth_msg = ws.next().await.unwrap().unwrap().into_text().unwrap();
        assert!(auth_msg.contains("\"ok\":true"));

        ws.send(Message::Text(
            r#"{"type":"input","key":"ArrowUp","pressed":true}"#.to_string(),
        ))
        .await
        .unwrap();
        tokio::time::sleep(Duration::from_millis(40)).await;
        {
            let captured = received_inputs.lock().unwrap();
            assert_eq!(captured.len(), 1);
            assert_eq!(captured[0].key, "ArrowUp");
            assert!(captured[0].pressed);
        }

        let stopped = manager.stop(Arc::clone(&on_in), Arc::clone(&noop_cl)).await;
        assert!(!stopped.running);
    }
}
