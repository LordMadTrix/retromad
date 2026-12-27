import { useCallback, useEffect, useState } from 'react';
import { System } from '../types';

/**
 * Hook de cache persistant pour les données patrimoniales (systèmes, compagnies, émulateurs).
 * Empêche les rechargements JSON répétés lors des changements d'onglet.
 *
 * Usage :
 *  const { systems, isLoaded, refetch } = useCachedSystems();
 *  // Utilisez systems à la place de useState([]) dans les vues statiques
 */
export const useCachedSystems = (initialSystems: System[] = []) => {
  const [data, setData] = useState<{
    systems: System[];
    lastUpdated: number;
  }>({
    systems: initialSystems,
    lastUpdated: initialSystems.length > 0 ? Date.now() : 0,
  });

  const refetch = useCallback(() => {
    setData({ systems: [], lastUpdated: 0 });
  }, []);

  useEffect(() => {
    // Vérifier le cache localStorage pour persistance entre rafraîchissements
    const cached = localStorage.getItem('retromad_systems_cache');
    const cacheTs = localStorage.getItem('retromad_systems_cache_ts');

    const now = Date.now();
    const cacheAge = cacheTs ? now - parseInt(cacheTs, 10) : Infinity;

    // Cache valide : moins de 5 minutes et données existantes
    if (cached && cacheAge < 300000 && cached !== '[]') {
      try {
        const parsed = JSON.parse(cached);
        setData({ systems: parsed, lastUpdated: parseInt(cacheTs ?? '0', 10) || 0 });
        return;
      } catch (e) {
        console.warn('[useCachedSystems] Erreur parsing cache:', e);
      }
    }

    // Sinon, solliciter le backend via l'API
    // Note : l'appel réel se fait via window.api.getSystems()
    // Ce hook s'attend à ce que le composant parent fournisse les données
    // ou qu'un fournisseur les initialise via window.api
  }, []);

  // Mise en cache automatique lors des mises à jour
  useEffect(() => {
    if (data.systems.length > 0) {
      try {
        localStorage.setItem('retromad_systems_cache', JSON.stringify(data.systems));
        localStorage.setItem('retromad_systems_cache_ts', String(data.lastUpdated));
      } catch (e) {
        console.warn('[useCachedSystems] Impossible de sauvergarder en localStorage:', e);
      }
    }
  }, [data.systems, data.lastUpdated]);

  return {
    systems: data.systems,
    isLoaded: data.systems.length > 0 || true, // true par défaut le temps du premier chargement
    lastUpdated: data.lastUpdated,
    refetch,
  };
};