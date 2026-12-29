# build-setup.ps1
# Orchestration complete du build de l'installeur RetroMad 1.0.0 :
#   1. generation du public propre (scripts\preparer-public-setup.ps1)
#   2. empreintes SHA-256 completes du public\ reel
#   3. sauvegarde integrale du public\ reel (hors projet)
#   4. bascule du public propre a la place du public\ reel (le temps du build,
#      pour que vite ne copie que le propre dans dist\)
#   5. tauri build --bundles nsis
#   6. restauration du public\ reel + verification par les empreintes
#   7. copie de l'installeur vers D:\DEV\RetroMad-1.0.0-setup.exe
# A lancer en session interactive (tache planifiee), jamais pendant que
# RetroMad tourne. Marqueur de fin dans le log : SETUP_BUILD_TERMINE.
param(
    [string]$Projet = 'D:\DEV\retromad-main',
    [string]$Log = 'C:\Users\madtr\build-setup.log'
)
$ErrorActionPreference = 'Continue'
function L($m) { $l = "[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m; $l | Out-File $Log -Append -Encoding utf8; Write-Host $l }
function Empreintes($racine) {
    $res = @()
    Get-ChildItem $racine -Recurse -File | ForEach-Object {
        $rel = $_.FullName.Substring($racine.Length + 1)
        $h = (Get-FileHash $_.FullName -Algorithm SHA256).Hash
        $res += [pscustomobject]@{ Rel = $rel; Taille = $_.Length; Sha = $h }
    }
    return $res
}
function Robocopie($src, $dst, $mir) {
    $args = @($src, $dst, '/E', '/R:1', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS')
    if ($mir) { $args += '/MIR'; $args = $args | Where-Object { $_ -ne '/E' } }
    & robocopy @args | Out-Null
    $code = $LASTEXITCODE
    if ($code -ge 8) { throw "robocopy $src -> $dst a echoue (code $code)" }
    $global:LASTEXITCODE = 0
}

"" | Out-File $Log -Encoding utf8
L "=== BUILD SETUP RETROMAD 1.0.0 ==="
$succes = $false
$detail = ''
$sauvegarde = 'D:\DEV\retromad-public-sauvegarde-setup'
$public = Join-Path $Projet 'public'
$staging = Join-Path $Projet 'build-setup\public-propre'
try {
    $proc = Get-Process retromad -ErrorAction SilentlyContinue
    if ($proc) { throw 'RetroMad est en cours d''execution : build annule (fermer l''application).' }

    L '1/7 Generation du public propre...'
    & (Join-Path $Projet 'scripts\preparer-public-setup.ps1') -Projet $Projet | ForEach-Object { L "  $_" }
    if (-not (Test-Path $staging)) { throw 'Staging absent apres generation.' }

    L '2/7 Empreintes du public reel...'
    $avant = Empreintes $public
    $avant | Export-Csv (Join-Path $Projet 'build-setup\empreintes-avant.csv') -NoTypeInformation -Encoding UTF8
    L "  $($avant.Count) fichiers empreintes."

    L '3/7 Sauvegarde integrale du public reel...'
    if (Test-Path $sauvegarde) { Remove-Item $sauvegarde -Recurse -Force }
    Robocopie $public $sauvegarde $false
    L "  Sauvegarde -> $sauvegarde"

    L '4/7 Bascule du public propre...'
    Remove-Item $public -Recurse -Force
    Robocopie $staging $public $false
    $nbBascule = (Get-ChildItem $public -Recurse -File).Count
    L "  Public en place pour le build : $nbBascule fichiers."

    L '5/7 Build Tauri NSIS (peut etre long)...'
    $env:PATH = "$env:USERPROFILE\.rustup\toolchains\stable-x86_64-pc-windows-msvc\bin;$env:PATH"
    Set-Location $Projet
    $logBuild = 'C:\Users\madtr\build-setup-tauri.log'
    & npx tauri build --bundles nsis > $logBuild 2>&1
    $codeBuild = $LASTEXITCODE
    Get-Content $logBuild -Tail 15 | ForEach-Object { L "  [tauri] $_" }
    if ($codeBuild -ne 0) { throw "tauri build a echoue (code $codeBuild) - voir $logBuild" }

    $inst = Get-ChildItem (Join-Path $Projet 'src-tauri\target\release\bundle\nsis') -Filter '*.exe' |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $inst) { throw 'Installeur NSIS introuvable dans bundle\nsis.' }
    $cible = 'D:\DEV\RetroMad-1.0.0-setup.exe'
    Copy-Item $inst.FullName $cible -Force
    $sha = (Get-FileHash $cible -Algorithm SHA256).Hash
    $taille = (Get-Item $cible).Length
    L "  Installeur : $($inst.Name) -> $cible"
    L ("  Taille : $taille octets ({0:N2} Mo)" -f ($taille / 1MB))
    L "  SHA-256 : $sha"
    $detail = "installeur=$cible taille=$taille sha256=$sha"
    $succes = $true
}
catch {
    L "ERREUR : $($_.Exception.Message)"
    $detail = "erreur=$($_.Exception.Message)"
}
finally {
    L '6/7 Restauration du public reel...'
    try {
        if (Test-Path $sauvegarde) {
            Robocopie $sauvegarde $public $true
            L '7/7 Verification des empreintes...'
            if (-not $avant) { throw 'Empreintes avant absentes : verification impossible.' }
            $apres = Empreintes $public
            $diff = Compare-Object ($avant | ForEach-Object { "$($_.Rel)|$($_.Taille)|$($_.Sha)" }) `
                                   ($apres | ForEach-Object { "$($_.Rel)|$($_.Taille)|$($_.Sha)" })
            if ($diff) {
                L "RESTAURATION DIFFERENTE : $($diff.Count) ecarts !"
                $diff | Select-Object -First 20 | ForEach-Object { L "  $($_.InputObject) [$($_.SideIndicator)]" }
                $succes = $false
                $detail += ' restauration=differente'
            } else {
                L "  Public reel restaure a l'identique ($($apres.Count) fichiers, empreintes egales)."
                $detail += ' restauration=identique'
            }
        } else {
            L '  Aucune sauvegarde a restaurer (echec avant la bascule ?).'
        }
    } catch {
        L "ERREUR DE RESTAURATION : $($_.Exception.Message)"
        $succes = $false
        $detail += ' restauration=erreur'
    }
}
L "RESULTAT succes=$succes $detail"
L 'SETUP_BUILD_TERMINE'
