import React, {
  Component,
  ReactNode,
  ErrorInfo,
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
  children?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

/**
 * Error Boundary React Classique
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

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      error,
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    if (process.env.NODE_ENV === 'production') {
      console.error('ErrorBoundary capturé :', error, errorInfo);
    }
  }

  render() {
    const { hasError } = this.state;
    const { fallback, errorMessage, style } = this.props;

    if (!hasError) {
      return this.props.children;
    }

    if (fallback) {
      return <>{fallback}</>;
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
        <h3 style={{ textAlign: 'center', marginBottom: '16px' }}>
          Une erreur est survenue
        </h3>

        <p style={{ textAlign: 'center', marginBottom: '20px' }}>
          {errorMessage || 'Désolé, une erreur inattendue s\'est produite. Essayez de rafraîchir la page.'}
        </p>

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
          }}
        >
          Réessayer
        </button>
      </div>
    );
  }
}

export default ErrorBoundary;