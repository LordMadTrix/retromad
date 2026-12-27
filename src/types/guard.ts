// Type guards pour les réponses API Tauri
// Permettent un typage sûr entre Rust (Result<T, String>) et TypeScript

import type { ApiError, ApiResponse, ApiSuccess } from './tauri';

/** Vérifie si une réponse est un succès */
export const isApiSuccess = <T>(
  response: ApiResponse<T> | null | undefined
): response is ApiSuccess<T> => {
  return response?.ok === true;
};

/** Vérifie si une réponse est une erreur */
export const isApiError = <T>(
  response: ApiResponse<T> | null | undefined
): response is ApiError => {
  return response?.ok === false;
};

/** Extrait les données d'une réponse succès */
export const extractData = <T>(
  response: ApiSuccess<T>
): T => {
  return response.data;
};

/** Extrait le message d'erreur */
export const extractError = (
  response: ApiError
): string => {
  return response.error;
};

/** Vérifie si une réponse est "réessayable" (transient error) */
export const isRetryableError = (
  response: ApiError
): boolean => {
  const lowerMsg = response.error.toLowerCase();
  return (
    lowerMsg.includes('network') ||
    lowerMsg.includes('timeout') ||
    lowerMsg.includes('temporary') ||
    lowerMsg.includes('server') ||
    lowerMsg.includes('connect')
  );
};

/** Vérifie si une erreur est spécifique à un système */
export const isSystemError = (
  response: ApiError,
  systemId?: string
): boolean => {
  if (!systemId) return false;
  return response.error.toLowerCase().includes(systemId.toLowerCase());
};

/** Vérifie si deux erreurs sont identiques */
export const areErrorsEqual = (
  err1: ApiError,
  err2: ApiError
): boolean => {
  return err1.error === err2.error;
};

/** Crée une réponse d'erreur standardisée */
export const createApiError = (
  message: string,
  code?: string,
  retryable?: boolean
): ApiError => {
  return {
    ok: false,
    data: null,
    error: message,
    ...(code !== undefined && { code }),
    ...(retryable !== undefined && { retryable }),
  };
};

/** Crée une réponse de succès standardisée */
export const createApiSuccess = <T>(
  data: T
): ApiSuccess<T> => {
  return {
    ok: true,
    data,
    error: null,
  };
};

/** Type Union simplifié pour les handlers */
export type ApiHandlerResult<T> =
  | { type: 'success'; data: T }
  | { type: 'error'; error: string };

/** Handler type-safe pour les commandes Tauri */
export const createApiHandler = <T, U extends Record<string, unknown> = Record<string, unknown>>(
  fn: (args: U) => Promise<ApiResponse<T>>
) => {
  return async (args: U): Promise<ApiHandlerResult<T>> => {
    const result = await fn(args);

    if (result.ok) {
      return { type: 'success', data: result.data };
    }

    return {
      type: 'error',
      error: extractError(result),
    };
  };
};