@echo off
title RetroMad - Frontend Retrogaming Windows (Edition Rust)
cd /d "%~dp0"

echo ====================================================
echo    RETROMAD - FRONTEND RETROGAMING (MOTEUR RUST)
echo ====================================================

where cargo >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERREUR] Cargo / Rust n'a pas ete trouve. Installez Rust depuis https://rustup.rs/
    pause
    exit /b 1
)

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERREUR] Node.js n'a pas ete trouve. Installez Node.js depuis https://nodejs.org/
    pause
    exit /b 1
)

REM Chargement automatique de l'environnement Visual C++ (link.exe) si absent du PATH
where link.exe >nul 2>nul
if %errorlevel% neq 0 (
    if exist "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" (
        call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul
    ) else if exist "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" (
        call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul
    ) else if exist "C:\Program Files\Microsoft Visual Studio\2022\Professional\VC\Auxiliary\Build\vcvars64.bat" (
        call "C:\Program Files\Microsoft Visual Studio\2022\Professional\VC\Auxiliary\Build\vcvars64.bat" >nul
    ) else if exist "C:\Program Files\Microsoft Visual Studio\2022\Enterprise\VC\Auxiliary\Build\vcvars64.bat" (
        call "C:\Program Files\Microsoft Visual Studio\2022\Enterprise\VC\Auxiliary\Build\vcvars64.bat" >nul
    )
)

if not exist "node_modules\" (
    echo [*] Installation des dependances frontend npm...
    call npm install
)

if "%1"=="--dev" (
    echo [*] Demarrage du serveur Vite et du binaire Rust en mode Developpement...
    start "RetroMad Vite Dev" cmd /c "npm run dev"
    timeout /t 3 /nobreak >nul
    cargo run --manifest-path src-tauri/Cargo.toml --no-default-features
    exit /b %errorlevel%
)

if "%1"=="--build" goto :build_prod
if not exist "dist\index.html" goto :build_prod
if not exist "src-tauri\target\release\retromad.exe" goto :build_prod
goto :run_prod

:build_prod
echo [*] Compilation du bundle frontend et de l'executable natif Rust...
call npm run build:web
if %errorlevel% neq 0 exit /b %errorlevel%
cargo build --manifest-path src-tauri/Cargo.toml --release
if %errorlevel% neq 0 exit /b %errorlevel%

:run_prod
echo [*] Lancement de RetroMad (Binaire Natif Rust)...
"src-tauri\target\release\retromad.exe"
