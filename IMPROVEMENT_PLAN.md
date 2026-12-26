# Améliorations Tauri - Plan d'action

## Phase 1 : Sécurité & Validation (Immédiat)

### 1. Validation entrées utilisateur (commands.rs)
- Ajouter validation chemins dans `select_directory`, `selectVideoFile`, `selectMediaFiles`
- Vérifier que les chemins sont dans `public/` pour éviter escapes
- Sanitization des identifiants company_id dans les commandes média

### 2. Gestion d'erreurs unifiée
- Créer `src/hooks/useTauriError.ts`
- Remplacer les `try/catch` dispersés par un hook centralisé

---

## Phase 2 : Types & Type-Safety (Court terme)

### 3. Vérification exports types
- S'assurer que `src/types/index.ts` exporte tout ce qui est utilisé
- Ajouter des `export *` manquants depuis `./core` et `./extendedFeatures`

### 4. Type guards Tauri
- Créer `src/types/tauri.ts` avec des types pour les retours API
- Type `ApiResponse<T>` pour standardiser `Result<T, String>` entre Rust/TS

---

## Phase 3 : Performance & UX (Moyen terme)

### 5. Débouncing événements scanner
- Ajouter débounce 1s sur `app.emit("games-auto-imported", ...)` dans `commands.rs`
- Prévenir les émissions multiples lors de lots de ROMs

### 6. Lazy-loading des data héritées
- Système de préchargement conditionnel selon l'onglet actif
- Ne charger systèmes/compagnies que si onglet concerné

### 7. Cache mémoire pour donnéesourdes
- Mettre en cache `systems`, `companies`, `emulators` en mémoire après premier chargement
- Éviter rechargements JSON à chaque tab change

---

## Phase 4 : Tests & CI (Long terme)

### 8. Tests unitaires TS
- `tsc --noEmit` sur tout le projet
- Tests `useTauriError` comportement

### 9. Tests d'intégration
- Vérifier `isTauriEnvironment()` vrai/faux
- Valider chargement données dans les deux modes

### 10. Mise à jour CLAUDE.md
- Documenter l'architecture Tauri
- Schéma des données flow
- Commandes disponibles

---

## Phase 5 : Refactoring code existant

### 11. Regrouper les imports types
- S'assurer que tous les `from '../types'` sont cohérents
- Vérifier absence `any` `import from '../../electron/types'`

### 12. Nettoyage commentedaires
- Mettre à jour tous les "Mode démo ou hors electron" → "Mode démo ou hors Tauri"
- Commentaires cohérents à travers le codebase

---

**Priorités :**
1. Sécurité validation entrées (Phase 1)
2. Type-safety complets (Phase 2)  
3. Performance débouncing (Phase 3)
4. Tests CI (Phase 4)
5. Refactoring code (Phase 5)