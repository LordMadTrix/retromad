import { useCallback, useState } from 'react';

/**
 * Gestion d'erreurs unifiee pour les appels Tauri / API native.
 *
 * Point d'entree unique pour traiter les echecs des commandes Rust
 * (invokeRust, window.api) au lieu de try/catch disperses dans les composants :
 *
 *   const { error, withErrorHandling, clearError } = useTauriError();
 *   const systems = await withErrorHandling(() => window.api.getSystems(), 'Chargement des systemes');
 *   if (!systems) { ... afficher `error` ... }
 *
 * Adoption progressive : les appels existants peuvent migrer un par un,
 * sans refactor global.
 */
export const useTauriError = () => {
  const [error, setError] = useState<string | null>(null);

  /** Normalise une erreur inconnue, la journalise et la stocke dans l'etat. */
  const handleError = useCallback((err: unknown, context?: string): string => {
    const message = err instanceof Error ? err.message : String(err);
    const full = context ? `${context} : ${message}` : message;
    console.error('[RetroMad]', full);
    setError(full);
    return full;
  }, []);

  /** Efface l'erreur courante. */
  const clearError = useCallback(() => setError(null), []);

  /**
   * Execute un appel asynchrone et route tout echec vers handleError.
   * Retourne le resultat, ou null en cas d'echec (erreur disponible via `error`).
   */
  const withErrorHandling = useCallback(
    async <T,>(fn: () => Promise<T>, context?: string): Promise<T | null> => {
      try {
        setError(null);
        return await fn();
      } catch (err) {
        handleError(err, context);
        return null;
      }
    },
    [handleError]
  );

  return { error, handleError, clearError, withErrorHandling };
};

export default useTauriError;
