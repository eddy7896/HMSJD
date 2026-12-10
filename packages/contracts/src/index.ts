/**
 * Shared API contract types matching openapi.json and ADR-0005.
 */

export interface HealthResponse {
  status: 'ok';
}

export interface ErrorEnvelope {
  code: string;
  requestId: string;
  details?: Record<string, unknown>;
}

/**
 * Builds a standard ADR-0005 error envelope.
 */
export function createErrorEnvelope(code: string, requestId: string, details?: Record<string, unknown>): ErrorEnvelope {
  return details ? { code, requestId, details } : { code, requestId };
}
