/**
 * Initialisation synchrone du pont API avant le chargement de l'arbre React (`App`).
 * Ordre de priorité :
 *   1. Runtime natif Rust (Tauri v2) -> `setupTauriApi()`
 *   2. Runtime bureau hérité (preload) -> `window.api` déjà injecté
 *   3. Navigateur Web autonome -> `setupWebApi()`
 */
import { setupTauriApi } from './tauriApi';
import { setupWebApi } from './webApi';

if (!setupTauriApi()) {
  setupWebApi();
}
