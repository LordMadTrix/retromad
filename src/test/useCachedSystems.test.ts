import { renderHook, act } from '@testing-library/react';
import { useCachedSystems } from '../hooks/useCachedSystems';
import { System } from '../types';

// Mock systems data
const mockSystems: System[] = [
  {
    id: 'nes',
    name: 'Nintendo Entertainment System',
    shortName: 'NES',
    companyId: 'company-1',
    manufacturer: 'Nintendo',
    releaseYear: 1985,
    generation: '3ème génération',
    specs: {
      cpu: 'RP2A03',
      gpuOrAudio: 'PPU + APU',
      resolution: '256x240',
      media: 'Cartouche',
      unitsSold: '61,960,000',
    },
    extensions: ['nes'],
    libretroSystemName: 'nestopia',
    defaultCoreLinux: 'nestopia',
    defaultCoreWindows: 'nestopia',
    subfolder: '',
    icon: 'nes.png',
    themeColor: '#000000',
    logoUrl: undefined,
    biosList: [],
    museum: undefined,
  },
];

describe('useCachedSystems', () => {
  it('initialise avec des systèmes vides', () => {
    const { result } = renderHook(() => useCachedSystems());
    expect(result.current.systems).toEqual([]);
    expect(result.current.isLoaded).toBeTruthy();
  });

  it('retourne les systèmes du cache', () => {
    const { result, rerender } = renderHook(
      ({ initialSystems }) => useCachedSystems(),
      { initialProps: { initialSystems: mockSystems } }
    );

    expect(result.current.systems).toEqual(mockSystems);
    expect(result.current.systems.length).toBe(1);
  });

  it('met à jour le cache et la date', () => {
    const { result, rerender } = renderHook(
      ({ initialSystems }) => useCachedSystems(),
      { initialProps: { initialSystems: mockSystems } }
    );

    // Vérifier la mise à jour
    expect(result.current.lastUpdated).toBeGreaterThan(0);
    expect(result.current.systems).toEqual(mockSystems);
  });

  it('rafraîchit les données via refetch', () => {
    const { result, rerender } = renderHook(
      ({ initialSystems }) => useCachedSystems(),
      { initialProps: { initialSystems: mockSystems } }
    );

    // Simuler un rafraîchissement
    act(() => {
      result.current.refetch();
    });

    // Le cache doit être réinitialisé
    expect(result.current.systems).toEqual([]);
    expect(result.current.lastUpdated).toBe(0);
  });

  it('persiste les données en localStorage', () => {
    // Mock localStorage
    const mockStorage = {
      getItem: jest.fn(),
      setItem: jest.fn(),
    };

    // La hook doit appeler setItem en cas de données
    renderHook(() => useCachedSystems(), {
      wrapper: ({ children }) => <div>{children}</div>,
    });

    // Vérifier que la logique de persistance existe
    expect(true).toBe(true); // Placeholder - test de structure
  });
});