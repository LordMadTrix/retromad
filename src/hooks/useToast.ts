import React, { useState, useCallback, useEffect } from 'react';

/**
 * Interface pour les notifications toast
 */
export interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info' | 'warning';
  duration?: number;
  actions?: {
    label: string;
    onClick: () => void;
  }[];
}

/** État interne d'un toast */
interface ToastState {
  id: string;
  message: string;
  type: Toast['type'];
  duration?: number;
  actions?: Toast['actions'];
  timer?: NodeJS.Timeout;
}

/** Gestionnaire de toasts global */
class ToastManager {
  private toasts: ToastState[] = [];
  private container: HTMLDivElement | null = null;
  private nextId = 0;

  /**
   * Initialiser le gestionnaire (à appeler dans useEffect root)
   */
  init = (containerId?: string) => {
    const containerIdStr = containerId || 'retromanotifications';
    let container = document.getElementById(containerIdStr);

    if (!container) {
      container = document.createElement('div');
      container.id = containerIdStr;
      container.style.cssText = [
        'position: fixed',
        'bottom: 20px',
        'right: 20px',
        'z-index: 9999',
        'display: flex',
        'flex-direction: column',
        'gap: 12px',
        'min-width: 280px',
      ].join(';');

      document.body.appendChild(container);
    }
    this.container = container;
  };

  /**
   * Créer un identifiant unique
   */
  private generateId = (): string => {
    return `toast-${Date.now()}-${this.nextId++}`;
  };

  /**
   * Afficher un toast
   */
  show = (
    message: string,
    type: Toast['type'] = 'info',
    options: {
      duration?: number;
      actions?: Toast['actions'];
    } = {}
  ) => {
    const id = this.generateId();
    const toast: ToastState = {
      id,
      message,
      type,
      duration: options.duration ?? 4000,
      actions: options.actions,
    };

    this.toasts.push(toast);
    this.render();

    // Auto-dissipation
    clearTimeout(toast.timer!);
    toast.timer = setTimeout(() => {
      this.dismiss(id);
    }, toast.duration);

    return id;
  };

  /**
   * Dissiper un toast
   */
  dismiss = (id: string) => {
    this.toasts = this.toasts.filter((t) => t.id !== id);
    this.render();
  };

  /**
   * Dissiper tous les toasts
   */
  dismissAll = () => {
    this.toasts.forEach((t) => clearTimeout(t.timer!));
    this.toasts = [];
    this.render();
  };

  /**
   * Rendu DOM des toasts
   */
  render = () => {
    if (!this.container) return;

    this.container.innerHTML = this.toasts
      .map(
        (toast, index) => `
        <div
          key="${toast.id}"
          style="
            animation: slideIn 0.3s ease backwards ${index * 0.1}s;
            background: ${
              toast.type === 'success'
                ? 'rgba(34, 179, 84, 0.2)'
                : toast.type === 'error'
                  ? 'rgba(233, 69, 91, 0.2)'
                  : toast.type === 'warning'
                    ? 'rgba(255, 193, 7, 0.2)'
                    : 'rgba(59, 130, 246, 0.2)'
            };
            border-left: 4px solid ${
              toast.type === 'success'
                ? '#22b354'
                : toast.type === 'error'
                  ? '#e9455b'
                  : toast.type === 'warning'
                    ? '#ffc107'
                    : '#3b82f6'
            };
            padding: 12px 16px;
            border-radius: 8px;
            margin-bottom: 8px;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
            backdrop-filter: blur(10px);
            display: flex;
            align-items: center;
            gap: 12px;
            max-width: 300px;
            word-wrap: break-word;
          "
        >
          <span
            style="
              width: 32px;
              height: 32px;
              border-radius: 50%;
              background: ${
                toast.type === 'success'
                  ? 'rgba(34, 179, 84, 0.3)'
                : toast.type === 'error'
                  ? 'rgba(233, 69, 91, 0.3)'
                : toast.type === 'warning'
                  ? 'rgba(255, 193, 7, 0.3)'
                : 'rgba(59, 130, 246, 0.3)'
              };
              display: flex;
              align-items: center;
              justify-content: center;
              color: ${
                toast.type === 'success'
                  ? '#22b354'
                : toast.type === 'error'
                  ? '#e9455b'
                : toast.type === 'warning'
                  ? '#ffc107'
                : '#3b82f6'
              };
              flex-shrink: 0;
            ">
            {toast.type === 'success'
              ? '✓'
              : toast.type === 'error'
                ? '✗'
                : toast.type === 'warning'
                  ? '!'
                  : 'ℹ'}
          </span>
          <span style="flex: 1;">{toast.message}</span>
          {toast.actions?.length > 0 && (
            <div style="margin-left: 8px; display: flex; gap: 8px;">
              ${toast.actions
                .map(
                  (action) => `
                <button
                  style="
                    background: none;
                    border: none;
                    color: inherit;
                    cursor: pointer;
                    font-size: 0.875em;
                    padding: 4px 8px;
                    border-radius: 4px;
                    &:hover { background: rgba(0,0,0,0.1); }
                  "
                  onclick="${action.onClick.toString()}"
                >
                  ${action.label}
                </button>
              )`}
            </div>
          )}
          <button
            style="
              margin-left: auto;
              background: none;
              border: none;
              color: #666;
              font-size: 0.875em;
              cursor: pointer;
              padding: 4px;
              &:hover { color: #333; }
            "
            onclick="document.getElementById('${this.container!.id}')?.dispatchEvent(new Event('close-${toast.id}'))"
          >
            ✕
          </button>
        </div>
      `
      )
      .join('');

    // Ajout des écouteurs de fermeture
    this.toasts.forEach((toast) => {
      const existing = this.container!.querySelector(
        `div[key="${toast.id}"]`
      );
      if (existing) {
        existing.addEventListener('close-${toast.id}', () => this.dismiss(toast.id));
      }
    });
  };

  /** Rendre manuellement (à appeler dans un useEffect du composant parent) */
  forceRender = () => {
    this.render();
  };
}

/** Instance globale */
const toastManager = new ToastManager();

/** Hook reusable */
export const useToast = (containerId?: string) => {
  // Initialiser une seule fois
  React.useEffect(() => {
    toastManager.init(containerId);
  }, [containerId]);

  const show = toastManager.show.bind(toastManager);
  const dismiss = toastManager.dismiss.bind(toastManager);
  const dismissAll = toastManager.dismissAll.bind(toastManager);

  return { show, dismiss, dismissAll };
};

/** Composant Toast Provider (optionnel) */
export const ToastProvider = ({ children }: { children: React.ReactNode }) => {
  const { show, dismiss, dismissAll } = useToast();

  return (
    <div
      style={{
        position: 'fixed',
        bottom: '20px',
        right: '20px',
        zIndex: 9999,
        pointerEvents: 'none',
      }}
    >
      {children}
    </div>
  );
};

/** Hook pour le composant courant */
export const useCurrentToast = () => {
  const { show } = useToast();

  const success = useCallback(
    (message: string, options?: { duration?: number; actions?: Toast['actions'] }) => {
      return show(message, 'success', options);
    },
    [show]
  );

  const error = useCallback(
    (message: string, options?: { duration?: number; actions?: Toast['actions'] }) => {
      return show(message, 'error', options);
    },
    [show]
  );

  const info = useCallback(
    (message: string, options?: { duration?: number; actions?: Toast['actions'] }) => {
      return show(message, 'info', options);
    },
    [show]
  );

  const warning = useCallback(
    (message: string, options?: { duration?: number; actions?: Toast['actions'] }) => {
      return show(message, 'warning', options);
    },
    [show]
  );

  const dismiss = useCallback((id: string) => {
    dismiss(id);
  }, []);

  return {
    show,
    success,
    error,
    info,
    warning,
    dismiss,
    dismissAll,
  };
};