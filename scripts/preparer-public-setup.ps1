# preparer-public-setup.ps1
# Genere le "public propre" de l'installeur RetroMad dans build-setup\public-propre :
# zero jeu, zero donnee personnelle, structure seule.
# Composition :
#   themes\Brandir\ complet (le seul theme)
#   logos\ + retromad.svg
#   roms\<firme>\<systeme>\ vide avec _INFOS_EXTENSIONS.txt + roms_manifest.json
#   bios\ vide + bios_manifest.json
#   saves\, emulators\, collections\, music\ vides
# Exclus : donnees\, toute ROM/BIOS reelle, medium_artwork, les autres themes,
# tout settings/games. Le dossier public\ reel n'est jamais touche par ce script.
param([string]$Projet = (Split-Path $PSScriptRoot -Parent))
$ErrorActionPreference = 'Stop'

$public  = Join-Path $Projet 'public'
$staging = Join-Path $Projet 'build-setup\public-propre'

if (-not (Test-Path $public)) { throw "Dossier public introuvable : $public" }
if (-not (Test-Path (Join-Path $public 'themes\Brandir'))) { throw 'Theme Brandir introuvable dans public\themes' }

if (Test-Path $staging) { Remove-Item $staging -Recurse -Force }
New-Item -ItemType Directory -Path $staging -Force | Out-Null

# --- themes : Brandir seul, copie integrale ---
New-Item -ItemType Directory -Path (Join-Path $staging 'themes') -Force | Out-Null
Copy-Item (Join-Path $public 'themes\Brandir') (Join-Path $staging 'themes\Brandir') -Recurse

# --- logos + retromad.svg ---
Copy-Item (Join-Path $public 'logos') (Join-Path $staging 'logos') -Recurse
Copy-Item (Join-Path $public 'retromad.svg') (Join-Path $staging 'retromad.svg')

# --- roms : arborescence vide + _INFOS_EXTENSIONS.txt + manifeste ---
$romsSrc = Join-Path $public 'roms'
$romsDst = Join-Path $staging 'roms'
New-Item -ItemType Directory -Path $romsDst -Force | Out-Null
Get-ChildItem $romsSrc -Recurse -Directory | ForEach-Object {
    $rel = $_.FullName.Substring($romsSrc.Length)
    New-Item -ItemType Directory -Path ($romsDst + $rel) -Force | Out-Null
}
Get-ChildItem $romsSrc -Recurse -File -Filter '_INFOS_EXTENSIONS.txt' | ForEach-Object {
    $rel = $_.FullName.Substring($romsSrc.Length)
    Copy-Item $_.FullName -Destination ($romsDst + $rel)
}
Copy-Item (Join-Path $romsSrc 'roms_manifest.json') (Join-Path $romsDst 'roms_manifest.json')

# --- bios : manifeste seul, aucun fichier BIOS ---
New-Item -ItemType Directory -Path (Join-Path $staging 'bios') -Force | Out-Null
Copy-Item (Join-Path $public 'bios\bios_manifest.json') (Join-Path $staging 'bios\bios_manifest.json')

# --- dossiers vides ---
foreach ($d in 'saves','emulators','collections','music') {
    New-Item -ItemType Directory -Path (Join-Path $staging $d) -Force | Out-Null
}

# --- dossiers sans aucun fichier : un .gitkeep pour que le bundler NSIS
#     les deploie (un dossier vide dans les resources est sinon ignore) ---
Get-ChildItem $staging -Recurse -Directory | ForEach-Object {
    $fichiersDessous = Get-ChildItem $_.FullName -Recurse -File -ErrorAction SilentlyContinue
    if (-not $fichiersDessous) {
        New-Item -ItemType File -Path (Join-Path $_.FullName '.gitkeep') -Force | Out-Null
    }
}

# --- garde-fou : aucune extension de jeu, aucun fichier de donnees ---
$interdites = '*.nes','*.sfc','*.smc','*.bin','*.cue','*.iso','*.chd','*.z64','*.n64','*.v64',
              '*.cso','*.pbp','*.gb','*.gbc','*.gba','*.nds','*.3ds','*.wbfs','*.rvz','*.gcm',
              '*.nsp','*.xci','*.zip','*.7z','*.rar','*.rom','*.md'
$trouves = Get-ChildItem $staging -Recurse -File -Include $interdites
# les .bin legitimes du theme Brandir ? aucun attendu ; les logos sont en png/svg.
if ($trouves) {
    $trouves | ForEach-Object { Write-Host "INTERDIT DANS LE STAGING : $($_.FullName)" }
    throw 'Le staging contient des fichiers interdits (voir ci-dessus).'
}
foreach ($nom in 'donnees','settings.json','games.json') {
    $suspect = Get-ChildItem $staging -Recurse -Force | Where-Object { $_.Name -eq $nom }
    if ($suspect) { throw "Element interdit dans le staging : $nom" }
}
if (Test-Path (Join-Path $staging 'collections')) {
    $col = Get-ChildItem (Join-Path $staging 'collections') -Recurse -File | Where-Object { $_.Name -ne '.gitkeep' }
    if ($col) { throw 'collections\ doit rester vide (medium_artwork exclu).' }
}
$themesPresents = @(Get-ChildItem (Join-Path $staging 'themes') -Directory | Select-Object -ExpandProperty Name)
if ($themesPresents.Count -ne 1 -or $themesPresents[0] -ne 'Brandir') {
    throw "themes\ doit contenir Brandir seul, trouve : $($themesPresents -join ', ')"
}

# --- inventaire ---
$fichiers = Get-ChildItem $staging -Recurse -File
$total = ($fichiers | Measure-Object Length -Sum).Sum
$inv = Join-Path $Projet 'build-setup\inventaire-public-propre.txt'
$lines = @()
$lines += "Public propre RetroMad - genere le $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
$lines += "Fichiers : $($fichiers.Count) - Taille totale : {0:N2} Mo" -f ($total / 1MB)
$lines += ''
$lines += $fichiers | ForEach-Object { "{0}  ({1:N0} octets)" -f $_.FullName.Substring($staging.Length + 1), $_.Length }
$lines | Out-File $inv -Encoding utf8
Write-Host ("STAGING OK : $($fichiers.Count) fichiers, {0:N2} Mo -> $staging" -f ($total / 1MB))
Write-Host "Inventaire : $inv"
