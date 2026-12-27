import { describe, it, expect, beforeEach, afterEach } from 'vitest';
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
    const { result, rerender } = renderHook(
      () => useStore(),
      { initialProps: { systems: [], games: [{ id: '1', favorite: false } as any] } }
    );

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
    const { result, rerender } = renderHook(
      () => useStore(),
      { initialProps: { systems: [{ id: '1', name: 'Test' } as any] } }
    );

    // Simulate storage
    localStorage.setItem('retromad-store', JSON.stringify({ systems: [{ id: '2', name: 'Persisted' } as any] }));

    rerender();

    expect(result.current.systems[0].name).toBe('Persisted');
  });
});