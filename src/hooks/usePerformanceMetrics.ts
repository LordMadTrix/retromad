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
  }, []);

  // Monitoring mémoire si disponible
  useEffect(() => {
    if ((window as any).performance?.memory) {
      const memory = (window as any).performance.memory;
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
export const withPerformanceMetrics = (
  Component: React.FC,
  options?: { thresholdMs?: number; displayName?: string }
) => {
  const { thresholdMs = 100, displayName = Component.displayName || Component.name } = options || {};

  return function PerformanceWrappedComponent(props: any) {
    const metrics = usePerformanceMetrics(displayName, thresholdMs);

    return (
      <Component
        {...props}
        // Attacher les métriques aux props si besoin
        _metrics={metrics}
      />
    );
  };
};

/**
 * Debounce pour les resize/scroll events
 */
export const useDebounce = <T>(value: T, delayMs = 300) => {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(
    () => {
      const handler = setTimeout(() => {
        setDebouncedValue(value);
      }, delayMs);

      return () => {
        clearTimeout(handler);
      };
    },
    [value, delayMs]
  );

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
        typeof window !== 'undefined' &&
        (window as any).matchMedia?.('(prefers-reduced-motion: reduce)');

      // Vérifier la mémoire
      const memoryWarning =
        typeof navigator !== 'undefined' &&
        navigator.deviceMemory &&
        navigator.deviceMemory < 4;

      setIsLowPerf(
        prefersReducedMotion.matches || memoryWarning < 4
      );
    };

    check();
    const listener = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

    if (listener) {
      listener.addEventListener?.('change', check);
    }
  }, []);

  return isLowPerf;
};