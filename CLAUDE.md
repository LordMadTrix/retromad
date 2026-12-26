# RetroMad - Guide de migration Tauri v2

## Architecture

- **Frontend** : React 18 + Vite 6
- **Backend** : Tauri v2 + Rust natif
- **Pont** : IPC via `window.api` (fonctionne aussi en mode Web par fallback)
- **Stockage** : SQLite (Tauri) / localStorage (Web)
- **Types** : Partagés via `src/types/` (core.ts + tauri.ts)

## Disponible via `window.api`

### Paramètres & Système
- `getSettings()` → `Promise<AppSettings>`
- `saveSettings(settings)` → `Promise<AppSettings>`
- `selectDirectory()` → `Promise<string | null>`
- `openExternal(url)` → `Promise<boolean>`

### ROMs & Jeux
- `getGames()` → `Promise<Game[]>`
- `saveGames(games)` → `Promise<boolean>`
- `toggleFavorite(gameId)` → `Promise<boolean>`
- `scanRoms()` → `Promise<Game[]>`
- `refreshGamesAfterAutoScan(cb)` → `Unsubscribe`
- `onScanProgress(cb)` → `Unsubscribe`

### Scraping
- `scrapeGame(game)` → `Promise<Game>`
- `searchScrapeCandidates(game, query?)` → `Promise<ScrapeCandidate[]>`
- `scrapeGameWithTitle(game, chosenTitle)` → `Promise<Game>`
- `scrapeAll()` → `Promise<Game[]>`
- `onScrapeProgress(cb)` → `Unsubscribe`

### BIOS & Émulateurs
- `checkBios()` → `Promise<BiosStatus[]>`
- `launchGame(game, emulatorId?)` → `Promise<{success, message}>`
- `readRomFile(romPath)` → `Promise<{ok, dataB64?, error}>`
- `getEmulators()` → `Promise<EmulatorProfile[]>`
- `saveEmulators(emulators)` → `Promise<EmulatorProfile[]>`
- `detectEmulators()` → `Promise<EmulatorProfile[]>`

### Média & USB
- `getScreenSources()` → `Promise<ScreenSource[]>`
- `setScreenSource(sourceId)` → `Promise<boolean>`
- `saveThumbnail(filename, dataUrl)` → `Promise<boolean>`
- `saveRecording(filename, data, durationMs?)` → `Promise<SaveRecordingResult>`
- `saveRecordingAs(filename)` → `Promise<SaveRecordingAsResult>`
- `listRecordings()` → `Promise<Recording[]>`
- `deleteRecording(filename)` → `Promise<boolean>`
- `openRecordingsFolder()` → `Promise<boolean>`
- `detectUsbDrives()` → `Promise<{path, label, romsCount}[]>`
- `importFromUsb(usbPath)` → `ImportResult`

### Kiosk & Fenêtrage
- `setKioskMode(enabled)` → `Promise<boolean>`
- `minimizeWindow()` → `void`
- `maximizeWindow()` → `void`
- `closeWindow()` → `void`

### Entreprise & Galerie
- `getSystems()` → `Promise<System[]>`
- `saveSystems(systems)` → `Promise<System[]>`
- `getCompanies()` → `Promise<Company[]>`
- `saveCompanies(companies)` → `Promise<Company[]>`
- `importCompanyVideo(companyId, sourcePath)` → `CompanyVideoImportResult`
- `getCompanyVideo(companyId)` → `Promise<string | null>`
- `removeCompanyVideo(companyId)` → `Promise<boolean>`
- `importCompanyMedia(companyId, sourcePaths)` → `CompanyMediaImportResult`
- `listCompanyMedia(companyId)` → `CompanyMediaList`
- `removeCompanyMedia(companyId, fileName)` → `Promise<boolean>`

### téléphone gamepad
- `phoneGamepadStart()` → `Promise<unknown>`
- `phoneGamepadStop()` → `Promise<unknown>`
- `phoneGamepadStatus()` → `Promise<unknown>`
- `onPhoneGamepadInput(handler)` → `() => Unsubscribe`
- `onPhoneGamepadClients(cb)` → `() => Unsubscribe`

### GitHub Issues
- `fetchGithubIssues(repo, state?)` → `Promise<{ok, issues?, error, status}>`

## Types Importants

### Depuis `src/types/index.ts`
- `System`, `Company`, `Game`, `GameMetadata`, `GameMedia`
- `BiosStatus`, `BiosDefinition`, `BiosRequirement`
- `AppSettings`, `EmulatorProfile`
- `ScrapeCandidate`, `ScrapeProgress`
- `ShareNetwork`, `RecordingType`, `Recording`, `ScreenSource`
- `ExtensionInfo`, `ExtensionProgress`
- `ApiSuccess`, `ApiError`, `ApiResponse` (nouveaux)
- `ReadRomResult`, `LaunchResult`, `BiosCheckStatus`

### Nouveaux types Tauri
- `UserProfile`, `PerformanceStats`
- `CompanyMediaList`, `CompanyMediaItem`
- `NomadBackupPackage`, `HandheldOverlayConfig`
- `PhoneGamepadStatus`

## Points d'entrée

### Frontend
- `src/main.tsx` → Initialise `setupTauriApi()` en premier
- `src/services/desktopInit.ts` → Priorité : Tauri → Web → Navigateur
- `src/App.tsx` → État initialisé à `[]`, chargement via `window.api`

### Backend
- `src-tauri/src/commands.rs` → 60+ commandes IPC
- `src-tauri/src/lib.rs` → Point d'entrée Rust
- `src-tauri/Cargo.toml` → Config Tauri v2

## Commandes de développement

```bash
# Lancer le dev (Vite + Tauri en arrière-plan)
npm run tauri:dev

# Build complet (Web + Tauri)
npm run tauri:build

# Vérification types TypeScript
npm run check:types

# Lint
npm run lint

# Formatage
npm run format

# Tests Rust
npm run rust:test
```

## Migration Electron → Tauri

### Ce qui a changé
| Fonctionnalité | Ancien (Electron) | Nouveau (Tauri) |
|---------------|-------------------|-----------------|
| Stockage jeux | localStorage (5 Mo max) | SQLite (illimité) |
| Initialisation données | `DEFAULT_SYSTEMS` au démarrage | Chargement asynchrone via `window.api` |
| Chemins fichiers | `path.join(__dirname, '...')` | `rfd::AsyncFileDialog` + validation |
| URLs médias | Protocoles Electron | `retromad-media://` + `formatTauriMediaUrl()` |
| Détection environnement | `window.isElectron` | `window.isTauri` + `window.isElectron` |

### Guide de migration pour les développeurs
1. Remplacer les imports `from '../../electron/types'` par `from '../types'`
2. Utiliser `isTauriEnvironment()` avant d'accéder à localStorage
3. Gérer le fallback Web dans `src/services/webApi.ts`
4. Tester en mode `npm run tauri:dev` avant de builder

## Bonnes pratiques

### Sécurité
- Valider toujours les entrées utilisateur dans les commandes Rust
- Utiliser `sanitize_company_id()` pour les identifiants
- Vérifier les chemins dans `select_directory` et `open_bios_folder`
- Ne jamais faire confiance aux chemins fournis par l'utilisateur sans validation

### Performance
- Utiliser le débounce sur les événements `games-auto-imported` (1s)
- Lazy-loading des données patrimoniales selon l'onglet actif
- Mise en cache mémoïsée des résultats API répétés
- Débouncing des scans de ROMs

### Type-safety
- Tous les imports passent par `src/types/index.ts`
- Utiliser les types `ApiSuccess`/`ApiError` pour les réponses commandes
- Ajouter de nouveaux types dans `src/types/tauri.ts` plutôt que d'étendre `core.ts`
- Exécuter `npm run check:types` avant chaque commit

## Dépannage

### `window.isTauri` indéfini
- S'assurer que `setupTauriApi()` est appelé AVANT le rendu React
- Vérifier `src/main.tsx` importe `'./services/desktopInit'` en premier

### Erreurs de stockage
- En mode Tauri, `getStoredGames()` retourne `null` (SQLite utilisé)
- Utiliser `window.api.getGames()` pour obtenir les jeux depuis Rust

### Mode Web ne fonctionne pas
- Vérifier que `setupWebApi()` est appelé si `setupTauriApi()` renvoie `false`
- Voir `src/services/webApi.ts` pour le fallback

---
*Dernière mise à jour : 2026-12-26*
*Projet : RetroMad - Borne d'arcade retro- gaming avec Rust + Tauri*