import { useEffect, useRef, useState } from 'react';

/**
 * Hook d'accessibilité Kiosk Mode
 * Gère la navigation manette, le focus visible et les raccourcis clavier
 */
export const useKioskAccessibility = () => {
  const focusRef = useRef<HTMLOrForeignElement>(null);
  const lastKeyRef = useRef<string>('');
  const [focusVisible, setFocusVisible] = useState(false);

  // Gestion du focus circulaire dans les grilles
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      lastKeyRef.current = e.key;

      // Ne pas interférer si un input est actif
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target.isContentEditable
      ) {
        return;
      }

      const currentElement = focusRef.current;
      if (!currentElement) return;

      switch (e.key) {
        case 'ArrowUp': {
          const prev = currentElement.previousElementSibling as
            | HTMLOrForeignElement
            | null;
          if (prev) {
            focusVisible.current = true;
            // Add ARIA focus style
            prev.setAttribute(
              'style',
              prev.getAttribute('style') + '; outline: 2px solid #e94560; outline-offset: 2px;'
            );
            prev.focus();
            e.preventDefault();
          }
          break;
        }

        case 'ArrowDown': {
          const next = currentElement.nextElementSibling as
            | HTMLOrForeignElement
            | null;
          if (next) {
            focusVisible.current = true;
            next.setAttribute(
              'style',
              next.getAttribute('style') + '; outline: 2px solid #e94560; outline-offset: 2px;'
            );
            next.focus();
            e.preventDefault();
          }
          break;
        }

        case 'ArrowLeft': {
          const prevGrid = focusRef.current?.parentElement?.previousElementSibling;
          if (prevGrid) {
            const firstItem = prevGrid.firstElementChild as HTMLOrForeignElement | null;
            if (firstItem) {
              firstItem.focus();
              firstItem.setAttribute(
                'style',
                'outline: 2px solid #e94560; outline-offset: 2px;'
              );
              e.preventDefault();
            }
          }
          break;
        }

        case 'ArrowRight': {
          const nextGrid = focusRef.current?.parentElement?.nextElementSibling;
          if (nextGrid) {
            const lastItem = nextGrid.lastElementChild as HTMLOrForeignElement | null;
            if (lastItem) {
              lastItem.focus();
              lastItem.setAttribute(
                'style',
                'outline: 2px solid #e94560; outline-offset: 2px;'
              );
              e.preventDefault();
            }
          }
          break;
        }

        case 'Enter': {
          // Valider la sélection actuelle
          const current = focusRef.current;
          if (current?.dataset.action === 'launch') {
            const event = new MouseEvent('click', {
              bubbles: true,
              cancelable: true,
            });
            current.dispatchEvent(event);
          }
          e.preventDefault();
          break;
        }

        case 'Escape': {
          // Fermer modal ou revenir en arrière
          const event = new Event('escape-kiosk');
          document.dispatchEvent(event);
          e.preventDefault();
          break;
        }

        case ' ':
        case ' ':
          // Space = sélectionner / toggler
          const current = focusRef.current;
          if (current?.dataset.toggle) {
            current.click();
          }
          e.preventDefault();
          break;
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', () => (focusVisible.current = false));

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Tracking du focus visible via CSS class
  useEffect(() => {
    const root = document.documentElement;
    if (focusVisible.current) {
      root.classList.add('kiosk-focus-visible');
    } else {
      root.classList.remove('kiosk-focus-visible');
    }
  }, [focusVisible]);

  return {
    focusRef,
    focusVisible,
    setFocusVisible,
    lastKey: lastKeyRef.current,
  };
};

/** CSS à ajouter dans index.css ou globals.css */
export const kioskFocusStyles = `
  .kiosk-focus-visible [data-focusable]:focus-visible {
    outline: 3px solid #e94560 !important;
    outline-offset: 4px !important;
    border-radius: 4px !important;
  }

  .kiosk-focus-visible [data-focusable]:not(:focus-visible) {
    outline: none !important;
  }

  .kiosk-mode [data-focusable]:focus {
    outline: 2px solid #e94560;
    outline-offset: 2px;
  }

  /* Empêcher le redimensionnement involontaire */
  .kiosk-mode * {
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
    -moz-user-select: none;
  }
`;