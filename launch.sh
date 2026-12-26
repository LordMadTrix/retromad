#!/usr/bin/env bash

# ==============================================================================
# RetroMad - Lanceur Officiel Linux (Édition Native Rust / Tauri v2)
# ==============================================================================

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$DIR" || exit 1

export PATH="$HOME/.cargo/bin:$HOME/.local/bin:$HOME/bin:$PATH"

CYAN='\033[0;36m'
PINK='\033[0;35m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo -e "${CYAN}====================================================${NC}"
echo -e "${PINK}   🕹️   RETROMAD - FRONTEND RETROGAMING (RUST)   🕹️   ${NC}"
echo -e "${CYAN}====================================================${NC}"
echo -e "Dossier : ${CYAN}$DIR${NC}"

if ! command -v cargo >/dev/null 2>&1; then
    echo -e "${YELLOW}[!] Rust / Cargo n'est pas détecté. Installez Rust via https://rustup.rs/${NC}"
    exit 1
fi

if ! command -v node >/dev/null 2>&1; then
    echo -e "${YELLOW}[!] Node.js n'est pas détecté. Installez Node.js 18+ pour compiler l'interface.${NC}"
    exit 1
fi

if [ ! -d "node_modules" ]; then
    echo -e "${CYAN}[*] Installation initiale des dépendances frontend (npm install)...${NC}"
    npm install || { echo -e "Échec de l'installation des dépendances."; exit 1; }
fi

if [ ! -f "$HOME/.local/share/applications/retromad.desktop" ] \
   || ! grep -q "^Exec=$DIR/launch.sh$" "$HOME/.local/share/applications/retromad.desktop" 2>/dev/null; then
    echo -e "${CYAN}[*] Enregistrement du raccourci RetroMad pour ce dossier...${NC}"
    bash "$DIR/install-desktop-launcher.sh" >/dev/null 2>&1 || true
fi

if [ "$1" == "--force" ]; then
    FORCE=1
    shift
else
    FORCE=0
fi

# ─── Session unique ──────────────────────────────────────────────
if [ "$FORCE" -eq 0 ] && { pgrep -x 'retromad' >/dev/null 2>&1 || pgrep -f '[e]lectron \.' >/dev/null 2>&1; }; then
    echo -e "${YELLOW}[*] Une session RetroMad est déjà ouverte —${NC}"
    echo -e "${YELLOW}    réactivation de la fenêtre existante, aucune nouvelle session.${NC}"
    echo -e "${CYAN}    (Utilisez ./launch.sh --force pour forcer un nouveau lancement)${NC}"
    if [ -x "$DIR/src-tauri/target/release/retromad" ]; then
        "$DIR/src-tauri/target/release/retromad" >/dev/null 2>&1 &
    fi
    sleep 1
    exit 0
fi

# Mode développement : serveur Vite (HMR) + binaire Rust debug
if [ "$1" == "--dev" ]; then
    echo -e "${GREEN}[*] Démarrage de RetroMad en mode Développement (Vite + Rust Tauri v2)...${NC}"
    if curl -s -o /dev/null --max-time 1 http://127.0.0.1:5173/; then
        echo -e "${YELLOW}[*] Un serveur Vite tourne déjà sur 5173, on le réutilise.${NC}"
        VITE_PID=""
    else
        npx vite --host 127.0.0.1 --port 5173 --strictPort &
        VITE_PID=$!
        for _ in $(seq 1 30); do
            curl -s -o /dev/null --max-time 1 http://127.0.0.1:5173/ && break
            sleep 0.5
        done
    fi

    cargo run --manifest-path src-tauri/Cargo.toml --no-default-features
    RC=$?
    if [ -n "$VITE_PID" ]; then
        kill "$VITE_PID" 2>/dev/null
    fi
    exit $RC
fi

# Mode Production : compilation frontend + binaire Rust optimisé (--release)
if [ "$1" == "--build" ] || [ "$1" == "--prod" ] \
   || [ ! -f "dist/index.html" ] \
   || [ ! -x "src-tauri/target/release/retromad" ]; then
    echo -e "${CYAN}[*] Compilation du bundle frontend et de l'exécutable natif Rust...${NC}"
    npm run build:web || { echo -e "${YELLOW}[!] Échec du build frontend.${NC}"; exit 1; }
    cargo build --manifest-path src-tauri/Cargo.toml --release || { echo -e "${YELLOW}[!] Échec de la compilation Rust.${NC}"; exit 1; }
fi

echo -e "${GREEN}[*] Lancement de RetroMad (Binaire Natif Rust)...${NC}"
exec "$DIR/src-tauri/target/release/retromad" "$@"
