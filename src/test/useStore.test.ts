import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useStore } from '../store/useStore';

// Mock localStorage avant chaque test
beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
});

describe('useStore', () => {
  it('should initialize with default state', () => {
    const { result } = renderHook(() => useStore());
    expect(result.current.systems).toEqual([]);
    expect(result.current.games).toEqual([]);
    expect(result.current.kioskConfig.mode).toBe(false);
  });

  it('should toggle favorite on a game', () => {
    // Le store Zustand se peuple via setState (les initialProps de renderHook
    // sont des props du callback, pas l'etat du store).
    useStore.setState({ games: [{ id: '1', favorite: false } as any] });
    const { result } = renderHook(() => useStore());

    // Toggle favorite
    act(() => {
      result.current.toggleFavorite('1');
    });

    expect(result.current.games[0].favorite).toBe(true);

    // Toggle again
    act(() => {
      result.current.toggleFavorite('1');
    });

    expect(result.current.games[0].favorite).toBe(false);
  });

  it('should update settings', () => {
    const { result } = renderHook(() => useStore());
    act(() => {
      result.current.updateSettings({ soundVolume: 0.5, uiTheme: 'arcade' });
    });

    expect(result.current.settings.soundVolume).toBe(0.5);
    expect(result.current.settings.uiTheme).toBe('arcade');
  });

  it('should persist and reload from localStorage', () => {
    const { result } = renderHook(() => useStore());

    // Format lu par loadFromLocalStorage (cle 'retromad-store').
    // Le store ne persiste ni systems ni games via partialize :
    // la relecture explicite restaure games, settings et kioskConfig.
    localStorage.setItem(
      'retromad-store',
      JSON.stringify({
        games: [{ id: '2', title: 'Persisted' } as any],
        settings: { ...result.current.settings, soundVolume: 0.3 },
      })
    );

    act(() => {
      result.current.loadFromLocalStorage();
    });

    expect(result.current.games[0].id).toBe('2');
    expect(result.current.settings.soundVolume).toBe(0.3);
  });
});