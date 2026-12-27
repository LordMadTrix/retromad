import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  isTauriEnvironment,
  setupTauriApi,
  createTauriApi,
} from '../services/tauriApi';
import { createWebApi, setupWebApi } from '../services/webApi';
import type { Company, System } from '../types';

/**
 * Tests d'integration legers (Phase 4, item 9 du plan) : detection
 * d'environnement et chargement des donnees dans les deux modes.
 *
 * - Mode Tauri : le runtime Rust est simule par un faux `window.__TAURI__`
 *   dont `core.invoke` repond comme les commandes Rust. On verifie que le
 *   pont appelle les bonnes commandes et transmet les payloads.
 * - Mode Web : aucun mock de donnees — `createWebApi()` charge les vrais
 *   catalogues JSON du projet (src-tauri/data/*.json) via import dynamique,
 *   comme dans le navigateur.
 *
 * Ce qui n'est PAS teste ici (necessite l'application lancee) : le vrai
 * runtime Tauri/WebView, les commandes Rust reelles et les dialogues natifs.
 */

type WindowGlobals = Record<string, unknown>;

const win = () => window as unknown as WindowGlobals;

function clearRuntimeGlobals() {
  delete win().__TAURI__;
  delete win().__TAURI_INTERNALS__;
  delete win().isTauri;
  delete win().isElectron;
  delete win().api;
}

describe('isTauriEnvironment', () => {
  beforeEach(() => {
    clearRuntimeGlobals();
  });

  afterEach(() => {
    clearRuntimeGlobals();
  });

  it('retourne false dans un navigateur sans runtime Tauri', () => {
    expect(isTauriEnvironment()).toBe(false);
  });

  it('retourne true quand window.__TAURI__ est present', () => {
    win().__TAURI__ = { core: { invoke: vi.fn() }, event: { listen: vi.fn() } };
    expect(isTauriEnvironment()).toBe(true);
  });

  it('retourne true quand __TAURI_INTERNALS__ est present (Tauri v2)', () => {
    win().__TAURI_INTERNALS__ = { invoke: vi.fn() };
    expect(isTauriEnvironment()).toBe(true);
  });

  it('retourne true quand le flag window.isTauri est pose', () => {
    win().isTauri = true;
    expect(isTauriEnvironment()).toBe(true);
  });
});

describe('setupTauriApi', () => {
  beforeEach(() => {
    clearRuntimeGlobals();
  });

  afterEach(() => {
    clearRuntimeGlobals();
  });

  it('retourne false et n\'installe pas window.api hors Tauri', () => {
    expect(setupTauriApi()).toBe(false);
    expect(win().api).toBeUndefined();
  });

  it('installe window.api et le marqueur bureau quand le runtime est present', () => {
    win().__TAURI__ = {
      core: { invoke: vi.fn(async () => null) },
      event: { listen: vi.fn(async () => () => {}) },
    };

    expect(setupTauriApi()).toBe(true);
    const api = win().api as { getSystems?: unknown };
    expect(api).toBeDefined();
    expect(typeof api.getSystems).toBe('function');
    // Marqueur bureau conserve pour les composants qui le consultent.
    expect(win().isElectron).toBe(true);
  });
});

describe('chargement des donnees en mode Tauri (invoke mocke)', () => {
  const fakeSystems = [
    { id: 'nes', name: 'Nintendo Entertainment System' },
    { id: 'snes', name: 'Super Nintendo' },
  ];
  const fakeCompanies = [{ id: 'nintendo', name: 'Nintendo' }];

  beforeEach(() => {
    clearRuntimeGlobals();
  });

  afterEach(() => {
    clearRuntimeGlobals();
    vi.restoreAllMocks();
  });

  it('getSystems appelle la commande get_systems et transmet le payload', async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === 'get_systems') return fakeSystems;
      throw new Error(`commande inattendue : ${cmd}`);
    });
    win().__TAURI__ = { core: { invoke }, event: { listen: vi.fn() } };

    const api = createTauriApi();
    const systems = await api.getSystems();

    expect(invoke).toHaveBeenCalledWith('get_systems', undefined);
    expect(systems).toEqual(fakeSystems);
  });

  it('getCompanies appelle la commande get_companies et transmet le payload', async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === 'get_companies') return fakeCompanies;
      throw new Error(`commande inattendue : ${cmd}`);
    });
    win().__TAURI__ = { core: { invoke }, event: { listen: vi.fn() } };

    const api = createTauriApi();
    const companies = await api.getCompanies();

    expect(invoke).toHaveBeenCalledWith('get_companies', undefined);
    expect(companies).toEqual(fakeCompanies);
  });

  it('retombe sur __TAURI_INTERNALS__.invoke quand __TAURI__ est absent', async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === 'get_systems') return fakeSystems;
      throw new Error(`commande inattendue : ${cmd}`);
    });
    win().__TAURI_INTERNALS__ = { invoke };

    const api = createTauriApi();
    await expect(api.getSystems()).resolves.toEqual(fakeSystems);
    expect(invoke).toHaveBeenCalledWith('get_systems', undefined);
  });

  it('rejette avec une erreur explicite quand aucun runtime n\'est disponible', async () => {
    const api = createTauriApi();
    await expect(api.getSystems()).rejects.toThrow(
      'Runtime Rust Tauri indisponible pour la commande "get_systems"'
    );
  });
});

describe('chargement des donnees en mode Web (catalogues reels)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('getSystems retourne le catalogue d\'usine reel (src-tauri/data/systems.json)', async () => {
    const api = createWebApi();
    const systems = await api.getSystems();

    expect(Array.isArray(systems)).toBe(true);
    expect(systems.length).toBeGreaterThan(10);
    for (const system of systems) {
      expect(typeof system.id).toBe('string');
      expect(system.id.length).toBeGreaterThan(0);
      expect(typeof system.name).toBe('string');
    }
    expect(systems.some((s) => s.id === 'nes')).toBe(true);
  });

  it('getCompanies retourne le catalogue d\'usine reel (src-tauri/data/companies.json)', async () => {
    const api = createWebApi();
    const companies = await api.getCompanies();

    expect(Array.isArray(companies)).toBe(true);
    expect(companies.length).toBeGreaterThan(0);
    for (const company of companies) {
      expect(typeof company.id).toBe('string');
      expect(typeof company.name).toBe('string');
    }
    expect(companies.some((c) => c.id === 'nintendo')).toBe(true);
  });

  it('fusionne le cache localStorage avec le catalogue d\'usine', async () => {
    const api = createWebApi();
    const factory = await api.getSystems();

    const custom = {
      id: 'systeme-custom-test',
      name: 'Systeme Custom Test',
    } as unknown as System;
    localStorage.setItem('retromad_systems_cache', JSON.stringify([custom]));

    const merged = await api.getSystems();
    expect(merged.some((s) => s.id === 'systeme-custom-test')).toBe(true);
    // Les entrees d'usine restent presentes malgre le cache.
    expect(merged.length).toBe(factory.length + 1);
    expect(merged.some((s) => s.id === 'nes')).toBe(true);
  });

  it('setupWebApi installe window.api sans ecraser une API existante', () => {
    clearRuntimeGlobals();
    setupWebApi();
    const installed = win().api as { getSystems?: unknown };
    expect(installed).toBeDefined();
    expect(typeof installed.getSystems).toBe('function');

    const sentinel = { getSystems: () => 'deja-la' };
    win().api = sentinel;
    setupWebApi();
    expect(win().api).toBe(sentinel);
    clearRuntimeGlobals();
  });

  it('les compagnies chargees ont des identifiants uniques', async () => {
    const api = createWebApi();
    const companies: Company[] = await api.getCompanies();
    const ids = companies.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
