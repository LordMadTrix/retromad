import React, {
  ComponentType,
  Component,
  ReactNode,
  ErrorInfo,
  UseStateAction,
} from 'react';

/**
 * Error Boundary pour capturer les erreurs React non gérées
 * Affiche une UI de fallback élégante au lieu d'écran blanc
 */
interface ErrorBoundaryProps {
  /** Composant à afficher en cas d'erreur */
  fallback?: ReactNode;
  /** Message d'erreur à afficher (optionnel) */
  errorMessage?: string;
  /** Style CSS personnalisé */
  style?: React.CSSProperties;
}

/**
 * Props étendus pour l'Error Boundary
 */
interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

/**
 * ErrorBoundary React Classique
 * Capture les erreurs during render, componentDidCatch, et hors cycle de vie
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
    };
  }

  static getDerivedStateFromError(error: Error): UseStateAction<ErrorBoundaryState> {
    return {
      hasError: true,
      error,
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // Log l'erreur vers un service externe en production
    if (process.env.NODE_ENV === 'production') {
      console.error('ErrorBoundary capturé :', error, errorInfo);
    }
  }

  render() {
    const { hasError, error } = this.state;
    const { fallback, errorMessage, style } = this.props;

    if (!hasError) {
      return this.props.children;
    }

    return (
      <div
        style={{
          ...style,
          border: '1px solid #e94560',
          borderRadius: '8px',
          padding: '20px',
          margin: '20px 0',
          background: 'rgba(233, 69, 91, 0.1)',
          color: '#e94560',
          minHeight: '100px',
        }}
      >
        {/* Icône d'erreur */}
        <div
          style={{
            width: '64px',
            height: '64px',
            margin: '0 auto 16px',
            background: 'url("data:image/svg+xml;base64,PHN2ZyAgeG1sbnM9IHdpZHRoIHN0YW5kYXJkPSJ1dGV4SCIgICB2aWV3Qm94PSIwIDAgMTAwIDUwMCIgICBmaWxsPSJub25lIiBzdHJva2U9IiNGRkYiIHN0cm9rZSwyMiw2NSw3OSwzMCw1NSw2NSw3MCAuNSAiPgogICAgPHRpdGxlPltdaW5qZWN0ZWRcbmNhMSBoZXggTAo8L3RpdGxlPlxcXGxvZyA8L3N2Zz4") no-repeat center/32px',
            filter: 'invert(52%) sepia(75%) saturate(400%) hue-rotate(330deg) brightness(150%)',
          }}
        />

        <h3 style={{ textAlign: 'center', marginBottom: '16px' }}>
          Une erreur est survenue
        </h3>

        {/* Message d'erreur */}
        {errorMessage
          ? <p style={{ textAlign: 'center', marginBottom: '20px' }}>{errorMessage}</p>
          : <p style={{ textAlign: 'center', marginBottom: '20px' }}>
            Désolé, une erreur inattendue s'est produite. Essayez de rafraîchir la page.
          </p>}

        {/* Bouton de réessai */}
        <button
          onClick={() => window.location.reload()}
          style={{
            display: 'block',
            width: '100%',
            padding: '10px',
            background: '#e94560',
            color: 'white',
            border: 'none',
            borderRadius: '4px',
            fontSize: '1em',
            cursor: 'pointer',
            marginTop: '16px',
          }
        >
          Réessayer
        </button>
      </div>
    );
  }
}

/**
 * Hook pour utiliser l'Error Boundary en fonctionnel
 */
export const useErrorBoundary = (
  hasError: boolean,
  error: Error | null,
  fallback: ReactNode
) => {
  if (hasError) {
    return fallback;
  }
  return null;
};

/**
 * Type pour les composants enveloppés par ErrorBoundary
 */
export type ErrorBoundaryComponent = ComponentType & {
  displayName?: string;
};

/**
 * Fonction utilitaire pour envelopper un composant
 */
export const withErrorBoundary = <
  P = {},
  S = {},
  T = ReactNode,
>(
  Component: ComponentType<P>,
  options: {
    fallback?: ReactNode;
    errorMessage?: string;
    tagName?: 'div' | 'span' | 'main' | 'section';
  } = {}
) => {
  const { fallback: Fallback = <div>Erreur inconnue</div>, ...rest } = options;

  return function WrappedComponent(props: P) {
    return (
      <ErrorBoundary
        fallback={<Fallback />}
        errorMessage={rest.errorMessage}
      >
        <Component {...props} />
      </ErrorBoundary>
    );
  };
};

/**
 * Noms de composants par défaut pour le displayName
 */
ErrorBoundary.displayName = 'ErrorBoundary';

export default ErrorBoundary;