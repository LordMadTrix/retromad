import React, { useEffect, useRef, useState } from 'react';

/**
 * Hook de métriques de performance React
 * Détecte les rendus lents et les mémoire croissantes
 */
export const usePerformanceMetrics = (componentName: string, thresholdMs = 100) => {
  const [renderCount, setRenderCount] = useState(0);
  const [lastRenderTime, setLastRenderTime] = useState<number>(0);
  const renderCountRef = useRef(renderCount);
  renderCountRef.current = renderCount;

  const startTimeRef = useRef<number>(performance.now());

  useEffect(() => {
    const renderDuration = performance.now() - startTimeRef.current;
    setLastRenderTime(renderDuration);
    setRenderCount(renderCountRef.current + 1);
    startTimeRef.current = performance.now();

    // Alerte si rendu trop lent
    if (renderDuration > thresholdMs) {
      console.warn(
        `[Performance] ⚠️ Rendu lent détecté : ${componentName} a mis ${renderDuration.toFixed(
          1
        )}ms (seuil : ${thresholdMs}ms)`
      );
    }
  });

  // Monitoring mémoire si disponible (API performance.memory, propre à Chromium)
  useEffect(() => {
    interface PerformanceMemory {
      usedJSHeapSize: number;
      totalJSHeapSize: number;
      jsHeapSizeLimit: number;
    }
    const memory = (
      window.performance as Performance & { memory?: PerformanceMemory }
    ).memory;
    if (memory) {
      const used = memory.usedJSHeapSize;
      const total = memory.totalJSHeapSize;

      if (used / total > 0.8) {
        console.warn(
          `[Performance] 📉 Mémoire élevée : ${componentName} utilise ${(
            (used / total) *
            100
          ).toFixed(1)}% de la heap`
        );
      }
    }
  }, [componentName]);

  return {
    renderCount,
    lastRenderTime,
    setRenderCount,
    measure: () => performance.now(),
  };
};

/**
 * Higher-order component pour mesurer la performance
 */
export const withPerformanceMetrics = <P extends object>(
  Component: React.ComponentType<P>,
  options?: { thresholdMs?: number; displayName?: string }
) => {
  const { thresholdMs = 100, displayName = Component.displayName || Component.name || 'Component' } = options || {};

  const PerformanceWrappedComponent = (props: P) => {
    usePerformanceMetrics(displayName, thresholdMs);
    return React.createElement(Component, props);
  };

  PerformanceWrappedComponent.displayName = `withPerformanceMetrics(${displayName})`;
  return PerformanceWrappedComponent;
};

/**
 * Debounce pour les resize/scroll events
 */
export const useDebounce = <T>(value: T, delayMs = 300) => {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value);
    }, delayMs);

    return () => {
      clearTimeout(handler);
    };
  }, [value, delayMs]);

  return debouncedValue;
};

/**
 * Check si on est dans un environnement de performance dégradée
 */
export const useIsLowPerformance = (): boolean => {
  const [isLowPerf, setIsLowPerf] = useState(false);

  useEffect(() => {
    const check = () => {
      // Vérifier le reducedMotion
      const prefersReducedMotion =
        typeof window !== 'undefined'
          ? window.matchMedia?.('(prefers-reduced-motion: reduce)')
          : undefined;

      // Vérifier la mémoire (API deviceMemory, propre à Chromium)
      const deviceMemory =
        typeof navigator !== 'undefined'
          ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
          : undefined;
      const memoryWarning = !!deviceMemory && deviceMemory < 4;

      setIsLowPerf(
        !!(prefersReducedMotion?.matches || memoryWarning)
      );
    };

    check();
    const mediaQuery = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

    if (mediaQuery) {
      if (mediaQuery.addEventListener) {
        mediaQuery.addEventListener('change', check);
        return () => mediaQuery.removeEventListener('change', check);
      } else {
        // Fallback pour anciens navigateurs
        mediaQuery.addListener?.(check);
        return () => mediaQuery.removeListener?.(check);
      }
    }
  }, []);

  return isLowPerf;
};