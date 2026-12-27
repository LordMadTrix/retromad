import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTauriError } from '../hooks/useTauriError';

/**
 * Tests unitaires du hook useTauriError (Phase 4, item 8 du plan).
 * Ils exercent le comportement reel du hook : retour de valeur en cas de
 * succes, routage des echecs vers l'etat `error`, format du message
 * (contexte prefixe), journalisation et reinitialisation.
 */
describe('useTauriError', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // Le hook journalise via console.error : on le capture pour garder la
    // sortie des tests propre et pour verifier que la journalisation a lieu.
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it('demarre sans erreur', () => {
    const { result } = renderHook(() => useTauriError());
    expect(result.current.error).toBeNull();
  });

  it('withErrorHandling retourne le resultat en cas de succes et laisse error a null', async () => {
    const { result } = renderHook(() => useTauriError());

    let value: number | null = null;
    await act(async () => {
      value = await result.current.withErrorHandling(async () => 42);
    });

    expect(value).toBe(42);
    expect(result.current.error).toBeNull();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('withErrorHandling retourne null et expose le message en cas d\'echec', async () => {
    const { result } = renderHook(() => useTauriError());

    let value: string | null = 'inchange';
    await act(async () => {
      value = await result.current.withErrorHandling(async () => {
        throw new Error('commande inconnue');
      });
    });

    expect(value).toBeNull();
    expect(result.current.error).toBe('commande inconnue');
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
  });

  it('withErrorHandling prefixe le message par le contexte fourni', async () => {
    const { result } = renderHook(() => useTauriError());

    await act(async () => {
      await result.current.withErrorHandling(
        async () => {
          throw new Error('disque plein');
        },
        'Chargement des systemes'
      );
    });

    expect(result.current.error).toBe('Chargement des systemes : disque plein');
  });

  it('normalise les erreurs qui ne sont pas des Error (chaine levee)', async () => {
    const { result } = renderHook(() => useTauriError());

    await act(async () => {
      await result.current.withErrorHandling(async () => {
        // Les commandes Rust rejettent avec des chaines (Result<T, String>).
        throw 'echec reseau';
      });
    });

    expect(result.current.error).toBe('echec reseau');
  });

  it('handleError retourne le message formate et le stocke dans l\'etat', () => {
    const { result } = renderHook(() => useTauriError());

    let returned = '';
    act(() => {
      returned = result.current.handleError(new Error('boom'), 'Sauvegarde');
    });

    expect(returned).toBe('Sauvegarde : boom');
    expect(result.current.error).toBe('Sauvegarde : boom');
    expect(consoleErrorSpy).toHaveBeenCalledWith('[RetroMad]', 'Sauvegarde : boom');
  });

  it('handleError sans contexte retourne le message brut', () => {
    const { result } = renderHook(() => useTauriError());

    let returned = '';
    act(() => {
      returned = result.current.handleError('panne simple');
    });

    expect(returned).toBe('panne simple');
    expect(result.current.error).toBe('panne simple');
  });

  it('clearError efface l\'erreur courante', async () => {
    const { result } = renderHook(() => useTauriError());

    await act(async () => {
      await result.current.withErrorHandling(async () => {
        throw new Error('a effacer');
      });
    });
    expect(result.current.error).toBe('a effacer');

    act(() => {
      result.current.clearError();
    });
    expect(result.current.error).toBeNull();
  });

  it('un nouvel appel withErrorHandling efface l\'erreur precedente des le depart', async () => {
    const { result } = renderHook(() => useTauriError());

    await act(async () => {
      await result.current.withErrorHandling(async () => {
        throw new Error('premiere erreur');
      });
    });
    expect(result.current.error).toBe('premiere erreur');

    await act(async () => {
      await result.current.withErrorHandling(async () => 'ok');
    });
    expect(result.current.error).toBeNull();
  });
});
