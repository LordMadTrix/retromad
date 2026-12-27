import { formatTauriMediaUrl, isTauriEnvironment } from '../services/tauriApi';
import { ApiError, ApiResponse, isRetryableError } from '../types';

/**
 * Résolution des URLs des jaquettes et captures d'écran.
 * Gère les protocoles Web (http, https, data, blob) ainsi que le protocole local Rust (Tauri) et bureau.
 */
export function resolveMediaUrl(path?: string): string | undefined {
  if (!path) return undefined;
  if (isTauriEnvironment()) {
    if (path.startsWith('retromad-media://')) {
      return formatTauriMediaUrl(path);
    }
    if (
      !path.startsWith('http://') &&
      !path.startsWith('https://') &&
      !path.startsWith('data:') &&
      !path.startsWith('blob:') &&
      !path.startsWith('/') &&
      !path.startsWith('./')
    ) {
      return formatTauriMediaUrl(path);
    }
  }
  if (
    path.startsWith('http://') ||
    path.startsWith('https://') ||
    path.startsWith('data:') ||
    path.startsWith('blob:') ||
    path.startsWith('retromad-media://') ||
    path.startsWith('/')
  ) {
    return path;
  }
  // En environnement bureau natif (Tauri)
  if (
    typeof window !== 'undefined' &&
    (window as unknown as { isTauri?: boolean }).isTauri
  ) {
    return `retromad-media://${path.replace(/^\//, '')}`;
  }
  // Marqueur bureau hérité `isElectron` (posé par le pont Tauri pour compatibilité)
  if (
    typeof window !== 'undefined' &&
    (window as unknown as { isElectron?: boolean }).isElectron
  ) {
    return `retromad-media://${path.replace(/^\//, '')}`;
  }
  // Environnement Web standard
  return path;
}

/**
 * Formatage d'une URL media polyvalente
 * Utile pour initialiser les médias au chargement
 */
export function formatInitialMediaUrl(
  path: string,
  defaultIfMissing: string = 'retromad-media://placeholder'
): string {
  const resolved = resolveMediaUrl(path);
  return resolved || defaultIfMissing;
}

/**
 * Vérifie si une path est une URL valide (peut être affichée directement)
 */
export const isValidMediaUrl = (path?: string): boolean => {
  if (!path) return false;
  if (path.startsWith('http://') || path.startsWith('https://')) return true;
  if (path.startsWith('data:')) return true;
  if (path.startsWith('retromad-media://')) return true;
  if (path.startsWith('/') || path.startsWith('./')) return true;
  return false;
};

/**
 * Parse une réponse API Tauri et retourne les données ou lance une erreur
 */
export const useApiResponse = <T>(
  response: ApiResponse<T> | undefined
): T => {
  if (!response) {
    throw new Error('Réponse API manquante');
  }
  if (response.ok) {
    return response.data;
  }
  throw new Error(response.error);
};

/**
 * Vérifie si une réponse API contient une erreur réessayable
 */
export const isApiRetryable = (response: ApiResponse<unknown>): boolean => {
  if (!response || !response.ok) {
    return isRetryableError(response as ApiError);
  }
  return false;
};