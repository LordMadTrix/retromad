# RetroMad - Guide d'architecture Tauri v2

## Architecture

- **Frontend** : React 18 + Vite 6 + TypeScript (types stricts, `tsc --noEmit` à 0 erreur)
- **Backend** : Tauri v2 + Rust natif
- **Pont** : IPC via `window.api` (fonctionne aussi en mode Web par fallback)
- **Stockage** : fichiers JSON gérés par `StorageService` (Rust, dossier de données de l'app :
  `settings.json`, `games.json`, `systems.json`, `companies.json`, `emulators.json`) /
  localStorage (Web). Note : `rusqlite` est déclaré dans `src-tauri/Cargo.toml` mais
  n'est utilisé par aucun code Rust actuel.
- **Types** : Partagés via `src/types/` (barrel `index.ts` : core + tauri + guard +
  retroFeatures + extendedFeatures)

## Flux de données

```
main.tsx
  └─ services/desktopInit.ts (importé en premier)
       ├─ setupTauriApi()  → si runtime Tauri détecté (isTauriEnvironment)
       └─ setupWebApi()    → sinon (navigateur autonome)

Mode Tauri :
  window.api (services/tauriApi.ts)
    └─ invokeRust() → window.__TAURI__.core.invoke / __TAURI_INTERNALS__.invoke
         └─ Commandes Rust (src-tauri/src/commands.rs, 60+)
              ├─ StorageService (storage.rs) : JSON utilisateur, créés depuis les
              │   catalogues embarqués si absents
              └─ data.rs : catalogues embarqués (src-tauri/data/*.json) parsés
                  une seule fois (OnceLock)

Mode Web :
  window.api (services/webApi.ts)
    ├─ Catalogues d'usine : import() dynamique de src-tauri/data/*.json
    │   (chargés paresseusement, mis en cache en mémoire)
    └─ Modifications admin : localStorage (loadCached fusionne cache + usine)

App.tsx : au montage, getSystems() / getCompanies() / getGames() sont chargés
une seule fois via window.api puis conservés dans le store Zustand
(src/store/useStore.ts) ; aucun rechargement lors des changements d'onglet.

Données héritées src/data/legacy/ (systems.ts, companies.ts, emulators.ts) :
utilisées UNIQUEMENT par la réinitialisation aux valeurs d'usine
(handleResetDefaults dans App.tsx), via import() dynamique — elles ne font
plus partie du chunk d'entrée.
```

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

# Tests unitaires/intégration TS (Vitest, jsdom)
npm test

# Tests Rust (les doctests exigent un environnement graphique complet :
# en session distante, utiliser `cargo test --lib`)
npm run rust:test
```

## Tests

- **Vitest** (`src/test/`) :
  - `useStore.test.ts` / `useCachedSystems.test.ts` : store et cache.
  - `useTauriError.test.ts` : comportement du hook d'erreur unifié
    (succès, échec, contexte, normalisation, effacement).
  - `environment.integration.test.ts` : `isTauriEnvironment()` vrai/faux,
    installation de `window.api` par `setupTauriApi`/`setupWebApi`,
    chargement des données dans les deux modes (invoke mocké côté Tauri,
    catalogues JSON réels côté Web).
- **Rust** : tests unitaires dans `src-tauri` (`cargo test --lib`).
- **CI** (`.github/workflows/ci.yml`) : ESLint + `check:types` (job lint),
  puis Vitest (job test), puis builds Web et Tauri (job build).

## Migration Electron → Tauri

### Ce qui a changé
| Fonctionnalité | Ancien (Electron) | Nouveau (Tauri) |
|---------------|-------------------|-----------------|
| Stockage jeux | localStorage (5 Mo max) | Fichiers JSON via `StorageService` (Rust) |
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
- Données héritées `src/data/legacy` en lazy-loading (`import()` dynamique dans
  `handleResetDefaults`) : hors du chunk d'entrée
- Catalogues systèmes/compagnies chargés une seule fois au démarrage, puis
  servis depuis le store (pas de rechargement JSON par onglet)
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
- En mode Tauri, `getStoredGames()` retourne `null` (le backend Rust fait foi via `games.json`)
- Utiliser `window.api.getGames()` pour obtenir les jeux depuis Rust

### Mode Web ne fonctionne pas
- Vérifier que `setupWebApi()` est appelé si `setupTauriApi()` renvoie `false`
- Voir `src/services/webApi.ts` pour le fallback

---
*Dernière mise à jour : 2026-12-27*
*Projet : RetroMad - Borne d'arcade retro- gaming avec Rust + Tauri*