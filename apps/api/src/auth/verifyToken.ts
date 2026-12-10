/**
 * Firebase ID token verification with strict production guard (ADR-0002).
 */

export interface VerifiedIdentity {
  uid: string;
}

export type TokenVerifier = (token: string) => Promise<VerifiedIdentity>;

export interface VerifyOptions {
  nodeEnv: string;
  allowTestTokens?: boolean;
  verifier?: TokenVerifier;
}

/**
 * Extracts and verifies a Bearer token. Test tokens are always rejected in production.
 */
export async function verifyBearerHeader(
  authorizationHeader: string | undefined,
  options: VerifyOptions,
): Promise<VerifiedIdentity | null> {
  if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) {
    return null;
  }

  const token = authorizationHeader.slice('Bearer '.length).trim();
  if (!token) {
    return null;
  }

  if (token.startsWith('test:')) {
    if (options.nodeEnv === 'production' || !options.allowTestTokens) {
      return null;
    }
    const uid = token.slice('test:'.length).trim();
    return uid ? { uid } : null;
  }

  if (!options.verifier) {
    return null;
  }

  try {
    return await options.verifier(token);
  } catch {
    return null;
  }
}
